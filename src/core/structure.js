// Geometry helpers, containment tree, visibility filtering and spacing relations.
import { colorDistance, over } from './color.js';

const WHITE = { r: 255, g: 255, b: 255, a: 1 };

export const right = (b) => b.x + b.w;
export const bottom = (b) => b.y + b.h;
export const area = (b) => Math.max(0, b.w) * Math.max(0, b.h);
export const centerX = (b) => b.x + b.w / 2;
export const centerY = (b) => b.y + b.h / 2;

export function iou(a, b) {
  const ix = Math.max(0, Math.min(right(a), right(b)) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y));
  const inter = ix * iy;
  const uni = area(a) + area(b) - inter;
  return uni > 0 ? inter / uni : 0;
}

export function contains(c, e, tol = 1) {
  return e.x >= c.x - tol && e.y >= c.y - tol && right(e) <= right(c) + tol && bottom(e) <= bottom(c) + tol;
}

/** Assign `parent` (nearest containing box) to every element. Boxes are containers. */
export function assignParents(elements) {
  const boxes = elements
    .map((e, i) => ({ e, i }))
    .filter(({ e }) => e.kind === 'box' && !e.divider)
    .sort((a, b) => area(a.e.box) - area(b.e.box) || b.i - a.i);
  const root = elements.find((e) => e.root);
  for (const [idx, el] of elements.entries()) {
    if (el.root) {
      el.parent = null;
      continue;
    }
    let parent = null;
    for (const { e: c, i } of boxes) {
      if (c === el) continue;
      const bigger = area(c.box) > area(el.box) + 0.5;
      const sameButOuter = Math.abs(area(c.box) - area(el.box)) <= 0.5 && i < idx;
      if ((bigger || sameButOuter) && contains(c.box, el.box)) {
        parent = c;
        break;
      }
    }
    el.parent = parent ? parent.id : root ? root.id : null;
  }
  return elements;
}

/** The colour painted behind an element (nearest painted ancestor, composited down to white). */
export function backdropOf(el, byId) {
  const chain = [];
  let cur = el.parent ? byId.get(el.parent) : null;
  while (cur) {
    if (cur.fill) chain.push(cur.fill);
    if (cur.fill && cur.fill.a >= 0.99) break;
    cur = cur.parent ? byId.get(cur.parent) : null;
  }
  let col = WHITE;
  for (let i = chain.length - 1; i >= 0; i--) col = over(chain[i], col);
  return col;
}

/**
 * Drop boxes a viewer cannot see: no stroke and a fill equal to what is behind them, or no paint at all
 * (a gradient counts as paint).
 * Repeats until stable because removing a box can change parents and backdrops.
 */
export function dropInvisible(elements) {
  let list = elements.slice();
  for (let round = 0; round < 5; round++) {
    assignParents(list);
    const byId = new Map(list.map((e) => [e.id, e]));
    const next = list.filter((e) => {
      if (e.kind !== 'box' || e.root) return true;
      const hasStroke = e.stroke && e.stroke.width > 0 && e.stroke.color && e.stroke.color.a > 0.02;
      if (hasStroke) return true;
      if (e.gradient) return true; // a gradient paints the box even though it has no single fill colour (v4.2)
      if (!e.fill || e.fill.a < 0.02) return false;
      return colorDistance(e.fill, backdropOf(e, byId)) >= 1;
    });
    if (next.length === list.length) break;
    list = next;
  }
  assignParents(list);
  const byId = new Map(list.map((e) => [e.id, e]));
  for (const e of list) e.backdrop = backdropOf(e, byId);
  return list;
}

/** Which horizontal edges of an element mean something. Design text in a fixed-width box only has its aligned edge. */
export function edges(el) {
  const b = el.box;
  if (el.kind !== 'text' || el.hug) {
    return { left: b.x, right: right(b), cx: centerX(b), top: b.y, bottom: bottom(b) };
  }
  const e = { top: b.y, bottom: bottom(b), left: null, right: null, cx: null };
  if (el.align === 'left' || el.align === 'justify') e.left = b.x;
  if (el.align === 'right') e.right = right(b);
  if (el.align === 'center') e.cx = centerX(b);
  return e;
}

function hOverlap(a, b) {
  return Math.min(right(a), right(b)) - Math.max(a.x, b.x);
}
function vOverlap(a, b) {
  return Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y);
}

/**
 * Spacing relations implied by the design: vertical/horizontal gaps between neighbours inside the same
 * container, insets from a painted container's edges to its outermost children, and centring of
 * centre-aligned text. Each relation is later measured on both sides.
 */
export function designRelations(elements) {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const groups = new Map();
  for (const e of elements) {
    if (e.root || !e.parent) continue;
    if (!groups.has(e.parent)) groups.set(e.parent, []);
    groups.get(e.parent).push(e);
  }
  const rels = [];
  for (const [cid, kids] of groups) {
    const c = byId.get(cid);
    // Vertical gaps: for each element B, the nearest element A above it that overlaps horizontally.
    for (const B of kids) {
      let best = null;
      for (const A of kids) {
        if (A === B) continue;
        if (A.box.y >= B.box.y) continue;
        if (bottom(A.box) > B.box.y + 1) continue;
        if (hOverlap(A.box, B.box) <= 0) continue;
        const gap = B.box.y - bottom(A.box);
        if (!best || gap < best.gap - 0.5 || (Math.abs(gap - best.gap) <= 0.5 && A.box.x < best.A.box.x)) best = { A, gap };
      }
      if (best) rels.push({ id: `gap-v:${best.A.id}>${B.id}`, type: 'gap-v', a: best.A.id, b: B.id, container: cid });
    }
    // Horizontal gaps: nearest element A to the left of B with vertical overlap.
    for (const B of kids) {
      const eb = edges(B);
      if (eb.left == null) continue;
      let best = null;
      for (const A of kids) {
        if (A === B) continue;
        const ea = edges(A);
        if (ea.right == null) continue;
        if (ea.right > eb.left + 1) continue;
        if (vOverlap(A.box, B.box) < 0.5 * Math.min(A.box.h, B.box.h)) continue;
        const gap = eb.left - ea.right;
        if (!best || gap < best.gap) best = { A, gap };
      }
      if (best) rels.push({ id: `gap-h:${best.A.id}>${B.id}`, type: 'gap-h', a: best.A.id, b: B.id, container: cid });
    }
    if (!c || c.divider) continue;
    // Insets to the container's edges.
    const top = kids.reduce((m, k) => (!m || k.box.y < m.box.y ? k : m), null);
    const bot = kids.reduce((m, k) => (!m || bottom(k.box) > bottom(m.box) ? k : m), null);
    const lefts = kids.filter((k) => edges(k).left != null);
    const rights = kids.filter((k) => edges(k).right != null);
    const lft = lefts.reduce((m, k) => (!m || edges(k).left < edges(m).left ? k : m), null);
    const rgt = rights.reduce((m, k) => (!m || edges(k).right > edges(m).right ? k : m), null);
    if (top) rels.push({ id: `inset-top:${cid}>${top.id}`, type: 'inset-top', a: top.id, container: cid });
    // The page's bottom edge depends on the viewport, so it is not a designed inset.
    if (bot && !c.root) rels.push({ id: `inset-bottom:${cid}>${bot.id}`, type: 'inset-bottom', a: bot.id, container: cid });
    if (lft) rels.push({ id: `inset-left:${cid}>${lft.id}`, type: 'inset-left', a: lft.id, container: cid });
    if (rgt && !c.root) rels.push({ id: `inset-right:${cid}>${rgt.id}`, type: 'inset-right', a: rgt.id, container: cid });
    for (const k of kids) {
      if (k.kind === 'text' && !k.hug && k.align === 'center') rels.push({ id: `center:${cid}>${k.id}`, type: 'center-x', a: k.id, container: cid });
    }
  }
  return rels;
}

/** Measure a relation on one side. `get(designId)` returns that side's element for the design element. */
export function measure(rel, get) {
  const A = get(rel.a);
  const B = rel.b ? get(rel.b) : null;
  const C = rel.container ? get(rel.container) : null;
  if (!A || (rel.b && !B) || (rel.type !== 'gap-v' && rel.type !== 'gap-h' && !C)) return null;
  const ea = edges(A);
  switch (rel.type) {
    case 'gap-v':
      return edges(B).top - ea.bottom;
    case 'gap-h': {
      const eb = edges(B);
      if (eb.left == null || ea.right == null) return null;
      return eb.left - ea.right;
    }
    case 'inset-top':
      return ea.top - C.box.y;
    case 'inset-bottom':
      return bottom(C.box) - ea.bottom;
    case 'inset-left':
      return ea.left == null ? null : ea.left - C.box.x;
    case 'inset-right':
      return ea.right == null ? null : right(C.box) - ea.right;
    case 'center-x':
      return (ea.cx ?? centerX(A.box)) - centerX(C.box);
    default:
      return null;
  }
}

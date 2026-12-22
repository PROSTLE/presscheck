// Spacing relations derived from the Figma layout tree (auto-layout frames, including unpainted ones).
// An unpainted frame becomes a "group" item whose box is the union of its matched descendants, so the
// relation can be measured on the build even though the build has no element for that frame.
import { edges, right, bottom } from './structure.js';

function collectMembers(tree, figmaId, present, acc = []) {
  const t = tree[figmaId];
  if (!t) return acc;
  if (t.elementId && present.has(t.elementId)) acc.push(t.elementId);
  for (const c of t.children || []) collectMembers(tree, c, present, acc);
  return acc;
}

function makeItem(tree, figmaId, present, byId) {
  const t = tree[figmaId];
  if (!t) return null;
  if (t.elementId && present.has(t.elementId)) {
    const el = byId.get(t.elementId);
    const e = edges(el);
    return {
      type: 'el',
      key: t.elementId,
      id: t.elementId,
      name: el.kind === 'text' ? `“${el.text.slice(0, 32)}${el.text.length > 32 ? '…' : ''}”` : t.name,
      valid: { left: e.left != null, right: e.right != null, cx: e.cx != null },
    };
  }
  const members = collectMembers(tree, figmaId, present);
  if (!members.length) return null;
  // Edge validity for a group comes from its design members.
  const els = members.map((m) => byId.get(m));
  const lefts = els.filter((e) => edges(e).left != null);
  const rights = els.filter((e) => edges(e).right != null);
  const minValidLeft = lefts.length ? Math.min(...lefts.map((e) => edges(e).left)) : null;
  const maxValidRight = rights.length ? Math.max(...rights.map((e) => edges(e).right)) : null;
  const leftOk = minValidLeft != null && els.every((e) => edges(e).left != null || e.box.x >= minValidLeft - 0.5);
  const rightOk = maxValidRight != null && els.every((e) => edges(e).right != null || right(e.box) <= maxValidRight + 0.5);
  const cxMembers = els.every((e) => edges(e).cx != null) ? members : null;
  return {
    type: 'group',
    key: `g:${figmaId}`,
    figmaId,
    name: t.name,
    members,
    leftMembers: leftOk ? lefts.map((e) => e.id) : null,
    rightMembers: rightOk ? rights.map((e) => e.id) : null,
    cxMembers,
  };
}

/** Geometry of an item on one side. get(designElementId) -> that side's element or undefined. */
export function itemGeom(item, get) {
  if (item.type === 'el') {
    const el = get(item.id);
    if (!el) return null;
    const e = edges(el);
    const v = item.valid || { left: true, right: true, cx: true };
    // Which edges count is decided by the design element, so both sides measure the same thing.
    return { top: e.top, bottom: e.bottom, left: v.left ? e.left : null, right: v.right ? e.right : null, cx: v.cx ? e.cx ?? (e.left != null && e.right != null ? (e.left + e.right) / 2 : null) : null, box: el.box, matched: 1, total: 1 };
  }
  const els = item.members.map(get).filter(Boolean);
  if (!els.length) return null;
  const top = Math.min(...els.map((e) => edges(e).top));
  const bot = Math.max(...els.map((e) => edges(e).bottom));
  const pick = (ids, fn, agg) => {
    if (!ids) return null;
    const vals = ids.map(get).filter(Boolean).map(fn).filter((v) => v != null);
    return vals.length ? agg(...vals) : null;
  };
  const left = pick(item.leftMembers, (e) => edges(e).left, Math.min);
  const rgt = pick(item.rightMembers, (e) => edges(e).right, Math.max);
  let cx = left != null && rgt != null ? (left + rgt) / 2 : null;
  if (cx == null && item.cxMembers) {
    const v = item.cxMembers.map(get).filter(Boolean).map((e) => edges(e).cx);
    if (v.length) cx = v.reduce((a, b) => a + b, 0) / v.length;
  }
  const bx = Math.min(...els.map((e) => e.box.x));
  const br = Math.max(...els.map((e) => right(e.box)));
  return { top, bottom: bot, left, right: rgt, cx, box: { x: bx, y: top, w: br - bx, h: bot - top }, matched: els.length, total: item.members.length };
}

/** Build relations for every frame in the design tree. */
export function treeRelations(design, elements) {
  const { tree, rootId } = design;
  const byId = new Map(elements.map((e) => [e.id, e]));
  const present = new Set(elements.map((e) => e.id));
  const rels = [];
  for (const F of Object.values(tree)) {
    if (!F.children || F.children.length === 0 || !F.layout) continue;
    const items = F.children.map((c) => makeItem(tree, c, present, byId)).filter(Boolean);
    if (!items.length) continue;
    const painted = F.elementId && present.has(F.elementId) ? F.elementId : null;
    const isRoot = F.id === rootId;
    const frame = { figmaId: F.id, name: F.name, layout: F.layout, justify: F.justify, hugsMain: F.hugsMain, painted, padding: F.padding, isRoot, items: items.map((i) => i.key) };
    const push = (type, a, b, extra = {}) => rels.push({ id: `${type}:${F.id}:${a.key}${b ? `>${b.key}` : ''}`, type, a, b: b || null, frame, ...extra });
    const crossAlign = F.align || 'start';
    if (F.layout === 'V') {
      for (let i = 0; i + 1 < items.length; i++) push('gap-v', items[i], items[i + 1]);
      for (const it of items) {
        if (crossAlign === 'center') push('align-cx', it);
        else if (crossAlign === 'end') push('align-right', it);
        else push('align-left', it);
      }
      // The far-end padding only means something when the frame hugs its content or places items from the end;
      // otherwise it is leftover space (e.g. below the content of a fixed-height frame).
      const farEnd = F.hugsMain || F.hugsMain === undefined || ['end', 'center', 'space-between'].includes(F.justify);
      if (painted && !isRoot) {
        push('inset-top', items[0]);
        if (farEnd) push('inset-bottom', items[items.length - 1]);
      }
    } else if (F.layout === 'H') {
      for (let i = 0; i + 1 < items.length; i++) push('gap-h', items[i], items[i + 1]);
      for (const it of items) {
        if (crossAlign === 'center') push('align-cy', it);
        else if (crossAlign === 'end') push('align-bottom', it);
        else push('align-top', it);
      }
      const farEnd = F.hugsMain || F.hugsMain === undefined || ['end', 'center', 'space-between'].includes(F.justify);
      if (painted && !isRoot) {
        push('inset-left', items[0]);
        if (farEnd) push('inset-right', items[items.length - 1]);
      }
    } else {
      // Absolute layout in the design, usually flow layout in the build: relate each child to its nearest
      // neighbour above (so content that pushes down is reported once), the topmost ones to the frame top,
      // and every child's horizontal position to the frame.
      const geo = items.map((it) => ({ it, g: itemGeom(it, (id) => byId.get(id)) })).filter((x) => x.g);
      for (const { it, g } of geo) {
        // The nearest item above (largest bottom edge), whether or not it overlaps horizontally: builds of
        // absolutely placed design sections are usually flow layouts in source order. Overlap breaks ties.
        let best = null;
        const ov = (o) => Math.min(o.g.box.x + o.g.box.w, g.box.x + g.box.w) - Math.max(o.g.box.x, g.box.x);
        for (const o of geo) {
          if (o.it === it || o.g.bottom > g.top + 1) continue;
          if (!best || o.g.bottom > best.g.bottom + 0.5 || (Math.abs(o.g.bottom - best.g.bottom) <= 0.5 && ov(o) > ov(best))) best = o;
        }
        if (best) push('gap-v', best.it, it);
        else push('inset-top', it);
        push('pos-x', it);
      }
    }
    // Keep the item descriptors for measuring.
    for (const r of rels) if (r.frame === frame) r.items = items;
  }
  return rels;
}

/** The frame's reference box on one side: the painted frame, or the union of its items. */
function frameGeom(rel, get) {
  if (rel.frame.painted) {
    const el = get(rel.frame.painted);
    if (!el) return null;
    const b = el.box;
    return { top: b.y, bottom: bottom(b), left: b.x, right: right(b), cx: b.x + b.w / 2, cy: b.y + b.h / 2, box: b };
  }
  const gs = rel.items.map((it) => itemGeom(it, get)).filter(Boolean);
  if (!gs.length) return null;
  const lefts = gs.map((g) => g.left).filter((v) => v != null);
  const rights = gs.map((g) => g.right).filter((v) => v != null);
  const top = Math.min(...gs.map((g) => g.top));
  const bot = Math.max(...gs.map((g) => g.bottom));
  return {
    top,
    bottom: bot,
    left: lefts.length ? Math.min(...lefts) : null,
    right: rights.length ? Math.max(...rights) : null,
    cx: lefts.length && rights.length ? (Math.min(...lefts) + Math.max(...rights)) / 2 : null,
    cy: (top + bot) / 2,
  };
}

/** The most a row may shift by text rendering alone. The largest difference measured on real Figma text is 2.3px. */
export const TEXT_RENDERING_LIMIT = 3;
/** Below half a pixel in total the text was drawn at the same width; what is left is number rounding. */
const TEXT_RENDERING_MIN = 0.5;

/**
 * How far a horizontal measurement moves only because Figma and the browser draw the same text at slightly
 * different widths (Figma rounds hugging text to whole pixels, and the font engines differ by 1-2px). It
 * matters where a fixed-width row shares out its leftover space: that space is the row minus its content, so
 * it changes by exactly what the text did.
 *
 * textDrift(id) -> build width minus design width for a text with the same words and font on both sides, else
 * null. The result is worked out from those differences and the frames' declared sizing only, never from
 * measured box sizes, so a box built too wide is not mistaken for text. Returns 0 when the rule does not
 * apply, or the row's total is under half a pixel or over TEXT_RENDERING_LIMIT. (v4.2)
 */
export function textRenderingShift(rel, design, textDrift) {
  const { tree } = design;
  const limit = (v) => (Math.abs(v) >= TEXT_RENDERING_MIN && Math.abs(v) <= TEXT_RENDERING_LIMIT ? v : 0);
  // Signed change of a layer's width caused by the text inside it.
  const growth = (figmaId) => {
    const t = tree[figmaId];
    if (!t) return 0;
    if (t.elementId) {
      const own = textDrift(t.elementId);
      if (own != null) return own;
    }
    if (!t.hugsWidth || !t.children?.length) return 0; // a fixed or filling frame keeps its width
    if (t.layout === 'H') return t.children.reduce((a, c) => a + growth(c), 0);
    if (t.layout !== 'V') return 0;
    const widths = t.children.map((c) => ({ w: tree[c]?.width ?? 0, g: growth(c) }));
    return Math.max(...widths.map((x) => x.w + x.g)) - Math.max(...widths.map((x) => x.w));
  };
  // An unpainted fixed-width row that packs its content to the end (or centre): its left edge moves.
  if (rel.type === 'pos-x' || rel.type === 'align-left') {
    const t = rel.a.type === 'group' ? tree[rel.a.figmaId] : null;
    if (!t || t.layout !== 'H' || t.hugsWidth || !['end', 'center'].includes(t.justify)) return 0;
    const free = -t.children.reduce((a, c) => a + growth(c), 0);
    return t.justify === 'end' ? limit(free) : limit(free) / 2;
  }
  const F = tree[rel.frame.figmaId];
  if (!F || F.layout !== 'H' || F.hugsWidth) return 0;
  const free = -F.children.reduce((a, c) => a + growth(c), 0);
  const j = F.justify;
  let shift = 0;
  if (rel.type === 'gap-h' && j === 'space-between' && rel.items.length > 1) shift = free / (rel.items.length - 1);
  if (rel.type === 'inset-left') shift = j === 'end' ? free : j === 'center' ? free / 2 : 0;
  if (rel.type === 'inset-right') shift = j === 'center' ? free / 2 : 0;
  return limit(free) === 0 ? 0 : shift;
}

/** Measure a relation on one side; null when it cannot be measured. */
export function measureTree(rel, get) {
  const A = itemGeom(rel.a, get);
  if (!A) return null;
  if (rel.type === 'gap-v' || rel.type === 'gap-h') {
    const B = itemGeom(rel.b, get);
    if (!B) return null;
    if (rel.type === 'gap-v') return B.top - A.bottom;
    if (A.right == null || B.left == null) return null;
    return B.left - A.right;
  }
  const F = frameGeom(rel, get);
  if (!F) return null;
  const cy = (g) => (g.top + g.bottom) / 2;
  switch (rel.type) {
    case 'inset-top':
      return A.top - F.top;
    case 'inset-bottom':
      return F.bottom - A.bottom;
    case 'inset-left':
      return A.left == null || F.left == null ? null : A.left - F.left;
    case 'inset-right':
      return A.right == null || F.right == null ? null : F.right - A.right;
    case 'align-left':
      if (A.left == null) return A.cx != null && F.cx != null && rel.frame.painted ? A.cx - F.cx : null;
      return F.left == null ? null : A.left - F.left;
    case 'align-right':
      return A.right == null || F.right == null ? null : F.right - A.right;
    case 'align-cx':
      return A.cx == null || F.cx == null ? null : A.cx - F.cx;
    case 'align-top':
      return A.top - F.top;
    case 'align-bottom':
      return F.bottom - A.bottom;
    case 'align-cy':
      return cy(A) - F.cy;
    case 'pos-x':
      if (A.left != null && F.left != null) return A.left - F.left;
      if (A.cx != null && F.cx != null) return A.cx - F.cx;
      return null;
    default:
      return null;
  }
}

export const RELATION_LABEL = {
  'gap-v': (r) => `Space between ${r.a.name} and ${r.b.name}`,
  'gap-h': (r) => `Horizontal space between ${r.a.name} and ${r.b.name}`,
  'inset-top': (r) => (r.frame.layout === 'NONE' || !r.frame.painted ? `Top offset of ${r.a.name} in ${r.frame.name}` : `Top padding of ${r.frame.name} above ${r.a.name}`),
  'inset-bottom': (r) => `Bottom padding of ${r.frame.name} below ${r.a.name}`,
  'inset-left': (r) => `Left padding of ${r.frame.name} before ${r.a.name}`,
  'inset-right': (r) => `Right padding of ${r.frame.name} after ${r.a.name}`,
  'align-left': (r) => `Left alignment of ${r.a.name} in ${r.frame.name}`,
  'align-right': (r) => `Right alignment of ${r.a.name} in ${r.frame.name}`,
  'align-cx': (r) => `Horizontal centring of ${r.a.name} in ${r.frame.name}`,
  'align-top': (r) => `Top alignment of ${r.a.name} in ${r.frame.name}`,
  'align-bottom': (r) => `Bottom alignment of ${r.a.name} in ${r.frame.name}`,
  'align-cy': (r) => `Vertical centring of ${r.a.name} in ${r.frame.name}`,
  'pos-x': (r) => `Horizontal position of ${r.a.name} in ${r.frame.name}`,
};

export const CSS_HINT = {
  'gap-v': 'gap / margin',
  'gap-h': 'gap / margin',
  'inset-top': 'padding-top',
  'inset-bottom': 'padding-bottom',
  'inset-left': 'padding-left',
  'inset-right': 'padding-right',
  'align-left': 'padding-left / margin-left',
  'align-right': 'padding-right / margin-right',
  'align-cx': 'align-items / text-align: center',
  'align-top': 'align-items / margin-top',
  'align-bottom': 'align-items / margin-bottom',
  'align-cy': 'align-items: center',
  'pos-x': 'margin / left',
};

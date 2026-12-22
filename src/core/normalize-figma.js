// Convert a Figma REST node tree (GET /v1/files/:key/nodes) into Press Check's element list.
import { fromFigma } from './color.js';

const SHAPE_TYPES = new Set(['RECTANGLE', 'FRAME', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE', 'SECTION']);
const VECTOR_TYPES = new Set(['VECTOR', 'ELLIPSE', 'STAR', 'POLYGON', 'BOOLEAN_OPERATION', 'REGULAR_POLYGON']);
const ALIGN = { LEFT: 'left', CENTER: 'center', RIGHT: 'right', JUSTIFIED: 'justify' };

/** Accepts the full REST response, a { document } wrapper, or a node. Returns the frame node. */
export function pickFrameNode(input, nodeId) {
  if (!input) throw new Error('No Figma data');
  if (input.nodes) {
    const ids = Object.keys(input.nodes);
    const id = nodeId && input.nodes[nodeId] ? nodeId : ids[0];
    const entry = input.nodes[id];
    if (!entry || !entry.document) throw new Error(`Figma node ${id} not found in response`);
    return entry.document;
  }
  if (input.document && input.document.type !== 'DOCUMENT') return input.document;
  if (input.type) return input;
  throw new Error('Unrecognised Figma payload');
}

function firstVisible(paints, type) {
  if (!Array.isArray(paints)) return null;
  for (let i = paints.length - 1; i >= 0; i--) {
    // Figma paints are bottom-to-top; the last visible one is on top.
    const p = paints[i];
    if (p && p.visible !== false && (!type || p.type === type)) return p;
  }
  return null;
}

/**
 * CSS text-transform: capitalize as Chromium renders it (measured, test/regressions.test.js): the first letter
 * of each word is upper-cased. Letters, digits, marks and "_" continue a word; an apostrophe, a curly quote or
 * a middle dot continues it only between word characters (o'neil's, don’t); anything else (space, hyphen,
 * slash, period, bracket, dash...) starts a new word: sign-in → Sign-In, (beta) → (Beta). The capture script
 * has a copy of this function, because it runs inside the page. (v4.2)
 */
// Title case of one letter as Chromium applies it: digraphs like ǆ take their title-case form (ǅ), and letters
// whose capital is two letters (ß, the ﬁ ligature) are left as they are.
const TITLE_DIGRAPH = { 'ǆ': 'ǅ', 'Ǆ': 'ǅ', 'ǉ': 'ǈ', 'Ǉ': 'ǈ', 'ǌ': 'ǋ', 'Ǌ': 'ǋ', 'ǳ': 'ǲ', 'Ǳ': 'ǲ' };
const titleLetter = (c) => TITLE_DIGRAPH[c] || (c.toUpperCase().length === c.length ? c.toUpperCase() : c);

export function capitalizeLikeCss(text) {
  const chars = [...String(text)];
  const word = (c) => c != null && /[\p{L}\p{N}\p{M}_]/u.test(c);
  const mid = (c) => c === "'" || c === '\u2019' || c === '\u2018' || c === '\u00b7';
  return chars
    .map((c, i) => {
      if (!/\p{L}/u.test(c)) return c;
      const p = chars[i - 1];
      if (word(p) || (mid(p) && word(chars[i - 2]))) return c;
      return titleLetter(c);
    })
    .join('');
}

function applyCase(text, textCase) {
  if (!textCase || textCase === 'ORIGINAL') return text;
  if (textCase === 'UPPER') return text.toUpperCase();
  if (textCase === 'LOWER') return text.toLowerCase();
  // Title Case compared as CSS capitalize renders it (\b is ASCII-only, so it capitalised "Team'S" and "üBer"). (v4.2)
  if (textCase === 'TITLE') return capitalizeLikeCss(text);
  return text;
}

function isVectorOnly(node) {
  if (VECTOR_TYPES.has(node.type)) return true;
  if (node.type === 'TEXT') return false;
  if (!node.children || node.children.length === 0) return false;
  const ownPaint = firstVisible(node.fills, 'SOLID') || firstVisible(node.strokes, 'SOLID');
  if (ownPaint) return false;
  return node.children.every((c) => c.visible === false || isVectorOnly(c));
}

const normWs = (s) => String(s).replace(/\s+/g, ' ').trim();

export function normalizeFigma(input, { nodeId } = {}) {
  const frame = pickFrameNode(input, nodeId);
  const origin = frame.absoluteBoundingBox || { x: 0, y: 0, width: 0, height: 0 };
  const elements = [];
  const tree = {}; // figmaId -> { id, type, layout, align, justify, padding, elementId, children }
  const rel = (bb) => ({ x: bb.x - origin.x, y: bb.y - origin.y, w: bb.width, h: bb.height });
  const LAYOUT = { VERTICAL: 'V', HORIZONTAL: 'H' };
  const AXIS = { MIN: 'start', CENTER: 'center', MAX: 'end', BASELINE: 'start', STRETCH: 'stretch' };
  function record(node, elementId, isLeaf) {
    tree[node.id] = {
      id: node.id,
      type: node.type,
      name: node.name,
      layout: isLeaf ? null : LAYOUT[node.layoutMode] || 'NONE',
      align: AXIS[node.counterAxisAlignItems] || 'start',
      justify: node.primaryAxisAlignItems === 'SPACE_BETWEEN' ? 'space-between' : AXIS[node.primaryAxisAlignItems] || 'start',
      // AUTO = the frame hugs its children along the main axis, so its far-end padding is a designed value.
      hugsMain: node.primaryAxisSizingMode ? node.primaryAxisSizingMode === 'AUTO' : undefined,
      // Does the frame's width follow its content? (Sizing modes omitted by the REST API mean AUTO = hug.) (v4.2)
      hugsWidth: node.layoutSizingHorizontal ? node.layoutSizingHorizontal === 'HUG' : node.layoutMode === 'HORIZONTAL' ? node.primaryAxisSizingMode !== 'FIXED' : node.layoutMode === 'VERTICAL' ? node.counterAxisSizingMode !== 'FIXED' : false,
      width: node.absoluteBoundingBox?.width ?? null,
      padding: { t: node.paddingTop ?? 0, r: node.paddingRight ?? 0, b: node.paddingBottom ?? 0, l: node.paddingLeft ?? 0 },
      elementId: elementId || null,
      children: isLeaf ? [] : (node.children || []).filter((c) => c.visible !== false && (c.opacity ?? 1) > 0.001).map((c) => c.id),
    };
  }

  function visit(node, opacity, path, isRoot) {
    if (!node || node.visible === false) return;
    const op = opacity * (node.opacity ?? 1);
    if (op <= 0.001) return;
    const bb = node.absoluteBoundingBox;
    const name = node.name || node.type;
    const here = [...path, name];
    const ref = { figmaId: node.id, name, path: here.join(' / ') };

    if (node.type === 'TEXT') {
      if (!bb) return;
      const st = node.style || {};
      const fill = firstVisible(node.fills, 'SOLID');
      const color = fill ? fromFigma(fill.color, (fill.opacity ?? 1) * op) : null;
      const lineHeight = st.lineHeightPx || st.fontSize * 1.2;
      const box = rel(bb);
      elements.push({
        id: `d:${node.id}`,
        kind: 'text',
        name,
        box,
        text: normWs(applyCase(node.characters || '', st.textCase)),
        font: {
          family: st.fontFamily || null,
          size: st.fontSize ?? null,
          weight: st.fontWeight ?? 400,
          lineHeight,
          letterSpacing: st.letterSpacing ?? 0,
          italic: !!st.italic,
        },
        color,
        align: ALIGN[st.textAlignHorizontal] || 'left',
        lines: Math.max(1, Math.round(box.h / lineHeight)),
        hug: st.textAutoResize === 'WIDTH_AND_HEIGHT',
        ref,
      });
      record(node, `d:${node.id}`, true);
      return;
    }

    if (isVectorOnly(node) && !isRoot) {
      if (bb && bb.width > 0 && bb.height > 0) {
        elements.push({ id: `d:${node.id}`, kind: 'graphic', name, box: rel(bb), ref });
        record(node, `d:${node.id}`, true);
      }
      return;
    }

    if (bb && (SHAPE_TYPES.has(node.type) || node.type === 'LINE')) {
      const imageFill = firstVisible(node.fills, 'IMAGE');
      const solid = firstVisible(node.fills, 'SOLID');
      const strokePaint = firstVisible(node.strokes, 'SOLID');
      const strokeWeight = node.strokeWeight ?? 1; // Figma's REST schema: omitted means the default, 1. (v4.2)
      const box = rel(bb);
      if (node.type === 'LINE' && strokePaint) {
        const w = strokeWeight || 1;
        const horizontal = box.w >= box.h;
        const lineBox = horizontal ? { x: box.x, y: box.y, w: box.w, h: w } : { x: box.x, y: box.y, w, h: box.h };
        elements.push({
          id: `d:${node.id}`,
          kind: 'box',
          name,
          box: lineBox,
          fill: fromFigma(strokePaint.color, (strokePaint.opacity ?? 1) * op),
          stroke: null,
          radius: [0, 0, 0, 0],
          divider: true,
          ref,
        });
        record(node, `d:${node.id}`, true);
        return;
      }
      if (imageFill && !isRoot) {
        elements.push({ id: `d:${node.id}`, kind: 'graphic', name, box, ref });
        record(node, `d:${node.id}`, !node.children || node.children.length === 0);
      } else {
        // A gradient on top paints the box; gradients aren't compared colour by colour, only as "gradient". (v4.2)
        const topPaint = firstVisible(node.fills);
        const gradient = !!topPaint && /^GRADIENT_/.test(topPaint.type || '');
        const fill = solid && !gradient ? fromFigma(solid.color, (solid.opacity ?? 1) * op) : null;
        const isw = node.individualStrokeWeights;
        let stroke = null;
        let dividerSide = null;
        if (strokePaint && (isw || strokeWeight > 0)) {
          const color = fromFigma(strokePaint.color, (strokePaint.opacity ?? 1) * op);
          if (isw) {
            const sides = ['top', 'right', 'bottom', 'left'].filter((s) => (isw[s] ?? 0) > 0);
            if (sides.length === 4) stroke = { color, width: Math.max(...sides.map((s) => isw[s])), sides }; // like the build side: the widest
            else if (sides.length === 0) stroke = null;
            else if (sides.length === 1 && !fill && !gradient) dividerSide = { side: sides[0], width: isw[sides[0]], color };
            else stroke = { color, width: Math.max(...sides.map((s) => isw[s])), sides };
          } else stroke = { color, width: strokeWeight, sides: ['top', 'right', 'bottom', 'left'] };
        }
        const r = node.rectangleCornerRadii || [node.cornerRadius ?? 0, node.cornerRadius ?? 0, node.cornerRadius ?? 0, node.cornerRadius ?? 0];
        if (dividerSide) {
          const { side, width, color } = dividerSide;
          const b = { ...box };
          if (side === 'top') b.h = width;
          if (side === 'bottom') {
            b.y = box.y + box.h - width;
            b.h = width;
          }
          if (side === 'left') b.w = width;
          if (side === 'right') {
            b.x = box.x + box.w - width;
            b.w = width;
          }
          elements.push({ id: `d:${node.id}`, kind: 'box', name, box: b, fill: color, stroke: null, radius: [0, 0, 0, 0], divider: true, ref });
          record(node, `d:${node.id}`, !node.children || node.children.length === 0);
        } else if ((fill && fill.a > 0.01) || stroke || isRoot || gradient) {
          const auto = node.layoutMode && node.layoutMode !== 'NONE';
          const thin = !isRoot && !stroke && fill && (box.h <= 2 || box.w <= 2) && (!node.children || node.children.length === 0);
          elements.push({
            id: `d:${node.id}`,
            kind: 'box',
            name,
            box,
            fill: fill && fill.a > 0.01 ? fill : null,
            stroke,
            radius: r,
            root: !!isRoot,
            gradient: gradient || undefined,
            divider: thin || undefined,
            padding: auto
              ? { t: node.paddingTop ?? 0, r: node.paddingRight ?? 0, b: node.paddingBottom ?? 0, l: node.paddingLeft ?? 0 }
              : null,
            gap: auto ? node.itemSpacing ?? 0 : null,
            layout: auto ? (node.layoutMode === 'HORIZONTAL' ? 'row' : 'column') : null,
            ref,
          });
          record(node, `d:${node.id}`, false);
        } else {
          record(node, null, false);
        }
      }
    } else if (node.children) {
      record(node, null, false);
    }
    if (node.type === 'BOOLEAN_OPERATION') return;
    for (const child of node.children || []) visit(child, op, here, false);
  }

  visit(frame, 1, [], true);
  return {
    schema: 'presscheck.elements/1',
    side: 'design',
    frame: { id: frame.id, name: frame.name, width: origin.width, height: origin.height },
    rootId: frame.id,
    tree,
    elements,
  };
}

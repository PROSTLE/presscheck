// A tiny auto-layout engine that turns a design spec into Figma REST-format JSON
// (the shape returned by GET /v1/files/:key/nodes). Text is measured by a callback
// (Chromium canvas with the Inter font), so text boxes have real glyph widths.

export const frame = (props, children = []) => ({ type: 'FRAME', ...props, children });
export const text = (props) => ({ type: 'TEXT', ...props });
export const rect = (props) => ({ type: 'RECTANGLE', ...props });
export const line = (props) => ({ type: 'LINE', ...props });

const hex = (h) => {
  const n = h.replace('#', '');
  return { r: parseInt(n.slice(0, 2), 16) / 255, g: parseInt(n.slice(2, 4), 16) / 255, b: parseInt(n.slice(4, 6), 16) / 255, a: 1 };
};
const pad = (p) => (p == null ? [0, 0, 0, 0] : typeof p === 'number' ? [p, p, p, p] : p.length === 2 ? [p[0], p[1], p[0], p[1]] : p);

/**
 * measure(textSpec, maxWidth|null) -> { width, lines }
 * Returns laid-out spec nodes with _x, _y, _w, _h (absolute).
 */
export async function layout(root, measure) {
  async function size(node, availW) {
    if (node.type === 'TEXT') {
      if (node.w === 'hug' || node.w == null) {
        const m = await measure(node, null);
        node._w = m.width;
        node._lines = 1;
      } else {
        const w = node.w === 'fill' ? availW : node.w;
        const m = await measure(node, w);
        node._w = w;
        node._lines = m.lines;
      }
      node._h = node._lines * node.lh;
      return;
    }
    if (node.type === 'RECTANGLE' || node.type === 'LINE' || node.type === 'ELLIPSE') {
      node._w = node.w === 'fill' ? availW : node.w;
      node._h = node.type === 'LINE' ? 0 : node.h;
      return;
    }
    // FRAME
    const [pt, pr, pb, pl] = pad(node.padding);
    const gap = node.gap ?? 0;
    const kids = node.children;
    let width = node.w === 'fill' ? availW : typeof node.w === 'number' ? node.w : null;
    if (node.layout === 'V') {
      const inner = width != null ? width - pl - pr : null;
      for (const k of kids) if (k.w !== 'fill') await size(k, inner);
      if (width == null) width = Math.max(0, ...kids.filter((k) => k.w !== 'fill').map((k) => k._w)) + pl + pr;
      for (const k of kids) if (k.w === 'fill') await size(k, width - pl - pr);
      node._w = width;
      const content = kids.reduce((s, k) => s + k._h, 0) + gap * Math.max(0, kids.length - 1);
      node._h = typeof node.h === 'number' ? node.h : content + pt + pb;
    } else if (node.layout === 'H') {
      for (const k of kids) if (k.w !== 'fill') await size(k, null);
      const fixed = kids.filter((k) => k.w !== 'fill').reduce((s, k) => s + k._w, 0);
      const fills = kids.filter((k) => k.w === 'fill');
      if (width == null) width = fixed + gap * Math.max(0, kids.length - 1) + pl + pr;
      const each = fills.length ? (width - pl - pr - fixed - gap * (kids.length - 1)) / fills.length : 0;
      for (const k of fills) await size(k, each);
      node._w = width;
      node._h = typeof node.h === 'number' ? node.h : Math.max(0, ...kids.map((k) => k._h)) + pt + pb;
    } else {
      for (const k of kids) await size(k, k.w === 'fill' ? width : null);
      node._w = width ?? 0;
      node._h = node.h;
    }
  }

  function place(node, x, y) {
    node._x = x;
    node._y = y;
    if (node.type !== 'FRAME') return;
    const [pt, pr, pb, pl] = pad(node.padding);
    const gap = node.gap ?? 0;
    const kids = node.children;
    const innerW = node._w - pl - pr;
    const innerH = node._h - pt - pb;
    if (node.layout === 'V') {
      const content = kids.reduce((s, k) => s + k._h, 0);
      let g = gap;
      let cy = y + pt;
      if (node.justify === 'center') cy += (innerH - content - gap * (kids.length - 1)) / 2;
      if (node.justify === 'space-between' && kids.length > 1) g = (innerH - content) / (kids.length - 1);
      for (const k of kids) {
        let cx = x + pl;
        if (node.align === 'center') cx = x + pl + (innerW - k._w) / 2;
        if (node.align === 'end') cx = x + pl + innerW - k._w;
        place(k, cx, cy);
        cy += k._h + g;
      }
    } else if (node.layout === 'H') {
      const content = kids.reduce((s, k) => s + k._w, 0);
      let g = gap;
      let cx = x + pl;
      if (node.justify === 'center') cx += (innerW - content - gap * (kids.length - 1)) / 2;
      if (node.justify === 'end') cx += innerW - content - gap * (kids.length - 1);
      if (node.justify === 'space-between' && kids.length > 1) g = (innerW - content) / (kids.length - 1);
      for (const k of kids) {
        let cy = y + pt;
        if (node.align === 'center') cy = y + pt + (innerH - k._h) / 2;
        if (node.align === 'end') cy = y + pt + innerH - k._h;
        place(k, cx, cy);
        cx += k._w + g;
      }
    } else {
      for (const k of kids) place(k, x + (k.x ?? 0), y + (k.y ?? 0));
    }
  }

  await size(root, root.w);
  place(root, 0, 0);
  return root;
}

const WEIGHT_NAME = { 400: 'Regular', 500: 'Medium', 600: 'Semi Bold', 700: 'Bold' };

/** Convert a laid-out spec into Figma REST JSON: { name, lastModified, version, nodes: { [id]: { document } } } */
export function toFigmaJson(root, { fileName, version = '1' } = {}) {
  let n = 0;
  const nextId = () => `${Math.floor(n / 1000) + 1}:${(n++ % 1000) + 1}`;
  const bb = (node) => ({ x: node._x, y: node._y, width: node._w, height: node._h });
  function conv(node) {
    const id = nextId();
    const base = { id, name: node.name || node.type, type: node.type, visible: true, absoluteBoundingBox: bb(node), absoluteRenderBounds: bb(node) };
    if (node.type === 'TEXT') {
      return {
        ...base,
        characters: node.text,
        style: {
          fontFamily: 'Inter',
          fontPostScriptName: `Inter-${(WEIGHT_NAME[node.weight || 400] || 'Regular').replace(' ', '')}`,
          fontWeight: node.weight || 400,
          fontSize: node.size,
          textAlignHorizontal: { left: 'LEFT', center: 'CENTER', right: 'RIGHT' }[node.align || 'left'],
          textAlignVertical: 'TOP',
          letterSpacing: node.ls || 0,
          lineHeightPx: node.lh,
          lineHeightUnit: 'PIXELS',
          textAutoResize: node.w === 'hug' || node.w == null ? 'WIDTH_AND_HEIGHT' : 'HEIGHT',
        },
        fills: [{ blendMode: 'NORMAL', type: 'SOLID', color: hex(node.color) }],
        strokes: [],
      };
    }
    if (node.type === 'LINE') {
      return { ...base, fills: [], strokes: [{ blendMode: 'NORMAL', type: 'SOLID', color: hex(node.color) }], strokeWeight: node.weight || 1, strokeAlign: 'CENTER' };
    }
    const out = {
      ...base,
      fills: node.fill ? [{ blendMode: 'NORMAL', type: 'SOLID', color: hex(node.fill) }] : [],
      strokes: node.stroke ? [{ blendMode: 'NORMAL', type: 'SOLID', color: hex(node.stroke.color) }] : [],
      strokeWeight: node.stroke ? node.stroke.width : 1,
      strokeAlign: 'INSIDE',
      cornerRadius: node.radius || 0,
      clipsContent: false,
    };
    if (node.type === 'FRAME') {
      const [pt, pr, pb, pl] = pad(node.padding);
      if (node.layout === 'V' || node.layout === 'H') {
        Object.assign(out, {
          layoutMode: node.layout === 'V' ? 'VERTICAL' : 'HORIZONTAL',
          paddingTop: pt,
          paddingRight: pr,
          paddingBottom: pb,
          paddingLeft: pl,
          itemSpacing: node.gap ?? 0,
          primaryAxisAlignItems: { 'space-between': 'SPACE_BETWEEN', center: 'CENTER', end: 'MAX' }[node.justify] || 'MIN',
          primaryAxisSizingMode: (node.layout === 'V' ? typeof node.h !== 'number' : node.w === 'hug' || node.w == null) ? 'AUTO' : 'FIXED',
          counterAxisAlignItems: { center: 'CENTER', end: 'MAX' }[node.align] || 'MIN',
        });
      } else out.layoutMode = 'NONE';
      out.children = node.children.map(conv);
    }
    return out;
  }
  const doc = conv(root);
  return {
    name: fileName,
    lastModified: '2026-12-12T00:00:00Z',
    version,
    nodes: { [doc.id]: { document: doc, components: {}, styles: {}, schemaVersion: 0 } },
  };
}

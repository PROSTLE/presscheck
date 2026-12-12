// Geometry for redlines. Deviation boxes are in design-frame pixels; build boxes in a deviation are
// already shifted by the engine's alignment, so we add the alignment back to draw them on the build
// screenshot (native coordinates). A measurement line is drawn only when its length matches the value
// the engine reported (±0.6 px), so the picture can never disagree with the finding.

export const list = (b) => (!b ? [] : Array.isArray(b) ? b : [b]);
export const toNative = (box, al) => (box && al ? { ...box, x: box.x + (al.dx || 0), y: box.y + (al.dy || 0) } : box);

const cx = (b) => b.x + b.w / 2;
const cy = (b) => b.y + b.h / 2;
const overlapMid = (a0, a1, b0, b1) => {
  const lo = Math.max(a0, b0);
  const hi = Math.min(a1, b1);
  return lo <= hi ? (lo + hi) / 2 : (Math.min(a1, b1) + Math.max(a0, b0)) / 2;
};

/** The segment a spacing relation measures, or null when the property is not a distance. */
export function segment(property, boxes) {
  const L = list(boxes);
  if (L.length < 2) return null;
  const a = L[0];
  const b = L[1];
  const c = L[L.length - 1];
  switch (property) {
    case 'gap-v': {
      const x = overlapMid(a.x, a.x + a.w, b.x, b.x + b.w);
      return { x1: x, y1: a.y + a.h, x2: x, y2: b.y, axis: 'v' };
    }
    case 'gap-h': {
      const y = overlapMid(a.y, a.y + a.h, b.y, b.y + b.h);
      return { x1: a.x + a.w, y1: y, x2: b.x, y2: y, axis: 'h' };
    }
    case 'inset-top':
    case 'align-top':
      return { x1: cx(a), y1: c.y, x2: cx(a), y2: a.y, axis: 'v' };
    case 'inset-bottom':
    case 'align-bottom':
      return { x1: cx(a), y1: a.y + a.h, x2: cx(a), y2: c.y + c.h, axis: 'v' };
    case 'inset-left':
    case 'align-left':
      return { x1: c.x, y1: cy(a), x2: a.x, y2: cy(a), axis: 'h' };
    case 'inset-right':
    case 'align-right':
      return { x1: a.x + a.w, y1: cy(a), x2: c.x + c.w, y2: cy(a), axis: 'h' };
    default:
      return null;
  }
}

const length = (s) => (s.axis === 'v' ? s.y2 - s.y1 : s.x2 - s.x1);

/** Redline segments for one deviation: { design, build } each { seg, value } or null. */
export function redlines(d, alignment) {
  if (d.kind !== 'spacing') return { design: null, build: null };
  const ds = segment(d.property, d.boxes?.design);
  const bs = segment(d.property, d.boxes?.build);
  const ok = (s, v) => s && typeof v === 'number' && Math.abs(length(s) - v) <= 0.6;
  const shift = (s) => s && { ...s, x1: s.x1 + (alignment?.dx || 0), x2: s.x2 + (alignment?.dx || 0), y1: s.y1 + (alignment?.dy || 0), y2: s.y2 + (alignment?.dy || 0) };
  return {
    design: ok(ds, d.expected) ? { seg: ds, value: d.expected } : null,
    build: ok(bs, d.actual) ? { seg: shift(bs), value: d.actual } : null,
  };
}

/** The arithmetic behind a spacing finding, e.g. "304 − 288 = 16 px", for "show the measurement". */
export function arithmetic(d) {
  if (d.kind !== 'spacing') return null;
  const out = {};
  for (const side of ['design', 'build']) {
    const s = segment(d.property, d.boxes?.[side]);
    const v = side === 'design' ? d.expected : d.actual;
    if (!s || typeof v !== 'number') return null;
    const [from, to] = s.axis === 'v' ? [s.y1, s.y2] : [s.x1, s.x2];
    if (Math.abs(to - from - v) > 0.6) return null;
    out[side] = { from: Math.round(from * 10) / 10, to: Math.round(to * 10) / 10, value: Math.round(v * 10) / 10, axis: s.axis };
  }
  return out;
}

/** Split a relation's boxes into the measured items and the frame that contains them (drawn quieter). */
export function splitBoxes(d, side) {
  const L = list(d?.boxes?.[side]);
  if (d?.kind === 'spacing' && d.relation && L.length >= 2) {
    const container = /^gap-/.test(d.property) ? (L.length >= 3 ? L[L.length - 1] : null) : L[L.length - 1];
    return { items: container ? L.slice(0, -1) : L, container };
  }
  return { items: L, container: null };
}

/** The region worth zooming to for a deviation: the boxes it measures and the redline, padded, in native coordinates. */
export function focusRect(d, alignment, frame, pad = 56) {
  const di = splitBoxes(d, 'design');
  const bi = splitBoxes(d, 'build');
  const rl = redlines(d, alignment);
  const segBox = (s) => s && { x: Math.min(s.seg.x1, s.seg.x2), y: Math.min(s.seg.y1, s.seg.y2), w: Math.abs(s.seg.x2 - s.seg.x1), h: Math.abs(s.seg.y2 - s.seg.y1) };
  const boxes = [...di.items, ...bi.items.map((b) => toNative(b, alignment)), segBox(rl.design), segBox(rl.build)].filter(Boolean);
  if (!boxes.length) return { x: 0, y: 0, w: frame.width, h: frame.height };
  let x0 = Math.min(...boxes.map((b) => b.x)) - pad;
  let y0 = Math.min(...boxes.map((b) => b.y)) - pad;
  let x1 = Math.max(...boxes.map((b) => b.x + b.w)) + pad;
  let y1 = Math.max(...boxes.map((b) => b.y + b.h)) + pad;
  x0 = Math.max(0, x0);
  y0 = Math.max(0, y0);
  x1 = Math.min(frame.width, x1);
  y1 = Math.min(frame.height, y1);
  // Never zoom past 2.5x: keep at least 40% of the frame width in view.
  const minW = frame.width * 0.4;
  if (x1 - x0 < minW) {
    const m = (x0 + x1) / 2;
    x0 = Math.max(0, m - minW / 2);
    x1 = Math.min(frame.width, x0 + minW);
  }
  return { x: x0, y: y0, w: x1 - x0, h: Math.max(80, y1 - y0) };
}

/** Grow a focus rect to the pane's aspect ratio (centred, kept inside the frame) so the zoom fills the pane. */
export function fitAspect(v, aspect, frame) {
  let { x, y, w, h } = v;
  if (w / h > aspect) {
    const nh = Math.min(frame.height, w / aspect);
    y = Math.max(0, Math.min(frame.height - nh, y - (nh - h) / 2));
    h = nh;
  } else {
    const nw = Math.min(frame.width, h * aspect);
    x = Math.max(0, Math.min(frame.width - nw, x - (nw - w) / 2));
    w = nw;
  }
  return { x, y, w, h };
}


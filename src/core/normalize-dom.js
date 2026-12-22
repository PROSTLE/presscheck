// Convert a DOM capture (cli/capture-script.js output) into Press Check's element list.
import { parseCss } from './color.js';

export function firstFamily(family) {
  if (!family) return null;
  return String(family).split(',')[0].trim().replace(/^["']|["']$/g, '');
}

export function normalizeCapture(capture, { frameWidth } = {}) {
  if (!capture || capture.schema !== 'presscheck.capture/1') throw new Error('Not a Press Check capture (schema presscheck.capture/1)');
  const width = frameWidth ?? capture.viewport.w;
  const height = capture.page?.h ?? capture.viewport.h;
  const pageBg = parseCss(capture.pageBackground) || { r: 255, g: 255, b: 255, a: 1 };
  const elements = [
    { id: 'b:root', kind: 'box', name: 'page', box: { x: 0, y: 0, w: width, h: height }, fill: pageBg, stroke: null, radius: [0, 0, 0, 0], root: true, ref: { selector: 'body' } },
  ];
  for (const raw of capture.elements) {
    const ref = { selector: raw.selector, tag: raw.tag };
    if (raw.kind === 'text') {
      elements.push({
        id: raw.id,
        kind: 'text',
        name: raw.text.slice(0, 40),
        box: raw.box,
        glyph: raw.glyph,
        text: raw.text,
        font: { ...raw.font, family: firstFamily(raw.font.family) },
        color: parseCss(raw.color),
        align: raw.align === 'justify' ? 'justify' : raw.align || 'left',
        lines: raw.lines,
        hug: true,
        placeholder: !!raw.placeholder,
        ref,
      });
    } else if (raw.kind === 'box') {
      elements.push({
        id: raw.id,
        kind: 'box',
        name: raw.selector,
        box: raw.box,
        fill: parseCss(raw.fill),
        stroke: raw.stroke
          ? { color: parseCss(raw.stroke.color), width: raw.stroke.width, sides: Array.isArray(raw.stroke.sides) ? raw.stroke.sides : raw.stroke.uniform ? ['top', 'right', 'bottom', 'left'] : null }
          : null,
        gradient: !!raw.gradient || undefined,
        radius: raw.radius || [0, 0, 0, 0],
        radiusY: Array.isArray(raw.radiusY) && raw.radiusY.length === 4 ? raw.radiusY : null, // elliptical corners (v4.2)
        divider: !!raw.divider,
        padding: raw.padding || null,
        gap: raw.gap || null,
        ref,
      });
    } else if (raw.kind === 'graphic') {
      elements.push({ id: raw.id, kind: 'graphic', name: raw.selector, box: raw.box, ref });
    }
  }
  return {
    schema: 'presscheck.elements/1',
    side: 'build',
    frame: { width, height },
    tokens: capture.tokens || {},
    elements,
  };
}

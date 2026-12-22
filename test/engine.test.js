import { test } from 'node:test';
import assert from 'node:assert/strict';
import { check, normalizeFigma, normalizeCapture, compare, dice } from '../src/core/index.js';
import { readJson, rng } from './helpers.js';

const SCREENS = ['sign-in', 'pricing', 'settings'];
const fx = (s) => ({ figma: readJson(`test/fixtures/${s}.figma.json`), capture: readJson(`test/fixtures/${s}.capture.json`) });
const clone = (o) => JSON.parse(JSON.stringify(o));

test('Figma normaliser: elements, text styles and the layout tree', () => {
  const d = normalizeFigma(fx('sign-in').figma);
  assert.equal(d.frame.width, 960);
  const title = d.elements.find((e) => e.text === 'Sign in to Atlas');
  assert.equal(title.kind, 'text');
  assert.deepEqual([title.font.family, title.font.size, title.font.weight, title.font.lineHeight], ['Inter', 24, 600, 32]);
  assert.equal(title.lines, 1);
  const card = d.elements.find((e) => e.name === 'Card');
  assert.equal(card.kind, 'box');
  assert.deepEqual(card.radius, [12, 12, 12, 12]);
  assert.equal(card.stroke.width, 1);
  assert.equal(d.tree[d.rootId].layout, 'NONE');
  const header = Object.values(d.tree).find((t) => t.name === 'Header');
  assert.equal(header.layout, 'V');
  assert.equal(header.elementId, null, 'unpainted frame is a group, not an element');
});

test('Figma normaliser: invisible nodes, opacity, text case, vector-only frames, dividers and images', () => {
  const node = {
    id: '1:1', type: 'FRAME', name: 'Root', absoluteBoundingBox: { x: 100, y: 100, width: 200, height: 200 }, fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 } }], children: [
      { id: '1:2', type: 'TEXT', name: 'Hidden', visible: false, absoluteBoundingBox: { x: 100, y: 100, width: 10, height: 10 }, characters: 'x', style: {}, fills: [] },
      { id: '1:3', type: 'TEXT', name: 'Caps', absoluteBoundingBox: { x: 110, y: 110, width: 50, height: 20 }, characters: 'hello', style: { fontFamily: 'Inter', fontSize: 14, fontWeight: 400, lineHeightPx: 20, textCase: 'UPPER' }, fills: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 0.5 }] },
      { id: '1:4', type: 'FRAME', name: 'Icon', absoluteBoundingBox: { x: 120, y: 140, width: 16, height: 16 }, fills: [], children: [{ id: '1:5', type: 'VECTOR', name: 'path', absoluteBoundingBox: { x: 121, y: 141, width: 14, height: 14 } }] },
      { id: '1:6', type: 'LINE', name: 'Rule', absoluteBoundingBox: { x: 100, y: 180, width: 200, height: 0 }, strokes: [{ type: 'SOLID', color: { r: 0.8, g: 0.8, b: 0.8, a: 1 } }], strokeWeight: 1 },
      { id: '1:7', type: 'RECTANGLE', name: 'Photo', absoluteBoundingBox: { x: 200, y: 110, width: 40, height: 40 }, fills: [{ type: 'IMAGE', imageRef: 'abc' }] },
      { id: '1:8', type: 'FRAME', name: 'Faded', opacity: 0, absoluteBoundingBox: { x: 0, y: 0, width: 5, height: 5 }, fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 } }] },
    ],
  };
  const d = normalizeFigma(node);
  const kinds = Object.fromEntries(d.elements.map((e) => [e.name, e.kind]));
  assert.equal(kinds.Hidden, undefined);
  assert.equal(kinds.Faded, undefined);
  assert.equal(kinds.Icon, 'graphic');
  assert.equal(kinds.path, undefined, 'vector children folded into the icon');
  assert.equal(kinds.Photo, 'graphic');
  const caps = d.elements.find((e) => e.name === 'Caps');
  assert.equal(caps.text, 'HELLO');
  assert.equal(caps.color.a, 0.5);
  assert.deepEqual(caps.box, { x: 10, y: 10, w: 50, h: 20 });
  const rule = d.elements.find((e) => e.name === 'Rule');
  assert.equal(rule.divider, true);
  assert.equal(rule.box.h, 1);
});

test('capture normaliser: root page box, font family, colours, tokens', () => {
  const b = normalizeCapture(fx('sign-in').capture, { frameWidth: 960 });
  assert.equal(b.elements[0].root, true);
  const title = b.elements.find((e) => e.text === 'Sign in to Atlas');
  assert.equal(title.font.family, 'Inter');
  assert.deepEqual(title.color, { r: 23, g: 43, b: 77, a: 1 });
  assert.equal(b.tokens['--ds-space-200'], '16px');
  assert.throws(() => normalizeCapture({ schema: 'nope' }), /schema/);
});

for (const s of SCREENS) {
  test(`clean sample "${s}": every element matched, no findings`, () => {
    const { figma, capture } = fx(s);
    const r = check(figma, capture);
    assert.equal(r.deviations.length, 0, r.deviations.map((d) => d.message).join('\n'));
    assert.equal(r.fidelity, 100);
    assert.equal(r.stats.matched, r.stats.designElements);
  });
}

test('the design compared with itself has no findings (design JSON rendered as a "capture")', () => {
  for (const s of SCREENS) {
    const d = normalizeFigma(fx(s).figma);
    // Build doc from the design's own elements: text treated as glyph boxes like a capture.
    const build = { elements: clone(d.elements).map((e) => ({ ...e, id: e.id.replace('d:', 'b:'), hug: true })), tokens: {} };
    const r = compare(d, build);
    const bad = r.deviations.filter((x) => x.kind !== 'spacing' || !/align|pos-x|gap-h|inset-right/.test(x.property));
    assert.equal(bad.length, 0, `${s}: ${bad.map((x) => x.message).join('; ')}`);
  }
});

test('property: shifting all content (not the page) only moves top-level offsets', () => {
  const r0 = rng(99);
  for (let t = 0; t < 20; t++) {
    const { figma, capture } = fx(SCREENS[t % 3]);
    const cap = clone(capture);
    const dx = Math.round((r0() * 40 - 20) * 2) / 2;
    const dy = Math.round((r0() * 40 - 20) * 2) / 2;
    for (const e of cap.elements) {
      e.box.x += dx;
      e.box.y += dy;
      if (e.glyph) e.glyph.x += dx;
    }
    const r = check(figma, cap);
    assert.ok(Math.abs(r.alignment.dx - dx) < 0.01 && Math.abs(r.alignment.dy - dy) < 0.01, 'alignment recovers the shift');
    for (const d of r.deviations) {
      assert.ok(['inset-top', 'pos-x', 'gap-v'].includes(d.property) && /in (Sign in|Pricing|Settings)$/.test(d.message.split(':')[0]) || d.consequenceOf, `unexpected: ${d.message}`);
    }
    assert.equal(r.stats.matched, r.stats.designElements);
  }
});

test('single-property mutations are reported once, on the right element', () => {
  const { figma, capture } = fx('pricing');
  const cases = [
    { mutate: (c) => (c.elements.find((e) => e.text === 'Most popular').font.size = 13), prop: 'font-size', on: 'Most popular' },
    { mutate: (c) => (c.elements.find((e) => e.text === 'Most popular').font.weight = 700), prop: 'font-weight', on: 'Most popular' },
    { mutate: (c) => (c.elements.find((e) => e.text === 'Choose your plan').color = { r: 60, g: 60, b: 60, a: 1 }), prop: 'color', on: 'Choose your plan' },
    { mutate: (c) => (c.elements.find((e) => e.text === 'Start free trial').text = 'Start trial'), prop: 'text', on: 'Start free trial' },
    { mutate: (c) => (c.elements.find((e) => e.text === 'Choose your plan').font.italic = true), prop: 'font-style', on: 'Choose your plan' },
  ];
  for (const { mutate, prop, on } of cases) {
    const cap = clone(capture);
    mutate(cap);
    const r = check(figma, cap);
    const main = r.deviations.filter((d) => !d.consequenceOf);
    assert.equal(main.length, 1, `${prop}: ${main.map((d) => d.message).join('; ')}`);
    assert.equal(main[0].property, prop);
    assert.ok(main[0].message.includes(on.slice(0, 10)));
  }
});

test('a removed element is "missing"; an added one is "extra"', () => {
  const { figma, capture } = fx('sign-in');
  const cap = clone(capture);
  const idx = cap.elements.findIndex((e) => e.text === 'Keep me signed in');
  cap.elements.splice(idx, 1);
  cap.elements.push({ id: 'b:new', kind: 'box', tag: 'div', selector: 'div.promo', box: { x: 20, y: 650, w: 200, h: 40 }, fill: { r: 255, g: 0, b: 0, a: 1 }, radius: [0, 0, 0, 0] });
  const r = check(figma, cap);
  assert.ok(r.deviations.some((d) => d.kind === 'missing' && d.message.includes('Keep me signed in')));
  assert.ok(r.deviations.some((d) => d.kind === 'extra' && d.selector === 'div.promo'));
});

test('suggested fixes use the build\'s design tokens from the right family', () => {
  const { figma, capture } = fx('sign-in');
  const cap = clone(capture);
  cap.elements.find((e) => e.text === 'Sign in to Atlas').color = { r: 0, g: 0, b: 0, a: 1 };
  cap.elements.find((e) => e.text === 'Sign in to Atlas').font.size = 22;
  const r = check(figma, cap);
  assert.equal(r.deviations.find((d) => d.property === 'color').fix, 'color: var(--ds-text)');
  // 24px is a spacing token, not a font token, so no token is suggested for font-size.
  assert.equal(r.deviations.find((d) => d.property === 'font-size').fix, 'font-size: 24px');
});

test('signatures are stable across runs (used by the accept ledger)', () => {
  const { figma, capture } = fx('settings');
  const cap = clone(capture);
  cap.elements.find((e) => e.text === 'Mentions').font.weight = 700;
  const a = check(figma, cap).deviations.map((d) => d.signature);
  const b = check(figma, clone(cap)).deviations.map((d) => d.signature);
  assert.deepEqual(a, b);
  assert.ok(a[0].startsWith('font-weight|'));
});

test('dice similarity', () => {
  assert.equal(dice('Continue', 'continue'), 1);
  assert.ok(dice('Sign in', 'Log in') > 0.3 && dice('Sign in', 'Log in') < 0.8);
  assert.equal(dice('a', 'b'), 0);
});

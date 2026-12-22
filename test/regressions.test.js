// Regression tests for the problems an independent bug hunt reproduced on 22 Dec 2026 (engine v4.2,
// docs/CHANGE-v4.2.md). The browser cases render a benchmark screen in real Chromium with a planted change,
// capture it the way the CLI does and check it against the screen's design.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, normalizeFigma } from '../src/core/index.js';
import { buildDiff } from '../src/forge/builddiff.js';
import { actionIssueKey } from '../src/forge/service.js';
import { readJson } from './helpers.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let browser;
let srv;
let capturePage;
let skip = null;
before(async () => {
  try {
    const { launch } = await import('../bench/browser.mjs');
    const { serve } = await import('../bench/serve.mjs');
    ({ capturePage } = await import('../cli/capture.mjs'));
    browser = await launch();
    srv = await serve(path.join(ROOT, 'bench'));
  } catch (e) {
    skip = `no browser: ${String(e.message).split('\n')[0]}`;
  }
});
after(async () => {
  await browser?.close();
  await srv?.close();
});

const design = (name, patch) => {
  const figma = readJson(`bench/designs/${name}.figma.json`);
  if (patch) patch(Object.values(figma.nodes)[0].document);
  return figma;
};
async function capture(name, { css = '', html } = {}) {
  const page = await browser.newPage({ viewport: { width: 960, height: 720 }, deviceScaleFactor: 1 });
  try {
    await page.goto(`${srv.origin}/screens/${name}.html`, { waitUntil: 'networkidle' });
    if (html) await page.evaluate(html);
    return (await capturePage(page, { width: 960, height: 720, css, screenshot: false })).capture;
  } finally {
    await page.close();
  }
}
const run = async (name, opts = {}) => check(design(name, opts.patch), await capture(name, opts));
const roots = (r) => r.deviations.filter((d) => !d.consequenceOf);
const walk = (n, f) => {
  f(n);
  for (const c of n.children || []) walk(c, f);
};
const gradientFill = { type: 'GRADIENT_LINEAR', blendMode: 'NORMAL', gradientHandlePositions: [{ x: 0, y: 0.5 }, { x: 1, y: 0.5 }, { x: 0, y: 1 }], gradientStops: [{ position: 0, color: { r: 0.047, g: 0.4, b: 0.894, a: 1 } }, { position: 1, color: { r: 0, g: 0.333, b: 0.8, a: 1 } }] };
const toGradient = (doc) => walk(doc, (n) => { if (n.name === 'Continue button') n.fills = [gradientFill]; });
const GRADIENT_CSS = '.primary{background:linear-gradient(90deg,#0c66e4,#0055cc) !important}';

test('a small size change does not explain a much bigger spacing change on the same element', async (t) => {
  if (skip) return t.skip(skip);
  // 30px more bottom padding on the card, plus a 2px taller last line: the padding used to be filed as a
  // side effect of the line height, which left only a "noticeable" finding.
  const r = await run('sign-in', { css: '.card{padding-bottom:61px !important}.footer{line-height:22px !important}' });
  const pad = roots(r).find((d) => d.property === 'inset-bottom');
  assert.ok(pad, 'the padding change is its own finding');
  assert.deepEqual([pad.expected, pad.actual, pad.severity], [32, 62, 'blocking']);
  assert.ok(roots(r).some((d) => d.property === 'line-height'));
});

test('a gap change explains spacing only on its own axis', async (t) => {
  if (skip) return t.skip(skip);
  // 30px more space above the tab row, plus 2px between the tabs (horizontal).
  const r = await run('inbox', { css: '.tabs{margin-top:50px !important;column-gap:26px !important}' });
  const above = roots(r).find((d) => d.property === 'gap-v');
  assert.ok(above, 'the vertical space above the tabs is its own finding');
  assert.deepEqual([above.expected, above.actual, above.severity], [20, 50, 'blocking']);
});

test('a field\'s own height change is not filed under the gap above the field', async (t) => {
  if (skip) return t.skip(skip);
  // The tamper lab's only miss (sign-in, round 15): the gap above the email field spans the field's label,
  // input and placeholder, and the input's height change was filed as a side effect of that gap.
  const r = await run('sign-in', { css: '.field:nth-of-type(1){margin-top:32px !important}#email{height:46px !important}' });
  const h = roots(r).find((d) => d.property === 'height' && d.expected === 40);
  assert.ok(h, 'the input height is its own finding');
  assert.equal(h.actual, 46);
  assert.ok(roots(r).some((d) => d.property === 'gap-v' && d.expected === 24 && d.actual === 32));
  const card = r.deviations.find((d) => d.property === 'height' && d.expected === 485);
  assert.ok(card?.consequenceOf, 'the card growing is still a side effect');
});

test('the page background is compared', async (t) => {
  if (skip) return t.skip(skip);
  const r = await run('sign-in', { css: 'body,.page{background:#ffebe6 !important}' });
  const bg = r.deviations.find((d) => d.property === 'page-background');
  assert.ok(bg, 'page background finding');
  assert.deepEqual([bg.expected, bg.actual, bg.severity], ['#f7f8fa', '#ffebe6', 'blocking']);
});

test('corner radii are compared as rendered: 9999px and 50% on a pill render as the design', async (t) => {
  if (skip) return t.skip(skip);
  for (const css of ['.chip{border-radius:9999px !important}', '.chip{border-radius:50% !important}']) {
    const r = await run('profile', { css });
    assert.equal(r.deviations.length, 0, `${css}: ${r.deviations.map((d) => d.message).join('; ')}`);
  }
});

test('which sides carry a border is compared', async (t) => {
  if (skip) return t.skip(skip);
  const r = await run('sign-in', { css: '#email{border-width:0 0 1px 0 !important}' });
  const sides = r.deviations.find((d) => d.property === 'border-sides');
  assert.ok(sides, 'border sides finding');
  assert.deepEqual([sides.expected, sides.actual], ['all sides', 'bottom']);
});

test('text-transform applies to input placeholders', async (t) => {
  if (skip) return t.skip(skip);
  const r = await run('sign-in', { css: '#email{text-transform:uppercase !important}' });
  const txt = r.deviations.find((d) => d.property === 'text');
  assert.ok(txt, 'text finding');
  assert.deepEqual([txt.expected, txt.actual], ['name@company.com', 'NAME@COMPANY.COM']);
});

test('gradient fills: matched as boxes, reported when only one side has one', async (t) => {
  if (skip) return t.skip(skip);
  const oneSide = await run('sign-in', { css: GRADIENT_CSS });
  assert.deepEqual(oneSide.deviations.map((d) => [d.property, d.expected, d.actual]), [['background', '#0c66e4', 'gradient']], 'reported as a background change, not a missing button');
  const both = await run('sign-in', { css: GRADIENT_CSS, patch: toGradient });
  assert.equal(both.deviations.length, 0, both.deviations.map((d) => d.message).join('; '));
  const narrower = await run('sign-in', { css: `${GRADIENT_CSS}.primary{width:300px !important}`, patch: toGradient });
  assert.deepEqual(roots(narrower).map((d) => [d.property, d.expected, d.actual]), [['width', 336, 300]], 'the gradient box is still measured');
  const designOnly = await run('sign-in', { patch: toGradient });
  assert.deepEqual(designOnly.deviations.map((d) => [d.property, d.expected, d.actual]), [['background', 'gradient', '#0c66e4']]);
});

test('screen-reader-only and off-page text is skipped; a visible child of a hidden parent is not', async (t) => {
  if (skip) return t.skip(skip);
  const c = await capture('sign-in', {
    html: () => {
      document.querySelector('.card').insertAdjacentHTML('afterbegin', '<span style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border-width:0">Sign in form</span>');
      document.body.insertAdjacentHTML('afterbegin', '<a href="#main" style="position:absolute;left:-9999px;top:0">Skip to content</a>');
      document.querySelector('.card').insertAdjacentHTML('beforeend', '<div style="visibility:hidden"><p style="visibility:visible;font-size:14px">Visible child</p></div>');
    },
  });
  const texts = c.elements.filter((e) => e.kind === 'text').map((e) => e.text);
  assert.ok(!texts.includes('Sign in form'));
  assert.ok(!texts.includes('Skip to content'));
  assert.ok(texts.includes('Visible child'));
});

test('a fix never suggests negative padding', async (t) => {
  if (skip) return t.skip(skip);
  // 40px of extra space above the title comes from its margin; the card's padding is only 31px.
  const r = await run('sign-in', { css: '.title{margin-top:40px}' });
  const pad = roots(r).find((d) => d.property === 'inset-top');
  assert.ok(pad);
  assert.doesNotMatch(pad.fix, /padding-top:\s*-/);
  assert.match(pad.fix, /^Remove 40px of space at this edge\. It isn't in the container's padding \(31px\)/);
});

test('an extra element keeps its approval signature when an unrelated element is inserted earlier', async (t) => {
  if (skip) return t.skip(skip);
  const badge = '<p style="margin-top:8px;font-size:12px;line-height:16px;color:#5e4db2">Beta</p>';
  const one = await run('sign-in', { html: new Function(`document.querySelector('.footer').insertAdjacentHTML('afterend', ${JSON.stringify(badge)})`) });
  const two = await run('sign-in', { html: new Function(`document.querySelector('.footer').insertAdjacentHTML('afterend', ${JSON.stringify(badge)}); document.querySelector('.card').insertAdjacentHTML('afterbegin', '<div></div>')`) });
  const sig = (r) => r.deviations.find((d) => d.property === 'presence' && d.kind === 'extra')?.signature;
  assert.ok(sig(one));
  assert.equal(sig(two), sig(one));
});

test('build diff: inserting a field reports the field, not every element after it', async (t) => {
  if (skip) return t.skip(skip);
  const a = await capture('sign-in');
  const b = await capture('sign-in', { html: () => document.querySelector('.field').insertAdjacentHTML('beforebegin', '<div class="field"><label for="name">Full name</label><input id="name" placeholder="Ada Lovelace"></div>') });
  const d = buildDiff(a, b);
  assert.deepEqual(d.changes.map((c) => [c.status, c.label]), [['changed', 'main.page > form.card'], ['added', '“Full name”'], ['added', '#name'], ['added', '“Ada Lovelace”']]);
  assert.deepEqual(d.changes[0].props.map((p) => p.name), ['height']);
});

test('Title Case capitalises after whitespace only, like CSS capitalize', () => {
  const mk = (chars) => ({ id: '1:1', type: 'FRAME', name: 'R', absoluteBoundingBox: { x: 0, y: 0, width: 300, height: 100 }, fills: [], children: [{ id: '1:2', type: 'TEXT', name: 't', absoluteBoundingBox: { x: 0, y: 0, width: 200, height: 20 }, characters: chars, style: { fontFamily: 'Inter', fontSize: 14, lineHeightPx: 20, textCase: 'TITLE' }, fills: [] }] });
  const out = (s) => normalizeFigma(mk(s)).elements.find((e) => e.kind === 'text').text;
  // The expected strings are what Chromium's innerText returns for text-transform: capitalize.
  assert.equal(out("don't stop"), "Don't Stop");
  assert.equal(out('über uns'), 'Über Uns');
  assert.equal(out("o'neil's café"), "O'neil's Café");
});

test('an empty design scores 0% against a build with content, 100% against an empty build', () => {
  const empty = { nodes: { '1:1': { document: { id: '1:1', type: 'FRAME', name: 'Empty', absoluteBoundingBox: { x: 0, y: 0, width: 960, height: 720 }, fills: [{ type: 'SOLID', color: { r: 0.9686, g: 0.9725, b: 0.9804, a: 1 } }], layoutMode: 'NONE', children: [] } } } };
  const cap = readJson('test/fixtures/sign-in.capture.json');
  const full = check(empty, cap);
  assert.equal(full.fidelity, 0);
  assert.ok(full.deviations.length > 0 && full.deviations.every((d) => d.kind === 'extra'));
  const none = check(empty, { ...cap, elements: [] });
  assert.equal(none.fidelity, 100);
});

test('Rovo actions act on the work item named in the request, else the one the chat is open on', () => {
  const ctx = { jira: { issueKey: 'PC-1' } };
  assert.equal(actionIssueKey({ issueKey: 'PC-2', context: ctx }), 'PC-2');
  assert.equal(actionIssueKey({ issueKey: ' pc-7 ', context: ctx }), 'PC-7');
  assert.equal(actionIssueKey({ issueKey: 'not a key', context: ctx }), 'PC-1');
  assert.equal(actionIssueKey({ context: ctx }), 'PC-1');
  assert.equal(actionIssueKey({ issueKey: 'PC-0', context: ctx }), 'PC-1');
});

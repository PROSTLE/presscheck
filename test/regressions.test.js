// Regression tests for the problems an independent bug hunt reproduced on 22 Dec 2026 (engine v4.2,
// docs/CHANGE-v4.2.md). The browser cases render a benchmark screen in real Chromium with a planted change,
// capture it the way the CLI does and check it against the screen's design.
import { judgeAll } from '../ui/shared/sabotage.js';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, normalizeFigma } from '../src/core/index.js';
import { capitalizeLikeCss } from '../src/core/normalize-figma.js';
import { buildDiff } from '../src/forge/builddiff.js';
import { actionIssueKey } from '../src/forge/service.js';
import { readJson } from './helpers.js';
import { isColour } from '../ui/shared/format.js';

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

test('in a flow layout, a gap inside a group does not explain the gap after the group', async (t) => {
  if (skip) return t.skip(skip);
  // +10 inside the Digest field, -10 above the Actions row: two separate mistakes, both reported.
  const r = await run('settings', { css: '.help{margin-top:18px !important}.actions{margin-top:46px !important}' });
  const gaps = roots(r).filter((d) => d.property === 'gap-v').map((d) => [d.expected, d.actual]);
  assert.deepEqual(gaps.sort(), [[56, 46], [8, 18]].sort());
});

test('a box\'s own size mistake is not hidden behind a small change inside it', async (t) => {
  if (skip) return t.skip(skip);
  // The label is centred in the button, so its insets follow the button's height; the 2px line height can't
  // explain 20px more button.
  const r = await run('sign-in', { css: '.primary{height:60px !important;line-height:22px !important}' });
  const h = roots(r).find((d) => d.property === 'height' && d.expected === 40);
  assert.ok(h, 'the button height is its own finding');
  assert.equal(h.actual, 60);
});

test('the page background is compared', async (t) => {
  if (skip) return t.skip(skip);
  const r = await run('sign-in', { css: 'body,.page{background:#ffebe6 !important}' });
  const bg = r.deviations.find((d) => d.property === 'page-background');
  assert.ok(bg, 'page background finding');
  assert.deepEqual([bg.expected, bg.actual, bg.severity], ['#f7f8fa', '#ffebe6', 'blocking']);
});

test('corner radii are compared as rendered: 9999px on a pill matches; 50% on a wide chip is an oval and is reported', async (t) => {
  if (skip) return t.skip(skip);
  const pill = await run('profile', { css: '.chip{border-radius:9999px !important}' });
  assert.equal(pill.deviations.length, 0, pill.deviations.map((d) => d.message).join('; '));
  // CSS resolves 50% against the width for the horizontal radius and the height for the vertical one.
  const oval = await run('profile', { css: '.chip{border-radius:50% !important}' });
  const radius = oval.deviations.filter((d) => d.property === 'radius');
  assert.equal(radius.length, 3, 'one per chip');
  assert.ok(radius.every((d) => d.expected === 12 && /× 12$/.test(d.actual) && /elliptical/.test(d.message)));
});

test('a pill that gets taller is still a pill: the height is reported, not the radius', async (t) => {
  if (skip) return t.skip(skip);
  const r = await run('profile', { css: '.chip{border-radius:9999px !important;height:32px !important;box-sizing:border-box}' });
  assert.ok(r.deviations.some((d) => d.property === 'height' && d.expected === 24 && d.actual === 32));
  assert.equal(r.deviations.filter((d) => d.property === 'radius').length, 0);
});

test('a display:contents wrapper changes nothing', async (t) => {
  if (skip) return t.skip(skip);
  const r = await run('sign-in', {
    html: () => {
      const card = document.querySelector('.card');
      const w = document.createElement('div');
      w.style.display = 'contents';
      for (const n of [...card.childNodes].slice(1)) if (!(n.nodeType === 1 && n.tagName === 'H1')) w.appendChild(n);
      card.appendChild(w);
    },
  });
  assert.equal(r.deviations.length, 0, r.deviations.map((d) => d.message).join('; '));
});

test('a taller line does not explain more padding below it (direction matters)', async (t) => {
  if (skip) return t.skip(skip);
  // The card hugs its content: a 30px taller last line makes the card taller, not its bottom padding bigger.
  const r = await run('sign-in', { css: '.card{padding-bottom:61px !important}.footer{line-height:50px !important}' });
  const pad = roots(r).find((d) => d.property === 'inset-bottom');
  assert.ok(pad, 'the padding change is its own finding');
  assert.deepEqual([pad.expected, pad.actual, pad.severity], [32, 62, 'blocking']);
});

test('a full-page wrapper painted with the page colour is the page background, not an extra element', async (t) => {
  if (skip) return t.skip(skip);
  const dark = (doc) => { doc.fills = [{ type: 'SOLID', color: { r: 0x1d / 255, g: 0x21 / 255, b: 0x25 / 255, a: 1 } }]; };
  const onBody = await run('sign-in', { css: 'body{background:#1d2125 !important}', patch: dark });
  const onWrapper = await run('sign-in', { css: 'body{background:transparent !important}.page{background:#1d2125}', patch: dark });
  assert.equal(onBody.deviations.length, 0);
  assert.equal(onWrapper.deviations.length, 0, onWrapper.deviations.map((d) => d.message).join('; '));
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

test('a gradient box with one border side is a box on both sides, not a divider', async (t) => {
  if (skip) return t.skip(skip);
  const patch = (doc) => walk(doc, (n) => { if (n.name === 'Continue button') { n.fills = [gradientFill]; n.strokes = [{ type: 'SOLID', color: { r: 0, g: 0.2, b: 0.5, a: 1 } }]; n.strokeWeight = 2; n.individualStrokeWeights = { top: 0, right: 0, bottom: 2, left: 0 }; } });
  const r = await run('sign-in', { css: `${GRADIENT_CSS}.primary{border:0 !important;border-bottom:2px solid #003380 !important}`, patch });
  assert.equal(r.deviations.filter((d) => d.kind === 'missing' || d.kind === 'extra').length, 0, r.deviations.map((d) => d.message).join('; '));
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

test('an extra box keeps its approval when something is inserted earlier; identical extras are told apart', async (t) => {
  if (skip) return t.skip(skip);
  const { createService } = await import('../src/forge/service.js');
  const { memoryKv } = await import('../src/forge/store.js');
  const svc = createService({ kv: memoryKv(), jira: async () => ({ status: 200, json: {} }), now: () => 1_800_000_000_000 });
  const extraBox = "document.querySelector('.footer').insertAdjacentHTML('afterend', '<div style=\\'height:8px;margin-top:8px;background:#5e4db2\\'></div>')";
  const design1 = design('sign-in');
  const c1 = await capture('sign-in', { html: new Function(extraBox) });
  const c2 = await capture('sign-in', { html: new Function(`${extraBox}; document.querySelector('.card').insertAdjacentHTML('afterbegin', '<span></span>')`) });
  const r1 = await svc.runCheck('PC-1', { design: design1, capture: c1, source: 'cli' });
  const extra = r1.result.deviations.find((d) => d.kind === 'extra');
  assert.ok(extra, 'the extra box is reported');
  await svc.accept({ issueKey: 'PC-1', signature: extra.signature, reason: 'intended accent bar', scope: 'issue', accountId: 'u1' });
  const r2 = await svc.runCheck('PC-1', { design: design1, capture: c2, source: 'cli' });
  assert.equal(r2.result.deviations.find((d) => d.kind === 'extra')?.status, 'accepted');
  // Two identical badges: accepting the first doesn't accept the second.
  const two = await run('sign-in', { html: () => document.querySelector('.footer').insertAdjacentHTML('afterend', '<p style="font-size:12px;line-height:16px">Beta</p><p style="font-size:12px;line-height:16px">Beta</p>') });
  const sigs = two.deviations.filter((d) => d.kind === 'extra').map((d) => d.signature);
  assert.equal(new Set(sigs).size, 2, sigs.join(' / '));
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
  // Border sides and gradients are measured changes too.
  const underline = buildDiff(a, await capture('sign-in', { css: '#email{border-width:0 0 1px 0 !important}' }));
  assert.deepEqual(underline.changes.map((c) => [c.label, c.props.map((p) => `${p.name}: ${p.before} -> ${p.after}`)]), [['#email', ['border-sides: all -> bottom']]]);
  const grad = buildDiff(a, await capture('sign-in', { css: GRADIENT_CSS }));
  assert.deepEqual(grad.changes.map((c) => c.props.map((p) => `${p.name}: ${p.before} -> ${p.after}`)), [['background: #0c66e4 -> gradient']]);
});

test('capitalize: the engine and the capture script both match what Chromium renders', async (t) => {
  if (skip) return t.skip(skip);
  const words = ['sign-in form', 'e-mail me', '(beta) feature', 'and/or this', '3rd place', 'hello_world x', 'über-cool', "o'neil's", 'don’t stop', '«quoted» word', 'a.b c', 'x—y z', "'abc", '_abc', 'team’s progress', 'a:b ßtraße ﬁle', 'ǆungla ǉubav', '¿qué tal?', '“quoted” words'];
  const page = await browser.newPage({ viewport: { width: 960, height: 720 }, deviceScaleFactor: 1 });
  try {
    const esc = (w) => w.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
    await page.setContent(`<body style="margin:0">${words.map((w) => `<div style="text-transform:capitalize">${esc(w)}</div><input style="text-transform:capitalize;width:300px" placeholder="${esc(w)}">`).join('')}</body>`);
    const chrome = await page.evaluate(() => [...document.querySelectorAll('div')].map((d) => d.innerText));
    words.forEach((w, i) => assert.equal(capitalizeLikeCss(w), chrome[i], `engine: ${w}`));
    const { capture: c } = await capturePage(page, { width: 960, height: 720, css: '', screenshot: false });
    const placeholders = c.elements.filter((e) => e.kind === 'text' && e.placeholder).map((e) => e.text);
    assert.deepEqual(placeholders, chrome, 'capture script, input placeholders');
  } finally {
    await page.close();
  }
});

test('colour findings keep their swatches when one side is a gradient or has no paint', () => {
  assert.equal(isColour({ expected: '#ffffff', actual: 'transparent' }), true);
  assert.equal(isColour({ expected: '#0c66e4', actual: 'gradient' }), true);
  assert.equal(isColour({ expected: 'gradient', actual: '#0c66e4' }), true);
  assert.equal(isColour({ expected: 'all sides', actual: 'bottom' }), false);
  assert.equal(isColour({ expected: 12, actual: 16 }), false);
});

test('Title Case: no capital after an apostrophe, and non-ASCII letters handled', () => {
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

// ---- Layouts measured by Figma itself (bench/figma-real, 22 Dec): six samples and one screen with a component
// instance, a group, a one-sided border, a gradient, opacity, Title Case and percentage letter spacing. ----
const REAL = ['sign-in', 'pricing', 'settings', 'checkout', 'inbox', 'profile', 'overview'];
const real = (name) => readJson(`bench/figma-real/${name}.figma.json`);
async function runReal(name, css = '') {
  const figma = real(name);
  const { width, height } = Object.values(figma.nodes)[0].document.absoluteBoundingBox;
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  try {
    await page.goto(`${srv.origin}/screens/${name}.html`, { waitUntil: 'networkidle' });
    return check(figma, (await capturePage(page, { width, height, css, screenshot: false })).capture);
  } finally {
    await page.close();
  }
}

test('real Figma layouts: matching builds have no findings, although Figma draws text at other widths', async (t) => {
  if (skip) return t.skip(skip);
  for (const name of REAL) {
    const r = await runReal(name);
    assert.deepEqual(r.deviations.map((d) => d.message), [], name);
    assert.equal(r.fidelity, 100, name);
  }
});

test('real Figma layouts: a real spacing mistake in the same rows is still reported', async (t) => {
  if (skip) return t.skip(skip);
  // Each row shares out leftover space, so each is a place where text rendering is allowed for.
  const cases = [
    ['settings', '.actions{padding-right:4px !important}', 'pos-x'],
    ['profile', '.stats{padding-left:32px !important}', 'gap-h'],
    ['overview', '.head span:first-child{margin-left:4px}', 'gap-h'],
  ];
  for (const [name, css, property] of cases) {
    const r = await runReal(name, css);
    assert.ok(r.deviations.some((d) => d.property === property), `${name}: ${r.deviations.map((d) => d.message).join('; ') || 'nothing reported'}`);
  }
});

test('text rendering is not an excuse when the words or the font differ', async (t) => {
  if (skip) return t.skip(skip);
  const r = await runReal('checkout', '.row span:last-child, .line span:last-child{font-weight:700 !important}');
  assert.ok(roots(r).some((d) => d.property === 'font-weight'), 'the weight is the finding');
});

test('a stroke with no strokeWeight uses the REST default of 1', () => {
  const doc = (extra) => ({ id: '1:1', type: 'FRAME', name: 'R', absoluteBoundingBox: { x: 0, y: 0, width: 300, height: 200 }, fills: [], children: [{ id: '1:2', type: 'FRAME', name: 'Box', absoluteBoundingBox: { x: 10, y: 10, width: 100, height: 40 }, fills: [], strokes: [{ type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 } }], children: [], ...extra }] });
  const box = (extra) => normalizeFigma(doc(extra)).elements.find((e) => e.id === 'd:1:2');
  assert.equal(box({}).stroke.width, 1);
  assert.equal(box({ strokeWeight: 0 })?.stroke ?? null, null);
  const line = normalizeFigma(doc({ individualStrokeWeights: { top: 0, right: 0, bottom: 2, left: 0 } })).elements.find((e) => e.divider);
  assert.equal(line.box.h, 2);
});

test('an app shell whose body is 0px high is captured in full', async (t) => {
  if (skip) return t.skip(skip);
  const r = await run('sign-in', { css: 'body{margin:0}.page{position:fixed;inset:0;overflow:auto}' });
  assert.deepEqual(r.deviations.map((d) => d.message), []);
  // Children of an off-page parent can still be on the page.
  const c = await capture('sign-in', { html: () => document.body.insertAdjacentHTML('beforeend', '<div style="position:absolute;left:-500px;top:0;width:100px;height:20px"><p style="position:fixed;left:20px;top:20px">On the page</p></div>') });
  assert.ok(c.elements.some((e) => e.text === 'On the page'));
});

test('text rendering never excuses a box, a font or word spacing that is really different', async (t) => {
  if (skip) return t.skip(skip);
  // Two hugging buttons each built 2px too wide: not text.
  const wide = await runReal('settings', '.actions button{padding-left:18px !important;padding-right:18px !important}');
  assert.ok(roots(wide).length > 0, 'wider buttons are reported');
  // Word spacing makes the same words 9px wider.
  const spaced = await runReal('settings', '.row-desc{word-spacing:1.5px}');
  assert.ok(spaced.deviations.some((d) => d.property === 'gap-h'), 'the gap it eats is reported');
});

test('rounding dust is not text rendering: a gap just over the tolerance is still reported', async (t) => {
  if (skip) return t.skip(skip);
  // The text widths agree to 0.02px here; the two gaps really shrink by 1.009px each.
  const r = await run('profile', { css: '.stats{padding-left:26px !important}' });
  assert.ok(r.deviations.some((d) => d.property === 'gap-h' && d.actual === 72 && d.expected === 73));
});

test('borders with four unequal sides are compared by their widest side on both sides', async (t) => {
  if (skip) return t.skip(skip);
  const css = '.card{border-bottom-width:3px !important;padding-bottom:29px !important}';
  const patch = (doc) => walk(doc, (n) => { if (n.name === 'Card') n.individualStrokeWeights = { top: 1, right: 1, bottom: 3, left: 1 }; });
  assert.equal((await run('sign-in', { css, patch })).deviations.length, 0);
  assert.ok((await run('sign-in', { patch })).deviations.some((d) => /border/i.test(d.message)), 'a missing thick side is reported');
});

test('tamper lab: one finding is counted for one planted mistake only, and for the mistake it is about', () => {
  const dev = (id, kind, property, ids) => ({ id, kind, property, signature: id, designId: ids[0], relation: { involved: ids } });
  const gapV = { id: 'g', family: 'spacing', prop: 'column-gap' };
  const heightV = { id: 'h', family: 'height', prop: 'height' };
  const sets = { g: new Set(['plans', 'button']), h: new Set(['button']) };
  const height = dev('height', 'size', 'height', ['button']);
  const gap = dev('gap', 'spacing', 'gap-h', ['plans']);
  // The button's height finding comes first and is also "of the right kind" for the gap; the gap finding is the right one.
  const both = judgeAll([gapV, heightV], { baselineSigs: new Set(), result: { deviations: [height, gap] }, sets });
  assert.deepEqual(both.map((v) => v.by?.id), ['gap', 'height']);
  // With only the height finding, one mistake was missed. It used to be counted for both.
  const one = judgeAll([gapV, heightV], { baselineSigs: new Set(), result: { deviations: [height] }, sets });
  assert.equal(one.filter((v) => v.caught).length, 1);
});

// Applies every suggested spacing fix to the real sample page in Chromium and re-measures.
// "oldRule" = the CSS the review used to copy (the value on the first child of the second item).
// For every spacing finding on the three samples' first builds: apply each suggested rule in the real page
// and re-measure. The rule "works" when that finding is gone.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..') + '/';
const { serve } = await import('file://' + R + 'bench/serve.mjs');
const { launch } = await import('file://' + R + 'bench/browser.mjs');
const { capturePage } = await import('file://' + R + 'cli/capture.mjs');
const { SAMPLES } = await import('file://' + R + 'src/forge/samples.js');
const { check } = await import('file://' + R + 'src/core/index.js');
const { spacingFixTarget } = await import('file://' + R + 'src/shared/fixtarget.js');
const site = await serve(path.resolve(R + 'bench'));
const browser = await launch();
const out = [];
try {
  for (const name of ['sign-in', 'pricing', 'settings']) {
    const s = SAMPLES[name];
    const p = await browser.newPage({ viewport: { width: s.design.nodes ? 960 : 960, height: 900 } });
    await p.goto(`${site.origin}/screens/${name}.html`);
    const measure = async (css) => { await p.goto(`${site.origin}/screens/${name}.html`); return check(s.design, (await capturePage(p, { width: 960, screenshot: false, css })).capture); };
    const base = s.firstCss.join('\n');
    const r0 = await measure(base);
    for (const d of r0.deviations.filter((x) => /^gap/.test(x.property) && !x.consequenceOf)) {
      const t = spacingFixTarget(d, r0.matches);
      const px = `${Math.round(d.expected * 10) / 10}px`;
      const gone = async (css) => !(await measure(base + '\n' + css)).deviations.some((x) => x.signature === d.signature);
      const old = d.selector ? await gone(`${d.selector}{${d.property === 'gap-v' ? 'gap' : 'gap'}:${px} !important}`) : null;
      const child = t ? await gone(`${t.child}{${t.prop}:${px} !important}`) : null;
      const parentSel = t?.parent || null;
      const parent = parentSel ? await gone(`${parentSel}{${d.property === 'gap-v' ? 'row-gap' : 'column-gap'}:${px} !important}`) : null;
      out.push({ name, id: d.id, prop: d.property, now: d.actual, want: d.expected, oldRule: old, child, parent, either: !!(child || parent), childSel: t?.child, parentSel });
    }
    await p.close();
  }
} finally {
  await browser.close();
  await site.close();
}
for (const o of out) console.log(JSON.stringify(o));
console.log(`old rule fixed ${out.filter((o) => o.oldRule).length}/${out.length}; new suggestion (either line) fixed ${out.filter((o) => o.either).length}/${out.length}`);

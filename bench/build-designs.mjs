// Generate the sample screens' design snapshots (Figma REST JSON) and design PNGs.
// Text is measured with Chromium canvas + the bundled Inter files; layout follows Figma auto-layout rules.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, fontFaceCss } from './browser.mjs';
import { layout, toFigmaJson } from './design-kit.mjs';
import { SCREENS } from './screens/specs.mjs';
import { HELDOUT } from './screens/specs-heldout.mjs';
import { renderFigmaFrame } from './render-design.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(here, 'designs');
fs.mkdirSync(outDir, { recursive: true });

const browser = await launch();
const page = await browser.newPage();
await page.setContent(`<style>${fontFaceCss()}</style><div style="font-family:Inter">.</div>`);
await page.evaluate(async () => {
  for (const w of [400, 500, 600, 700]) await document.fonts.load(`${w} 16px Inter`);
});

async function measure(node, maxWidth) {
  return page.evaluate(
    ({ t, size, weight, ls, maxWidth }) => {
      const c = (window.__mc ||= document.createElement('canvas')).getContext('2d');
      c.font = `${weight} ${size}px Inter`;
      c.letterSpacing = `${ls || 0}px`;
      if (maxWidth == null) return { width: c.measureText(t).width, lines: 1 };
      const words = t.split(' ');
      let lines = 1;
      let cur = '';
      for (const w of words) {
        const tt = cur ? `${cur} ${w}` : w;
        if (cur && c.measureText(tt).width > maxWidth + 0.01) {
          lines++;
          cur = w;
        } else cur = tt;
      }
      return { width: maxWidth, lines };
    },
    { t: node.text, size: node.size, weight: node.weight || 400, ls: node.ls, maxWidth },
  );
}

for (const [name, build] of Object.entries({ ...SCREENS, ...HELDOUT })) {
  const spec = await layout(build(), measure);
  const figma = toFigmaJson(spec, { fileName: `Press Check samples / ${name}` });
  fs.writeFileSync(path.join(outDir, `${name}.figma.json`), `${JSON.stringify(figma, null, 1)}\n`);
  const dataUrl = await page.evaluate(`(${renderFigmaFrame.toString()})(${JSON.stringify(figma)}, 1)`);
  fs.writeFileSync(path.join(outDir, `${name}.design.png`), Buffer.from(dataUrl.split(',')[1], 'base64'));
  console.log(`${name}: ${Object.values(figma.nodes)[0].document.absoluteBoundingBox.width}x${Object.values(figma.nodes)[0].document.absoluteBoundingBox.height}`);
}
await browser.close();

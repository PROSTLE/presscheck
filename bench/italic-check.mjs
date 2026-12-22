// Post-hoc check for engine v4.2: make each text element of every screen italic in the real page and
// confirm Press Check reports a root font-style finding on that element (and nothing on an untouched page).
// Usage: node bench/italic-check.mjs [screen...]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './browser.mjs';
import { serve } from './serve.mjs';
import { capturePage } from '../cli/capture.mjs';
import { check } from '../src/core/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const screens = process.argv.slice(2).length ? process.argv.slice(2) : ['sign-in', 'pricing', 'settings', 'checkout', 'inbox', 'profile'];
const srv = await serve(here);
const browser = await launch();
let total = 0;
let caught = 0;
const misses = [];
try {
  for (const name of screens) {
    const figma = JSON.parse(fs.readFileSync(path.join(here, 'designs', `${name}.figma.json`), 'utf8'));
    const frame = Object.values(figma.nodes)[0].document.absoluteBoundingBox;
    const page = await browser.newPage({ viewport: { width: frame.width, height: frame.height } });
    const measure = async (css) => {
      await page.goto(`${srv.origin}/screens/${name}.html`);
      return (await capturePage(page, { width: frame.width, height: frame.height, screenshot: false, css })).capture;
    };
    const clean = await measure('');
    const base = check(figma, clean);
    const texts = [...new Set(clean.elements.filter((e) => e.kind === 'text' && e.selector).map((e) => e.selector))];
    let n = 0;
    let ok = 0;
    for (const sel of texts) {
      const r = check(figma, await measure(`${sel}{font-style:italic !important}`));
      const hit = r.deviations.some((d) => d.property === 'font-style' && !d.consequenceOf && d.selector === sel);
      n++;
      if (hit) ok++;
      else misses.push(`${name}: ${sel}`);
    }
    total += n;
    caught += ok;
    console.log(`${name}: untouched page ${base.deviations.length} findings; italic on ${n} text elements, caught as a root font-style finding ${ok}/${n}`);
    await page.close();
  }
} finally {
  await browser.close();
  await srv.close();
}
console.log(`TOTAL italic caught ${caught}/${total}${misses.length ? `\nMISSED:\n  ${misses.join('\n  ')}` : ''}`);

// Capture each clean sample build and compare it with its design. Prints every finding.
// Usage: node bench/check-clean.mjs [screen...]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './browser.mjs';
import { serve } from './serve.mjs';
import { captureUrl } from '../cli/capture.mjs';
import { check } from '../src/core/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const screens = process.argv.slice(2).length ? process.argv.slice(2) : ['sign-in', 'pricing', 'settings'];
const srv = await serve(here);
const browser = await launch();
fs.mkdirSync(path.join(here, 'out'), { recursive: true });
for (const name of screens) {
  const figma = JSON.parse(fs.readFileSync(path.join(here, 'designs', `${name}.figma.json`), 'utf8'));
  const frame = Object.values(figma.nodes)[0].document.absoluteBoundingBox;
  const { capture, screenshot } = await captureUrl(browser, `${srv.origin}/screens/${name}.html`, { width: frame.width, height: frame.height });
  fs.writeFileSync(path.join(here, 'out', `${name}.capture.json`), JSON.stringify(capture, null, 1));
  fs.writeFileSync(path.join(here, 'out', `${name}.build.jpg`), screenshot);
  const r = check(figma, capture);
  fs.writeFileSync(path.join(here, 'out', `${name}.result.json`), JSON.stringify(r, null, 1));
  console.log(`\n== ${name}: fidelity ${r.fidelity}% | design ${r.stats.designElements} build ${r.stats.buildElements} matched ${r.stats.matched} relations ${r.stats.relations} | align dx=${r.alignment.dx.toFixed(2)} dy=${r.alignment.dy.toFixed(2)} (${r.alignment.anchors} anchors)`);
  for (const d of r.deviations) console.log(`  [${d.consequenceOf ? 'consequence' : d.severity}] ${d.property}: ${d.message}  {${d.selector || '-'}}`);
}
await browser.close();
await srv.close();

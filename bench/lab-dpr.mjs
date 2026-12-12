// Evidence: the tamper lab measures each untouched sample page at 100% in Chromium at several device pixel ratios.
// Usage: npm run preview (other terminal), then node bench/lab-dpr.mjs
import { chromium } from 'playwright';
const base = process.env.PREVIEW || "http://127.0.0.1:4320";
const b = await chromium.launch();
for (const dpr of [1, 1.25, 1.5, 2]) {
  for (const screen of ['sign-in', 'pricing', 'settings']) {
    const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: dpr });
    await p.goto(`${base}/sheet/?issue=PC-2&view=lab&screen=${screen}`, { waitUntil: 'networkidle' });
    await p.locator('[data-baseline]').waitFor({ timeout: 15000 });
    const note = `untouched page: ${await p.locator('[data-baseline]').getAttribute('data-baseline')}`;
    const score = await p.locator('aside.side.right .display').first().textContent();
    console.log(`dpr ${dpr} ${screen}: ${score} | ${note.slice(0, 70)}`);
    await p.close();
  }
}
await b.close();

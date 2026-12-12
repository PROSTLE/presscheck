// Evidence for the tamper lab: plays seeded "plant 3 hidden mistakes" rounds in the real lab UI (Chromium,
// local preview), three mistakes at once, and records how many Press Check caught as root causes.
// Usage: npm run preview  (in another terminal), then  node bench/lab-mystery.mjs [rounds-per-screen]
import { chromium } from 'playwright';

const base = process.env.PREVIEW || 'http://127.0.0.1:4320';
const rounds = Number(process.argv[2] || 20);
const browser = await chromium.launch();
let caught = 0;
let total = 0;
const lines = [];
const misses = [];
for (const [i, screen] of ['sign-in', 'pricing', 'settings'].entries()) {
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await p.addInitScript((seed) => (window.__pcSeed = seed), 1000 * (i + 1));
  await p.goto(`${base}/sheet/?issue=PC-2&view=lab&screen=${screen}`, { waitUntil: 'networkidle' });
  await p.locator('[data-baseline]').waitFor();
  const note = `untouched page: ${await p.locator('[data-baseline]').getAttribute('data-baseline')}`;
  let c0 = 0;
  for (let r = 0; r < rounds; r++) {
    await p.getByRole('button', { name: /Plant 3 mistakes/ }).first().click();
    await p.getByRole('button', { name: 'Reveal' }).click();
    const [, c, n] = (await p.getByText(/^Caught \d of \d$/).textContent()).match(/Caught (\d) of (\d)/);
    c0 += +c;
    total += +n;
    if (c !== n) misses.push(`${screen} round ${r + 1}: ${(await p.locator('.soft.col.gap12').first().innerText()).replace(/\n/g, ' | ')}`);
  }
  caught += c0;
  lines.push(`${screen.padEnd(9)} ${rounds} rounds, ${rounds * 3} mistakes: caught ${c0} (${note.trim()})`);
  await p.close();
}
await browser.close();
console.log(`Tamper lab, 3 mistakes planted at once per round (seeded), judged like the benchmark (new root finding of the right kind on the target).`);
console.log(`Date: ${new Date().toISOString()}  Browser: Chromium (Playwright)  Preview: ${base}`);
console.log(lines.join('\n'));
console.log(`ALL: caught ${caught} of ${total} (${((caught / total) * 100).toFixed(1)}%)`);
console.log(misses.length ? `Misses:\n${misses.join('\n')}` : 'Misses: none');

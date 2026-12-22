// Shared Playwright helpers for the bench and CLI. Uses the local Playwright install.
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
export const FONT_DIR = path.join(here, 'fonts');

export async function loadPlaywright() {
  const candidates = ['playwright', 'playwright-core', '/opt/npm-tools/node_modules/playwright/index.mjs'];
  for (const c of candidates) {
    try {
      const m = await import(c);
      return m.chromium ? m : m.default;
    } catch {
      /* try next */
    }
  }
  throw new Error('Playwright not found. Run: npm i -D playwright && npx playwright install chromium');
}

export async function launch() {
  const pw = await loadPlaywright();
  const opts = {};
  if (process.env.PRESSCHECK_CHROME) opts.executablePath = process.env.PRESSCHECK_CHROME;
  else if (fs.existsSync('/usr/bin/google-chrome')) opts.executablePath = '/usr/bin/google-chrome';
  try {
    return await pw.chromium.launch(opts);
  } catch (e) {
    // Playwright's own Chromium isn't downloaded (common with `npx github:PROSTLE/presscheck`): use installed Chrome.
    if (opts.executablePath || !/Executable doesn't exist|install/i.test(String(e?.message))) throw e;
    try {
      return await pw.chromium.launch({ channel: 'chrome' });
    } catch {
      throw new Error('No Chromium found. Run `npx playwright install chromium`, install Google Chrome, or set PRESSCHECK_CHROME to a Chrome executable.');
    }
  }
}

/** CSS that loads the bundled Inter files with absolute file:// URLs. */
export function fontFaceCss() {
  return [400, 500, 600, 700]
    .map((w) => {
      const b64 = fs.readFileSync(path.join(FONT_DIR, `inter-latin-${w}-normal.woff2`)).toString('base64');
      return `@font-face{font-family:Inter;font-style:normal;font-weight:${w};font-display:block;src:url(data:font/woff2;base64,${b64}) format('woff2');}`;
    })
    .join('\n');
}

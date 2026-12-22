// Capture a rendered page: element boxes + computed styles + a JPEG screenshot.
import { captureInPage } from './capture-script.js';

/**
 * @param {import('playwright').Page} page an open page (already navigated)
 * @param {{ width:number, height?:number, css?:string, screenshot?:boolean, quality?:number }} opts
 */
export async function capturePage(page, opts = {}) {
  if (opts.css) await page.addStyleTag({ content: opts.css });
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  // Let layout settle after style changes.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const capture = await page.evaluate(captureInPage, { frameLeft: 0, frameTop: 0 });
  capture.capturedAt = new Date().toISOString();
  let screenshot = null;
  if (opts.screenshot !== false) {
    const h = opts.height ?? capture.page.h;
    screenshot = await page.screenshot({
      type: 'jpeg', quality: opts.quality ?? 85,
      fullPage: h > capture.viewport.h,
      clip: { x: 0, y: 0, width: opts.width, height: h },
    });
    capture.screenshot = { width: opts.width, height: h, scale: 1, type: 'image/jpeg' };
  }
  return { capture, screenshot };
}

/** Open a URL at the design's frame width and capture it. */
export async function captureUrl(browser, url, opts = {}) {
  const page = await browser.newPage({ viewport: { width: opts.width, height: opts.height ?? 800 }, deviceScaleFactor: 1 });
  try {
    await page.goto(url, { waitUntil: 'networkidle', timeout: opts.timeout ?? 30000 });
    return await capturePage(page, opts);
  } finally {
    await page.close();
  }
}

// Scripted stand-in for a coding agent, for local demos against `npm run preview` (not part of the app).
// It does what a real agent does over MCP, in a fixed order: reads the findings, then fixes the sample's
// first-build CSS one rule at a time, re-captures the page in Chromium and pushes each build signed, so the
// Live workspace fills up build by build.
//   node scripts/demo-agent.mjs PC-1 [--delay 2500] [--origin http://127.0.0.1:4320]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../bench/browser.mjs';
import { serve } from '../bench/serve.mjs';
import { capturePage } from '../cli/capture.mjs';
import { signedHeaders } from '../src/shared/signing.js';
import { buildPushBody, parseArgs } from '../cli/presscheck.mjs';
import { SAMPLES } from '../src/forge/samples.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { pos, flags } = parseArgs(process.argv.slice(2));
const issue = pos[0] || 'PC-1';
const origin = flags.origin || 'http://127.0.0.1:4320';
const delay = Number(flags.delay || 2500);
const secret = fs.readFileSync(path.join(root, '.preview/secret.txt'), 'utf8').trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const post = async (p, body) => (await fetch(`${origin}${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
const state = await post('/__invoke/panelState', { payload: {}, context: { extension: { issue: { key: issue } } } });
const sample = SAMPLES[state.data?.sample?.name];
if (!sample) throw new Error(`${issue} is not a sample work item in the running preview`);

const found = await post('/__mcp/list-deviations', { issueKey: issue });
console.log(`agent: read ${found.deviations?.length ?? 0} open findings on ${issue}`);
await sleep(delay);

const srv = await serve(path.join(root, 'bench'));
const browser = await launch();
const H = Object.values(sample.design.nodes)[0].document.absoluteBoundingBox.height;
let rules = [...sample.firstCss];
try {
  while (rules.length) {
    const fixed = rules.shift();
    const page = await browser.newPage({ viewport: { width: 960, height: H }, deviceScaleFactor: 1 });
    await page.goto(`${srv.origin}/screens/${sample.name}.html`, { waitUntil: 'networkidle' });
    const { capture, screenshot } = await capturePage(page, { width: 960, height: H, css: rules.join('\n') || null, quality: 80 });
    await page.close();
    capture.url = `https://preview.atlas.example/${sample.name}`;
    const body = buildPushBody({ issue, design: sample.design, capture, shot: screenshot, png: Buffer.from(sample.designImage, 'base64'), meta: { agent: 'Scripted demo agent', note: `Fixed ${fixed.replace(/ !important/, '')}` } });
    const res = await fetch(`${origin}/__webtrigger`, { method: 'POST', headers: { 'content-type': 'application/json', ...signedHeaders(secret, body) }, body });
    console.log(`push (${rules.length} rules left): ${res.status} ${await res.text()}`);
    if (rules.length) await sleep(delay);
  }
} finally {
  await browser.close();
  await srv.close();
}

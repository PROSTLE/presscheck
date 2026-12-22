#!/usr/bin/env node
// Press Check CLI: capture a built page, fetch a Figma frame, compare them, and send the result to Jira.
//
//   presscheck capture <url> --width 1280 [--height 900] [--out capture.json] [--shot build.jpg]
//   presscheck figma <fileKey> <nodeId> [--out design.json] [--png design.png]      (needs FIGMA_TOKEN)
//   presscheck check --design design.json --build capture.json [--json result.json] [--fail-under 90]
//   presscheck push --issue ABC-12 --design design.json --build capture.json [--shot build.jpg] [--png design.png]
//                   [--agent "Claude Code"] [--note "fix card padding"]   (git commit and branch are added when available)
//                   (needs PRESSCHECK_WEBTRIGGER_URL and PRESSCHECK_SECRET)
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check } from '../src/core/index.js';
import { signedHeaders } from '../src/shared/signing.js';

export const MAX_PUSH_BYTES = 4.5 * 1024 * 1024; // Forge invocation payload limit is 5 MB

export function parseArgs(argv) {
  const pos = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--') && a.includes('=')) {
      // --note=--fix-card-padding: a value that itself starts with "--" (or contains spaces) needs "=".
      const eq = a.indexOf('=');
      flags[a.slice(2, eq)] = a.slice(eq + 1);
    } else if (a.startsWith('--')) {
      const k = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) flags[k] = true;
      else {
        flags[k] = next;
        i++;
      }
    } else pos.push(a);
  }
  return { pos, flags };
}

export async function fetchFigma(fileKey, nodeId, token, fetchImpl = fetch) {
  if (!token) throw new Error('Set FIGMA_TOKEN (a personal access token from a Full or Dev seat).');
  const headers = { 'X-Figma-Token': token };
  const ids = encodeURIComponent(nodeId);
  const res = await fetchImpl(`https://api.figma.com/v1/files/${encodeURIComponent(fileKey)}/nodes?ids=${ids}`, { headers });
  if (res.status === 429) throw new Error(`Figma rate limit hit (429). Retry after ${res.headers.get('retry-after') || 'a while'}; snapshots are cached per file version.`);
  if (!res.ok) throw new Error(`Figma API ${res.status}: ${await res.text()}`);
  const json = await res.json();
  if (!json.nodes || !json.nodes[nodeId]) throw new Error(`Node ${nodeId} not found in file ${fileKey}`);
  json.source = { fileKey, nodeId, fetchedAt: new Date().toISOString() };
  const img = await fetchImpl(`https://api.figma.com/v1/images/${encodeURIComponent(fileKey)}?ids=${ids}&format=png&scale=1`, { headers });
  let png = null;
  if (img.ok) {
    const { images } = await img.json();
    if (images && images[nodeId]) {
      const r = await fetchImpl(images[nodeId]);
      if (r.ok) png = Buffer.from(await r.arrayBuffer());
    }
  }
  return { json, png };
}

/** Display-only context for the Workspace: the git commit/branch of the working directory, and who pushed. */
export function pushMeta(flags = {}, git = gitInfo) {
  const g = git();
  const meta = { commit: g.commit, branch: g.branch, agent: typeof flags.agent === 'string' ? flags.agent : process.env.PRESSCHECK_AGENT || null, note: typeof flags.note === 'string' ? flags.note : null };
  return Object.values(meta).some(Boolean) ? meta : null;
}
function gitInfo() {
  const run = (args) => {
    try {
      return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
    } catch {
      return null;
    }
  };
  return { commit: run(['rev-parse', '--short=12', 'HEAD']), branch: run(['rev-parse', '--abbrev-ref', 'HEAD']) };
}

export function buildPushBody({ issue, design, capture, shot, png, meta }) {
  const body = JSON.stringify({
    schema: 'presscheck.push/1',
    issueKey: issue,
    meta: meta || null,
    design,
    capture,
    screenshot: shot ? { type: 'image/jpeg', base64: shot.toString('base64') } : null,
    designImage: png ? { type: 'image/png', base64: png.toString('base64') } : null,
  });
  if (Buffer.byteLength(body) > MAX_PUSH_BYTES) {
    throw new Error(`Payload is ${(Buffer.byteLength(body) / 1048576).toFixed(1)} MB; Forge accepts 5 MB. Lower --quality, crop with --height, or drop --png.`);
  }
  return body;
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const { pos, flags } = parseArgs(rest);
  if (cmd === 'capture') {
    const url = pos[0];
    if (!url || !flags.width) throw new Error('Usage: presscheck capture <url> --width <frame width> [--height N] [--out capture.json] [--shot build.jpg]');
    const { launch } = await import('../bench/browser.mjs');
    const { captureUrl } = await import('./capture.mjs');
    const browser = await launch();
    try {
      const { capture, screenshot } = await captureUrl(browser, url, { width: Number(flags.width), height: flags.height ? Number(flags.height) : undefined, quality: flags.quality ? Number(flags.quality) : 85 });
      fs.writeFileSync(flags.out || 'capture.json', JSON.stringify(capture));
      if (screenshot) fs.writeFileSync(flags.shot || 'build.jpg', screenshot);
      console.log(`Captured ${capture.elements.length} elements from ${url}`);
    } finally {
      await browser.close();
    }
  } else if (cmd === 'figma') {
    const [fileKey, nodeId] = pos;
    if (!fileKey || !nodeId) throw new Error('Usage: presscheck figma <fileKey> <nodeId> [--out design.json] [--png design.png]');
    const { json, png } = await fetchFigma(fileKey, nodeId.replace('-', ':'), process.env.FIGMA_TOKEN);
    fs.writeFileSync(flags.out || 'design.json', JSON.stringify(json));
    if (png) fs.writeFileSync(flags.png || 'design.png', png);
    console.log(`Saved design ${fileKey} ${nodeId} (version ${json.version})`);
  } else if (cmd === 'check') {
    const design = JSON.parse(fs.readFileSync(flags.design, 'utf8'));
    const capture = JSON.parse(fs.readFileSync(flags.build, 'utf8'));
    const r = check(design, capture);
    if (flags.json) fs.writeFileSync(flags.json, JSON.stringify(r, null, 1));
    console.log(`Fidelity ${r.fidelity}% — ${r.counts.blocking} blocking, ${r.counts.noticeable} noticeable, ${r.counts.cosmetic} cosmetic`);
    for (const d of r.deviations.filter((x) => !x.consequenceOf)) console.log(`  [${d.severity}] ${d.message}\n      fix: ${d.fix}`);
    if (flags['fail-under'] && r.fidelity < Number(flags['fail-under'])) process.exitCode = 2;
  } else if (cmd === 'push') {
    const url = flags.url || process.env.PRESSCHECK_WEBTRIGGER_URL;
    const secret = process.env.PRESSCHECK_SECRET;
    if (!url || !secret || !flags.issue) throw new Error('Set PRESSCHECK_WEBTRIGGER_URL and PRESSCHECK_SECRET (from the Press Check admin page) and pass --issue KEY-1');
    const body = buildPushBody({
      issue: flags.issue,
      design: JSON.parse(fs.readFileSync(flags.design, 'utf8')),
      capture: JSON.parse(fs.readFileSync(flags.build, 'utf8')),
      shot: flags.shot ? fs.readFileSync(flags.shot) : null,
      png: flags.png ? fs.readFileSync(flags.png) : null,
      meta: pushMeta(flags),
    });
    // 503 = another build for the same work item is being stored; sign again (fresh nonce) and retry.
    let res;
    let text;
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 1500 * attempt));
      res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...signedHeaders(secret, body) }, body });
      text = await res.text();
      if (res.status !== 503) break;
    }
    if (!res.ok) throw new Error(`Press Check rejected the push (${res.status}): ${text}`);
    let reply = null;
    try { reply = JSON.parse(text); } catch { /* not JSON: print it as it came */ }
    console.log(reply?.status === 'accepted' ? `Accepted. ${reply.message}` : text);
  } else {
    console.log('presscheck capture | figma | check | push   (see the header of cli/presscheck.mjs)');
    process.exitCode = cmd ? 1 : 0;
  }
}

// Run main() when executed directly, through the npm/npx bin symlink, or on Windows (realpath + URL comparison).
function isMain() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(fileURLToPath(import.meta.url)) === fs.realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}
if (isMain()) {
  main().catch((e) => {
    console.error(`presscheck: ${e.message}`);
    process.exitCode = 1;
  });
}

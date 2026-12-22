import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs, fetchFigma, buildPushBody, MAX_PUSH_BYTES } from '../cli/presscheck.mjs';
import { sign, signedHeaders, verify, MAX_SKEW_MS } from '../src/shared/signing.js';

test('argument parsing', () => {
  assert.deepEqual(parseArgs(['http://x', '--width', '960', '--json']), { pos: ['http://x'], flags: { width: '960', json: true } });
});

test('Figma fetch: correct endpoints and token header, PNG download, clear errors', async () => {
  const calls = [];
  const fake = async (url, opts = {}) => {
    calls.push({ url, token: opts.headers?.['X-Figma-Token'] });
    if (url.includes('/nodes?')) return { ok: true, status: 200, json: async () => ({ version: '42', nodes: { '1:2': { document: { id: '1:2', type: 'FRAME' } } } }) };
    if (url.includes('/v1/images/')) return { ok: true, status: 200, json: async () => ({ images: { '1:2': 'https://s3/img.png' } }) };
    return { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([137, 80, 78, 71]).buffer };
  };
  const { json, png } = await fetchFigma('FILEKEY', '1:2', 'tok', fake);
  assert.equal(calls[0].url, 'https://api.figma.com/v1/files/FILEKEY/nodes?ids=1%3A2');
  assert.equal(calls[0].token, 'tok');
  assert.equal(calls[1].url, 'https://api.figma.com/v1/images/FILEKEY?ids=1%3A2&format=png&scale=1');
  assert.equal(json.version, '42');
  assert.equal(json.source.nodeId, '1:2');
  assert.equal(png.length, 4);
  await assert.rejects(() => fetchFigma('F', '1:2', null, fake), /FIGMA_TOKEN/);
  const limited = async () => ({ ok: false, status: 429, headers: { get: () => '60' }, text: async () => '' });
  await assert.rejects(() => fetchFigma('F', '1:2', 't', limited), /rate limit/);
  const missing = async () => ({ ok: true, status: 200, json: async () => ({ nodes: {} }) });
  await assert.rejects(() => fetchFigma('F', '9:9', 't', missing), /not found/);
});

test('push body stays under the Forge payload limit', () => {
  const body = buildPushBody({ issue: 'PC-1', design: { a: 1 }, capture: { b: 2 }, shot: Buffer.from('jpg'), png: null });
  assert.equal(JSON.parse(body).screenshot.base64, Buffer.from('jpg').toString('base64'));
  assert.throws(() => buildPushBody({ issue: 'PC-1', design: {}, capture: {}, shot: Buffer.alloc(MAX_PUSH_BYTES), png: null }), /5 MB/);
});

test('signature verification: valid, tampered, stale, replayed, malformed, unconfigured', async () => {
  const secret = 's3cret';
  const body = '{"issueKey":"PC-1"}';
  const now = 1_800_000_000_000;
  const seen = new Set();
  const seenNonce = async (n) => {
    if (seen.has(n)) return true;
    seen.add(n);
    return false;
  };
  const headers = signedHeaders(secret, body, now);
  assert.deepEqual((await verify({ secret, headers, body, now, seenNonce })).ok, true);
  assert.equal((await verify({ secret, headers, body, now, seenNonce })).reason, 'replay');
  const h2 = signedHeaders(secret, body, now);
  assert.equal((await verify({ secret, headers: h2, body: body.replace('1', '2'), now, seenNonce })).reason, 'bad-signature');
  assert.equal((await verify({ secret: 'other', headers: h2, body, now, seenNonce })).reason, 'bad-signature');
  const h3 = signedHeaders(secret, body, now - MAX_SKEW_MS - 1);
  assert.equal((await verify({ secret, headers: h3, body, now, seenNonce })).reason, 'stale');
  assert.equal((await verify({ secret, headers: {}, body, now, seenNonce })).reason, 'missing-headers');
  assert.equal((await verify({ secret, headers: { ...h2, 'x-presscheck-nonce': 'zz' }, body, now, seenNonce })).reason, 'malformed-headers');
  assert.equal((await verify({ secret: '', headers: h2, body, now, seenNonce })).reason, 'not-configured');
  assert.equal(sign('k', '1', 'n', 'b'), sign('k', '1', 'n', 'b'));
});

test('CLI runs through an npm/npx bin symlink (it used to exit silently)', async (t) => {
  const { execFileSync } = await import('node:child_process');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const real = fileURLToPath(new URL('../cli/presscheck.mjs', import.meta.url));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pc-bin-'));
  const link = path.join(dir, 'presscheck');
  try {
    fs.symlinkSync(real, link);
  } catch (e) {
    // Windows without Developer Mode can't create symlinks; npm uses .cmd shims there, which pass the real path.
    if (e.code === 'EPERM') return t.skip('symlinks need Developer Mode on Windows');
    throw e;
  }
  const out = execFileSync(process.execPath, [link], { encoding: 'utf8' });
  assert.match(out, /presscheck capture \| figma \| check \| push/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('commands handed to users and agents use a runnable CLI source, not an unpublished npm name', async () => {
  const fs = await import('node:fs');
  for (const f of ['src/forge/service.js', 'ui/panel/main.jsx', 'ui/admin/main.jsx', 'docs/JUDGE_SETUP.md']) {
    const s = fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(s, /npx presscheck\b|npm i(nstall)? (-D )?presscheck\b/, f);
  }
});

test('flag values that start with "--" can be passed as --flag=value', () => {
  const { flags } = parseArgs(['push', '--issue', 'PC-1', '--note=--fix card padding', '--agent', 'bot']);
  assert.equal(flags.note, '--fix card padding');
  assert.equal(flags.agent, 'bot');
  assert.equal(flags.issue, 'PC-1');
});

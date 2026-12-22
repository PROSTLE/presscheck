// The live Workspace and Proof views: build history, realtime nudges, activity log, measured build diffs,
// provenance and fingerprints. Runs against the real service with in-memory storage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createService, cleanMeta, channelFor } from '../src/forge/service.js';
import { memoryKv } from '../src/forge/store.js';
import { loadSamples, applyFixedBuild, labData, labScreens, SAMPLES } from '../src/forge/samples.js';
import { buildDiff, describe } from '../src/forge/builddiff.js';
import { check } from '../src/core/index.js';
import { resultFingerprint, sha256Hex, resultCanonical } from '../src/shared/digest.js';
import { signedHeaders } from '../src/shared/signing.js';
import { buildPushBody, pushMeta } from '../cli/presscheck.mjs';
import { ENGINE } from '../src/generated/engine.js';
import { engineModuleText } from '../scripts/gen-engine.mjs';
import fs from 'node:fs';

function jira() {
  let n = 1;
  const issues = new Set(['PC-1']);
  return async (method, p, body) => {
    if (method === 'GET' && p.includes('/issuetypes')) return { status: 200, json: { issueTypes: [{ id: '1', name: 'Story', subtask: false }] } };
    if (method === 'POST' && p === '/rest/api/3/issue') {
      const key = `${body.fields.project.key}-${n++ + 10}`;
      issues.add(key);
      return { status: 201, json: { key } };
    }
    const m = p.match(/^\/rest\/api\/3\/issue\/([A-Z0-9-]+)\?fields=summary$/);
    if (m) return { status: issues.has(m[1]) ? 200 : 404, json: {} };
    return { status: 404, json: null };
  };
}

async function setup(publishImpl) {
  const kv = memoryKv();
  let clock = 1_800_000_000_000;
  const events = [];
  const publish = publishImpl || (async (channel, payload) => events.push({ channel, payload }));
  const j = jira();
  const svc = createService({ kv, jira: j, now: () => clock, publish });
  return { kv, svc, events, jira: j, tick: (ms) => (clock += ms), now: () => clock };
}

const S = SAMPLES['sign-in'];

test('generated engine version matches the engine files on disk (run npm run build:ui after engine edits)', () => {
  assert.equal(fs.readFileSync(new URL('../src/generated/engine.js', import.meta.url), 'utf8'), engineModuleText());
  assert.equal(ENGINE.label, 'v4.1', 'current engine files match the v4.1 capture change-note hashes');
});

test('builds are numbered, summarised in history, and each one nudges the realtime channel', async () => {
  const { svc, events, tick } = await setup();
  await svc.runCheck('PC-1', { design: S.design, capture: S.first.capture, screenshot: 'aaa', source: 'cli' });
  tick(60_000);
  await svc.runCheck('PC-1', { design: S.design, capture: S.fixed.capture, source: 'cli', meta: { commit: 'ABCDEF1234567', agent: 'Claude Code', note: 'fix padding', evil: '<x>' } });
  const h = await svc.history('PC-1');
  assert.deepEqual(h.map((x) => x.seq), [2, 1], 'newest first');
  assert.equal(h[0].fidelity, 100);
  assert.equal(h[1].blocked, true);
  assert.equal(h[0].blocked, false);
  assert.deepEqual(h[0].meta, { commit: 'abcdef123456', branch: null, agent: 'Claude Code', note: 'fix padding' });
  assert.equal(h[1].hasImages.build, true);
  assert.ok(events.every((e) => e.channel === channelFor('PC-1')));
  assert.ok(events.filter((e) => e.payload.type === 'check').length === 2);
  assert.ok(events.some((e) => e.payload.type === 'gate-open'), 'gate opening is announced');
  for (const e of events) assert.deepEqual(Object.keys(e.payload).sort(), ['at', 'checkId', 'type'], 'events carry no findings or work-item data');
});

test('a failing realtime publish never fails the check', async () => {
  const { svc } = await setup(async () => {
    throw new Error('realtime down');
  });
  const r = await svc.runCheck('PC-1', { design: S.design, capture: S.first.capture });
  assert.ok(r.result.fidelity < 100);
});

test('activity log records builds, gate changes, acceptances and agent tool calls, newest first', async () => {
  const { svc } = await setup();
  await svc.runCheck('PC-1', { design: S.design, capture: S.first.capture, source: 'cli' });
  await svc.listDeviations({ issueKey: 'PC-1', via: 'mcp' });
  const sheet = await svc.sheet('PC-1');
  const blocking = sheet.deviations.filter((d) => d.status === 'open' && d.severity === 'blocking');
  for (const d of blocking) await svc.accept({ issueKey: 'PC-1', signature: d.signature, reason: 'Approved by design review', scope: 'issue', accountId: 'u-1' });
  const a = await svc.activity('PC-1');
  assert.equal(a[0].type, 'gate-open', 'accepting the last blocking finding opened the gate');
  assert.equal(a.filter((x) => x.type === 'accept').length, blocking.length);
  assert.ok(a.some((x) => x.type === 'agent' && x.tool === 'list-deviations' && x.via === 'mcp'));
  assert.equal(a[a.length - 1].type, 'check');
  assert.equal(a[a.length - 2].type, 'gate-locked');
  await svc.unaccept({ issueKey: 'PC-1', signature: blocking[0].signature, accountId: 'u-1' });
  const b = await svc.activity('PC-1');
  assert.equal(b[0].type, 'gate-locked');
  assert.equal(b[1].type, 'unaccept');
});

test('measured build diff between the sample first and fixed builds names the real CSS changes', async () => {
  const d = buildDiff(S.first.capture, S.fixed.capture);
  const by = (label) => d.changes.find((c) => c.label.includes(label));
  assert.deepEqual(by('Sign in to Atlas').props, [{ name: 'font-weight', before: '700', after: '600' }]);
  assert.deepEqual(by('Use your work email').props, [{ name: 'color', before: '#626f86', after: '#44546f' }]);
  assert.ok(by('button.primary').props.some((p) => p.name === 'border-radius' && p.before === '8px' && p.after === '4px'));
  assert.ok(by('form.card').props.some((p) => p.name === 'padding' && p.before === '27px' && p.after === '31px'));
  assert.ok(d.changes.some((c) => c.status === 'added' && c.selector.endsWith('hr')), 'the divider that was display:none appears');
  assert.ok(d.moved > 0 && d.moves.length > 0);
  assert.deepEqual(buildDiff(S.fixed.capture, S.fixed.capture).changes, [], 'identical captures: no changes');
  // Every first-build sabotage rule of every sample shows up in the measured diff (by element) or as moves.
  for (const s of Object.values(SAMPLES)) {
    const dd = buildDiff(s.first.capture, s.fixed.capture);
    assert.ok(dd.changes.length + dd.moved > 0, s.name);
  }
  assert.equal(describe({ kind: 'box', box: { w: 10.24, h: 3 }, fill: { r: 0, g: 0, b: 0, a: 0.5 }, radius: [4, 4, 4, 4], padding: { t: 1, r: 2, b: 1, l: 2 } }).padding, '1px 2px');
});

test('service diff pairs consecutive builds and lists findings resolved and introduced', async () => {
  const { svc } = await setup();
  await svc.runCheck('PC-1', { design: S.design, capture: S.first.capture });
  await svc.runCheck('PC-1', { design: S.design, capture: S.fixed.capture });
  const d = await svc.diff('PC-1');
  assert.equal(d.fromSeq, 1);
  assert.equal(d.toSeq, 2);
  assert.ok(d.resolved.length >= 5);
  assert.equal(d.introduced.length, 0);
  assert.ok(d.changes.length > 0);
  const empty = await svc.diff('PC-9');
  assert.deepEqual(empty.changes, []);
});

test('fingerprints: the stored result fingerprint equals a fresh re-run on the stored inputs', async () => {
  const { svc } = await setup();
  const rec = await svc.runCheck('PC-1', { design: S.design, capture: S.first.capture });
  const inp = await svc.inputs('PC-1', rec.id);
  const again = check(inp.design, inp.capture, { tolerances: inp.tolerances });
  assert.equal(await resultFingerprint(again), rec.fingerprints.result);
  assert.equal(await sha256Hex(JSON.stringify(inp.design)), rec.fingerprints.design);
  assert.equal(await sha256Hex(JSON.stringify(inp.capture)), rec.fingerprints.capture);
  assert.equal(rec.engine.hash, ENGINE.hash);
  // The canonical text changes when any decision changes.
  const tampered = { ...again, deviations: again.deviations.map((d, i) => (i === 0 ? { ...d, actual: 1234 } : d)) };
  assert.notEqual(resultCanonical(tampered), resultCanonical(again));
  assert.equal(await svc.inputs('PC-2', rec.id), null);
});

test('signed push records provenance and display metadata; the CLI collects metadata', async () => {
  const { svc, now } = await setup();
  const { secret } = await svc.rotateSecret();
  const body = buildPushBody({ issue: 'PC-1', design: S.design, capture: S.first.capture, meta: { commit: '0123abc', branch: 'feat/card', agent: 'Cursor' } });
  const headers = Object.fromEntries(Object.entries(signedHeaders(secret, body, now())).map(([k, v]) => [k, [v]]));
  assert.equal((await svc.ingest({ body, headers })).outputKey, 'accepted');
  const sheet = await svc.sheet('PC-1');
  assert.equal(sheet.check.provenance.signed, true);
  assert.equal(sheet.check.provenance.signedAt, new Date(now()).toISOString());
  assert.match(sheet.check.provenance.nonce, /^[0-9a-f]{8}…$/);
  assert.deepEqual(sheet.check.meta, { commit: '0123abc', branch: 'feat/card', agent: 'Cursor', note: null });
  assert.equal(cleanMeta({ commit: 'not-a-sha' }), null);
  assert.equal(cleanMeta({ note: 'x'.repeat(500) }).note.length, 200);
  assert.deepEqual(pushMeta({ agent: 'A', note: 'n' }, () => ({ commit: 'abc1234', branch: 'main' })), { commit: 'abc1234', branch: 'main', agent: 'A', note: 'n' });
  assert.equal(pushMeta({}, () => ({ commit: null, branch: null })), null);
});

test('recheck keeps the link to the original signed build', async () => {
  const { svc } = await setup();
  const first = await svc.runCheck('PC-1', { design: S.design, capture: S.first.capture, provenance: { signed: true, method: 'HMAC-SHA256' } });
  const again = await svc.recheck('PC-1');
  assert.equal(again.provenance.method, 'recheck');
  assert.equal(again.provenance.basedOn, first.id);
  assert.equal(again.provenance.originalSigned, true);
});

test('design tree mirrors the Figma layers with auto-layout settings, in frame coordinates', async () => {
  const { svc } = await setup();
  const rec = await svc.runCheck('PC-1', { design: S.design, capture: S.first.capture });
  const t = await svc.designTree('PC-1', rec.id);
  assert.equal(t.root.name, 'Sign in');
  const card = t.root.children.find((c) => c.name === 'Card');
  assert.equal(card.layout.mode, 'VERTICAL');
  assert.equal(card.layout.gap, 24);
  assert.deepEqual(card.layout.padding, { t: 32, r: 32, b: 32, l: 32 });
  assert.deepEqual(card.box, { x: 280, y: 96, w: 400, h: 485 });
});

test('sample checks say they are unsigned samples; lab data is self-contained', async () => {
  const { svc, jira } = await setup();
  const created = await loadSamples(svc, jira, 'PC');
  const p = await svc.panelState(created[0].key);
  assert.equal(p.check.provenance.signed, false);
  assert.equal(p.check.provenance.method, 'sample');
  await applyFixedBuild(svc, created[0].key);
  const h = await svc.history(created[0].key);
  assert.equal(h[0].source, 'sample-fixed-build');
  assert.deepEqual(labScreens().map((x) => x.name), ['sign-in', 'pricing', 'settings']);
  const lab = labData('pricing');
  assert.ok(!/<link /.test(lab.html) && /url\(\.\/fonts\/inter-latin-400-normal\.woff2\)/.test(lab.html));
  assert.ok(lab.targets.length > 10);
  assert.throws(() => labData('nope'), /No sample screen/);
});

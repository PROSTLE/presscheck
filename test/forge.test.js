import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createService } from '../src/forge/service.js';
import { createStore, memoryKv, CHUNK_CHARS } from '../src/forge/store.js';
import { loadSamples, applyFixedBuild, SAMPLES } from '../src/forge/samples.js';
import { signedHeaders } from '../src/shared/signing.js';
import { buildPushBody } from '../cli/presscheck.mjs';
import { readJson } from './helpers.js';

const design = readJson('test/fixtures/sign-in.figma.json');
const clean = readJson('test/fixtures/sign-in.capture.json');
function broken() {
  const c = JSON.parse(JSON.stringify(clean));
  c.elements.find((e) => e.text === 'Sign in to Atlas').font.weight = 700;
  c.elements.find((e) => e.text === 'Continue').color = { r: 0, g: 0, b: 0, a: 1 };
  return c;
}

function fakeJira(existing = ['PC-1', 'PC-2']) {
  const created = [];
  let n = 100;
  const fn = async (method, path, body) => {
    const m = path.match(/^\/rest\/api\/3\/issue\/([A-Z0-9-]+)\?fields=summary$/);
    if (method === 'GET' && m) return { status: existing.includes(m[1]) || created.some((c) => c.key === m[1]) ? 200 : 404, json: {} };
    if (method === 'GET' && path.includes('/issuetypes')) return { status: 200, json: { issueTypes: [{ id: '10001', name: 'Sub-task', subtask: true }, { id: '10002', name: 'Task', subtask: false }] } };
    if (method === 'POST' && path === '/rest/api/3/issue') {
      const key = `${body.fields.project.key}-${n++}`;
      created.push({ key, body });
      return { status: 201, json: { key } };
    }
    return { status: 404, json: null };
  };
  fn.created = created;
  return fn;
}

async function setup(opts = {}) {
  const kv = memoryKv();
  let clock = opts.now ?? 1_800_000_000_000;
  const jira = fakeJira();
  const published = [];
  const publish = opts.publish || (async (channel, payload) => published.push({ channel, payload }));
  const svc = createService({ kv, jira, now: () => clock, publish, webTriggerUrl: async () => 'https://example.atlassian-dev.net/x1/abc' });
  const { secret } = await svc.rotateSecret();
  return { kv, svc, jira, secret, published, tick: (ms) => (clock += ms), now: () => clock };
}

const push = (secret, body, now) => ({ body, headers: Object.fromEntries(Object.entries(signedHeaders(secret, body, now)).map(([k, v]) => [k, [v]])) });

test('KVS chunking round-trips values larger than one chunk and cleans up old chunks', async () => {
  const kv = memoryKv();
  const store = createStore(kv);
  const big = { s: 'x'.repeat(CHUNK_CHARS * 2 + 17), n: [1, 2, 3] };
  await store.putBig('k', big);
  assert.deepEqual(await store.getBig('k'), big);
  assert.ok(kv._map.has('k#2'));
  await store.putBig('k', { small: true });
  assert.deepEqual(await store.getBig('k'), { small: true });
  assert.ok(!kv._map.has('k#2'), 'stale chunk removed');
  assert.equal(await store.claimNonce('a'.repeat(32)), true);
  assert.equal(await store.claimNonce('a'.repeat(32)), false);
});

test('web trigger: signed push is measured and stored; the panel shows it', async () => {
  const { svc, secret, now } = await setup();
  const body = buildPushBody({ issue: 'PC-1', design, capture: broken(), shot: Buffer.from('jpeg-bytes'), png: null });
  const r = await svc.ingest(push(secret, body, now()));
  assert.equal(r.outputKey, 'accepted');
  const p = await svc.panelState('PC-1');
  assert.equal(p.hasCheck, true);
  assert.ok(p.check.fidelity < 100);
  assert.equal(p.check.counts.blocking, 2);
  assert.equal(p.check.gate.blocked, true);
  const sheet = await svc.sheet('PC-1');
  assert.equal(await svc.image('PC-1', sheet.check.id, 'build'), Buffer.from('jpeg-bytes').toString('base64'));
  assert.equal(await svc.image('PC-1', sheet.check.id, 'design'), null);
  assert.equal(await svc.image('PC-2', sheet.check.id, 'build'), null, 'a check id from another work item is not served');
  assert.equal(sheet.check.provenance.signed, true);
  assert.equal(sheet.check.provenance.method, 'HMAC-SHA256');
  assert.ok(sheet.deviations.some((d) => d.property === 'font-weight'));
  assert.ok(sheet.elements.design.length > 0);
});

test('web trigger rejects bad signatures, replays, stale timestamps, bad JSON, wrong schema, unknown issues', async () => {
  const { svc, secret, now } = await setup();
  const body = buildPushBody({ issue: 'PC-1', design, capture: clean, shot: null, png: null });
  const ok = push(secret, body, now());
  assert.equal((await svc.ingest(ok)).outputKey, 'accepted');
  assert.equal((await svc.ingest(ok)).reason, 'replay');
  assert.equal((await svc.ingest(push('wrong', body, now()))).reason, 'bad-signature');
  assert.equal((await svc.ingest(push(secret, body, now() - 10 * 60 * 1000))).reason, 'stale');
  assert.equal((await svc.ingest(push(secret, '{not json', now()))).outputKey, 'bad-request');
  assert.equal((await svc.ingest(push(secret, JSON.stringify({ schema: 'x' }), now()))).outputKey, 'bad-request');
  const ghost = buildPushBody({ issue: 'NOPE-9', design, capture: clean, shot: null, png: null });
  assert.equal((await svc.ingest(push(secret, ghost, now()))).outputKey, 'not-found');
  assert.equal((await svc.ingest({ body: 'x'.repeat(5 * 1024 * 1024 + 1), headers: {} })).outputKey, 'too-large');
});

test('workflow validator blocks Done while blocking deviations are open, and passes once accepted', async () => {
  const { svc } = await setup();
  assert.deepEqual(await svc.validate({ issue: { key: 'PC-1' } }), { result: true }, 'no check yet: do not block');
  await svc.runCheck('PC-1', { design, capture: broken() });
  const v = await svc.validate({ issue: { key: 'PC-1' }, transition: { to: { id: '31' } } });
  assert.equal(v.result, false);
  assert.match(v.errorMessage, /2 blocking design differences/);
  const sheet = await svc.sheet('PC-1');
  for (const d of sheet.deviations.filter((x) => x.severity === 'blocking' && x.status === 'open')) {
    await svc.accept({ issueKey: 'PC-1', signature: d.signature, reason: 'Brand team approved this change', scope: 'issue', accountId: 'u1' });
  }
  assert.deepEqual(await svc.validate({ issue: { key: 'PC-1' } }), { result: true });
  const p = await svc.panelState('PC-1');
  assert.equal(p.check.counts.accepted, 2);
});

test('accepting needs a reason; "always" scope carries to other work items with the same design element', async () => {
  const { svc } = await setup();
  await svc.runCheck('PC-1', { design, capture: broken() });
  await svc.runCheck('PC-2', { design, capture: broken() });
  const d = (await svc.sheet('PC-1')).deviations.find((x) => x.property === 'font-weight');
  await assert.rejects(() => svc.accept({ issueKey: 'PC-1', signature: d.signature, reason: ' ', scope: 'issue' }), /reason/);
  await assert.rejects(() => svc.accept({ issueKey: 'PC-1', signature: d.signature, reason: 'ok fine', scope: 'forever' }), /Scope/);
  await assert.rejects(() => svc.accept({ issueKey: 'PC-1', signature: 'nope', reason: 'ok fine', scope: 'issue' }), /not on the latest check/);
  await svc.accept({ issueKey: 'PC-1', signature: d.signature, reason: 'Headline weight is intentional', scope: 'always' });
  const other = (await svc.sheet('PC-2')).deviations.find((x) => x.property === 'font-weight');
  assert.equal(other.status, 'accepted');
  await svc.unaccept({ issueKey: 'PC-1', signature: d.signature });
  assert.equal((await svc.sheet('PC-2')).deviations.find((x) => x.property === 'font-weight').status, 'open');
});

test('approvals respect Forge keys, design identity, changed values and the originating issue', async () => {
  const { svc, kv } = await setup();
  for (const op of ['get', 'set', 'delete']) {
    const original = kv[op];
    kv[op] = async (key, ...args) => {
      assert.ok(key.length <= 500 && /^(?!\s+$)[a-zA-Z0-9:._\s-#]+$/.test(key), key);
      return original(key, ...args);
    };
  }
  const input = {design: {...design, source: {fileKey: 'one'}}, capture: broken()};
  const first = await svc.runCheck('PC-1', input);
  const { signature } = first.result.deviations.find(d => d.property === 'font-weight');
  await svc.accept({issueKey: 'PC-1', signature, scope: 'always', reason: 'Approved 700'});
  const shared = await svc.runCheck('PC-2', input);
  assert.equal(shared.counts.accepted, 1);
  await assert.rejects(svc.unaccept({issueKey: 'PC-2', signature}), /shared approval/);
  await assert.rejects(svc.unaccept({issueKey: 'PC-3', signature}), /latest check/);
  const other = await svc.runCheck('PC-2', {...input, design: {...design, source: {fileKey: 'two'}}});
  assert.equal(other.counts.accepted, 0);
  const changed = broken();
  changed.elements.find(e => e.text === 'Sign in to Atlas').font.weight = 300;
  assert.equal((await svc.runCheck('PC-1', {...input, capture: changed})).counts.accepted, 0);
  assert.deepEqual((await svc.history('PC-1')).map(r => r.accepted), [0, 1]);
});

test('Rovo/MCP tools: deviation list with fixes, design spec, re-check command', async () => {
  const { svc } = await setup();
  const none = await svc.listDeviations({ issueKey: 'PC-1' });
  assert.equal(none.found, false);
  await svc.runCheck('PC-1', { design, capture: broken() });
  const list = await svc.listDeviations({ issueKey: 'PC-1' });
  assert.equal(list.found, true);
  assert.match(list.text, /font-weight: 600/);
  assert.match(list.text, /color: var\(--ds-text-inverse\)/);
  assert.ok(list.deviations.every((d) => !('boxes' in d)), 'tool output stays compact');
  const dev = list.deviations.find((d) => d.property === 'font-weight');
  const spec = await svc.designSpec({ issueKey: 'PC-1', deviationId: dev.id });
  assert.equal(spec.found, true);
  assert.equal(spec.design[0].font.weight, 600);
  assert.equal(spec.design[0].color, '#172b4d');
  const all = await svc.designSpec({ issueKey: 'PC-1' });
  assert.ok(all.elements.length > 10);
  const cmd = await svc.recheckCommand({ issueKey: 'PC-1' });
  assert.match(cmd.commands[1], /presscheck push --issue PC-1/);
});

test('admin: config validation and re-check with new tolerances', async () => {
  const { svc } = await setup();
  await assert.rejects(() => svc.saveConfig({ tolerances: { nope: 1 } }), /Unknown tolerance/);
  await assert.rejects(() => svc.saveConfig({ tolerances: { spacing: -1 } }), /between 0 and 50/);
  await assert.rejects(() => svc.saveConfig({ gate: 'maybe' }), /Gate/);
  const c = JSON.parse(JSON.stringify(clean));
  c.elements.find((e) => e.text === 'Sign in to Atlas').color = { r: 36, g: 56, b: 92, a: 1 }; // ΔE 4.2: noticeable
  await svc.runCheck('PC-1', { design, capture: c });
  assert.equal((await svc.panelState('PC-1')).check.counts.noticeable, 1);
  await svc.saveConfig({ tolerances: { colorDeltaE: 6 } });
  await svc.recheck('PC-1');
  assert.equal((await svc.panelState('PC-1')).check.counts.noticeable, 0);
  const st = await svc.adminState();
  assert.equal(st.hasSecret, true);
  assert.equal(st.config.tolerances.colorDeltaE, 6);
});

test('history keeps the last 20 checks and deletes older stored data', async () => {
  const { svc, kv } = await setup();
  for (let i = 0; i < 22; i++) await svc.runCheck('PC-1', { design, capture: clean });
  const idx = await kv.get('issue:PC-1');
  assert.equal(idx.checks.length, 20);
  const keys = [...kv._map.keys()].filter((k) => k.startsWith('check:') && !k.includes('#'));
  assert.equal(keys.length, 20);
});

test('sample project: creates three work items with real deviations; "apply fixed build" clears the gate', async () => {
  const { svc, jira } = await setup();
  await assert.rejects(() => loadSamples(svc, jira, 'bad key'), /Choose a project/);
  const created = await loadSamples(svc, jira, 'PC');
  assert.equal(created.length, Object.keys(SAMPLES).length);
  assert.equal(jira.created[0].body.fields.issuetype.id, '10002', 'uses a non-subtask type');
  for (const { key } of created) {
    const p = await svc.panelState(key);
    assert.ok(p.check.fidelity < 100, `${key} first build has deviations`);
    assert.equal((await svc.validate({ issue: { key } })).result, false);
    await applyFixedBuild(svc, key);
    const after = await svc.panelState(key);
    assert.equal(after.check.fidelity, 100);
    assert.equal(after.sample.fixed, true);
    assert.equal((await svc.validate({ issue: { key } })).result, true);
  }
  await assert.rejects(() => applyFixedBuild(svc, 'PC-1'), /not a Press Check sample/);
});

test('spacing fixes name the element that holds the space, not the first child of the second item', async () => {
  const { svc } = await setup();
  const { SAMPLES } = await import('../src/forge/samples.js');
  const s = SAMPLES['sign-in'];
  await svc.runCheck('PC-9', { design: s.design, capture: s.first.capture });
  const d = (await svc.sheet('PC-9')).deviations.find((x) => x.property === 'gap-v');
  assert.equal(d.fixTarget.child, 'body > main.page > form.card > div.field:nth-of-type(2)');
  assert.equal(d.fixTarget.prop, 'margin-top');
  assert.match(d.fixCss, /form\.card > div\.field:nth-of-type\(2\) \{\n  margin-top: var\(--ds-space-300\);\n\}/);
  const list = await svc.listDeviations({ issueKey: 'PC-9' });
  assert.match(list.text, /set margin-top: var\(--ds-space-300\) on body > main\.page > form\.card > div\.field:nth-of-type\(2\)/);
});

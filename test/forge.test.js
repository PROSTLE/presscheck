import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createService } from '../src/forge/service.js';
import { createStore, memoryKv, CHUNK_CHARS, LockBusyError } from '../src/forge/store.js';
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
  const chunks = () => [...kv._map.keys()].filter((k) => k.startsWith('k#'));
  await store.putBig('k', big);
  assert.deepEqual(await store.getBig('k'), big);
  assert.equal(chunks().length, 3);
  await store.putBig('k', { small: true });
  assert.deepEqual(await store.getBig('k'), { small: true });
  assert.equal(chunks().length, 1, 'the old chunks are removed');
  assert.equal(await store.claimNonce('a'.repeat(32)), true);
  assert.equal(await store.claimNonce('a'.repeat(32)), false);
});

test('KVS chunking: a write that fails halfway leaves the previous value whole; old-format values still read', async () => {
  const kv = memoryKv();
  const store = createStore(kv);
  const v1 = { s: 'a'.repeat(CHUNK_CHARS * 2 + 5) };
  await store.putBig('k', v1);
  const set = kv.set.bind(kv);
  let writes = 0;
  kv.set = async (k, v, o) => {
    if (k.startsWith('k#') && ++writes === 2) throw new Error('storage error');
    return set(k, v, o);
  };
  await assert.rejects(store.putBig('k', { s: 'b'.repeat(CHUNK_CHARS * 2 + 5) }));
  kv.set = set;
  assert.deepEqual(await store.getBig('k'), v1, 'the previous value, not a mix of two');
  // Values written before chunks were versioned: head { chunks } and keys k2#0, k2#1.
  await kv.set('k2', { chunks: 2, bytes: 4 });
  await kv.set('k2#0', '{"a"');
  await kv.set('k2#1', ':1}');
  assert.deepEqual(await store.getBig('k2'), { a: 1 });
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
  await assert.rejects(svc.unaccept({issueKey: 'PC-3', signature}), /latest check/);
  const other = await svc.runCheck('PC-2', {...input, design: {...design, source: {fileKey: 'two'}}});
  assert.equal(other.counts.accepted, 0);
  const changed = broken();
  changed.elements.find(e => e.text === 'Sign in to Atlas').font.weight = 300;
  assert.equal((await svc.runCheck('PC-1', {...input, capture: changed})).counts.accepted, 0);
  assert.deepEqual((await svc.history('PC-1')).map(r => r.accepted), [0, 1]);
  // A shared approval can be removed from any work item it applies to (it used to get stuck).
  await svc.runCheck('PC-2', input);
  await svc.unaccept({ issueKey: 'PC-2', signature });
  assert.equal((await svc.runCheck('PC-2', input)).counts.accepted, 0);
  assert.deepEqual((await svc.history('PC-1')).map(r => r.accepted), [0, 0], 'gone for the original work item too');
});

test('accepting uses the build the person reviewed, not a newer one with another value', async () => {
  const { svc } = await setup();
  const first = await svc.runCheck('PC-1', { design, capture: broken() });
  const reviewed = first.result.deviations.find((d) => d.property === 'font-weight');
  const newer = broken();
  newer.elements.find((e) => e.text === 'Sign in to Atlas').font.weight = 800;
  const second = await svc.runCheck('PC-1', { design, capture: newer });
  assert.equal(second.result.deviations.find((d) => d.property === 'font-weight').signature, reviewed.signature, 'same finding, new value');
  await svc.accept({ issueKey: 'PC-1', signature: reviewed.signature, checkId: first.id, scope: 'issue', reason: 'Approved 700 in review' });
  const now = await svc.latest('PC-1');
  assert.equal(now.result.deviations.find((d) => d.property === 'font-weight').status, 'open', '800 was never approved');
});

test('an index with hundreds of findings per build is stored in chunks and pushes keep working', async () => {
  const kv = memoryKv();
  const svc = createService({ kv, jira: fakeJira(), now: () => 1_800_000_000_000 });
  const many = JSON.parse(JSON.stringify(clean));
  for (const e of many.elements) if (e.kind === 'text') e.font.family = 'Comic Sans MS';
  for (let i = 0; i < 25; i++) {
    const c = JSON.parse(JSON.stringify(many));
    c.elements.find((e) => e.text === 'Sign in to Atlas').font.size = 20 + i;
    await svc.runCheck('PC-1', { design, capture: c });
  }
  assert.equal((await svc.history('PC-1')).length, 20);
  assert.equal(typeof (await kv.get('issue:PC-1')).chunks, 'number');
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
  const idx = await svc.getIndex('PC-1');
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

test('two pushes at the same moment get different build numbers and both stay in history', async () => {
  const { svc } = await setup();
  const [a, b] = await Promise.all([svc.runCheck('PC-1', { design, capture: broken() }), svc.runCheck('PC-1', { design, capture: clean })]);
  assert.deepEqual([a.seq, b.seq].sort(), [1, 2]);
  const h = await svc.history('PC-1');
  assert.deepEqual(h.map((x) => x.seq).sort(), [1, 2]);
  assert.equal((await svc.activity('PC-1')).filter((x) => x.type === 'check').length, 2);
});

test('a push that cannot get the work item lock answers busy (503) and leaves nothing behind', async () => {
  const kv = memoryKv();
  const svc = createService({ kv, jira: fakeJira(), now: () => Date.now(), lockWaitMs: 50, sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 5))) });
  const { secret } = await svc.rotateSecret();
  const body = buildPushBody({ issue: 'PC-1', design, capture: broken() });
  let release;
  const held = svc.store.withLock('issue-PC-1', () => new Promise((r) => (release = r)));
  await new Promise((r) => setTimeout(r, 5));
  const r = await svc.ingest({ body, headers: Object.fromEntries(Object.entries(signedHeaders(secret, body)).map(([k, v]) => [k.toLowerCase(), [v]])) });
  release();
  await held;
  assert.equal(r.outputKey, 'busy');
  assert.equal([...kv._map.keys()].filter((k) => k.startsWith('inputs:') || k.startsWith('check:')).length, 0);
});

test('Figma links: design/file/proto/branch URLs, node ids in every spelling, duplicates', async () => {
  const { figmaLinksIn } = await import('../src/forge/service.js');
  const text = [
    'See https://www.figma.com/design/AbCdEfGhIjKlMnOp/Sign-in?node-id=12-34&t=x and',
    '"https://figma.com/file/AbCdEfGhIjKlMnOp/Sign-in?node-id=12%3A34"',
    'https://www.figma.com/proto/ZyXwVuTsRqPoNmLk/Flow',
    'https://www.figma.com/design/AbCdEfGhIjKlMnOp/branch/BrAnChKeY12345/Sign-in?node-id=5-6',
    'https://example.com/figma.com/design/NotAFigmaLink99',
    'https://www.figma.com/board/BoArDkEy123456/Brainstorm https://www.figma.com/slides/SlIdEkEy123456/Deck',
  ].join(' ');
  const links = figmaLinksIn(text);
  assert.deepEqual(links.map((l) => [l.fileKey, l.mainKey, l.nodeId]), [
    ['AbCdEfGhIjKlMnOp', 'AbCdEfGhIjKlMnOp', '12:34'],
    ['ZyXwVuTsRqPoNmLk', 'ZyXwVuTsRqPoNmLk', null],
    ['BrAnChKeY12345', 'AbCdEfGhIjKlMnOp', '5:6'],
  ]);
});

test('design check: matches, other frame, wrong file, no source, no link, sample', async () => {
  const { designLinkStatus } = await import('../src/forge/service.js');
  const links = [{ fileKey: 'FILEKEY12345', mainKey: 'FILEKEY12345', nodeId: '1:2' }];
  assert.equal(designLinkStatus({ fileKey: 'FILEKEY12345', nodeId: '1-2' }, links).status, 'matches');
  assert.equal(designLinkStatus({ fileKey: 'FILEKEY12345', nodeId: '9:9' }, links).status, 'other-frame');
  assert.equal(designLinkStatus({ fileKey: 'OTHERFILE999', nodeId: '1:2' }, links).status, 'mismatch');
  assert.equal(designLinkStatus({}, links).status, 'unverified');
  assert.equal(designLinkStatus({ fileKey: 'FILEKEY12345', nodeId: '1:2' }, []).status, 'unlinked');
  assert.equal(designLinkStatus({}, []).status, 'no-source');
  assert.equal(designLinkStatus({ fileKey: 'x' }, links, { sample: true }).status, 'sample');
  assert.equal(designLinkStatus({ fileKey: 'FILEKEY12345', nodeId: '7:7' }, [{ fileKey: 'FILEKEY12345', mainKey: 'FILEKEY12345', nodeId: null }]).status, 'matches');
});

function jiraWithLinks(byIssue) {
  const base = fakeJira(Object.keys(byIssue));
  return async (method, path, body) => {
    const d = path.match(/^\/rest\/api\/3\/issue\/([A-Z0-9-]+)\?fields=description,environment$/);
    if (method === 'GET' && d) {
      const desc = byIssue[d[1]]?.description;
      return desc === undefined ? { status: 404, json: null } : { status: 200, json: { fields: { description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: desc }] }] }, environment: null } } };
    }
    const r = path.match(/^\/rest\/api\/3\/issue\/([A-Z0-9-]+)\/remotelink$/);
    if (method === 'GET' && r) return { status: 200, json: (byIssue[r[1]]?.remote || []).map((url) => ({ object: { url, title: 'Design' } })) };
    return base(method, path, body);
  };
}

test('validator: work items with no result follow the admin rule (figma by default, allow, block)', async () => {
  const kv = memoryKv();
  const jira = jiraWithLinks({ 'PC-1': { description: 'Build https://www.figma.com/design/FILEKEY12345/X?node-id=1-2' }, 'PC-2': { description: 'No design here' }, 'PC-3': { description: '', remote: ['https://www.figma.com/file/FILEKEY12345/X'] } });
  const svc = createService({ kv, jira, now: () => 1_800_000_000_000 });
  assert.equal((await svc.validate({ issue: { key: 'PC-1' } })).result, false);
  assert.match((await svc.validate({ issue: { key: 'PC-1' } })).errorMessage, /links a Figma design but has no Press Check result yet/);
  assert.equal((await svc.validate({ issue: { key: 'PC-2' } })).result, true);
  assert.equal((await svc.validate({ issue: { key: 'PC-3' } })).result, false, 'remote link counts');
  await svc.saveConfig({ noCheck: 'allow' });
  assert.equal((await svc.validate({ issue: { key: 'PC-1' } })).result, true);
  await svc.saveConfig({ noCheck: 'block' });
  assert.equal((await svc.validate({ issue: { key: 'PC-2' } })).result, false);
  await assert.rejects(svc.saveConfig({ noCheck: 'sometimes' }), /noCheck/);
});

test('a pushed design from another Figma file blocks Done; the linked one does not', async () => {
  const kv = memoryKv();
  const jira = jiraWithLinks({ 'PC-1': { description: 'Design: https://www.figma.com/design/FILEKEY12345/Sign-in' }, 'PC-2': { description: 'Design: https://www.figma.com/design/FILEKEY12345/Sign-in' } });
  const svc = createService({ kv, jira, now: () => 1_800_000_000_000 });
  const wrong = await svc.runCheck('PC-1', { design: { ...design, source: { fileKey: 'SOMEOTHERFILE1', nodeId: '1:1' } }, capture: clean });
  assert.equal(wrong.result.fidelity, 100);
  assert.equal(wrong.gate.design, 'mismatch');
  assert.equal(wrong.gate.blocked, true);
  const v = await svc.validate({ issue: { key: 'PC-1' } });
  assert.equal(v.result, false);
  assert.match(v.errorMessage, /not the Figma file linked on this work item/);
  assert.equal((await svc.history('PC-1'))[0].blocked, true);
  assert.match((await svc.listDeviations({ issueKey: 'PC-1' })).text, /Done is also blocked because the pushed design is not the Figma file linked/);
  assert.match((await svc.recheckCommand({ issueKey: 'PC-1' })).designCommand, /figma FILEKEY12345 <frame node id> --out design\.json/);
  const right = await svc.runCheck('PC-2', { design: { ...design, source: { fileKey: 'FILEKEY12345', nodeId: '1:1' } }, capture: clean });
  assert.equal(right.gate.design, 'matches');
  assert.equal(right.gate.blocked, false);
  assert.equal((await svc.validate({ issue: { key: 'PC-2' } })).result, true);
});

test('"Done locked" only once the validator has run for the project', async () => {
  const { svc } = await setup();
  await svc.runCheck('PC-1', { design, capture: broken() });
  assert.equal((await svc.panelState('PC-1')).gateActive, false);
  await svc.validate({ issue: { key: 'PC-1' } });
  assert.equal((await svc.panelState('PC-1')).gateActive, true);
  assert.equal((await svc.sheet('PC-1')).gateActive, true);
});

test('a "sample" flag in a pushed design does not skip the design check', async () => {
  const kv = memoryKv();
  const jira = jiraWithLinks({ 'PC-1': { description: 'https://www.figma.com/design/FILEKEY12345/X' } });
  const svc = createService({ kv, jira, now: () => 1_800_000_000_000 });
  const rec = await svc.runCheck('PC-1', { design: { ...design, source: { fileKey: 'SAMPLE', nodeId: '1:1', sample: 'sign-in' } }, capture: clean, source: 'cli' });
  assert.equal(rec.gate.design, 'mismatch');
  assert.equal(rec.gate.blocked, true);
});

test('a lock left behind by a crashed update is taken over once it is stale', async () => {
  const kv = memoryKv();
  const store = createStore(kv);
  let t = 1_000_000;
  await kv.set('lock:issue-PC-1', { token: 'dead', at: t });
  t += 61_000;
  let ran = false;
  await store.withLock('issue-PC-1', async () => (ran = true), { now: () => t, sleep: async () => {} });
  assert.equal(ran, true);
  assert.equal(await kv.get('lock:issue-PC-1'), undefined, 'released afterwards');
});

test('a failing store makes the lock wait and give up, not spin', async () => {
  const kv = memoryKv();
  const store = createStore(kv);
  let t = 0;
  let writes = 0;
  let sleeps = 0;
  const set = kv.set.bind(kv);
  kv.set = async (k, v, o) => {
    if (k.startsWith('lock:')) {
      writes++;
      throw new Error('429 Too Many Requests');
    }
    return set(k, v, o);
  };
  await assert.rejects(
    store.withLock('issue-PC-1', async () => {}, { now: () => t, sleep: async (ms) => { sleeps++; t += ms; }, waitMs: 2000 }),
    (e) => e instanceof LockBusyError,
  );
  assert.ok(writes < 60, `${writes} writes`);
  assert.ok(sleeps >= writes - 1, 'every retry waited');
});

test('two callers taking over the same stale lock never both hold it', async () => {
  const base = memoryKv();
  await base.set('lock:issue-PC-1', { token: 'crashed-holder', at: 0 }); // its holder died long ago
  // Reads take a little time, as over the network, so both callers see the stale lock before either acts.
  const kv = { ...base, async get(k) { const v = await base.get(k); await new Promise((r) => setTimeout(r, 10)); return v; } };
  const store = createStore(kv);
  let inside = 0;
  let most = 0;
  const work = async () => {
    inside++;
    most = Math.max(most, inside);
    await new Promise((r) => setTimeout(r, 50));
    inside--;
  };
  const opts = { now: () => 1_000_000, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };
  await Promise.all([store.withLock('issue-PC-1', work, opts), store.withLock('issue-PC-1', work, opts)]);
  assert.equal(most, 1);
});

test('a takeover whose delete fails once does not leave the lock stuck', async () => {
  const base = memoryKv();
  await base.set('lock:issue-PC-1', { token: 'crashed', at: 0 });
  let failDeletes = 1;
  const kv = { ...base, async delete(k) { if (k === 'lock:issue-PC-1' && failDeletes-- > 0) throw new Error('KVS 503'); return base.delete(k); } };
  const store = createStore(kv);
  let t = 1_000_000;
  const opts = { now: () => (t += 50), sleep: async () => {}, waitMs: 20_000 };
  assert.equal(await store.withLock('issue-PC-1', async () => 'ran', opts), 'ran');
  t += 60_000;
  assert.equal(await store.withLock('issue-PC-1', async () => 'ran', opts), 'ran');
});

test('accept and undo act on the build the person is looking at; the gate note follows the latest build', async () => {
  const { svc } = await setup();
  const mk = (w) => {
    const c = JSON.parse(JSON.stringify(clean));
    c.elements.find((e) => e.text === 'Sign in to Atlas').font.weight = w;
    return c;
  };
  const b1 = await svc.runCheck('PC-1', { design, capture: mk(700), source: 'cli' });
  const sig = b1.result.deviations.find((d) => d.property === 'font-weight').signature;
  const b2 = await svc.runCheck('PC-1', { design, capture: mk(800), source: 'cli' });
  await svc.accept({ issueKey: 'PC-1', signature: sig, reason: 'bold title approved', scope: 'issue', checkId: b1.id, accountId: 'u1' });
  await svc.accept({ issueKey: 'PC-1', signature: sig, reason: 'extra bold approved', scope: 'issue', checkId: b2.id, accountId: 'u1' });
  const status = async (id) => (await svc.latest('PC-1', id)).result.deviations.find((d) => d.signature === sig).status;
  await svc.unaccept({ issueKey: 'PC-1', signature: sig, checkId: b1.id, accountId: 'u1' });
  assert.deepEqual([await status(b1.id), await status(b2.id)], ['open', 'accepted'], 'undo on build 1 leaves build 2 alone');
  // The latest build is clean, so Done is open; accepting on an older build must not log "gate open" again.
  await svc.runCheck('PC-1', { design, capture: clean, source: 'cli' });
  const opens = async () => (await svc.activity('PC-1')).filter((a) => a.type === 'gate-open').length;
  const before = await opens();
  await svc.accept({ issueKey: 'PC-1', signature: sig, reason: 'bold title approved again', scope: 'issue', checkId: b1.id, accountId: 'u1' });
  assert.equal(await opens(), before);
});

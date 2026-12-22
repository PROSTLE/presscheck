// Local preview of the Custom UI with real data and no Atlassian site:
//   npm run preview  ->  http://127.0.0.1:4320/jira/?issue=PC-1   (panel inside a Jira-like page)
// The server runs the real service (src/forge/service.js) on in-memory storage, loads the three sample
// work items (PC-1..PC-3), serves preview builds of ui/* where @forge/bridge is replaced by
// ui/dev/bridge-mock.js, streams realtime events over SSE, and accepts signed pushes at /__webtrigger
// exactly like the Forge web trigger (scripts/demo-agent.mjs uses it).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { buildApps, root } from './ui-lib.mjs';
import { createService } from '../src/forge/service.js';
import { memoryKv } from '../src/forge/store.js';
import { loadSamples, applyFixedBuild, labData, labScreens } from '../src/forge/samples.js';

const outDir = path.join(root, '.preview');
const port = Number(process.env.PORT || 4320);
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.txt': 'text/plain' };

export async function buildPreview() {
  await buildApps({ outDir, dev: true, alias: { '@forge/bridge': path.join(root, 'ui/dev/bridge-mock.js') } });
  fs.mkdirSync(path.join(outDir, 'jira'), { recursive: true });
  fs.copyFileSync(path.join(root, 'ui/dev/jira.html'), path.join(outDir, 'jira', 'index.html'));
}

export async function startPreview({ listen = true, secret = process.env.PRESSCHECK_SECRET } = {}) {
  await buildPreview();
  const kv = memoryKv();
  let n = 1;
  const issues = new Map();
  const jira = async (method, p, body) => {
    if (method === 'GET' && p.includes('/issuetypes')) return { status: 200, json: { issueTypes: [{ id: '1', name: 'Story', subtask: false }] } };
    if (method === 'POST' && p === '/rest/api/3/issue') {
      const key = `${body.fields.project.key}-${n++}`;
      issues.set(key, body.fields.summary);
      return { status: 201, json: { key } };
    }
    if (method === 'GET' && p.startsWith('/rest/api/3/issue/')) {
      const key = decodeURIComponent(p.split('/')[5].split('?')[0]);
      return { status: issues.has(key) ? 200 : 404, json: { fields: { summary: issues.get(key) } } };
    }
    return { status: 404, json: null };
  };
  const clients = new Map(); // channel -> Set(res)
  const publish = async (channel, payload) => {
    for (const res of clients.get(channel) || []) res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };
  const svc = createService({ kv, jira, publish, webTriggerUrl: async () => `http://127.0.0.1:${port}/__webtrigger` });
  await loadSamples(svc, jira, 'PC');
  // The local Jira page has the Press Check validator on its Done transition ("Move to Done" calls the real
  // validator below), so the gate counts as active for project PC, as it would after its first run on a site.
  await svc.markGateActive('PC');
  if (secret) await svc.store.setSecret('webtrigger-secret', secret);
  else secret = (await svc.rotateSecret()).secret;
  fs.writeFileSync(path.join(outDir, 'secret.txt'), secret);

  const key = (context, payload) => payload?.issueKey || context.extension.issue.key;
  const handlers = {
    panelState: ({ context }) => svc.panelState(context.extension.issue.key),
    sheet: async ({ payload, context }) => {
      const k = key(context, payload);
      const d = await svc.sheet(k, payload.checkId);
      return d && { ...d, summary: issues.get(k) || null };
    },
    image: ({ payload, context }) => svc.image(key(context, payload), payload.checkId, payload.which),
    inputs: ({ payload, context }) => svc.inputs(key(context, payload), payload.checkId),
    designTree: ({ payload, context }) => svc.designTree(key(context, payload), payload.checkId),
    history: ({ payload, context }) => svc.history(key(context, payload)),
    diff: ({ payload, context }) => svc.diff(key(context, payload), payload.from, payload.to),
    activity: ({ payload, context }) => svc.activity(key(context, payload)),
    labScreens: () => labScreens(),
    labData: ({ payload }) => labData(payload.name),
    accept: ({ payload, context }) => svc.accept({ ...payload, issueKey: key(context, payload), accountId: 'preview-user' }),
    unaccept: ({ payload, context }) => svc.unaccept({ ...payload, issueKey: key(context, payload), accountId: 'preview-user' }),
    recheck: async ({ context }) => {
      await svc.recheck(context.extension.issue.key);
      return svc.panelState(context.extension.issue.key);
    },
    applyFixedBuild: async ({ context }) => {
      await applyFixedBuild(svc, context.extension.issue.key);
      return svc.panelState(context.extension.issue.key);
    },
    // The Done transition of the local Jira page: runs the real workflow validator.
    transitionDone: ({ payload, context }) => svc.validate({ issue: { key: key(context, payload) } }),
    adminState: async () => ({ ...(await svc.adminState()), projects: [{ key: 'PC', name: 'Press Check demo' }] }),
    rotateSecret: () => svc.rotateSecret(),
    saveConfig: ({ payload }) => svc.saveConfig(payload),
    loadSamples: ({ payload }) => loadSamples(svc, jira, payload.projectKey),
  };
  // What an agent's MCP calls do, for the scripted demo agent.
  const tools = {
    'list-deviations': (p) => svc.listDeviations({ issueKey: p.issueKey, via: 'mcp' }),
    'get-design-spec': (p) => svc.designSpec({ issueKey: p.issueKey, deviationId: p.deviationId, via: 'mcp' }),
    'get-recheck-command': (p) => svc.recheckCommand({ issueKey: p.issueKey, via: 'mcp' }),
  };
  const readBody = async (req) => {
    let body = '';
    for await (const c of req) body += c;
    return body;
  };
  const STATUS = { accepted: 200, unauthorized: 401, 'bad-request': 400, 'not-found': 404, 'too-large': 413, busy: 503, error: 500 };

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    if (req.method === 'POST' && url.pathname.startsWith('/__invoke/')) {
      const name = url.pathname.slice('/__invoke/'.length);
      try {
        const data = await handlers[name](JSON.parse(await readBody(req)));
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true, data }));
      } catch (e) {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: false, error: e.message }));
      }
      return;
    }
    if (req.method === 'POST' && url.pathname === '/__webtrigger') {
      const body = await readBody(req);
      const headers = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, [].concat(v)]));
      const r = await svc.ingest({ body, headers });
      res.writeHead(STATUS[r.outputKey] || 500, { 'content-type': 'application/json' }).end(JSON.stringify({ result: r.outputKey, ...(r.reason ? { reason: r.reason } : {}) }));
      return;
    }
    if (req.method === 'POST' && url.pathname.startsWith('/__mcp/')) {
      const t = tools[url.pathname.slice('/__mcp/'.length)];
      const out = t ? await t(JSON.parse(await readBody(req))) : { error: 'unknown tool' };
      res.writeHead(t ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify(out));
      return;
    }
    if (url.pathname === '/__realtime') {
      const ch = url.searchParams.get('channel');
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
      res.write(': connected\n\n');
      if (!clients.has(ch)) clients.set(ch, new Set());
      clients.get(ch).add(res);
      req.on('close', () => clients.get(ch).delete(res));
      return;
    }
    if (url.pathname === '/') {
      res.writeHead(302, { location: '/jira/?issue=PC-1' }).end();
      return;
    }
    // Resolve inside outDir with the platform's separator (Windows uses '\\', so a trailing '/' check isn't enough).
    let file = path.resolve(outDir, '.' + decodeURIComponent(url.pathname));
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
    const inside = file === path.resolve(outDir) || file.startsWith(path.resolve(outDir) + path.sep);
    if (!inside || !fs.existsSync(file) || !fs.statSync(file).isFile() || file.endsWith('secret.txt')) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(fs.readFileSync(file));
  });
  if (listen) await new Promise((r) => server.listen(port, '127.0.0.1', r));
  return { server, svc, secret, origin: `http://127.0.0.1:${port}`, close: () => new Promise((r) => { for (const set of clients.values()) for (const c of set) c.end(); server.close(r); }) };
}

if (process.argv[1] && process.argv[1].endsWith('preview.mjs')) {
  const { origin } = await startPreview();
  console.log(`Press Check preview with sample work items PC-1, PC-2, PC-3:\n  ${origin}/jira/?issue=PC-1        issue panel in a Jira-like page\n  ${origin}/admin/?module=presscheck-admin\n  Signed pushes: POST ${origin}/__webtrigger (secret in .preview/secret.txt)\n  Live demo:     node scripts/demo-agent.mjs PC-1`);
}

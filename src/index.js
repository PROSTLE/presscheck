// Forge entry points. Thin adapters around src/forge/service.js.
import resolverModule from '@forge/resolver';
import api, { assumeTrustedRoute, webTrigger } from '@forge/api';
import { kvs } from '@forge/kvs';
import { publishGlobal } from '@forge/realtime';
import { createService, UserError, actionIssueKey } from './forge/service.js';
import { loadSamples, applyFixedBuild, labData, labScreens } from './forge/samples.js';

const WEBTRIGGER_KEY = 'presscheck-ingest';

async function call(asWho, method, path, body) {
  const res = await asWho.requestJira(assumeTrustedRoute(path), {
    method,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

const jiraAsApp = (method, path, body) => call(api.asApp(), method, path, body);
// Realtime: a web trigger has no UI context, so events go out with publishGlobal. They carry no work-item data,
// only "re-read now"; the UI re-reads through the permission-checked resolvers below.
const publish = (channel, payload) => publishGlobal(channel, payload);
const service = () => createService({ kv: kvs, jira: jiraAsApp, publish, webTriggerUrl: () => webTrigger.getUrl(WEBTRIGGER_KEY) });

/** The signed-in user must be able to see the work item; app storage is read as the app. */
async function assertCanView(issueKey) {
  if (!/^[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,8}$/.test(issueKey || '')) throw new UserError('Invalid work item key.');
  const res = await call(api.asUser(), 'GET', `/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=summary`);
  if (res.status !== 200) throw new UserError('You do not have access to this work item.');
  return res.json?.fields?.summary || null;
}
async function assertCanEdit(issueKey) {
  const res = await call(api.asUser(), 'GET', `/rest/api/3/mypermissions?issueKey=${encodeURIComponent(issueKey)}&permissions=EDIT_ISSUES`);
  if (res.status !== 200 || !res.json?.permissions?.EDIT_ISSUES?.havePermission) throw new UserError('You need permission to edit this work item.');
}
async function assertAdmin(context) {
  if (context?.moduleKey !== 'presscheck-admin') throw new UserError('Only available on the Press Check admin page.');
  const res = await call(api.asUser(), 'GET', '/rest/api/3/mypermissions?permissions=ADMINISTER');
  if (res.status !== 200 || !res.json?.permissions?.ADMINISTER?.havePermission) throw new UserError('Jira administrators only.');
}

const issueFrom = (context, payload) => context?.extension?.issue?.key || payload?.issueKey;

const safe = (fn) => async (req) => {
  try {
    return { ok: true, data: await fn(req) };
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    console.error('Press Check resolver error', e);
    return { ok: false, error: 'Something went wrong in Press Check. Check the app logs.' };
  }
};

// The CommonJS package exposes its constructor under .default to native ESM.
const Resolver = resolverModule.default ?? resolverModule;
const resolver = new Resolver();
resolver.define(
  'panelState',
  safe(async ({ context, payload }) => {
    const key = issueFrom(context, payload);
    await assertCanView(key);
    return service().panelState(key);
  }),
);
resolver.define(
  'sheet',
  safe(async ({ context, payload }) => {
    const key = issueFrom(context, payload);
    const summary = await assertCanView(key);
    const data = await service().sheet(key, payload?.checkId);
    return data && { ...data, summary };
  }),
);
// Read-only views of one work item's checks: each re-checks that the signed-in user can see the work item.
const viewer = (fn) =>
  safe(async ({ context, payload }) => {
    const key = issueFrom(context, payload);
    await assertCanView(key);
    return fn(service(), key, payload || {});
  });
resolver.define('image', viewer((svc, key, p) => svc.image(key, p.checkId, p.which)));
resolver.define('inputs', viewer((svc, key, p) => svc.inputs(key, p.checkId)));
resolver.define('designTree', viewer((svc, key, p) => svc.designTree(key, p.checkId)));
resolver.define('history', viewer((svc, key) => svc.history(key)));
resolver.define('diff', viewer((svc, key, p) => svc.diff(key, p.from, p.to)));
resolver.define('activity', viewer((svc, key) => svc.activity(key)));
resolver.define('labScreens', safe(async () => labScreens()));
resolver.define('labData', safe(async ({ payload }) => labData(payload?.name)));
resolver.define(
  'accept',
  safe(async ({ context, payload }) => {
    const key = issueFrom(context, payload);
    await assertCanEdit(key);
    return service().accept({ issueKey: key, signature: payload.signature, reason: payload.reason, scope: payload.scope, accountId: context.accountId, checkId: typeof payload.checkId === 'string' ? payload.checkId : undefined });
  }),
);
resolver.define(
  'unaccept',
  safe(async ({ context, payload }) => {
    const key = issueFrom(context, payload);
    await assertCanEdit(key);
    return service().unaccept({ issueKey: key, signature: payload.signature, accountId: context.accountId, checkId: typeof payload.checkId === 'string' ? payload.checkId : undefined });
  }),
);
resolver.define(
  'recheck',
  safe(async ({ context, payload }) => {
    const key = issueFrom(context, payload);
    await assertCanEdit(key);
    await service().recheck(key);
    return service().panelState(key);
  }),
);
resolver.define(
  'applyFixedBuild',
  safe(async ({ context, payload }) => {
    const key = issueFrom(context, payload);
    await assertCanEdit(key);
    const svc = service();
    await applyFixedBuild(svc, key);
    return svc.panelState(key);
  }),
);
resolver.define(
  'adminState',
  safe(async ({ context }) => {
    await assertAdmin(context);
    const projects = await jiraAsApp('GET', '/rest/api/3/project/search?maxResults=50&orderBy=name');
    return { ...(await service().adminState()), projects: (projects.json?.values || []).map((p) => ({ key: p.key, name: p.name })) };
  }),
);
resolver.define(
  'rotateSecret',
  safe(async ({ context }) => {
    await assertAdmin(context);
    return service().rotateSecret();
  }),
);
resolver.define(
  'saveConfig',
  safe(async ({ context, payload }) => {
    await assertAdmin(context);
    return service().saveConfig(payload);
  }),
);
resolver.define(
  'loadSamples',
  safe(async ({ context, payload }) => {
    await assertAdmin(context);
    return loadSamples(service(), jiraAsApp, payload.projectKey);
  }),
);
export const handler = resolver.getDefinitions();

// Web trigger (static responses, so the app stays eligible for Runs on Atlassian).
export async function ingest(event) {
  const r = await service().ingest(event);
  if (r.reason) console.warn(`Press Check ingest ${r.outputKey}: ${r.reason}`);
  return { outputKey: r.outputKey };
}

// Workflow validator: block the transition while blocking deviations are open.
export async function validate(payload) {
  return service().validate(payload);
}

// Rovo actions and MCP tools. Who is asking comes from the platform context, never from model-written input.
// Which work item: the one named in the action's required issueKey input wins over the work item the chat
// happens to be open on (before, "accept dev-1 on PC-2" asked from PC-1 changed PC-1). Access is checked as
// the user either way.
async function actionIssue(payload) {
  const key = actionIssueKey(payload);
  await assertCanView(key);
  return key;
}
const action = (fn) => async (payload) => {
  try {
    return await fn(payload);
  } catch (e) {
    return { error: e instanceof UserError ? e.message : 'Press Check could not complete this action.' };
  }
};
// Rovo actions get context.jira from the Rovo chat; MCP tool calls come from an external coding agent.
const via = (p) => (p?.context?.jira ? 'rovo' : 'mcp');
export const listDeviations = action(async (p) => service().listDeviations({ issueKey: await actionIssue(p), via: via(p) }));
export const getDesignSpec = action(async (p) => service().designSpec({ issueKey: await actionIssue(p), deviationId: p.deviationId, via: via(p) }));
export const getRecheckCommand = action(async (p) => service().recheckCommand({ issueKey: await actionIssue(p), via: via(p) }));
export const acceptDeviation = action(async (p) => {
  const key = await actionIssue(p);
  await assertCanEdit(key);
  const svc = service();
  const rec = await svc.latest(key);
  const dev = rec?.result.deviations.find((d) => d.id === p.deviationId);
  if (!dev) throw new UserError(`No deviation ${p.deviationId} on ${key}.`);
  return svc.accept({ issueKey: key, signature: dev.signature, reason: p.reason, scope: p.scope === 'always' ? 'always' : 'issue', accountId: p.context?.accountId, via: via(p) });
});

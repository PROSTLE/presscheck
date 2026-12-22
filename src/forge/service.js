// Press Check app logic, independent of Forge so it can be tested with fakes.
// deps: { kv, jira(method, path, body?) -> { status, json }, now(), webTriggerUrl() }
import { createHash } from 'node:crypto';
import { check, normalizeFigma, toHex, DEFAULT_TOLERANCES } from '../core/index.js';
import { verify } from '../shared/signing.js';
import { sha256Hex, resultFingerprint } from '../shared/digest.js';
import { spacingFixTarget, spacingFixCss } from '../shared/fixtarget.js';
import { ENGINE } from '../generated/engine.js';
import { createStore, LockBusyError } from './store.js';
import { buildDiff } from './builddiff.js';
import { aspectOf } from '../../ui/shared/format.js'; // plain JS, no React: the same words as the panel

const MAX_HISTORY = 20;
const MAX_ACTIVITY = 60;
const SECRET_KEY = 'webtrigger-secret';
const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,8}$/;

/**
 * Which work item a Rovo action or MCP tool call is about: the issueKey input when it is a valid key (a
 * required input, so it is the work item the request is about), otherwise the work item the chat is open on.
 * Who is asking always comes from the platform context; the caller checks access as that person.
 */
export function actionIssueKey(payload) {
  const input = typeof payload?.issueKey === 'string' ? payload.issueKey.trim().toUpperCase() : '';
  return ISSUE_KEY_RE.test(input) ? input : payload?.context?.jira?.issueKey;
}

export class UserError extends Error {}
export { LockBusyError };

// The engine signature groups related findings across builds. An approval is
// narrower and applies only to the same design, expected and observed values.
// Use a fixed-length identifier since Forge keys cannot contain arbitrary text.
function approvalId(rec, d) {
  const design = rec.design.fileKey ? ['file', rec.design.fileKey] : ['snapshot', rec.fingerprints.design];
  return createHash('sha256').update(JSON.stringify([design, d.signature, d.expected, d.actual, d.severity])).digest('hex');
}

// Figma design links on a work item (description, environment, remote links); FigJam boards, Slides and
// Make links are not designs and are ignored. Branch URLs use the branch key,
// which is also what the Figma API (and so the CLI) uses as the file key for a branch.
const FIGMA_URL_RE = /https?:\/\/(?:www\.)?figma\.com\/(?:file|design|proto)\/([0-9A-Za-z]{10,128})(?:\/[^\s"'<>\\?#]*)?(?:\?[^\s"'<>\\#]*)?/g;
export const normNodeId = (v) => (v ? String(v).replace(/%3A/gi, ':').replace(/^(\d+)-(\d+)$/, '$1:$2') : null);
export function figmaLinksIn(text) {
  const out = [];
  const seen = new Set();
  for (const m of String(text || '').matchAll(FIGMA_URL_RE)) {
    const url = m[0];
    const branch = (url.match(/\/branch\/([0-9A-Za-z]{10,128})/) || [])[1] || null;
    const node = (url.match(/[?&]node-id=([0-9]+(?:-|:|%3A)[0-9]+)/i) || [])[1] || null;
    const link = { fileKey: branch || m[1], mainKey: m[1], nodeId: normNodeId(node), url: url.slice(0, 300) };
    const k = `${link.fileKey}|${link.nodeId}`;
    if (!seen.has(k)) {
      seen.add(k);
      out.push(link);
    }
  }
  return out;
}

/** Whether the pushed design is the Figma frame the work item links to. mismatch/unverified block Done. */
export function designLinkStatus(pushed, links, { sample = false } = {}) {
  if (sample) return { status: 'sample', pushed: null, linked: [] };
  const p = pushed?.fileKey ? { fileKey: pushed.fileKey, nodeId: normNodeId(pushed.nodeId) } : null;
  if (!links.length) return { status: p ? 'unlinked' : 'no-source', pushed: p, linked: [] };
  if (!p) return { status: 'unverified', pushed: null, linked: links };
  const sameFile = links.filter((l) => l.fileKey === p.fileKey || l.mainKey === p.fileKey);
  if (!sameFile.length) return { status: 'mismatch', pushed: p, linked: links };
  // A link to the whole file, or to the same node, confirms the frame. A link to another node of the same
  // file may be a page or section that contains it, so that is reported but does not block.
  const frame = sameFile.some((l) => !l.nodeId || l.nodeId === p.nodeId);
  return { status: frame ? 'matches' : 'other-frame', pushed: p, linked: links };
}
export const DESIGN_BLOCKS = new Set(['mismatch', 'unverified']);

/** Realtime channel for one work item. The event only says "something changed"; data is always re-read through a permission-checked resolver. */
export const channelFor = (issueKey) => `presscheck-${issueKey}`;

const clip = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);
/** Optional context a pusher may attach (CLI flags / git). Never trusted for anything but display. */
export function cleanMeta(m) {
  if (!m || typeof m !== 'object') return null;
  const out = {
    commit: typeof m.commit === 'string' && /^[0-9a-f]{7,40}$/i.test(m.commit) ? m.commit.slice(0, 12).toLowerCase() : null,
    branch: clip(m.branch, 80),
    agent: clip(m.agent, 60),
    note: clip(m.note, 200),
  };
  return Object.values(out).some(Boolean) ? out : null;
}

function randomId() {
  const b = new Uint8Array(6);
  globalThis.crypto.getRandomValues(b);
  return Buffer.from(b).toString('hex');
}

export function createService(deps) {
  const store = createStore(deps.kv);
  const now = deps.now || (() => Date.now());
  const jira = deps.jira;
  const iso = () => new Date(now()).toISOString();
  const lockOpts = { now, ...(deps.sleep ? { sleep: deps.sleep } : {}), ...(deps.lockWaitMs ? { waitMs: deps.lockWaitMs } : {}) };
  /** Serialises read-modify-write updates of one work item's index (two pushes can arrive together). */
  const withIssueLock = (issueKey, fn) => store.withLock(`issue-${issueKey}`, fn, lockOpts);

  async function publish(issueKey, event) {
    if (!deps.publish) return;
    try {
      await deps.publish(channelFor(issueKey), event);
    } catch {
      // Live updates are best-effort; the UI also polls.
    }
  }

  async function logActivity(issueKey, entry) {
    const key = `activity:${issueKey}`;
    const at = iso();
    await store.withLock(`activity-${issueKey}`, async () => {
      const list = (await store.get(key)) || [];
      list.push({ at, ...entry });
      while (list.length > MAX_ACTIVITY) list.shift();
      await store.set(key, list);
    }, lockOpts);
    await publish(issueKey, { type: entry.type, checkId: entry.checkId || null, at });
  }

  /** Change one work item's index under its lock (used by the sample project). */
  async function updateIndex(issueKey, mutate) {
    return withIssueLock(issueKey, async () => {
      const idx = await issueIndex(issueKey);
      const next = mutate(idx) || idx;
      await writeIndex(issueKey, next);
      return next;
    });
  }

  async function config() {
    // noCheck: what the validator does with a work item that has no Press Check result yet.
    //   'figma' (default) blocks it only when the work item links a Figma design; 'allow'; 'block'.
    return { tolerances: { ...DEFAULT_TOLERANCES }, gate: 'blocking', noCheck: 'figma', ...(await store.get('config')) };
  }

  // The index holds a summary of each of the last 20 checks, which can outgrow one KVS value (240 KiB) on
  // pages with hundreds of findings, so it is stored chunked like results. A plain value from before is
  // still read. (Before, pushes failed for good once the index passed the limit.)
  async function readIndexValue(issueKey) {
    const v = await store.get(`issue:${issueKey}`);
    if (v && typeof v.chunks === 'number' && !Array.isArray(v.checks)) return store.getBig(`issue:${issueKey}`);
    return v || null;
  }
  const writeIndex = (issueKey, idx) => store.putBig(`issue:${issueKey}`, idx);

  async function issueIndex(issueKey) {
    const idx = (await readIndexValue(issueKey)) || { issueKey, checks: [], sample: null };
    idx.summaries = idx.summaries || {};
    idx.seq = idx.seq || idx.checks.length;
    return idx;
  }

  async function acceptancesFor(issueKey, signatures, cache = new Map()) {
    // Read in parallel groups instead of one KVS call after another: a page with hundreds of findings used
    // to need thousands of sequential reads for one panel load.
    const todo = [...new Set(signatures)].filter((sig) => !cache.has(sig));
    for (let i = 0; i < todo.length; i += 16) {
      await Promise.all(
        todo.slice(i, i + 16).map(async (sig) => {
          const [own, shared] = await Promise.all([store.get(`accept:${issueKey}:${sig}`), store.get(`accept:global:${sig}`)]);
          cache.set(sig, own || shared || null);
        }),
      );
    }
    const out = new Map();
    for (const sig of signatures) if (cache.get(sig)) out.set(sig, cache.get(sig));
    return out;
  }

  /** Attach status (open / accepted / consequence) and the gate decision to a stored check. */
  async function withStatus(rec) {
    const sigs = rec.result.deviations.map((d) => approvalId(rec, d));
    const acc = await acceptancesFor(rec.issueKey, sigs);
    const cfg = await config();
    const counts = { blocking: 0, noticeable: 0, cosmetic: 0, accepted: 0, consequences: 0 };
    const deviations = rec.result.deviations.map((d, i) => {
      let status = 'open';
      if (d.consequenceOf) status = 'consequence';
      else if (acc.has(sigs[i])) status = 'accepted';
      if (status === 'open') counts[d.severity]++;
      if (status === 'accepted') counts.accepted++;
      if (status === 'consequence') counts.consequences++;
      const fixTarget = spacingFixTarget(d, rec.result.matches);
      const fixCss = spacingFixCss(d, fixTarget);
      return { ...d, status, acceptance: acc.get(sigs[i]) || null, ...(fixCss ? { fixCss, fixTarget } : {}) };
    });
    const gateSeverities = cfg.gate === 'noticeable' ? ['blocking', 'noticeable'] : ['blocking'];
    const openGate = deviations.filter((d) => d.status === 'open' && gateSeverities.includes(d.severity));
    const design = rec.designLink?.status || null;
    const designBlocked = DESIGN_BLOCKS.has(design);
    return { ...rec, result: { ...rec.result, deviations }, counts, gate: { blocked: openGate.length > 0 || designBlocked, open: openGate.length, severities: gateSeverities, design, designBlocked } };
  }

  async function issueExists(issueKey) {
    const res = await jira('GET', `/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=summary`);
    return res.status === 200;
  }

  /** Figma links in the work item's description, environment and remote links (read as the app). */
  async function figmaLinksFor(issueKey) {
    const k = encodeURIComponent(issueKey);
    const [issue, remote] = await Promise.all([jira('GET', `/rest/api/3/issue/${k}?fields=description,environment`), jira('GET', `/rest/api/3/issue/${k}/remotelink`)]);
    if (issue.status !== 200) throw new Error(`Could not read ${issueKey} (${issue.status})`);
    const remoteText = remote.status === 200 && Array.isArray(remote.json) ? JSON.stringify(remote.json.map((l) => [l?.object?.url, l?.object?.title])) : '';
    return figmaLinksIn(`${JSON.stringify(issue.json?.fields || {})} ${remoteText}`);
  }

  const projectOf = (issueKey) => String(issueKey).split('-')[0];
  const GATE_FRESH_MS = 30 * 24 * 3600 * 1000;
  /** The validator ran for this project, so it is on a workflow there and really blocks Done. */
  async function markGateActive(projectKey) {
    const key = `gate-seen:${projectKey}`;
    const seen = await store.get(key);
    if (!seen || now() - seen > 3600 * 1000) await store.set(key, now());
  }
  async function gateActive(issueKey) {
    const seen = await store.get(`gate-seen:${projectOf(issueKey)}`);
    return typeof seen === 'number' && now() - seen < GATE_FRESH_MS;
  }

  /** Gate decision for a list of root deviations ([approvalId, severity]) under the current acceptances. */
  async function gateFor(issueKey, sigs, cache) {
    const cfg = await config();
    const gateSeverities = cfg.gate === 'noticeable' ? ['blocking', 'noticeable'] : ['blocking'];
    const acc = await acceptancesFor(issueKey, sigs.map((x) => x[0]), cache);
    const open = sigs.filter(([sig]) => !acc.has(sig));
    return { open: open.length, accepted: sigs.length - open.length, blocking: open.filter(([, sev]) => gateSeverities.includes(sev)).length };
  }

  /** Compare a design with a capture and store the result on the work item. */
  async function runCheck(issueKey, { design, capture, screenshot, designImage, source, provenance, meta, trustedSample = false }) {
    if (!ISSUE_KEY_RE.test(issueKey)) throw new UserError(`"${issueKey}" is not a Jira work item key`);
    const cfg = await config();
    const result = check(design, capture, { tolerances: cfg.tolerances });
    const id = `${now().toString(36)}-${randomId()}`;
    const dmeta = design.source || {};
    const [designHash, captureHash, resultHash] = await Promise.all([sha256Hex(JSON.stringify(design)), sha256Hex(JSON.stringify(capture)), resultFingerprint(result)]);
    // A design counts as a sample only when the app itself attached it (trustedSample, from samples.js), or
    // when a push for one of the app's own sample work items carries that sample's design. A "sample" flag in
    // an arbitrary pushed design is ignored, so it can't skip the check against the work item's Figma link.
    const idx0 = await issueIndex(issueKey);
    const isSample = !!dmeta.sample && (trustedSample || (idx0.sample?.name === dmeta.sample && dmeta.fileKey === 'SAMPLE'));
    let links = [];
    let linkError = null;
    if (!isSample) {
      try {
        links = await figmaLinksFor(issueKey);
      } catch (e) {
        linkError = e.message;
      }
    }
    const designLink = linkError ? { status: 'unknown', pushed: null, linked: [], error: linkError } : designLinkStatus({ fileKey: dmeta.fileKey, nodeId: dmeta.nodeId }, links, { sample: isSample });
    // Values keyed by this check's own id first: nothing points at them until the index does.
    const own = [`inputs:${id}`, ...(screenshot ? [`img:${id}:build`] : []), ...(designImage ? [`img:${id}:design`] : [])];
    await store.putBig(`inputs:${id}`, { design, capture });
    if (screenshot) await store.putBig(`img:${id}:build`, screenshot);
    if (designImage) await store.putBig(`img:${id}:design`, designImage);
    let rec;
    let before;
    try {
      await withIssueLock(issueKey, async () => {
        before = await latest(issueKey);
        const idx = await issueIndex(issueKey);
        idx.seq += 1;
        rec = {
          id,
          seq: idx.seq,
          issueKey,
          createdAt: iso(),
          source: source || 'cli',
          provenance: provenance || { signed: false, method: source || 'unknown' },
          meta: cleanMeta(meta),
          design: {
            name: result.frame?.name || design.name || 'Design',
            file: design.name || null,
            fileKey: dmeta.fileKey || null,
            nodeId: dmeta.nodeId || null,
            version: design.version || null,
            lastModified: design.lastModified || null,
            fetchedAt: dmeta.fetchedAt || null,
            sample: dmeta.sample || null,
          },
          build: { url: capture.url || null, capturedAt: capture.capturedAt || null, viewport: capture.viewport || null, elements: capture.elements?.length || 0 },
          hasImages: { build: !!screenshot, design: !!designImage },
          fingerprints: { design: designHash, capture: captureHash, result: resultHash },
          engine: { label: ENGINE.label, hash: ENGINE.hash },
          designLink,
          result,
        };
        await store.putBig(`check:${id}`, rec);
        idx.checks.push(id);
        const roots = result.deviations.filter((d) => !d.consequenceOf);
        idx.summaries[id] = {
          seq: rec.seq,
          createdAt: rec.createdAt,
          fidelity: result.fidelity,
          source: rec.source,
          signed: !!rec.provenance.signed,
          meta: rec.meta,
          hasImages: rec.hasImages,
          sigs: roots.map((d) => [approvalId(rec, d), d.severity]),
          designBlocked: DESIGN_BLOCKS.has(designLink.status),
        };
        while (idx.checks.length > MAX_HISTORY) {
          const old = idx.checks.shift();
          delete idx.summaries[old];
          for (const k of [`check:${old}`, `inputs:${old}`, `img:${old}:build`, `img:${old}:design`]) await store.delBig(k);
        }
        await writeIndex(issueKey, idx);
      });
    } catch (e) {
      // Nothing points at this check's values unless the index was written, so remove them all.
      for (const k of [...own, `check:${id}`]) await store.delBig(k).catch(() => {});
      throw e;
    }
    const roots = result.deviations.filter((d) => !d.consequenceOf);
    const now_ = await withStatus(rec);
    await logActivity(issueKey, {
      type: 'check',
      checkId: id,
      seq: rec.seq,
      source: rec.source,
      signed: !!rec.provenance.signed,
      fidelity: result.fidelity,
      open: roots.length - now_.counts.accepted,
      agent: rec.meta?.agent || null,
      commit: rec.meta?.commit || null,
    });
    if (!before || before.gate.blocked !== now_.gate.blocked) await logActivity(issueKey, { type: now_.gate.blocked ? 'gate-locked' : 'gate-open', checkId: id, open: now_.gate.open });
    return now_;
  }

  async function latest(issueKey, checkId) {
    const idx = await issueIndex(issueKey);
    const id = checkId || idx.checks[idx.checks.length - 1];
    if (!id || !idx.checks.includes(id)) return null;
    const rec = await store.getBig(`check:${id}`);
    return rec ? withStatus(rec) : null;
  }

  /** After an acceptance changes, record when that opened or closed the gate. */
  async function noteGateChange(issueKey, wasBlocked) {
    const rec = await latest(issueKey);
    if (rec && rec.gate.blocked !== wasBlocked) await logActivity(issueKey, { type: rec.gate.blocked ? 'gate-locked' : 'gate-open', checkId: rec.id, open: rec.gate.open });
  }

  function summarise(d) {
    return {
      id: d.id,
      signature: d.signature,
      severity: d.severity,
      status: d.status,
      kind: d.kind,
      property: d.property,
      message: d.message,
      expected: d.expected,
      actual: d.actual,
      delta: d.delta ?? null,
      unit: d.unit ?? null,
      fix: d.fix,
      fixCss: d.fixCss || null,
      fixTarget: d.fixTarget || null,
      token: d.token ?? null,
      selector: d.selector,
      figmaNode: d.designRef?.figmaId || null,
      figmaName: d.designRef?.name || null,
      figmaPath: d.designRef?.path || null,
      designId: d.designId || null,
      buildId: d.buildId || null,
      relation: d.relation ? { type: d.relation.type, frame: d.relation.frame, items: d.relation.items, justify: d.relation.justify } : null,
      consequenceOf: d.consequenceOf || null,
      acceptance: d.acceptance || null,
      boxes: d.boxes,
    };
  }

  function checkHeader(rec) {
    return {
      id: rec.id,
      seq: rec.seq || null,
      createdAt: rec.createdAt,
      source: rec.source,
      provenance: rec.provenance || { signed: false, method: rec.source },
      meta: rec.meta || null,
      design: rec.design,
      build: rec.build,
      fidelity: rec.result.fidelity,
      counts: rec.counts,
      gate: rec.gate,
      hasImages: rec.hasImages,
      fingerprints: rec.fingerprints || null,
      engine: rec.engine || null,
      designLink: rec.designLink || null,
      tolerances: rec.result.tolerances,
    };
  }

  async function history(issueKey) {
    const idx = await issueIndex(issueKey);
    const cache = new Map();
    const out = [];
    for (const id of [...idx.checks].reverse()) {
      const sm = idx.summaries[id];
      if (!sm) continue;
      const g = await gateFor(issueKey, sm.sigs || [], cache);
      out.push({ id, seq: sm.seq, createdAt: sm.createdAt, fidelity: sm.fidelity, source: sm.source, signed: sm.signed, meta: sm.meta, hasImages: sm.hasImages, findings: (sm.sigs || []).length, open: g.open, accepted: g.accepted, blocked: g.blocking > 0 || !!sm.designBlocked });
    }
    return out;
  }

  return {
    store,
    runCheck,
    latest,
    updateIndex,
    getIndex: issueIndex,

    // ---------- Web trigger ----------
    async ingest(event) {
      const body = typeof event.body === 'string' ? event.body : JSON.stringify(event.body ?? '');
      if (body.length > 5 * 1024 * 1024) return { outputKey: 'too-large' };
      const secret = await store.getSecret(SECRET_KEY);
      const v = await verify({ secret, headers: event.headers || {}, body, now: now(), seenNonce: async (n) => !(await store.claimNonce(n)) });
      if (!v.ok) return { outputKey: 'unauthorized', reason: v.reason };
      let payload;
      try {
        payload = JSON.parse(body);
      } catch {
        return { outputKey: 'bad-request', reason: 'json' };
      }
      if (payload.schema !== 'presscheck.push/1' || !payload.design || !payload.capture || !ISSUE_KEY_RE.test(payload.issueKey || '')) {
        return { outputKey: 'bad-request', reason: 'schema' };
      }
      if (!(await issueExists(payload.issueKey))) return { outputKey: 'not-found', reason: 'issue' };
      try {
        const ts = [].concat(event.headers?.['x-presscheck-timestamp'] ?? [])[0];
        await runCheck(payload.issueKey, {
          design: payload.design,
          capture: payload.capture,
          screenshot: payload.screenshot?.base64 || null,
          designImage: payload.designImage?.base64 || null,
          source: 'cli',
          provenance: { signed: true, method: 'HMAC-SHA256', signedAt: ts ? new Date(Number(ts)).toISOString() : null, nonce: `${v.nonce.slice(0, 8)}…`, receivedAt: iso(), bytes: body.length },
          meta: payload.meta,
        });
      } catch (e) {
        if (e instanceof LockBusyError) return { outputKey: 'busy', reason: e.message };
        return { outputKey: e instanceof UserError ? 'bad-request' : 'error', reason: e.message };
      }
      return { outputKey: 'accepted' };
    },

    // ---------- Issue panel, review sheet and workspace ----------
    channelFor,
    async panelState(issueKey) {
      const idx = await issueIndex(issueKey);
      const rec = await latest(issueKey);
      if (!rec) return { issueKey, hasCheck: false, sample: idx.sample || null, channel: channelFor(issueKey), gateActive: await gateActive(issueKey) };
      const open = rec.result.deviations.filter((d) => d.status === 'open');
      const hist = await history(issueKey);
      return {
        issueKey,
        hasCheck: true,
        sample: idx.sample || null,
        channel: channelFor(issueKey),
        gateActive: await gateActive(issueKey),
        check: { ...checkHeader(rec), top: open.slice(0, 5).map(({ boxes, ...d }) => summarise({ ...d, boxes: null })), openTotal: open.length },
        history: hist.slice(0, 12).reverse().map(({ id, seq, createdAt, fidelity, source, blocked }) => ({ id, seq, createdAt, fidelity, source, blocked })),
      };
    },

    async sheet(issueKey, checkId) {
      const rec = await latest(issueKey, checkId);
      if (!rec) return null;
      const idx = await issueIndex(issueKey);
      return {
        issueKey,
        sample: idx.sample || null,
        channel: channelFor(issueKey),
        gateActive: await gateActive(issueKey),
        check: { ...checkHeader(rec), frame: rec.result.frame, alignment: rec.result.alignment, stats: rec.result.stats },
        deviations: rec.result.deviations.map(summarise),
        elements: { design: rec.result.design, build: rec.result.build },
        matches: rec.result.matches,
      };
    },

    /** One image of a check, fetched on its own so no response nears the 500 KB front-end limit. */
    async image(issueKey, checkId, which) {
      if (!['build', 'design'].includes(which)) throw new UserError('Unknown image.');
      const idx = await issueIndex(issueKey);
      if (!idx.checks.includes(checkId)) return null;
      return store.getBig(`img:${checkId}:${which}`);
    },

    /** The exact inputs of a check, for "reproduce it yourself" and the in-browser re-run. */
    async inputs(issueKey, checkId) {
      const idx = await issueIndex(issueKey);
      if (!idx.checks.includes(checkId)) return null;
      const rec = await store.getBig(`check:${checkId}`);
      const inp = await store.getBig(`inputs:${checkId}`);
      return { ...inp, tolerances: rec.result.tolerances, fingerprints: rec.fingerprints || null, engine: rec.engine || null };
    },

    /** Design node tree of a check (Figma layers with auto-layout settings), for the Design tab. */
    async designTree(issueKey, checkId) {
      const idx = await issueIndex(issueKey);
      if (!idx.checks.includes(checkId)) return null;
      const { design } = await store.getBig(`inputs:${checkId}`);
      const nodes = Object.values(design.nodes || {});
      const walk = (n) => ({
        id: n.id,
        name: n.name,
        type: n.type,
        visible: n.visible !== false,
        box: n.absoluteBoundingBox ? { x: n.absoluteBoundingBox.x, y: n.absoluteBoundingBox.y, w: n.absoluteBoundingBox.width, h: n.absoluteBoundingBox.height } : null,
        layout: n.layoutMode && n.layoutMode !== 'NONE'
          ? { mode: n.layoutMode, gap: n.itemSpacing ?? 0, padding: { t: n.paddingTop ?? 0, r: n.paddingRight ?? 0, b: n.paddingBottom ?? 0, l: n.paddingLeft ?? 0 }, main: n.primaryAxisAlignItems || 'MIN', cross: n.counterAxisAlignItems || 'MIN', sizing: n.primaryAxisSizingMode || null }
          : null,
        radius: n.cornerRadius ?? null,
        text: n.type === 'TEXT' ? { characters: n.characters, size: n.style?.fontSize, weight: n.style?.fontWeight, lineHeight: n.style?.lineHeightPx, family: n.style?.fontFamily } : null,
        children: (n.children || []).map(walk),
      });
      const root = nodes[0]?.document;
      if (!root) return null;
      const origin = root.absoluteBoundingBox || { x: 0, y: 0 };
      const offset = (t) => ({ ...t, box: t.box ? { ...t.box, x: t.box.x - origin.x, y: t.box.y - origin.y } : null, children: t.children.map(offset) });
      return { file: design.name || null, version: design.version || null, lastModified: design.lastModified || null, root: offset(walk(root)) };
    },

    history,

    /** Measured changes between two builds and what that did to the findings. */
    async diff(issueKey, fromId, toId) {
      const idx = await issueIndex(issueKey);
      const ids = idx.checks;
      const to = toId && ids.includes(toId) ? toId : ids[ids.length - 1];
      const from = fromId && ids.includes(fromId) ? fromId : ids[ids.indexOf(to) - 1];
      if (!to || !from) return { from: from || null, to: to || null, changes: [], moved: 0, moves: [], resolved: [], introduced: [] };
      const [ia, ib, ra, rb] = await Promise.all([store.getBig(`inputs:${from}`), store.getBig(`inputs:${to}`), store.getBig(`check:${from}`), store.getBig(`check:${to}`)]);
      const d = buildDiff(ia.capture, ib.capture);
      // Name changed elements after their Figma layer when the newer build matched them.
      const names = new Map();
      for (const r of [ra, rb]) {
        const byId = new Map(r.result.design.map((e) => [e.id, e]));
        const sel = new Map(r.result.build.map((e) => [e.id, e.ref?.selector]));
        for (const m of r.result.matches) {
          const dn = byId.get(m.design);
          const bs = sel.get(m.build);
          if (dn && bs && !dn.root) names.set(`${dn.kind}|${bs}`, dn.name);
        }
      }
      for (const c of d.changes) c.name = names.get(`${c.kind}|${c.selector}`) || null;
      const roots = (r) => new Map(r.result.deviations.filter((x) => !x.consequenceOf).map((x) => [x.signature, x]));
      const A = roots(ra);
      const B = roots(rb);
      const brief = (x) => ({ signature: x.signature, kind: x.kind, property: x.property, severity: x.severity, message: x.message, figmaName: x.designRef?.name || null, relation: x.relation ? { type: x.relation.type, frame: x.relation.frame, items: x.relation.items } : null, expected: x.expected, actual: x.actual, unit: x.unit ?? null, status: 'open' });
      return {
        from,
        to,
        fromSeq: ra.seq || null,
        toSeq: rb.seq || null,
        fromFidelity: ra.result.fidelity,
        toFidelity: rb.result.fidelity,
        ...d,
        resolved: [...A.values()].filter((x) => !B.has(x.signature)).map(brief),
        introduced: [...B.values()].filter((x) => !A.has(x.signature)).map(brief),
      };
    },

    async activity(issueKey) {
      return ((await store.get(`activity:${issueKey}`)) || []).slice().reverse();
    },

    async accept({ issueKey, signature, reason, scope, accountId, via, checkId }) {
      if (!reason || reason.trim().length < 3) throw new UserError('Give a reason for accepting this difference.');
      if (!['issue', 'always'].includes(scope)) throw new UserError('Scope must be "issue" or "always".');
      // The approval is for the values the person looked at: when the UI says which check that was, use it,
      // so a newer build with a different value for the same finding isn't approved by accident.
      const rec = await latest(issueKey, checkId || undefined);
      if (checkId && !rec) throw new UserError('That build is no longer in this work item’s history.');
      const dev = rec?.result.deviations.find((d) => d.signature === signature);
      if (!dev) throw new UserError(checkId ? 'That deviation is not on that build.' : 'That deviation is not on the latest check.');
      // The gate is decided on the latest build, so compare against that, not the build that was reviewed.
      const wasBlocked = checkId ? (await latest(issueKey))?.gate.blocked : rec.gate.blocked;
      const entry = { signature, reason: reason.trim().slice(0, 500), scope, issueKey, accountId: accountId || null, at: iso() };
      await store.set(`accept:${scope === 'issue' ? issueKey : 'global'}:${approvalId(rec, dev)}`, entry);
      await logActivity(issueKey, { type: 'accept', checkId: rec.id, property: dev.property, message: dev.message, reason: entry.reason, scope, accountId: entry.accountId, via: via || 'panel' });
      await noteGateChange(issueKey, wasBlocked);
      return entry;
    },

    async unaccept({ issueKey, signature, accountId, checkId }) {
      // Like accept: the approval for the values on the build the person is looking at.
      const rec = await latest(issueKey, checkId || undefined);
      if (checkId && !rec) throw new UserError('That build is no longer in this work item’s history.');
      const dev = rec?.result.deviations.find((d) => d.signature === signature);
      if (!dev?.acceptance) throw new UserError(checkId ? 'That approval is not on that build.' : 'That approval is not on the latest check.');
      const wasBlocked = checkId ? (await latest(issueKey))?.gate.blocked : rec.gate.blocked;
      // A shared ("always") approval can be removed from any work item it applies to: removing it only makes
      // the gate stricter, and otherwise it could get stuck once the original work item was fixed.
      const shared = dev.acceptance.scope === 'always';
      await store.del(`accept:${shared ? 'global' : issueKey}:${approvalId(rec, dev)}`);
      await logActivity(issueKey, { type: 'unaccept', checkId: rec?.id || null, property: dev?.property || null, message: dev?.message || null, accountId: accountId || null, shared, madeOn: dev.acceptance.issueKey || null });
      await noteGateChange(issueKey, wasBlocked);
      return true;
    },

    /** Re-run the comparison on the stored inputs (after tolerance changes). */
    async recheck(issueKey) {
      const rec = await latest(issueKey);
      if (!rec) throw new UserError('No check to re-run on this work item.');
      const inputs = await store.getBig(`inputs:${rec.id}`);
      const build = rec.hasImages.build ? await store.getBig(`img:${rec.id}:build`) : null;
      const design = rec.hasImages.design ? await store.getBig(`img:${rec.id}:design`) : null;
      return runCheck(issueKey, { ...inputs, screenshot: build, designImage: design, source: 'recheck', provenance: { signed: false, method: 'recheck', basedOn: rec.id, basedOnSeq: rec.seq || null, originalSigned: !!rec.provenance?.signed }, meta: rec.meta });
    },

    // ---------- Workflow validator ----------
    async validate(payload) {
      const key = payload?.issue?.key;
      if (!key || !ISSUE_KEY_RE.test(key)) return { result: true };
      await markGateActive(projectOf(key)).catch(() => {});
      const rec = await latest(key);
      if (!rec) {
        const { noCheck } = await config();
        if (noCheck === 'allow') return { result: true };
        if (noCheck === 'figma') {
          let links = [];
          try {
            links = await figmaLinksFor(key);
          } catch {
            return { result: true }; // can't read the work item: don't block on a guess
          }
          if (!links.length) return { result: true };
        }
        return {
          result: false,
          errorMessage: `Press Check: ${key} ${noCheck === 'figma' ? 'links a Figma design but ' : ''}has no Press Check result yet. Push a build of the screen (the Press Check panel shows the commands), then try again.`,
        };
      }
      if (!rec.gate.blocked) return { result: true };
      const parts = [];
      if (rec.gate.designBlocked) {
        parts.push(rec.gate.design === 'mismatch' ? 'the pushed design is not the Figma file linked on this work item' : 'the pushed design has no Figma file to check against the link on this work item');
      }
      if (rec.gate.open) {
        // the same words the panel uses, each once: "font weight, text colour, width"
        const kinds = [...new Set(rec.result.deviations.filter((d) => d.status === 'open' && rec.gate.severities.includes(d.severity)).map((d) => aspectOf(d).toLowerCase()))];
        const names = kinds.slice(0, 3).join(', ') + (kinds.length > 3 ? ' and more' : '');
        parts.push(`${rec.gate.open} blocking design difference${rec.gate.open === 1 ? '' : 's'} still open: ${names}`);
      }
      return {
        result: false,
        errorMessage: `Press Check on ${key}: ${parts.join('; ')}. ${rec.gate.designBlocked ? 'Push the linked design, or fix the link.' : 'Fix them, or accept each with a reason in the Press Check panel.'}`,
      };
    },
    markGateActive,

    // ---------- Rovo actions / MCP tools ----------
    async listDeviations({ issueKey, via }) {
      const rec = await latest(issueKey);
      await logActivity(issueKey, { type: 'agent', tool: 'list-deviations', via: via || 'rovo', checkId: rec?.id || null, open: rec ? rec.result.deviations.filter((d) => d.status === 'open').length : 0 });
      if (!rec) return { issueKey, found: false, text: `No Press Check result on ${issueKey} yet. Run \`npx github:PROSTLE/presscheck capture\` and \`npx github:PROSTLE/presscheck push\` first (see get-recheck-command).` };
      const open = rec.result.deviations.filter((d) => d.status === 'open').map(summarise);
      const text = [
        `Press Check on ${issueKey}: fidelity ${rec.result.fidelity}%, ${rec.counts.blocking} blocking, ${rec.counts.noticeable} noticeable, ${rec.counts.cosmetic} cosmetic open (${rec.counts.accepted} accepted).`,
        ...(rec.gate.designBlocked ? [`Done is also blocked because ${rec.gate.design === 'mismatch' ? 'the pushed design is not the Figma file linked on this work item' : 'the pushed design has no Figma source to check against the link on this work item'}. Push the linked Figma frame (fetch it with the figma command from get-recheck-command).`] : []),
        ...open.map((d) => `- [${d.severity}] ${d.message}. Fix: ${d.fixTarget ? `set ${d.fixTarget.prop}: ${d.fixTarget.value} on ${d.fixTarget.child}${d.fixTarget.parent ? `, or ${d.property === 'gap-v' ? 'row-gap' : 'column-gap'}: ${d.fixTarget.value} on ${d.fixTarget.parent} if it is flex/grid` : ''} (whichever sets this space today)` : `${d.fix}${d.selector ? ` (selector: ${d.selector})` : ''}`} [id ${d.id}]`),
      ].join('\n');
      return { issueKey, found: true, fidelity: rec.result.fidelity, gate: rec.gate, deviations: open.map(({ boxes, ...d }) => d), text };
    },

    async designSpec({ issueKey, deviationId, via }) {
      const rec = await latest(issueKey);
      await logActivity(issueKey, { type: 'agent', tool: 'get-design-spec', via: via || 'rovo', checkId: rec?.id || null, deviationId: deviationId || null });
      if (!rec) return { found: false, text: `No Press Check result on ${issueKey}.` };
      const inputs = await store.getBig(`inputs:${rec.id}`);
      const design = normalizeFigma(inputs.design);
      const spec = (e) => ({
        name: e.name,
        kind: e.kind,
        figmaPath: e.ref?.path,
        box: e.box,
        ...(e.kind === 'text' ? { text: e.text, font: e.font, color: e.color ? toHex(e.color) : null, align: e.align } : {}),
        ...(e.kind === 'box' ? { fill: e.fill ? toHex(e.fill) : null, ...(e.gradient ? { gradient: true } : {}), radius: e.radius, stroke: e.stroke ? { width: e.stroke.width, color: toHex(e.stroke.color), sides: e.stroke.sides || ['top', 'right', 'bottom', 'left'] } : null, padding: e.padding } : {}),
      });
      if (deviationId) {
        const d = rec.result.deviations.find((x) => x.id === deviationId);
        if (!d) return { found: false, text: `No deviation ${deviationId} on ${issueKey}.` };
        const ids = [d.designId, ...(d.relation?.involved || [])].filter(Boolean);
        const els = design.elements.filter((e) => ids.includes(e.id)).map(spec);
        return { found: true, deviation: summarise(d), design: els, text: `${d.message}. Design spec: ${JSON.stringify(els)}` };
      }
      return { found: true, frame: design.frame, elements: design.elements.filter((e) => !e.root).map(spec), text: `Design frame ${design.frame.name}, ${design.elements.length} elements.` };
    },

    async recheckCommand({ issueKey, via }) {
      const rec = await latest(issueKey);
      await logActivity(issueKey, { type: 'agent', tool: 'get-recheck-command', via: via || 'rovo', checkId: rec?.id || null });
      const width = rec?.result?.frame?.width || '<frame width>';
      const url = rec?.build?.url || '<preview URL>';
      const cmd = [
        `npx github:PROSTLE/presscheck capture ${url} --width ${width} --out capture.json --shot build.jpg`,
        `npx github:PROSTLE/presscheck push --issue ${issueKey} --design design.json --build capture.json --shot build.jpg`,
      ];
      // design.json: the Figma frame linked on the work item when the last push used the wrong one, otherwise
      // the frame of the last check. Fetch it again if the agent doesn't have it.
      const link = rec?.gate?.designBlocked ? rec.designLink?.linked?.[0] : null;
      const src = link ? { fileKey: link.fileKey, nodeId: link.nodeId } : rec?.design?.fileKey && rec.design.fileKey !== 'SAMPLE' ? { fileKey: rec.design.fileKey, nodeId: rec.design.nodeId } : null;
      const designCommand = src?.fileKey ? `FIGMA_TOKEN=<your token> npx github:PROSTLE/presscheck figma ${src.fileKey} ${src.nodeId || '<frame node id>'} --out design.json --png design.png` : null;
      return { issueKey, commands: cmd, designCommand, text: `After fixing, re-capture the page and push it so Press Check re-measures ${issueKey}:\n${cmd.join('\n')}${designCommand ? `\nNo design.json? Fetch the same Figma frame first:\n${designCommand}` : ''}` };
    },

    // ---------- Admin ----------
    async adminState() {
      return { config: await config(), hasSecret: !!(await store.getSecret(SECRET_KEY)), webTriggerUrl: deps.webTriggerUrl ? await deps.webTriggerUrl() : null };
    },
    async rotateSecret() {
      const bytes = new Uint8Array(32);
      globalThis.crypto.getRandomValues(bytes);
      const secret = Buffer.from(bytes).toString('base64url');
      await store.setSecret(SECRET_KEY, secret);
      return { secret };
    },
    async saveConfig(partial) {
      const cur = await config();
      const tol = { ...cur.tolerances };
      for (const [k, v] of Object.entries(partial.tolerances || {})) {
        if (!(k in DEFAULT_TOLERANCES)) throw new UserError(`Unknown tolerance ${k}`);
        const n = Number(v);
        if (!Number.isFinite(n) || n < 0 || n > 50) throw new UserError(`Tolerance ${k} must be between 0 and 50`);
        tol[k] = n;
      }
      const gate = partial.gate ?? cur.gate;
      if (!['blocking', 'noticeable'].includes(gate)) throw new UserError('Gate must be "blocking" or "noticeable"');
      const noCheck = partial.noCheck ?? cur.noCheck;
      if (!['allow', 'figma', 'block'].includes(noCheck)) throw new UserError('noCheck must be "allow", "figma" or "block"');
      const next = { tolerances: tol, gate, noCheck };
      await store.set('config', next);
      return next;
    },
  };
}

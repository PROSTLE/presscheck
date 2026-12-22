// Press Check app logic, independent of Forge so it can be tested with fakes.
// deps: { kv, jira(method, path, body?) -> { status, json }, now(), webTriggerUrl() }
import { createHash } from 'node:crypto';
import { check, normalizeFigma, toHex, DEFAULT_TOLERANCES } from '../core/index.js';
import { verify } from '../shared/signing.js';
import { sha256Hex, resultFingerprint } from '../shared/digest.js';
import { spacingFixTarget, spacingFixCss } from '../shared/fixtarget.js';
import { ENGINE } from '../generated/engine.js';
import { createStore } from './store.js';
import { buildDiff } from './builddiff.js';

const MAX_HISTORY = 20;
const MAX_ACTIVITY = 60;
const SECRET_KEY = 'webtrigger-secret';
const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,8}$/;

export class UserError extends Error {}

// The engine signature groups related findings across builds. An approval is
// narrower and applies only to the same design, expected and observed values.
// Use a fixed-length identifier since Forge keys cannot contain arbitrary text.
function approvalId(rec, d) {
  const design = rec.design.fileKey ? ['file', rec.design.fileKey] : ['snapshot', rec.fingerprints.design];
  return createHash('sha256').update(JSON.stringify([design, d.signature, d.expected, d.actual, d.severity])).digest('hex');
}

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
    const list = (await store.get(key)) || [];
    list.push({ at: iso(), ...entry });
    while (list.length > MAX_ACTIVITY) list.shift();
    await store.set(key, list);
    await publish(issueKey, { type: entry.type, checkId: entry.checkId || null, at: list[list.length - 1].at });
  }

  async function config() {
    return { tolerances: { ...DEFAULT_TOLERANCES }, gate: 'blocking', ...(await store.get('config')) };
  }

  async function issueIndex(issueKey) {
    const idx = (await store.get(`issue:${issueKey}`)) || { issueKey, checks: [], sample: null };
    idx.summaries = idx.summaries || {};
    idx.seq = idx.seq || idx.checks.length;
    return idx;
  }

  async function acceptancesFor(issueKey, signatures, cache) {
    const out = new Map();
    for (const sig of signatures) {
      if (cache?.has(sig)) {
        if (cache.get(sig)) out.set(sig, cache.get(sig));
        continue;
      }
      const a = (await store.get(`accept:${issueKey}:${sig}`)) || (await store.get(`accept:global:${sig}`));
      cache?.set(sig, a || null);
      if (a) out.set(sig, a);
    }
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
    return { ...rec, result: { ...rec.result, deviations }, counts, gate: { blocked: openGate.length > 0, open: openGate.length, severities: gateSeverities } };
  }

  async function issueExists(issueKey) {
    const res = await jira('GET', `/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=summary`);
    return res.status === 200;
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
  async function runCheck(issueKey, { design, capture, screenshot, designImage, source, provenance, meta }) {
    if (!ISSUE_KEY_RE.test(issueKey)) throw new UserError(`"${issueKey}" is not a Jira work item key`);
    const cfg = await config();
    const result = check(design, capture, { tolerances: cfg.tolerances });
    const id = `${now().toString(36)}-${randomId()}`;
    const dmeta = design.source || {};
    const before = await latest(issueKey);
    const idx = await issueIndex(issueKey);
    idx.seq += 1;
    const [designHash, captureHash, resultHash] = await Promise.all([sha256Hex(JSON.stringify(design)), sha256Hex(JSON.stringify(capture)), resultFingerprint(result)]);
    const rec = {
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
      result,
    };
    await store.putBig(`check:${id}`, rec);
    await store.putBig(`inputs:${id}`, { design, capture });
    if (screenshot) await store.putBig(`img:${id}:build`, screenshot);
    if (designImage) await store.putBig(`img:${id}:design`, designImage);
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
    };
    while (idx.checks.length > MAX_HISTORY) {
      const old = idx.checks.shift();
      delete idx.summaries[old];
      for (const k of [`check:${old}`, `inputs:${old}`, `img:${old}:build`, `img:${old}:design`]) await store.delBig(k);
    }
    await store.set(`issue:${issueKey}`, idx);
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
      out.push({ id, seq: sm.seq, createdAt: sm.createdAt, fidelity: sm.fidelity, source: sm.source, signed: sm.signed, meta: sm.meta, hasImages: sm.hasImages, findings: (sm.sigs || []).length, open: g.open, accepted: g.accepted, blocked: g.blocking > 0 });
    }
    return out;
  }

  return {
    store,
    runCheck,
    latest,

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
        return { outputKey: e instanceof UserError ? 'bad-request' : 'error', reason: e.message };
      }
      return { outputKey: 'accepted' };
    },

    // ---------- Issue panel, review sheet and workspace ----------
    channelFor,
    async panelState(issueKey) {
      const idx = await issueIndex(issueKey);
      const rec = await latest(issueKey);
      if (!rec) return { issueKey, hasCheck: false, sample: idx.sample || null, channel: channelFor(issueKey) };
      const open = rec.result.deviations.filter((d) => d.status === 'open');
      const hist = await history(issueKey);
      return {
        issueKey,
        hasCheck: true,
        sample: idx.sample || null,
        channel: channelFor(issueKey),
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

    async accept({ issueKey, signature, reason, scope, accountId, via }) {
      if (!reason || reason.trim().length < 3) throw new UserError('Give a reason for accepting this difference.');
      if (!['issue', 'always'].includes(scope)) throw new UserError('Scope must be "issue" or "always".');
      const rec = await latest(issueKey);
      const dev = rec?.result.deviations.find((d) => d.signature === signature);
      if (!dev) throw new UserError('That deviation is not on the latest check.');
      const entry = { signature, reason: reason.trim().slice(0, 500), scope, issueKey, accountId: accountId || null, at: iso() };
      await store.set(`accept:${scope === 'issue' ? issueKey : 'global'}:${approvalId(rec, dev)}`, entry);
      await logActivity(issueKey, { type: 'accept', checkId: rec.id, property: dev.property, message: dev.message, reason: entry.reason, scope, accountId: entry.accountId, via: via || 'panel' });
      await noteGateChange(issueKey, rec.gate.blocked);
      return entry;
    },

    async unaccept({ issueKey, signature, accountId }) {
      const rec = await latest(issueKey);
      const dev = rec?.result.deviations.find((d) => d.signature === signature);
      if (!dev?.acceptance) throw new UserError('That approval is not on the latest check.');
      if (dev.acceptance.issueKey !== issueKey) throw new UserError('Undo this shared approval on the work item where it was made.');
      const scope = dev.acceptance.scope === 'always' ? 'global' : issueKey;
      await store.del(`accept:${scope}:${approvalId(rec, dev)}`);
      await logActivity(issueKey, { type: 'unaccept', checkId: rec?.id || null, property: dev?.property || null, message: dev?.message || null, accountId: accountId || null });
      if (rec) await noteGateChange(issueKey, rec.gate.blocked);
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
      if (!key) return { result: true };
      const rec = await latest(key);
      if (!rec) return { result: true };
      if (!rec.gate.blocked) return { result: true };
      const names = rec.result.deviations
        .filter((d) => d.status === 'open' && rec.gate.severities.includes(d.severity))
        .slice(0, 3)
        .map((d) => d.property)
        .join(', ');
      return {
        result: false,
        errorMessage: `Press Check: ${rec.gate.open} blocking design difference${rec.gate.open === 1 ? '' : 's'} still open on ${key} (${names}). Fix them, or accept each with a reason in the Press Check panel.`,
      };
    },

    // ---------- Rovo actions / MCP tools ----------
    async listDeviations({ issueKey, via }) {
      const rec = await latest(issueKey);
      await logActivity(issueKey, { type: 'agent', tool: 'list-deviations', via: via || 'rovo', checkId: rec?.id || null, open: rec ? rec.result.deviations.filter((d) => d.status === 'open').length : 0 });
      if (!rec) return { issueKey, found: false, text: `No Press Check result on ${issueKey} yet. Run \`npx github:PROSTLE/presscheck capture\` and \`npx github:PROSTLE/presscheck push\` first (see get-recheck-command).` };
      const open = rec.result.deviations.filter((d) => d.status === 'open').map(summarise);
      const text = [
        `Press Check on ${issueKey}: fidelity ${rec.result.fidelity}%, ${rec.counts.blocking} blocking, ${rec.counts.noticeable} noticeable, ${rec.counts.cosmetic} cosmetic open (${rec.counts.accepted} accepted).`,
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
        ...(e.kind === 'box' ? { fill: e.fill ? toHex(e.fill) : null, radius: e.radius, stroke: e.stroke ? { width: e.stroke.width, color: toHex(e.stroke.color) } : null, padding: e.padding } : {}),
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
      return { issueKey, commands: cmd, text: `After fixing, re-capture the page and push it so Press Check re-measures ${issueKey}:\n${cmd.join('\n')}` };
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
      const next = { tolerances: tol, gate };
      await store.set('config', next);
      return next;
    },
  };
}

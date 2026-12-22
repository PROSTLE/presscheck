// Storage on Forge KVS, with values split into chunks so large results and images fit the per-value limit.
// `kv` is an object with get/set/delete/getSecret/setSecret (Forge's `kvs`, or an in-memory fake in tests).

export const CHUNK_CHARS = 50_000;

/** Another update of the same work item held the lock for too long. */
export class LockBusyError extends Error {
  constructor(name) {
    super(`Press Check is busy with another update of ${name}. Try again in a few seconds.`);
    this.name = 'LockBusyError';
  }
} // <= 200 KB even if every character took 4 bytes; KVS allows 240 KiB per value

export function createStore(kv) {
  // Values bigger than one KVS entry are split into chunks. Each write uses new chunk keys (a version id) and
  // only then switches the head entry to them, so a write that fails halfway, or a read that runs during a
  // write, sees the previous value whole instead of a mix. (22 Dec: chunks were overwritten in place.)
  const chunkKey = (key, meta, i) => (meta.v ? `${key}#${meta.v}.${i}` : `${key}#${i}`);
  async function putBig(key, value) {
    const json = JSON.stringify(value);
    const old = await kv.get(key);
    const n = Math.max(1, Math.ceil(json.length / CHUNK_CHARS));
    const meta = { chunks: n, bytes: json.length, v: [...globalThis.crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, '0')).join('') };
    for (let i = 0; i < n; i++) await kv.set(chunkKey(key, meta, i), json.slice(i * CHUNK_CHARS, (i + 1) * CHUNK_CHARS));
    await kv.set(key, meta);
    if (old?.chunks) for (let i = 0; i < old.chunks; i++) await kv.delete(chunkKey(key, old, i)).catch(() => {});
  }
  async function getBig(key) {
    for (let attempt = 0; ; attempt++) {
      const meta = await kv.get(key);
      if (!meta || !meta.chunks) return null;
      let json = '';
      let whole = true;
      for (let i = 0; i < meta.chunks && whole; i++) {
        const part = await kv.get(chunkKey(key, meta, i));
        if (typeof part === 'string') json += part;
        else whole = false;
      }
      if (whole) return JSON.parse(json);
      // A newer write replaced these chunks while we read them: read the new head.
      if (attempt >= 2) throw new Error(`Missing chunk of ${key}`);
    }
  }
  async function delBig(key) {
    const meta = await kv.get(key);
    if (meta?.chunks) for (let i = 0; i < meta.chunks; i++) await kv.delete(chunkKey(key, meta, i));
    await kv.delete(key);
  }
  return {
    putBig,
    getBig,
    delBig,
    get: (k) => kv.get(k),
    set: (k, v, o) => kv.set(k, v, o),
    del: (k) => kv.delete(k),
    getSecret: (k) => kv.getSecret(k),
    setSecret: (k, v) => kv.setSecret(k, v),
    /**
     * Run fn while holding a named lock, so read-modify-write updates of one work item's index don't
     * overwrite each other when two pushes arrive together. The lock is a KVS key created with
     * FAIL_IF_EXISTS. It has no TTL on purpose: Forge sweeps expired keys lazily, and an expired but
     * unswept key may still count as existing for FAIL_IF_EXISTS. Instead the lock carries the time it was
     * taken, and a lock older than staleMs (longer than any Forge function may run) is removed.
     * Throws a LockBusyError after waitMs.
     */
    async withLock(name, fn, { now = () => Date.now(), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), waitMs = 20_000, staleMs = 60_000 } = {}) {
      const key = `lock:${name}`;
      const rnd = () => globalThis.crypto.getRandomValues(new Uint32Array(1))[0];
      const token = `${now().toString(36)}-${rnd().toString(36)}`;
      const start = now();
      for (let attempt = 0; ; attempt++) {
        try {
          await kv.set(key, { token, at: now() }, { keyPolicy: 'FAIL_IF_EXISTS' });
          break;
        } catch {
          // Held by someone else, or the write failed for another reason (say rate limiting).
          const held = await kv.get(key).catch(() => null);
          if (held && (typeof held.at !== 'number' || now() - held.at > staleMs)) {
            // A stale lock: only the caller that wins this lock's takeover marker removes it, and only if it is
            // still the same lock, so two callers can't both take over and then both hold it. The marker is
            // per time window, so a caller that wins it and then dies blocks nobody for longer than staleMs.
            const marker = `${key}#takeover-${String(held.token || 'none').replace(/[^a-zA-Z0-9-]/g, '')}-${Math.floor(now() / staleMs)}`;
            const won = await kv.set(marker, { token, at: now() }, { keyPolicy: 'FAIL_IF_EXISTS', ttl: { value: 10, unit: 'MINUTES' } }).then(
              () => true,
              () => false,
            );
            if (won) {
              const again = await kv.get(key).catch(() => null);
              if (again && again.token === held.token) {
                let gone = false;
                for (let i = 0; i < 3 && !gone; i++) gone = await kv.delete(key).then(() => true, () => false);
                // Couldn't remove it: give the marker back so the next try can (22 Dec review).
                if (!gone) await kv.delete(marker).catch(() => {});
              }
              continue;
            }
          }
          // Every other retry waits and counts against waitMs, so a failing store can't spin. (22 Dec.)
          if (now() - start > waitMs) throw new LockBusyError(name);
          await sleep(Math.min(400, 40 * 2 ** Math.min(attempt, 4)) + (rnd() % 40));
        }
      }
      try {
        return await fn();
      } finally {
        const held = await kv.get(key).catch(() => null);
        if (held?.token === token) await kv.delete(key).catch(() => {});
      }
    },
    /** Atomically claim a nonce; false when it was already used. */
    async claimNonce(nonce) {
      try {
        await kv.set(`nonce:${nonce}`, Date.now(), { ttl: { value: 15, unit: 'MINUTES' }, keyPolicy: 'FAIL_IF_EXISTS' });
        return true;
      } catch {
        return false;
      }
    },
  };
}

/** In-memory KVS with the same surface, used by tests and the local demo server. */
export function memoryKv() {
  const m = new Map();
  const expiry = new Map();
  const secrets = new Map();
  const copy = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const alive = (k) => {
    const t = expiry.get(k);
    if (t !== undefined && Date.now() >= t) {
      m.delete(k);
      expiry.delete(k);
    }
    return m.has(k);
  };
  const UNIT_MS = { SECONDS: 1000, MINUTES: 60_000, HOURS: 3_600_000, DAYS: 86_400_000 };
  return {
    _map: m,
    async get(k) {
      return alive(k) ? copy(m.get(k)) : undefined;
    },
    async set(k, v, opts) {
      if (opts?.keyPolicy === 'FAIL_IF_EXISTS' && alive(k)) throw new Error('KEY_ALREADY_EXISTS');
      const s = JSON.stringify(v);
      if (Buffer.byteLength(s) > 240 * 1024) throw new Error(`Value for ${k} exceeds 240 KiB`);
      m.set(k, copy(v));
      if (opts?.ttl) expiry.set(k, Date.now() + opts.ttl.value * (UNIT_MS[opts.ttl.unit] || 1000));
      else expiry.delete(k);
    },
    async delete(k) {
      m.delete(k);
      expiry.delete(k);
    },
    async getSecret(k) {
      return secrets.get(k);
    },
    async setSecret(k, v) {
      secrets.set(k, v);
    },
  };
}

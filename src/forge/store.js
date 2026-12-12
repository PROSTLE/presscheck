// Storage on Forge KVS, with values split into chunks so large results and images fit the per-value limit.
// `kv` is an object with get/set/delete/getSecret/setSecret (Forge's `kvs`, or an in-memory fake in tests).

export const CHUNK_CHARS = 50_000; // <= 200 KB even if every character took 4 bytes; KVS allows 240 KiB per value

export function createStore(kv) {
  async function putBig(key, value) {
    const json = JSON.stringify(value);
    const old = await kv.get(key);
    const n = Math.max(1, Math.ceil(json.length / CHUNK_CHARS));
    for (let i = 0; i < n; i++) await kv.set(`${key}#${i}`, json.slice(i * CHUNK_CHARS, (i + 1) * CHUNK_CHARS));
    await kv.set(key, { chunks: n, bytes: json.length });
    if (old && old.chunks > n) for (let i = n; i < old.chunks; i++) await kv.delete(`${key}#${i}`);
  }
  async function getBig(key) {
    const meta = await kv.get(key);
    if (!meta || !meta.chunks) return null;
    let json = '';
    for (let i = 0; i < meta.chunks; i++) {
      const part = await kv.get(`${key}#${i}`);
      if (typeof part !== 'string') throw new Error(`Missing chunk ${i} of ${key}`);
      json += part;
    }
    return JSON.parse(json);
  }
  async function delBig(key) {
    const meta = await kv.get(key);
    if (meta?.chunks) for (let i = 0; i < meta.chunks; i++) await kv.delete(`${key}#${i}`);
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
  const secrets = new Map();
  const copy = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  return {
    _map: m,
    async get(k) {
      return copy(m.get(k));
    },
    async set(k, v, opts) {
      if (opts?.keyPolicy === 'FAIL_IF_EXISTS' && m.has(k)) throw new Error('KEY_ALREADY_EXISTS');
      const s = JSON.stringify(v);
      if (Buffer.byteLength(s) > 240 * 1024) throw new Error(`Value for ${k} exceeds 240 KiB`);
      m.set(k, copy(v));
    },
    async delete(k) {
      m.delete(k);
    },
    async getSecret(k) {
      return secrets.get(k);
    },
    async setSecret(k, v) {
      secrets.set(k, v);
    },
  };
}

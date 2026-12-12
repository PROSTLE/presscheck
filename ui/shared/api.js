import { useEffect, useRef, useState } from 'react';
import { invoke, realtime } from '@forge/bridge';

/** Call a resolver; resolvers return { ok, data } or { ok: false, error }. */
export async function call(name, payload) {
  const r = await invoke(name, payload);
  if (!r || !r.ok) throw new Error(r?.error || 'Request failed');
  return r.data;
}

const parse = (p) => {
  if (typeof p !== 'string') return p || {};
  try {
    return JSON.parse(p);
  } catch {
    return { type: p };
  }
};

/**
 * Live updates for one work item. Subscribes to the app's realtime channel (Forge Realtime); every event
 * means "re-read". Falls back to polling when realtime is unavailable, and re-reads every 60 s anyway in
 * case an event was missed. Returns 'connecting' | 'live' | 'polling'.
 */
export function useLive(channel, onEvent, { pollMs = 15000, safetyMs = 60000 } = {}) {
  const [mode, setMode] = useState('connecting');
  const handler = useRef(onEvent);
  handler.current = onEvent;
  useEffect(() => {
    if (!channel) return undefined;
    let stopped = false;
    let sub = null;
    let timer = null;
    const tick = (ms) => {
      clearInterval(timer);
      timer = setInterval(() => handler.current({ type: 'poll' }), ms);
    };
    (async () => {
      try {
        if (!realtime?.subscribeGlobal) throw new Error('realtime unavailable');
        sub = await realtime.subscribeGlobal(channel, (payload, error) => {
          if (!error) handler.current(parse(payload));
        });
        if (stopped) return sub.unsubscribe();
        setMode('live');
        tick(safetyMs);
      } catch {
        if (stopped) return;
        setMode('polling');
        tick(pollMs);
      }
      return undefined;
    })();
    return () => {
      stopped = true;
      clearInterval(timer);
      sub?.unsubscribe?.();
    };
  }, [channel, pollMs, safetyMs]);
  return mode;
}

/** Re-render every `ms` so relative times ("2m ago") stay current. */
export function useNow(ms = 15000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export function download(name, text, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Images are fetched one at a time and cached per check. */
const imageCache = new Map();
export function useImage(issueKey, checkId, which, enabled = true) {
  const key = `${checkId}:${which}`;
  const [src, setSrc] = useState(imageCache.get(key) || null);
  useEffect(() => {
    if (!checkId || !enabled) return undefined;
    if (imageCache.has(key)) {
      setSrc(imageCache.get(key));
      return undefined;
    }
    let live = true;
    setSrc(null);
    call('image', { issueKey, checkId, which })
      .then((b64) => {
        const url = b64 ? `data:image/${which === 'design' ? 'png' : 'jpeg'};base64,${b64}` : '';
        imageCache.set(key, url);
        if (live) setSrc(url);
      })
      .catch(() => live && setSrc(''));
    return () => {
      live = false;
    };
  }, [issueKey, key, enabled]);
  return src; // null = loading, '' = none
}

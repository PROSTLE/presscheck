// Stand-in for @forge/bridge used only by the local preview (npm run preview). Resolver calls go to the
// preview server, which runs the real service code with in-memory storage and the sample work items.
// Realtime is served over Server-Sent Events by the same server.
const params = new URLSearchParams(location.search);
const issueKey = params.get('issue') || 'PC-1';
const moduleKey = params.get('module') || 'presscheck-panel';
const modal = params.get('view') ? { view: params.get('view'), deviationId: params.get('deviationId') || undefined, screen: params.get('screen') || undefined, issueKey } : undefined;

export async function invoke(name, payload) {
  const r = await fetch(`/__invoke/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ payload: payload || {}, context: { moduleKey, accountId: 'preview-user', extension: { issue: { key: issueKey } } } }) });
  return r.json();
}

export const view = {
  theme: {
    enable: async () => {
      if (params.get('theme') === 'dark') document.documentElement.setAttribute('data-color-mode', 'dark');
    },
  },
  close: async () => window.parent?.postMessage({ presscheckClose: true }, '*'),
  getContext: async () => ({ moduleKey, accountId: 'preview-user', extension: { issue: { key: issueKey }, modal } }),
};

const SIZES = { small: ['400px', '30vh'], medium: ['600px', '60vh'], large: ['860px', '76vh'], xlarge: ['1100px', '86vh'], max: ['calc(100vw - 32px)', 'calc(100vh - 32px)'] };

export class Modal {
  constructor(opts) {
    this.opts = opts;
  }
  open() {
    const ctx = this.opts.context || {};
    const q = new URLSearchParams({ issue: ctx.issueKey || issueKey, module: moduleKey, view: ctx.view || 'review' });
    if (ctx.deviationId) q.set('deviationId', ctx.deviationId);
    if (ctx.screen) q.set('screen', ctx.screen);
    if (params.get('theme')) q.set('theme', params.get('theme'));
    // Like Forge, the modal covers the whole host page, not just the panel's frame.
    const host = window.top || window;
    const back = host.document.createElement('div');
    Object.assign(back.style, { position: 'fixed', inset: 0, background: '#091e427d', zIndex: 10, display: 'grid', placeItems: 'center' });
    const frame = host.document.createElement('iframe');
    frame.src = `/sheet/?${q}`;
    frame.title = 'Press Check';
    const [w, h] = SIZES[this.opts.size || 'medium'] || SIZES.medium;
    Object.assign(frame.style, { width: w, height: h, border: 0, borderRadius: '8px', background: '#fff', boxShadow: '0 8px 40px rgba(0,0,0,.3)' });
    back.append(frame);
    const onMsg = (e) => {
      if (e.data?.presscheckClose) {
        back.remove();
        host.removeEventListener('message', onMsg);
        this.opts.onClose?.();
      }
    };
    host.addEventListener('message', onMsg);
    host.document.body.append(back);
  }
}

export const realtime = {
  async subscribeGlobal(channel, cb) {
    const es = new EventSource(`/__realtime?channel=${encodeURIComponent(channel)}`);
    es.onmessage = (e) => cb(JSON.parse(e.data));
    await new Promise((resolve, reject) => {
      es.onopen = resolve;
      es.onerror = () => reject(new Error('realtime unavailable'));
    });
    return { unsubscribe: async () => es.close() };
  },
};

export const router = { navigate: (url) => window.open(url, '_blank') };

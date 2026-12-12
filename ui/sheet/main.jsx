// Full-screen modal opened from the issue panel: Workspace (live), Review, Design, Proof and the tamper lab,
// or the smaller workflow-gate dialog.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import { call, useLive, useNow } from '../shared/api.js';
import { Icon, Logo, ToastHost, ErrorNote, Spinner, useToast } from '../shared/components.jsx';
import { Lab } from '../shared/lab.jsx';
import { Review } from './review.jsx';
import { Workspace } from './workspace.jsx';
import { Design } from './design.jsx';
import { Proof } from './proof.jsx';
import { Gate } from './gate.jsx';

const TABS = [
  ['review', 'Review'],
  ['workspace', 'Live'],
  ['design', 'Layers'],
  ['proof', 'Proof'],
  ['lab', 'Lab'],
];

function Sheet() {
  const toast = useToast();
  const [ctx, setCtx] = useState(null);
  const [data, setData] = useState(undefined);
  const [history, setHistory] = useState([]);
  const [activity, setActivity] = useState([]);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('review');
  const [focusId, setFocusId] = useState(null);
  const lastRef = useRef(null);
  const now = useNow();

  useEffect(() => {
    view.theme?.enable?.();
    view.getContext().then((c) => {
      const m = c.extension?.modal || {};
      setCtx({ issueKey: c.extension?.issue?.key || m.issueKey, ...m });
      setTab(m.view && m.view !== 'gate' ? m.view : 'review');
      setFocusId(m.deviationId || null);
    });
  }, []);

  const load = useCallback(
    async (evt) => {
      if (!ctx) return;
      try {
        const [s, h, a] = await Promise.all([call('sheet', { issueKey: ctx.issueKey }), call('history', { issueKey: ctx.issueKey }), call('activity', { issueKey: ctx.issueKey })]);
        const prev = lastRef.current;
        if (prev?.check && s?.check && prev.check.id !== s.check.id) toast(`Build #${s.check.seq} arrived · ${prev.check.fidelity}% → ${s.check.fidelity}%`, 'arrowIn');
        lastRef.current = s;
        setData(s);
        setHistory(h);
        setActivity(a);
        setError(null);
      } catch (e) {
        setError(e.message);
      }
    },
    [ctx],
  );
  useEffect(() => {
    load();
  }, [load]);
  const mode = useLive(data?.channel || (ctx?.issueKey ? `presscheck-${ctx.issueKey}` : null), load);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !e.target.closest('textarea, input')) view.close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!ctx || data === undefined)
    return (
      <div className="empty" style={{ height: '100vh' }}>
        {error ? <ErrorNote error={error} onRetry={load} /> : <Spinner size={20} />}
      </div>
    );

  if (ctx.view === 'gate' && data) return <Gate data={data} reload={load} activity={activity} />;

  const hasCheck = !!data;
  const tabs = TABS.filter(([k]) => hasCheck || k === 'lab');
  const active = hasCheck ? tab : 'lab';
  const labScreen = ctx.screen || data?.sample?.name || 'sign-in';

  return (
    <div className="shell">
      <header className="topbar" style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr' }}>
        <div className="row gap10" style={{ minWidth: 0, gap: 10 }}>
          <Logo size={24} />
          <span className="ellipsis" style={{ minWidth: 0 }}>
            <span className="strong">{ctx.issueKey}</span>
            {data?.summary && <span className="subtle"> · {data.summary.replace(/^\[Press Check sample\]\s*/, '')}</span>}
          </span>
        </div>
        <nav className="tabs" role="tablist">
          {tabs.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={active === k} onClick={() => setTab(k)}>
              {label}
              {k === 'workspace' && <span className={`dot ${mode === 'live' ? 'live' : ''}`} style={{ width: 6, height: 6 }} />}
            </button>
          ))}
        </nav>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="icon-btn" onClick={() => view.close()} aria-label="Close" title="Close · Esc">
            <Icon name="x" size={18} />
          </button>
        </div>
      </header>
      <main style={{ minHeight: 0, position: 'relative' }} role="tabpanel">
        {error && (
          <div style={{ position: 'absolute', top: 12, left: '50%', transform: 'translateX(-50%)', zIndex: 5 }}>
            <ErrorNote error={error} onRetry={load} />
          </div>
        )}
        {active === 'workspace' && <Workspace data={data} history={history} activity={activity} mode={mode} now={now} onOpenReview={() => setTab('review')} reload={load} />}
        {active === 'review' && <Review data={data} initialId={focusId} reload={load} key={data.check.id} />}
        {active === 'design' && <Design data={data} onOpenFinding={(id) => (setFocusId(id), setTab('review'))} />}
        {active === 'proof' && <Proof data={data} />}
        {active === 'lab' && <Lab initial={labScreen} />}
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')).render(
  <ToastHost>
    <Sheet />
  </ToastHost>,
);

// Jira issue panel: the score, whether Done is locked, the top findings, and the ways in.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Modal, view } from '@forge/bridge';
import { call, useLive, useNow } from '../shared/api.js';
import { Icon, Logo, Ring, FindingRow, Sparkline, ToastHost, CopyButton, ErrorNote, Spinner } from '../shared/components.jsx';
import { ago, plural, gateWords, GATE_HINT, designLinkText } from '../shared/format.js';
import { agentPrompt } from '../shared/prompt.js';

const open = (ctx, size = 'max', onClose) => new Modal({ resource: 'sheet', size, context: ctx, onClose }).open();

function Panel() {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [agentOpen, setAgentOpen] = useState(false);
  const [flash, setFlash] = useState(false);
  const last = useRef(null);
  const now = useNow();

  const load = useCallback(async () => {
    try {
      const s = await call('panelState');
      if (last.current?.check && s.check && last.current.check.id !== s.check.id) {
        setFlash(true);
        setTimeout(() => setFlash(false), 1600);
      }
      last.current = s;
      setState(s);
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, []);
  useEffect(() => {
    view.theme?.enable?.();
    load();
  }, [load]);
  const mode = useLive(state?.channel, load);

  const applyFixed = async () => {
    setBusy(true);
    try {
      setState(await call('applyFixedBuild'));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (!state && !error)
    return (
      <div className="row gap8 subtle" style={{ padding: 16 }}>
        <Spinner />
      </div>
    );
  if (!state) return <ErrorNote error={error} onRetry={load} />;

  const c = state.check;
  const reload = () => load();
  return (
    <div className="col gap12" style={{ padding: '2px 1px 8px' }}>
      <ErrorNote error={error} onRetry={load} />
      {!c ? (
        <EmptyState issueKey={state.issueKey} sample={state.sample} />
      ) : (
        <div className="panel-card">
          <header className="row between" style={{ padding: '14px 16px 0' }}>
            <span className="row gap8">
              <Logo size={22} />
              <span className="strong" style={{ fontSize: 15 }}>Press Check</span>
              <span className={`dot ${mode === 'live' ? 'live' : ''}`} title={mode === 'live' ? 'Live: new builds appear as they arrive' : 'Refreshes automatically'} style={{ width: 6, height: 6 }} />
            </span>
            {c.gate.blocked ? (
              <button type="button" className="pill warn" style={{ border: 0, cursor: 'pointer', height: 26, padding: '0 10px' }} title={state.gateActive ? undefined : GATE_HINT} onClick={() => open({ view: 'gate' }, 'large', reload)}>
                <Icon name={state.gateActive ? 'lock' : 'alert'} size={13} stroke={2.4} /> {gateWords(state.gateActive).pill}
              </button>
            ) : (
              <span className="pill ok" style={{ height: 26, padding: '0 10px' }}>
                <Icon name="check" size={13} stroke={2.6} /> Ready for Done
              </span>
            )}
          </header>

          <div className={`row gap16${flash ? ' flash' : ''}`} style={{ padding: '18px 16px 16px' }}>
            <Ring value={c.fidelity} size={64} stroke={6} label={false} />
            <div className="col grow" style={{ gap: 2 }}>
              <span className="display" style={{ fontSize: 32, lineHeight: '36px' }}>
                {c.fidelity}%
              </span>
              <span className="small subtle">
                Design match · build #{c.seq} · {ago(c.createdAt, now)}
              </span>
            </div>
            {state.history.length > 1 && <Sparkline points={state.history.map((h) => h.fidelity)} width={88} height={28} />}
          </div>

          {c.gate.designBlocked && (
            <div className="row gap8 small" style={{ padding: '10px 16px', borderTop: '1px solid var(--pc-border)', background: 'var(--pc-warn-bg)', color: 'var(--pc-warn-text)' }}>
              <Icon name="alert" size={14} stroke={2.4} style={{ flex: 'none' }} />
              <span className="grow">{designLinkText(c.designLink).text}. Push the linked design to clear this.</span>
            </div>
          )}

          <div style={{ borderTop: '1px solid var(--pc-border)' }}>
            {c.top.length ? (
              <>
                <div className="list" style={{ padding: '4px 4px 0' }}>
                  {c.top.slice(0, 4).map((d) => (
                    <FindingRow key={d.id} d={d} onClick={() => open({ view: 'review', deviationId: d.id }, 'max', reload)} />
                  ))}
                </div>
                {c.openTotal > 4 && (
                  <div style={{ padding: '6px 16px 12px' }}>
                    <button type="button" className="linklike small" onClick={() => open({ view: 'review' }, 'max', reload)}>
                      View all {c.openTotal} findings
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="row gap12" style={{ padding: '16px' }}>
                <span style={{ width: 32, height: 32, borderRadius: 8, background: 'var(--pc-ok-bg)', color: 'var(--pc-ok-icon)', display: 'grid', placeItems: 'center' }}>
                  <Icon name="check" size={18} stroke={2.6} />
                </span>
                <span className="col">
                  <span className="strong">Matches the design</span>
                  <span className="small subtle">{c.counts.accepted ? `${plural(c.counts.accepted, 'difference')} accepted with a reason` : 'Every measurement is within tolerance'}</span>
                </span>
              </div>
            )}
          </div>

          <footer className="row gap8" style={{ padding: '12px 16px', borderTop: '1px solid var(--pc-border)' }}>
            <button type="button" className="btn primary" onClick={() => open({ view: 'review' }, 'max', reload)}>
              Review
            </button>
            <button type="button" className="btn outline" onClick={() => open({ view: 'workspace' }, 'max', reload)}>
              Live workspace
            </button>
            {state.sample && (
              <button type="button" className="btn subtle" onClick={() => open({ view: 'lab', screen: state.sample.name }, 'max', reload)}>
                <Icon name="target" size={15} /> Try to break it
              </button>
            )}
            <span className="grow" />
            <button type="button" className="icon-btn" aria-expanded={agentOpen} onClick={() => setAgentOpen((v) => !v)} title="Hand to a coding agent" aria-label="Hand to a coding agent">
              <Icon name="agent" size={17} />
            </button>
          </footer>

          {agentOpen && (
            <div className="col gap8 enter" style={{ padding: '0 16px 16px' }}>
              <pre className="code">{agentPrompt(state.issueKey)}</pre>
              <CopyButton text={agentPrompt(state.issueKey)} label="Copy prompt for your agent" done="Prompt copied" className="btn sm outline" />
            </div>
          )}

          {state.sample && !state.sample.fixed && c.fidelity < 100 && (
            <div className="row gap8 small subtle" style={{ padding: '10px 16px', borderTop: '1px solid var(--pc-border)', background: 'var(--pc-sunken)' }}>
              <Icon name="flask" size={14} />
              <span className="grow">Sample work item</span>
              <button type="button" className="linklike small" disabled={busy} onClick={applyFixed}>
                Apply fixed build
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function EmptyState({ issueKey, sample }) {
  const cmd = `npx github:PROSTLE/presscheck capture <preview-url> --width <frame width> --out capture.json --shot build.jpg\nnpx github:PROSTLE/presscheck push --issue ${issueKey} --design design.json --build capture.json --shot build.jpg`;
  return (
    <div className="panel-card col gap12" style={{ padding: 16 }}>
      <span className="row gap8">
        <Logo size={22} />
        <span className="strong" style={{ fontSize: 15 }}>Press Check</span>
      </span>
      <span className="subtle">No build measured yet. Push one from your CLI or CI.</span>
      <pre className="code">{cmd}</pre>
      <div className="row gap8 wrap">
        <CopyButton text={cmd} label="Copy" />
        <button type="button" className="btn sm subtle" onClick={() => open({ view: 'lab', screen: sample?.name || 'sign-in' }, 'max')}>
          <Icon name="target" size={14} /> Try it on a sample
        </button>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')).render(
  <ToastHost>
    <Panel />
  </ToastHost>,
);

// Jira admin page: connect pushes (web trigger + signing secret), choose what blocks Done, load the sample
// project, try the tamper lab, and see the evidence behind the product claims.
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { view } from '@forge/bridge';
import { call } from '../shared/api.js';
import { Icon, Logo, ToastHost, CopyButton, ErrorNote, Spinner, useToast } from '../shared/components.jsx';
import { Headline, Benchmark, CrossChecks } from '../shared/benchmark.jsx';
import { Lab } from '../shared/lab.jsx';

const TOLERANCE_LABELS = {
  spacing: ['Spacing', 'px'],
  size: ['Size', 'px'],
  position: ['Position', 'px'],
  fontSize: ['Font size', 'px'],
  lineHeight: ['Line height', 'px'],
  letterSpacing: ['Letter spacing', 'px'],
  colorDeltaE: ['Colour', 'ΔE2000'],
  radius: ['Corner radius', 'px'],
  strokeWidth: ['Border width', 'px'],
  // No opacity setting: the engine has no separate opacity check.
};

const SECTIONS = [
  ['setup', 'Setup', 'terminal'],
  ['rules', 'Rules', 'lock'],
  ['lab', 'Tamper lab', 'target'],
  ['evidence', 'Evidence', 'shield'],
];

function Admin() {
  const toast = useToast();
  const [s, setS] = useState(null);
  const [secret, setSecret] = useState(null);
  const [project, setProject] = useState('');
  const [created, setCreated] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [section, setSection] = useState('setup');
  const load = async () => {
    try {
      const st = await call('adminState');
      setS(st);
      setProject((p) => p || st.projects[0]?.key || '');
    } catch (e) {
      setErr(e.message);
    }
  };
  useEffect(() => {
    view.theme?.enable?.();
    load();
  }, []);
  const act = (fn) => async () => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  if (!s)
    return (
      <div className="empty" style={{ minHeight: 240 }}>
        {err ? <ErrorNote error={err} onRetry={load} /> : <Spinner size={20} />}
      </div>
    );

  const env = `PRESSCHECK_WEBTRIGGER_URL=${s.webTriggerUrl}\nPRESSCHECK_SECRET=${secret || '<the secret>'}\nnpx github:PROSTLE/presscheck capture <preview URL> --width <frame width> --out capture.json --shot build.jpg\nnpx github:PROSTLE/presscheck push --issue <KEY-1> --design design.json --build capture.json --shot build.jpg --agent "<who pushed>"`;
  return (
    <div className="col" style={{ minHeight: '100vh', background: 'var(--pc-surface)' }}>
      <header className="row gap12 wrap" style={{ padding: '20px 24px 0' }}>
        <Logo size={32} />
        <div className="col grow">
          <h1>Press Check</h1>
          <span className="small subtle">Design review for agent-built UI</span>
        </div>
      </header>
      <nav className="tabs" role="tablist" style={{ padding: '0 16px', borderBottom: '1px solid var(--pc-border)', marginTop: 8 }}>
        {SECTIONS.map(([k, label, icon]) => (
          <button key={k} type="button" role="tab" aria-selected={section === k} onClick={() => setSection(k)}>
            <Icon name={icon} size={15} /> {label}
          </button>
        ))}
      </nav>
      {err && (
        <div style={{ padding: '12px 24px 0' }}>
          <ErrorNote error={err} />
        </div>
      )}
      {section === 'lab' ? (
        <div style={{ height: 'calc(100vh - 140px)', minHeight: 640 }}>
          <Lab initial="sign-in" />
        </div>
      ) : (
        <div className="col" style={{ padding: 24, maxWidth: 960, width: '100%', gap: section === 'evidence' ? 40 : 16 }}>
          {section === 'setup' && (
            <>
              <section className="panel-card col gap12" style={{ padding: 20 }}>
                <div className="row gap8">
                  <Badge n="1" />
                  <h3>Try it in two clicks</h3>
                </div>
                <span className="subtle">Three sample work items, each with a first build that misses the design.</span>
                <div className="row gap8 wrap">
                  <select className="select" style={{ width: 260 }} value={project} onChange={(e) => setProject(e.target.value)} aria-label="Project">
                    {s.projects.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.name} ({p.key})
                      </option>
                    ))}
                  </select>
                  <button type="button" className="btn primary" disabled={busy || !project} onClick={act(async () => setCreated(await call('loadSamples', { projectKey: project })))}>
                    {busy ? <Spinner size={14} /> : <Icon name="flask" size={15} />} Load sample project
                  </button>
                </div>
                {created && (
                  <div className="callout ok enter">
                    <Icon name="check" size={16} style={{ marginTop: 2 }} />
                    <div className="col gap4">
                      <span className="strong">Created {created.length} work items</span>
                      <span className="small">
                        {created.map((c) => `${c.key} · ${c.summary}`).join('   ')}
                      </span>
                      <span className="small">
                        Open {created[0].key}, click the apps button next to its title and choose Press Check. To show the panel everywhere, open its ••• menu and choose “Show for all work items”.
                      </span>
                    </div>
                  </div>
                )}
              </section>
              <section className="panel-card col gap12" style={{ padding: 20 }}>
                <div className="row gap8">
                  <Badge n="2" />
                  <h3>Connect your builds</h3>
                  <span className="grow" />
                  <span className={`chip ${s.hasSecret ? 'ok' : 'warn'}`}>{s.hasSecret ? 'Signing secret set' : 'No signing secret yet'}</span>
                </div>
                <span className="subtle">Your CLI or CI pushes signed captures here.</span>
                <div className="row gap8 wrap">
                  <button type="button" className="btn outline" disabled={busy} onClick={act(async () => {
                    setSecret((await call('rotateSecret')).secret);
                    setS((x) => ({ ...x, hasSecret: true }));
                  })}>
                    <Icon name="refresh" size={14} />
                    {s.hasSecret ? 'Generate a new secret' : 'Generate secret'}
                  </button>
                  {secret && <span className="small" style={{ color: 'var(--pc-warn-text)' }}>Copy it now; it is shown once. Pushes signed with the old secret stop working.</span>}
                </div>
                <pre className="code">{env}</pre>
                <div className="row gap8">
                  <CopyButton text={env} label="Copy setup" />
                </div>
              </section>
              <section className="panel-card col gap8" style={{ padding: 20 }}>
                <div className="row gap8">
                  <Badge n="3" />
                  <h3>Hand findings to coding agents</h3>
                </div>
                <span className="subtle">Rovo and MCP tools: list-deviations, get-design-spec, get-recheck-command.</span>
              </section>
            </>
          )}
          {section === 'rules' && (
            <form
              className="panel-card col gap16"
              style={{ padding: 20 }}
              onSubmit={(e) => {
                e.preventDefault();
                const fd = new FormData(e.currentTarget);
                const tolerances = Object.fromEntries(Object.keys(TOLERANCE_LABELS).map((k) => [k, Number(fd.get(k))]));
                act(async () => {
                  await call('saveConfig', { tolerances, gate: fd.get('gate'), noCheck: fd.get('noCheck') });
                  toast('Rules saved');
                  await load();
                })();
              }}
            >
              <div className="col gap4">
                <h3>What blocks Done</h3>
                <label className="row gap8">
                  <input type="radio" name="gate" value="blocking" defaultChecked={s.config.gate === 'blocking'} /> Blocking differences only (recommended)
                </label>
                <label className="row gap8">
                  <input type="radio" name="gate" value="noticeable" defaultChecked={s.config.gate === 'noticeable'} /> Blocking and noticeable differences
                </label>
              </div>
              <div className="col gap4">
                <h3>Work items with no Press Check result</h3>
                <label className="row gap8">
                  <input type="radio" name="noCheck" value="figma" defaultChecked={(s.config.noCheck || 'figma') === 'figma'} /> Block Done if the work item links a Figma design (recommended)
                </label>
                <label className="row gap8">
                  <input type="radio" name="noCheck" value="block" defaultChecked={s.config.noCheck === 'block'} /> Always block Done
                </label>
                <label className="row gap8">
                  <input type="radio" name="noCheck" value="allow" defaultChecked={s.config.noCheck === 'allow'} /> Don’t block
                </label>
              </div>
              <div className="col gap8">
                <h3>Tolerances</h3>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(200px, 1fr))', gap: 12 }}>
                  {Object.entries(TOLERANCE_LABELS).map(([k, [label, unit]]) => (
                    <label key={k} className="col gap4">
                      <span className="label" style={{ marginBottom: 0 }}>
                        {label} {unit && <span className="subtlest">({unit})</span>}
                      </span>
                      <input className="input" name={k} type="number" step="0.05" min="0" max="50" defaultValue={s.config.tolerances[k]} />
                    </label>
                  ))}
                </div>
              </div>
              <div className="row gap8">
                <button type="submit" className="btn primary" disabled={busy}>
                  Save rules
                </button>
              </div>
            </form>
          )}
          {section === 'evidence' && (
            <>
              <Headline />
              <Benchmark />
              <CrossChecks />
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Badge({ n }) {
  return <span style={{ width: 22, height: 22, borderRadius: '50%', background: 'var(--pc-selected)', color: 'var(--pc-brand-text)', display: 'grid', placeItems: 'center', font: '600 12px var(--pc-font)' }}>{n}</span>;
}

createRoot(document.getElementById('root')).render(
  <ToastHost>
    <Admin />
  </ToastHost>,
);

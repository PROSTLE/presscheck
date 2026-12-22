// Why Done is locked, and the two ways to unlock it: let a coding agent fix the build, or accept each
// blocking difference with a written reason. Updates live: when a fixed build arrives, the dialog turns green.
import React, { useState } from 'react';
import { view } from '@forge/bridge';
import { call } from '../shared/api.js';
import { Icon, CopyButton, Glyph, Values, Spinner, useToast } from '../shared/components.jsx';
import { subjectOf, aspectOf, plural, gateWords, GATE_HINT, designLinkText } from '../shared/format.js';
import { agentPrompt } from '../shared/prompt.js';

export function Gate({ data, reload, activity }) {
  const toast = useToast();
  const c = data.check;
  const blocking = data.deviations.filter((d) => d.status === 'open' && c.gate.severities.includes(d.severity));
  const [picked, setPicked] = useState(() => new Set(blocking.map((d) => d.signature)));
  const [reason, setReason] = useState('');
  const [scope, setScope] = useState('issue');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const lastAgent = activity.find((a) => a.type === 'agent');
  const words = gateWords(data.gateActive);
  const dl = c.designLink;

  const acceptAll = async () => {
    setBusy(true);
    setErr(null);
    try {
      for (const d of blocking.filter((x) => picked.has(x.signature))) await call('accept', { issueKey: data.issueKey, signature: d.signature, reason, scope, checkId: c.id });
      toast(`Accepted ${plural(picked.size, 'difference')}`);
      await reload();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (!c.gate.blocked)
    return (
      <div className="col gap24" style={{ padding: 28 }}>
        <div className="row gap16 enter">
          <span style={{ width: 44, height: 44, borderRadius: 12, background: 'var(--pc-ok-bg)', color: 'var(--pc-ok-icon)', display: 'grid', placeItems: 'center' }}>
            <Icon name="unlock" size={22} />
          </span>
          <div className="col">
            <span className="title-lg">{words.clear}</span>
            <span className="subtle">Nothing blocking is open on build #{c.seq}.</span>
          </div>
        </div>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn primary" onClick={() => view.close()}>
            Close
          </button>
        </div>
      </div>
    );

  return (
    <div className="col gap24" style={{ padding: 28 }}>
      <div className="row gap16">
        <span style={{ width: 44, height: 44, borderRadius: 12, background: 'var(--pc-warn-bg)', color: 'var(--pc-warn-icon)', display: 'grid', placeItems: 'center', flex: 'none' }}>
          <Icon name="lock" size={22} />
        </span>
        <div className="col">
          <span className="title-lg">{words.title}</span>
          <span className="subtle">
            {blocking.length ? `${plural(blocking.length, 'difference')} from the Figma design on build #${c.seq}.` : `Build #${c.seq} wasn’t measured against the linked design.`}
          </span>
          {!data.gateActive && <span className="small subtlest" style={{ marginTop: 4 }}>{GATE_HINT}</span>}
        </div>
      </div>
      {c.gate.designBlocked && (
        <section className="soft col gap8" style={{ padding: 20, background: 'var(--pc-warn-bg)' }}>
          <span className="row gap8 strong" style={{ color: 'var(--pc-warn-text)' }}>
            <Icon name="link" size={16} /> {designLinkText(dl).text}
          </span>
          <span className="small subtle">
            {dl?.pushed ? <>Pushed: <code>{dl.pushed.fileKey}{dl.pushed.nodeId ? ` · ${dl.pushed.nodeId}` : ''}</code>. </> : null}
            Linked: {(dl?.linked || []).slice(0, 3).map((l, i) => (
              <code key={i} style={{ marginRight: 6 }}>{l.fileKey}{l.nodeId ? ` · ${l.nodeId}` : ''}</code>
            ))}
          </span>
          <span className="small">Push the frame linked on this work item, or change the link if the design moved. Accepting differences doesn’t clear this.</span>
        </section>
      )}
      {blocking.length > 0 && (
      <div className="row gap16 wrap" style={{ alignItems: 'stretch' }}>
        <section className="soft col gap16 grow" style={{ padding: 20, flexBasis: 280 }}>
          <span className="row gap8 strong">
            <Icon name="agent" size={17} /> Let your agent fix it
          </span>
          <ol className="col gap10 small" style={{ margin: 0, padding: 0, listStyle: 'none', gap: 10 }}>
            <Step n={1} done={!!lastAgent} text="Reads the findings" />
            <Step n={2} done={false} text="Fixes the CSS and pushes" />
            <Step n={3} done={false} text={data.gateActive ? 'Done unlocks by itself' : 'Turns ready by itself'} />
          </ol>
          <pre className="prompt-peek grow" aria-label="Agent prompt">{agentPrompt(data.issueKey)}</pre>
          <CopyButton text={agentPrompt(data.issueKey)} label="Copy agent prompt" done="Prompt copied" className="btn primary" />
        </section>
        <section className="soft col gap12 grow" style={{ padding: 20, flexBasis: 300 }}>
          <span className="row gap8 strong">
            <Icon name="message" size={17} /> Accept with a reason
          </span>
          <div className="row between small subtle tnum">
            <span>
              {picked.size} of {blocking.length} selected
            </span>
            <button type="button" className="linklike small" onClick={() => setPicked(picked.size === blocking.length ? new Set() : new Set(blocking.map((d) => d.signature)))}>
              {picked.size === blocking.length ? 'Select none' : 'Select all'}
            </button>
          </div>
          <div className="menu" style={{ maxHeight: 180, overflow: 'auto', margin: '0 -8px' }}>
            {blocking.map((d) => (
              <label key={d.signature} className="item" style={{ padding: '6px 8px' }}>
                <input
                  type="checkbox"
                  checked={picked.has(d.signature)}
                  onChange={(e) => {
                    const n = new Set(picked);
                    e.target.checked ? n.add(d.signature) : n.delete(d.signature);
                    setPicked(n);
                  }}
                />
                <span className="grow col" style={{ minWidth: 0 }}>
                  <span className="small strong ellipsis">{subjectOf(d)}</span>
                  <span className="tiny subtle">{aspectOf(d)}</span>
                </span>
                <Values d={d} />
              </label>
            ))}
          </div>
          <textarea className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why these are fine" aria-label="Reason" style={{ minHeight: 60 }} />
          <div className="row between">
            <div className="seg sm" role="group" aria-label="Scope">
              <button type="button" aria-pressed={scope === 'issue'} onClick={() => setScope('issue')}>
                This item
              </button>
              <button type="button" aria-pressed={scope === 'always'} onClick={() => setScope('always')}>
                Always
              </button>
            </div>
            <button type="button" className="btn outline sm" disabled={busy || !picked.size || reason.trim().length < 3} onClick={acceptAll}>
              {busy ? <Spinner size={12} /> : null} Accept {picked.size}
            </button>
          </div>
          {err && <span className="small" style={{ color: 'var(--pc-bad-text)' }}>{err}</span>}
        </section>
      </div>
      )}
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="btn subtle" onClick={() => view.close()}>
          Close
        </button>
      </div>
    </div>
  );
}

// A numbered step, styled like the numbered steps on the admin page; a finished step shows a check.
function Step({ n, done, text }) {
  return (
    <li className="row gap8">
      <span style={{ width: 20, height: 20, borderRadius: '50%', display: 'grid', placeItems: 'center', background: done ? 'var(--pc-ok-icon)' : 'var(--pc-neutral)', color: done ? '#fff' : 'var(--pc-text-subtle)', font: '600 11px/1 var(--pc-font)', fontVariantNumeric: 'tabular-nums', flex: 'none' }}>
        {done ? <Icon name="check" size={11} stroke={3} /> : n}
      </span>
      <span className={done ? '' : 'subtle'}>{text}</span>
    </li>
  );
}

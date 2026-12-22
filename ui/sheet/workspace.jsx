// Live: builds arrive as they are pushed, a before/after swipe between two of them, what changed, and
// what happened on the work item.
import React, { useEffect, useRef, useState } from 'react';
import { call, useImage } from '../shared/api.js';
import { Icon, Glyph, Spinner } from '../shared/components.jsx';
import { ago, sourceLabel, fidelityTone, plural, subjectOf, aspectOf, gateWords } from '../shared/format.js';
import { FrameImage, Swipe, useSize } from '../shared/stage.jsx';

export function Workspace({ data, history, activity, mode, now, onOpenReview, reload }) {
  const [afterId, setAfterId] = useState(history[0]?.id);
  const [pinned, setPinned] = useState(false);
  const [busy, setBusy] = useState(false);
  const newest = history[0]?.id;
  useEffect(() => {
    if (!pinned && newest) setAfterId(newest);
  }, [newest, pinned]);
  const i = Math.max(0, history.findIndex((h) => h.id === afterId));
  const after = history[i];
  const before = history[i + 1] || null;
  const [diff, setDiff] = useState(null);
  useEffect(() => {
    if (!after || !before) return setDiff(null);
    let live = true;
    setDiff(undefined);
    call('diff', { issueKey: data.issueKey, from: before.id, to: after.id })
      .then((x) => live && setDiff(x))
      .catch(() => live && setDiff(null));
    return () => {
      live = false;
    };
  }, [after?.id, before?.id]);
  const canApply = data.sample && !data.sample.fixed && data.check.fidelity < 100;
  const applyFixed = async () => {
    setBusy(true);
    try {
      await call('applyFixedBuild', { issueKey: data.issueKey });
      await reload?.({ type: 'check' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="three" style={{ height: '100%', gridTemplateColumns: '280px minmax(0,1fr) 340px' }}>
      <aside className="side">
        <div className="row between" style={{ padding: '18px 18px 10px' }}>
          <span className="row gap8">
            <span className="strong">Builds</span>
            <span className={`dot ${mode === 'live' ? 'live' : ''}`} title={mode === 'live' ? 'Live' : 'Auto-refresh'} style={{ width: 7, height: 7 }} />
          </span>
          {canApply && (
            <button type="button" className="linklike small" disabled={busy} onClick={applyFixed} title="Sample only: attach the corrected build, as an agent's push would">
              {busy ? 'Applying…' : 'Apply fixed build'}
            </button>
          )}
        </div>
        <div className="scroll grow menu" style={{ padding: '0 10px 16px' }}>
          {history.map((h, k) => {
            const sel = h.id === after?.id;
            return (
              <button
                key={h.id}
                type="button"
                className={`item${sel ? ' selected' : ''}${k === 0 ? ' enter' : ''}`}
                style={{ padding: '12px' }}
                onClick={() => {
                  setAfterId(h.id);
                  setPinned(k !== 0);
                }}
              >
                <span className="col grow" style={{ gap: 2, minWidth: 0 }}>
                  <span className="row gap8">
                    <span className="subj">#{h.seq}</span>
                    {h.blocked && <Icon name="lock" size={12} style={{ color: 'var(--pc-warn-icon)' }} />}
                    <span className="small subtlest">{ago(h.createdAt, now)}</span>
                  </span>
                  <span className="small subtle ellipsis row gap4">
                    {h.meta?.agent ? (
                      <>
                        <Icon name="agent" size={12} /> {h.meta.agent}
                      </>
                    ) : (
                      sourceLabel(h)
                    )}
                  </span>
                </span>
                <span className={`pill ${fidelityTone(h.fidelity) === 'ok' ? 'ok' : fidelityTone(h.fidelity) === 'warn' ? 'brand' : 'warn'}`}>{h.fidelity}%</span>
              </button>
            );
          })}
        </div>
      </aside>

      <section className="col" style={{ minWidth: 0, minHeight: 0 }}>
        <BeforeAfter data={data} before={before} after={after} onOpenReview={onOpenReview} />
      </section>

      <aside className="side right">
        <div className="scroll grow col gap24" style={{ padding: '18px 20px' }}>
          <div className="col gap12">
            <span className="strong">What changed</span>
            {!before && <span className="small subtle">The next build will show up here.</span>}
            {before && diff === undefined && <Spinner />}
            {diff && <Changes diff={diff} />}
          </div>
          <div className="col gap12">
            <span className="strong">Activity</span>
            <Activity items={activity} now={now} gateActive={data.gateActive} />
          </div>
        </div>
      </aside>
    </div>
  );
}

function BeforeAfter({ data, before, after, onOpenReview }) {
  const ref = useRef(null);
  const { width, height } = useSize(ref);
  const frame = data.check.frame;
  const [v, setV] = useState(0.5);
  const a = useImage(data.issueKey, before?.id, 'build', !!before?.hasImages?.build);
  const b = useImage(data.issueKey, after?.id, 'build', !!after?.hasImages?.build);
  const scale = width ? Math.min((width - 64) / frame.width, (height - 104) / frame.height) : 0;
  const W = Math.round(frame.width * scale);
  const H = Math.round(frame.height * scale);
  return (
    <div ref={ref} className="canvas grow" style={{ position: 'relative', minHeight: 0 }}>
      {scale > 0 && after && (
        <div className="col gap16" style={{ position: 'absolute', inset: 0, padding: 32, alignItems: 'center' }}>
          <div className="row between" style={{ width: W }}>
            <span className="row gap12">
              <span className="title-lg tnum">
                {before ? (
                  <>
                    <span className="subtlest">#{before.seq}</span> → #{after.seq}
                  </>
                ) : (
                  `#${after.seq}`
                )}
              </span>
              {before && (
                <span className="vals" style={{ fontSize: 14 }}>
                  <span>{before.fidelity}%</span>
                  <span className="arrow">→</span>
                  <span className="to" style={{ color: after.fidelity >= before.fidelity ? 'var(--pc-ok-text)' : 'var(--pc-warn-text)' }}>{after.fidelity}%</span>
                </span>
              )}
            </span>
            <button type="button" className="btn sm outline" onClick={onOpenReview}>
              Review
            </button>
          </div>
          {before ? (
            <Swipe
              width={W}
              height={H}
              value={v}
              onChange={setV}
              leftLabel={`#${before.seq}`}
              rightLabel={`#${after.seq}`}
              left={<FrameImage src={before.hasImages?.build ? a : ''} frame={frame} scale={scale} elements={[]} alt={`Build ${before.seq}`} />}
              right={<FrameImage src={after.hasImages?.build ? b : ''} frame={frame} scale={scale} elements={[]} alt={`Build ${after.seq}`} />}
            />
          ) : (
            <div className="frame" style={{ width: W, height: H }}>
              <FrameImage src={after.hasImages?.build ? b : ''} frame={frame} scale={scale} elements={data.elements.build} alt={`Build ${after.seq}`} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Changes({ diff }) {
  return (
    <div className="col gap16">
      {diff.resolved.length > 0 && (
        <div className="col gap4">
          <span className="section-title row gap6" style={{ color: 'var(--pc-ok-text)' }}>
            <Icon name="check" size={13} stroke={2.6} /> Fixed · {diff.resolved.length}
          </span>
          {diff.resolved.slice(0, 5).map((r) => (
            <span key={r.signature} className="small ellipsis">
              {subjectOf(r)} <span className="subtle">· {aspectOf(r).toLowerCase()}</span>
            </span>
          ))}
          {diff.resolved.length > 5 && <span className="small subtlest">and {diff.resolved.length - 5} more</span>}
        </div>
      )}
      {diff.introduced.length > 0 && (
        <div className="col gap4">
          <span className="section-title" style={{ color: 'var(--pc-warn-text)' }}>
            New · {diff.introduced.length}
          </span>
          {diff.introduced.map((r) => (
            <span key={r.signature} className="small ellipsis">
              {subjectOf(r)} <span className="subtle">· {aspectOf(r).toLowerCase()}</span>
            </span>
          ))}
        </div>
      )}
      {diff.changes.length > 0 && (
        <div className="col gap8">
          <span className="section-title">Measured styles</span>
          <div className="soft col" style={{ padding: '4px 0' }}>
            {diff.changes.map((c, i) => (
              <div key={i} className="col" style={{ padding: '8px 12px', borderTop: i ? '1px solid var(--pc-border)' : 0 }}>
                <span className="small strong ellipsis" title={c.selector}>
                  {c.name || c.label}
                </span>
                {c.status !== 'changed' && <span className="small subtle">{c.status === 'added' ? 'Now shown' : 'No longer shown'}</span>}
                {c.props.map((p) => (
                  <span key={p.name} className="row gap8 small" style={{ justifyContent: 'space-between' }}>
                    <span className="subtle">{p.name}</span>
                    <span className="vals" style={{ fontSize: 12 }}>
                      {p.name === 'color' || p.name === 'background' ? <span className="swatch" style={{ background: p.before.split(' ')[0], width: 12, height: 12, borderRadius: 3 }} /> : <span>{p.before}</span>}
                      <span className="arrow">→</span>
                      {p.name === 'color' || p.name === 'background' ? <span className="swatch" style={{ background: p.after.split(' ')[0], width: 12, height: 12, borderRadius: 3 }} /> : <span className="to">{p.after}</span>}
                    </span>
                  </span>
                ))}
              </div>
            ))}
          </div>
          {diff.moved > 0 && <span className="small subtlest">{plural(diff.moved, 'element')} moved as a result</span>}
        </div>
      )}
      {!diff.changes.length && !diff.resolved.length && !diff.introduced.length && <span className="small subtle">No visible change.</span>}
    </div>
  );
}

const TOOL = { 'list-deviations': 'Agent read the findings', 'get-design-spec': 'Agent read a Figma spec', 'get-recheck-command': 'Agent asked how to push' };

function Activity({ items, now, gateActive }) {
  const words = gateWords(gateActive);
  if (!items.length) return <span className="small subtle">Nothing yet.</span>;
  return (
    <ol style={{ listStyle: 'none', margin: 0, padding: 0 }} className="col gap12">
      {items.slice(0, 24).map((a, i) => {
        const [icon, tone, text] =
          a.type === 'check'
            ? ['arrowIn', 'var(--pc-brand-text)', `Build #${a.seq} · ${a.fidelity}%`]
            : a.type === 'agent'
              ? ['agent', 'var(--pc-disc-text)', TOOL[a.tool] || a.tool]
              : a.type === 'accept'
                ? ['check', 'var(--pc-ok-text)', 'Difference accepted']
                : a.type === 'unaccept'
                  ? ['undo', 'var(--pc-text-subtle)', 'Acceptance removed']
                  : a.type === 'gate-open'
                    ? ['unlock', 'var(--pc-ok-text)', words.openEvent]
                    : a.type === 'gate-locked'
                      ? ['lock', 'var(--pc-warn-text)', words.lockedEvent]
                      : ['info', 'var(--pc-text-subtle)', a.type];
        const sub = a.type === 'check' ? (a.agent || (a.signed ? 'Signed push' : '')) : a.type === 'accept' ? `“${a.reason}”` : '';
        return (
          <li key={`${a.at}-${i}`} className={`row gap12 ${i === 0 ? 'enter' : ''}`} style={{ alignItems: 'flex-start' }}>
            <span style={{ color: tone, marginTop: 2, flex: 'none' }}>
              <Icon name={icon} size={15} stroke={2.2} />
            </span>
            <span className="col grow" style={{ minWidth: 0 }}>
              <span className="small strong">{text}</span>
              {sub && <span className="small subtle ellipsis">{sub}</span>}
            </span>
            <span className="tiny subtlest" style={{ whiteSpace: 'nowrap', marginTop: 2 }} title={a.at}>
              {ago(a.at, now)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

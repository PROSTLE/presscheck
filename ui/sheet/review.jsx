// Review: each finding drawn on the Figma design and the build, an overlay swipe, a boxes view, and a
// quiet inspector: Figma value, build value, the fix.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { call, copyText, useImage } from '../shared/api.js';
import { Icon, Glyph, Values, FindingRow, Kbd, useToast, Spinner } from '../shared/components.jsx';
import { subjectOf, aspectOf, valueOf, isColour, swatch, ago, fixParts } from '../shared/format.js';
import { redlines, arithmetic, focusRect, toNative, list, splitBoxes, fitAspect } from '../shared/measure.js';
import { Stage, FrameImage, Boxes, Redline, Swipe, useSize } from '../shared/stage.jsx';

const MODES = [
  ['side', 'Side by side'],
  ['overlay', 'Overlay'],
  ['boxes', 'Boxes'],
];

function groups(devs) {
  return {
    open: devs.filter((d) => d.status === 'open'),
    knock: devs.filter((d) => d.status === 'consequence'),
    accepted: devs.filter((d) => d.status === 'accepted'),
  };
}

export function Review({ data, initialId, reload }) {
  const toast = useToast();
  const devs = data.deviations;
  const g = useMemo(() => groups(devs), [devs]);
  const ordered = useMemo(() => [...g.open, ...g.accepted, ...g.knock], [g]);
  const [sel, setSel] = useState(initialId && devs.some((d) => d.id === initialId) ? initialId : ordered[0]?.id);
  const [mode, setMode] = useState('side');
  const [focus, setFocus] = useState(true);
  const [showKnock, setShowKnock] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const d = devs.find((x) => x.id === sel) || ordered[0];
  const idx = ordered.indexOf(d);
  useEffect(() => {
    if (!devs.some((x) => x.id === sel)) setSel(ordered[0]?.id);
  }, [devs]);

  const move = (n) => {
    if (!ordered.length) return;
    const i = (idx + n + ordered.length) % ordered.length;
    setSel(ordered[i].id);
    setAccepting(false);
    if (ordered[i].status === 'consequence') setShowKnock(true);
  };
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest('textarea, input, select')) {
        if (e.key === 'Escape') setAccepting(false);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'j' || e.key === 'ArrowDown') move(1);
      else if (k === 'k' || e.key === 'ArrowUp') move(-1);
      else if (k === 'a' && d?.status === 'open') {
        e.preventDefault();
        setAccepting(true);
      } else if (k === 'c' && d) {
        const fx = fixParts(d);
        copyText(d.fixCss || (fx.decl ? (d.selector ? `${d.selector.split(' > ').slice(-2).join(' > ')} {\n  ${fx.decl}\n}` : fx.decl) : fx.text)).then(() => toast('Fix copied'));
      }
      else if (k === 'f') setFocus((v) => !v);
      else if (['1', '2', '3'].includes(k)) setMode(MODES[Number(k) - 1][0]);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!devs.length)
    return (
      <div className="empty canvas" style={{ height: '100%' }}>
        <div className="col gap12" style={{ alignItems: 'center' }}>
          <span style={{ width: 56, height: 56, borderRadius: 16, background: 'var(--pc-ok-bg)', color: 'var(--pc-ok-icon)', display: 'grid', placeItems: 'center' }}>
            <Icon name="check" size={28} stroke={2.6} />
          </span>
          <span className="title-lg" style={{ color: 'var(--pc-text)' }}>
            Matches the design
          </span>
          <span className="subtle">Build #{data.check.seq} is within tolerance everywhere.</span>
        </div>
      </div>
    );

  return (
    <div className="three" style={{ height: '100%', gridTemplateColumns: '300px minmax(0,1fr) 360px' }}>
      <aside className="side">
        <div className="scroll grow col gap16" style={{ padding: '16px 10px' }}>
          <Group title="To fix" items={g.open} sel={d} onPick={(x) => (setSel(x.id), setAccepting(false))} />
          {g.accepted.length > 0 && <Group title="Accepted" items={g.accepted} sel={d} onPick={(x) => setSel(x.id)} />}
          {g.knock.length > 0 && (
            <div className="col gap4">
              <button type="button" className="row between section-title" style={{ all: 'unset', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', padding: '0 8px', font: '600 12px/16px var(--pc-font)', color: 'var(--pc-text-subtle)' }} onClick={() => setShowKnock((v) => !v)} aria-expanded={showKnock} title="Differences caused by a finding above; they clear when it is fixed">
                <span>Side effects · {g.knock.length}</span>
                <Icon name={showKnock ? 'up' : 'down'} size={14} />
              </button>
              {showKnock && (
                <div className="menu">
                  {g.knock.map((x) => (
                    <FindingRow key={x.id} d={x} sm selected={x.id === d?.id} onClick={() => setSel(x.id)} />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </aside>

      <section className="col" style={{ minWidth: 0, minHeight: 0 }}>
        <div className="row gap8" style={{ padding: '10px 16px', borderBottom: '1px solid var(--pc-border)' }}>
          <div className="seg" role="group" aria-label="View">
            {MODES.map(([k, label], i) => (
              <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)} title={`${label} · ${i + 1}`}>
                {label}
              </button>
            ))}
          </div>
          <span className="grow" />
          <button type="button" className="icon-btn" onClick={() => setFocus((v) => !v)} title={focus ? 'Show the whole frame · F' : 'Zoom to the finding · F'} aria-label={focus ? 'Show the whole frame' : 'Zoom to the finding'}>
            <Icon name={focus ? 'fit' : 'target'} size={16} />
          </button>
        </div>
        <Canvas data={data} d={d} mode={mode} focus={focus} />
      </section>

      <aside className="side right">
        {d && <Inspector key={d.id} d={d} n={idx + 1} total={ordered.length} data={data} devs={devs} accepting={accepting} setAccepting={setAccepting} onMove={move} onJump={(id) => (setSel(id), setShowKnock(true))} reload={reload} />}
      </aside>
    </div>
  );
}

function Group({ title, items, sel, onPick }) {
  return (
    <div className="col gap4">
      <span className="row between" style={{ padding: '0 8px' }}>
        <span className="section-title">{title}</span>
        <span className="small subtlest tnum">{items.length}</span>
      </span>
      {items.length ? (
        <div className="menu">
          {items.map((x) => (
            <FindingRow key={x.id} d={x} selected={x.id === sel?.id} onClick={() => onPick(x)} />
          ))}
        </div>
      ) : (
        <span className="small subtle" style={{ padding: '6px 8px' }}>
          Nothing left
        </span>
      )}
    </div>
  );
}

function Canvas({ data, d, mode, focus }) {
  const ref = useRef(null);
  const { width, height } = useSize(ref);
  const { frame, alignment } = data.check;
  const designSrc = useImage(data.issueKey, data.check.id, 'design', data.check.hasImages?.design);
  const buildSrc = useImage(data.issueKey, data.check.id, 'build', data.check.hasImages?.build);
  const [swipe, setSwipe] = useState(0.5);
  const paneW = mode === 'side' ? (width - 64 - 24) / 2 : width - 64;
  const paneH = mode === 'side' ? height - 64 - 28 : height - 64;
  const view = focus && d ? fitAspect(focusRect(d, alignment, frame), paneW / Math.max(1, paneH), frame) : { x: 0, y: 0, w: frame.width, h: frame.height };
  const rl = d ? redlines(d, alignment) : { design: null, build: null };
  const dSplit = splitBoxes(d, 'design');
  const bSplit = splitBoxes(d, 'build');
  const dBoxes = dSplit.items;
  const bBoxes = bSplit.items.map((b) => toNative(b, alignment));
  const dFrame = dSplit.container;
  const bFrame = bSplit.container && toNative(bSplit.container, alignment);
  const fmt = (v) => valueOf(v, 'px');
  const designLayer = (s) => (
    <>
      <FrameImage src={data.check.hasImages?.design ? designSrc : ''} frame={frame} scale={s} elements={data.elements.design} alt="Figma design" />
      {dFrame && <Boxes boxes={dFrame} scale={s} color="#d6336c66" dashed width={1} />}
      <Boxes boxes={dBoxes} scale={s} color="var(--pc-design)" fill="var(--pc-design-soft)" />
      {rl.design && <Redline seg={rl.design.seg} scale={s} color="var(--pc-design)" label={fmt(rl.design.value)} />}
    </>
  );
  const buildLayer = (s) => (
    <>
      <FrameImage src={data.check.hasImages?.build ? buildSrc : ''} frame={frame} scale={s} elements={data.elements.build} alt="Build screenshot" />
      {bFrame && <Boxes boxes={bFrame} scale={s} color="#1d7afc66" dashed width={1} />}
      <Boxes boxes={bBoxes} scale={s} color="var(--pc-build)" fill="var(--pc-build-soft)" />
      {rl.build && <Redline seg={rl.build.seg} scale={s} color="var(--pc-build)" label={fmt(rl.build.value)} shade="#e5691014" />}
    </>
  );

  return (
    <div ref={ref} className="canvas grow" style={{ position: 'relative', minHeight: 0, overflow: 'hidden' }}>
      {width > 0 && mode === 'side' && (
        <div className="row gap24" style={{ position: 'absolute', inset: 0, padding: 32, alignItems: 'flex-start', justifyContent: 'center' }}>
          {[
            ['Figma', 'var(--pc-design)', designLayer],
            ['Build', 'var(--pc-build)', buildLayer],
          ].map(([label, color, layer]) => (
            <div key={label} className="col gap12" style={{ minWidth: 0 }}>
              <span className="lbl">
                <i style={{ background: color }} />
                {label}
              </span>
              <Stage view={view} width={paneW} height={paneH}>
                {(s) => layer(s)}
              </Stage>
            </div>
          ))}
        </div>
      )}
      {width > 0 && mode === 'overlay' && (
        <div className="col" style={{ position: 'absolute', inset: 0, padding: 32, alignItems: 'center' }}>
          <OverlayStage view={view} width={paneW} height={paneH} designLayer={designLayer} buildLayer={buildLayer} swipe={swipe} setSwipe={setSwipe} />
        </div>
      )}
      {width > 0 && mode === 'boxes' && (
        <div className="col" style={{ position: 'absolute', inset: 0, padding: 32, alignItems: 'center' }}>
          <Stage view={view} width={paneW} height={paneH}>
            {(s) => (
              <>
                <svg width={frame.width * s} height={frame.height * s} style={{ display: 'block', background: 'var(--pc-surface)' }} />
                <Boxes boxes={data.elements.design.filter((e) => !e.root).map((e) => e.box)} scale={s} color="#d6336c55" width={1} />
                <Boxes boxes={data.elements.build.filter((e) => !e.root).map((e) => e.box)} scale={s} color="#1d7afc55" width={1} />
                <Boxes boxes={dBoxes} scale={s} color="var(--pc-design)" fill="var(--pc-design-soft)" width={2} />
                <Boxes boxes={bBoxes} scale={s} color="var(--pc-build)" fill="var(--pc-build-soft)" width={2} />
                {rl.design && <Redline seg={rl.design.seg} scale={s} color="var(--pc-design)" label={fmt(rl.design.value)} />}
                {rl.build && <Redline seg={rl.build.seg} scale={s} color="var(--pc-build)" label={fmt(rl.build.value)} />}
              </>
            )}
          </Stage>
        </div>
      )}
    </div>
  );
}

function OverlayStage({ view, width, height, designLayer, buildLayer, swipe, setSwipe }) {
  const scale = Math.max(0.05, Math.min(width / view.w, height / view.h));
  const w = Math.round(view.w * scale);
  const h = Math.round(view.h * scale);
  const inner = (layer) => <div style={{ position: 'absolute', left: -view.x * scale, top: -view.y * scale }}>{layer(scale)}</div>;
  return <Swipe width={w} height={h} left={inner(designLayer)} right={inner(buildLayer)} leftLabel="Figma" rightLabel="Build" value={swipe} onChange={setSwipe} />;
}

const shortSel = (s) => s.split(' > ').slice(-2).join(' > ');

function Inspector({ d, n, total, data, devs, accepting, setAccepting, onMove, onJump, reload }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [scope, setScope] = useState('issue');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const ta = useRef(null);
  useEffect(() => {
    if (accepting) ta.current?.focus();
  }, [accepting]);
  const math = arithmetic(d);
  const root = d.consequenceOf ? devs.find((x) => x.signature === d.consequenceOf) : null;
  const warn = d.status === 'open' && d.severity === 'blocking';
  const accept = async () => {
    setBusy(true);
    setErr(null);
    try {
      await call('accept', { issueKey: data.issueKey, signature: d.signature, reason, scope, checkId: data.check.id });
      toast('Accepted');
      setAccepting(false);
      await reload();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const undo = async () => {
    setBusy(true);
    try {
      await call('unaccept', { issueKey: data.issueKey, signature: d.signature, checkId: data.check.id });
      toast('Acceptance removed', 'undo');
      await reload();
    } finally {
      setBusy(false);
    }
  };
  const status = d.status === 'accepted' ? ['ok', 'Accepted'] : d.status === 'consequence' ? ['', 'Side effect'] : warn ? ['warn', 'Blocks Done'] : ['', d.severity === 'noticeable' ? 'Noticeable' : 'Minor'];
  const fx = fixParts(d);
  // Spacing: the service names the element that holds the space (or its parent), not the first child of B.
  const code = d.fixCss || (fx.decl ? (d.selector ? `${shortSel(d.selector)} {\n  ${fx.decl}\n}` : fx.decl) : null);
  const copyFix = () => copyText(code || fx.text).then(() => toast('Fix copied'));
  const value = (v, side) => {
    if (isColour(d)) return (
      <>
        <span className="swatch" style={{ background: swatch(v), width: 22, height: 22, borderRadius: 6 }} />
        <span style={{ fontSize: 16 }}>{v === 'gradient' ? 'Gradient' : v}</span>
      </>
    );
    if (d.kind === 'missing') return side === 'design' ? 'Present' : 'Missing';
    return valueOf(v, d.unit);
  };

  return (
    <div className="col" style={{ height: '100%', minHeight: 0 }}>
      <div className="scroll grow col gap24" style={{ padding: '20px 20px 16px' }}>
        <div className="col gap8">
          <div className="row between">
            <span className="small subtlest tnum">
              {n} of {total}
            </span>
            <span className="row">
              <button type="button" className="icon-btn" onClick={() => onMove(-1)} aria-label="Previous finding (K)" title="Previous · K">
                <Icon name="up" size={15} />
              </button>
              <button type="button" className="icon-btn" onClick={() => onMove(1)} aria-label="Next finding (J)" title="Next · J">
                <Icon name="down" size={15} />
              </button>
            </span>
          </div>
          <div className="row gap12">
            <Glyph d={d} />
            <div className="col" style={{ minWidth: 0 }}>
              <span className="title-lg">{subjectOf(d)}</span>
              <span className="row gap8 small subtle">
                {aspectOf(d)}
                <span className={`pill ${status[0]}`} style={{ height: 20 }}>
                  {status[1]}
                </span>
              </span>
            </div>
          </div>
        </div>

        <div className="compare">
          <div>
            <span className="lbl">
              <i style={{ background: 'var(--pc-design)' }} />
              Figma
            </span>
            <span className="big">{value(d.expected, 'design')}</span>
            {d.token && <span className="tiny subtlest mono">{d.token.replace(/^--/, '')}</span>}
          </div>
          <div>
            <span className="lbl">
              <i style={{ background: 'var(--pc-build)' }} />
              Build
            </span>
            <span className="big" style={{ color: warn && !isColour(d) ? 'var(--pc-warn-text)' : undefined }}>
              {value(d.actual, 'build')}
            </span>
            {typeof d.delta === 'number' && (
              <span className="tiny subtlest tnum">
                {d.unit === 'ΔE' ? `ΔE ${Math.round(d.delta * 10) / 10}` : `${d.delta > 0 ? '+' : '−'}${Math.abs(Math.round(d.delta * 10) / 10)}${d.unit === 'px' ? 'px' : ''}`}
              </span>
            )}
          </div>
        </div>

        {d.status === 'consequence' && root && (
          <button type="button" className="item soft" style={{ padding: 12 }} onClick={() => onJump(root.id)}>
            <Icon name="link" size={15} style={{ color: 'var(--pc-text-subtle)' }} />
            <span className="col grow" style={{ minWidth: 0 }}>
              <span className="small subtle">Follows from</span>
              <span className="strong ellipsis">
                {subjectOf(root)} · {aspectOf(root).toLowerCase()}
              </span>
            </span>
            <Icon name="right" size={15} />
          </button>
        )}

        <div className="col gap8">
          <span className="section-title">Fix</span>
          {code ? (
            <div style={{ position: 'relative' }}>
              <pre className="code" style={{ paddingRight: 40, minHeight: 44 }}>{code}</pre>
              <button type="button" className="icon-btn" style={{ position: 'absolute', top: 6, right: 6 }} onClick={copyFix} aria-label="Copy fix" title="Copy · C">
                <Icon name="copy" size={15} />
              </button>
            </div>
          ) : (
            <span className="subtle">{fx.text}</span>
          )}
        </div>

        {d.status === 'accepted' && d.acceptance && (
          <div className="soft col gap6" style={{ padding: 14 }}>
            <span className="row gap6 small strong" style={{ color: 'var(--pc-ok-text)' }}>
              <Icon name="check" size={14} stroke={2.6} /> Accepted {d.acceptance.scope === 'always' ? 'everywhere' : 'here'} · {ago(d.acceptance.at)}
            </span>
            <span className="small">“{d.acceptance.reason}”</span>
            <button type="button" className="linklike small" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={undo}>
              Undo
            </button>
          </div>
        )}

        {d.status === 'open' &&
          (accepting ? (
            <div className="col gap8 enter">
              <textarea id="reason" ref={ta} className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why is this difference fine?" aria-label="Reason" />
              <div className="row between">
                <div className="seg sm" role="group" aria-label="Scope">
                  <button type="button" aria-pressed={scope === 'issue'} onClick={() => setScope('issue')}>
                    This item
                  </button>
                  <button type="button" aria-pressed={scope === 'always'} onClick={() => setScope('always')}>
                    Always
                  </button>
                </div>
                <span className="row gap4">
                  <button type="button" className="btn subtle sm" onClick={() => setAccepting(false)}>
                    Cancel
                  </button>
                  <button type="button" className="btn primary sm" disabled={busy || reason.trim().length < 3} onClick={accept}>
                    {busy ? <Spinner size={12} /> : null} Accept
                  </button>
                </span>
              </div>
              {err && <span className="small" style={{ color: 'var(--pc-bad-text)' }}>{err}</span>}
            </div>
          ) : (
            <button type="button" className="btn outline block" onClick={() => setAccepting(true)}>
              Accept with reason
            </button>
          ))}

        <details>
          <summary className="section-title" style={{ cursor: 'pointer', listStyle: 'none' }}>
            <span className="row gap4">
              <Icon name="right" size={12} /> Measurement
            </span>
          </summary>
          <div className="col gap8 small" style={{ marginTop: 10 }}>
            {math && (
              <div className="code tnum">
                Figma {math.design.to} − {math.design.from} = {math.design.value}px{'\n'}Build {math.build.to} − {math.build.from} = {math.build.value}px
              </div>
            )}
            <span className="subtle">{d.message}.</span>
            {d.figmaPath && <span className="subtle">{d.figmaPath}</span>}
            {d.selector && <code className="subtle" style={{ wordBreak: 'break-all' }}>{d.selector}</code>}
          </div>
        </details>
      </div>
      <div className="row gap8" style={{ padding: '12px 20px', borderTop: '1px solid var(--pc-border)' }}>
        <button type="button" className="btn primary grow" onClick={() => onMove(1)}>
          Next finding
        </button>
        <span className="row gap4 tiny subtlest" title="J / K move · A accept · C copy fix · F zoom">
          <Kbd>J</Kbd>
          <Kbd>K</Kbd>
        </span>
      </div>
    </div>
  );
}

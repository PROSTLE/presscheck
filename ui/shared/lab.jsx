// Tamper lab: the sample page rendered live in your browser. Change anything (or let it plant three hidden
// mistakes) and watch Press Check re-measure the real layout and find them. Same capture script and engine
// as the server; nothing here is simulated.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { call } from './api.js';
import { Icon, Ring, FindingRow, Spinner, useToast } from './components.jsx';
import { plural, subjectOf, aspectOf } from './format.js';
import { toNative, list } from './measure.js';
import { useSize } from './stage.jsx';
import { check } from '../../src/core/index.js';
import { variantFor, applyTextChange, chooseTargets, judge } from './sabotage.js';

const camel = (p) => p.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
/** mulberry32: a small seeded generator for repeatable lab rounds. */
function seeded(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function selectorFor(el) {
  if (el.dataset?.testid) return `[data-testid="${el.dataset.testid}"]`;
  if (el.id) return `#${CSS.escape(el.id)}`;
  const parts = [];
  let cur = el;
  while (cur && cur.nodeType === 1 && cur.tagName !== 'BODY' && parts.length < 4) {
    if (cur.id) {
      parts.unshift(`#${CSS.escape(cur.id)}`);
      break;
    }
    let part = cur.tagName.toLowerCase();
    const cls = [...cur.classList][0];
    if (cls) part += `.${CSS.escape(cls)}`;
    const parent = cur.parentElement;
    if (parent) {
      const same = [...parent.children].filter((c) => c.tagName === cur.tagName && (!cls || c.classList.contains(cls)));
      if (same.length > 1) part += `:nth-of-type(${[...parent.children].filter((c) => c.tagName === cur.tagName).indexOf(cur) + 1})`;
    }
    parts.unshift(part);
    cur = parent;
  }
  return parts.join(' > ');
}

const CONTROLS = [
  { prop: 'margin-top', label: 'Space above', unit: 'px', step: 1 },
  { prop: 'padding', label: 'Padding', unit: 'px', step: 1, read: 'paddingTop' },
  { prop: 'gap', label: 'Gap', unit: 'px', step: 1, read: 'rowGap', when: (cs) => /flex|grid/.test(cs.display) },
  { prop: 'font-size', label: 'Font size', unit: 'px', step: 1 },
  { prop: 'border-radius', label: 'Corner radius', unit: 'px', step: 1, read: 'borderTopLeftRadius' },
];

export function Lab({ initial = 'sign-in', compact }) {
  const toast = useToast();
  const [screens, setScreens] = useState([]);
  const [name, setName] = useState(initial);
  const [lab, setLab] = useState(null);
  const [err, setErr] = useState(null);
  const frameRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [base, setBase] = useState(null); // baseline result in this browser
  const [res, setRes] = useState(null);
  const [ms, setMs] = useState(null);
  const [edits, setEdits] = useState([]); // { id, selector, prop, value, label }
  const [mystery, setMystery] = useState(null); // { variants, revealed, verdicts }
  const [sel, setSel] = useState(null); // { selector, el }
  const [hover, setHover] = useState(null);
  const [focusDev, setFocusDev] = useState(null);
  const undoText = useRef([]);
  const wrapRef = useRef(null);
  const { width, height } = useSize(wrapRef);

  useEffect(() => {
    call('labScreens').then(setScreens).catch(() => {});
  }, []);
  useEffect(() => {
    setLab(null);
    setReady(false);
    setBase(null);
    setRes(null);
    setEdits([]);
    setMystery(null);
    setSel(null);
    call('labData', { name })
      .then(setLab)
      .catch((e) => setErr(e.message));
  }, [name]);

  const doc = () => frameRef.current?.contentDocument;
  const measure = useCallback(() => {
    const d = doc();
    if (!d || !frameRef.current.contentWindow.__pcCapture) return null;
    const t0 = performance.now();
    const capture = frameRef.current.contentWindow.__pcCapture({ frameLeft: 0, frameTop: 0 });
    const r = check(lab.design, capture);
    setMs(performance.now() - t0);
    return { r, capture };
  }, [lab]);

  // Load the page into the frame: the sample HTML plus the capture script, both from this app's own origin.
  const srcDoc = useMemo(() => (lab ? lab.html.replace('</body>', '<script src="./capture-runner.js"></script></body>') : ''), [lab]);
  const onLoad = async () => {
    const w = frameRef.current.contentWindow;
    for (let i = 0; i < 50 && !w.__pcCapture; i++) await new Promise((r) => setTimeout(r, 40));
    await w.document.fonts.ready;
    await new Promise((r) => w.requestAnimationFrame(() => w.requestAnimationFrame(r)));
    const m = measure();
    if (!m) return setErr('The capture script did not load in the frame.');
    setBase({ ...m, sigs: new Set(m.r.deviations.map((x) => x.signature)) });
    setRes(m.r);
    setReady(true);
  };

  // Re-measure after every change.
  const apply = useCallback(
    (nextEdits, nextMystery) => {
      const d = doc();
      if (!d) return;
      let style = d.getElementById('pc-lab-edits');
      if (!style) {
        style = d.createElement('style');
        style.id = 'pc-lab-edits';
        d.head.append(style);
      }
      undoText.current.forEach((u) => u());
      undoText.current = [];
      const css = [...nextEdits.filter((e) => e.prop !== 'text').map((e) => `${e.selector}{${e.prop}:${e.value} !important}`), ...(nextMystery?.variants || []).filter((v) => v.css).map((v) => v.css)];
      style.textContent = css.join('\n');
      for (const e of nextEdits) if (e.prop === 'text') { const el = d.querySelector(e.selector); if (el) { const before = el.textContent; el.textContent = e.value; undoText.current.push(() => (el.textContent = before)); } }
      for (const v of nextMystery?.variants || []) if (v.text) { const u = applyTextChange(d, v.selector); if (u) undoText.current.push(u); }
      const m = measure();
      if (!m) return;
      setRes(m.r);
      if (nextMystery) {
        const verdicts = nextMystery.variants.map((v) => judge(v, { baselineSigs: base.sigs, result: m.r, targetSet: nextMystery.sets[v.id] }));
        setMystery({ ...nextMystery, verdicts });
      }
    },
    [measure, base],
  );

  const addEdit = (selector, prop, value, label) => {
    const next = [...edits.filter((e) => !(e.selector === selector && e.prop === prop)), { id: `${selector}|${prop}`, selector, prop, value, label }];
    setEdits(next);
    apply(next, mystery);
  };
  const removeEdit = (id) => {
    const next = edits.filter((e) => e.id !== id);
    setEdits(next);
    apply(next, mystery);
  };
  const reset = () => {
    setEdits([]);
    setMystery(null);
    apply([], null);
  };

  const plant = () => {
    const d = doc();
    // Start from the clean page: base values and target areas must come from the untouched layout.
    apply([], null);
    // Tests and the evidence script set window.__pcSeed for repeatable rounds; people get Math.random.
    const rnd = typeof window.__pcSeed === 'number' ? seeded(window.__pcSeed++) : Math.random;
    const vs = chooseTargets(lab.targets, 3, rnd)
      .map((t) => variantFor(t, d, rnd))
      .filter(Boolean);
    // Which design elements each target covers, from the clean measurement (as the benchmark does).
    const sets = {};
    const bbox = new Map(base.capture.elements.map((e) => [e.id, e.box]));
    for (const v of vs) {
      const rects = [...d.querySelectorAll(v.selector)].map((e) => {
        const r = e.getBoundingClientRect();
        return { x: r.left + d.defaultView.scrollX, y: r.top + d.defaultView.scrollY, w: r.width, h: r.height };
      });
      const inside = (b) => rects.some((r) => b.x >= r.x - 1 && b.y >= r.y - 1 && b.x + b.w <= r.x + r.w + 1 && b.y + b.h <= r.y + r.h + 1);
      sets[v.id] = new Set(base.r.matches.filter((m) => bbox.get(m.build) && inside(bbox.get(m.build))).map((m) => m.design));
    }
    const m = { variants: vs, sets, revealed: false, verdicts: [] };
    setEdits([]);
    apply([], m);
    
  };

  // Hover/click to pick an element inside the live page.
  useEffect(() => {
    const d = doc();
    if (!ready || !d) return undefined;
    const pickable = (t) => (t && t.nodeType === 1 && t !== d.body && t !== d.documentElement ? t : null);
    const over = (e) => setHover(pickable(e.target));
    const click = (e) => {
      e.preventDefault();
      const el = pickable(e.target);
      if (el) setSel({ el, selector: selectorFor(el) });
    };
    d.addEventListener('mouseover', over);
    d.addEventListener('click', click, true);
    d.addEventListener('submit', (e) => e.preventDefault(), true);
    return () => {
      d.removeEventListener('mouseover', over);
      d.removeEventListener('click', click, true);
    };
  }, [ready]);

  if (err) return <div className="empty">{err}</div>;
  const frame = lab?.frame || { width: 960, height: 720 };
  const scale = width ? Math.min((width - 64) / frame.width, (height - 112) / frame.height, 1) : 0;
  const rootFindings = res ? res.deviations.filter((x) => !x.consequenceOf && (!base || !base.sigs.has(x.signature))) : [];
  const baselineClean = !base || base.r.deviations.length === 0;
  const rectOf = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  };
  const hl = rectOf(hover);
  const sl = sel ? rectOf(sel.el) : null;
  const fd = focusDev ? res?.deviations.find((x) => x.id === focusDev) : null;
  const loadFirst = () => {
    const rules = lab.firstCss.map((r) => {
      const m = r.match(/^(.*)\{([a-z-]+):(.*?)( !important)?\}$/);
      return m && { id: `${m[1]}|${m[2]}`, selector: m[1], prop: m[2], value: m[3], label: 'first build' };
    });
    const next = rules.filter(Boolean);
    setEdits(next);
    setMystery(null);
    apply(next, null);
  };

  return (
    <div className="three" style={{ height: '100%', gridTemplateColumns: 'minmax(0,1fr) 340px' }}>
      <section className="col" style={{ minWidth: 0, minHeight: 0 }}>
        <div ref={wrapRef} className="canvas grow" data-baseline={base ? (baselineClean ? 'clean' : 'differs') : undefined} style={{ position: 'relative', minHeight: 0, overflow: 'hidden' }}>
          <div className="row gap8 floating" style={{ position: 'absolute', top: 16, left: '50%', transform: 'translateX(-50%)', padding: 6, zIndex: 2 }}>
            <div className="seg sm" role="group" aria-label="Sample screen">
              {(screens.length ? screens : [{ name, summary: name }]).map((x) => (
                <button key={x.name} type="button" aria-pressed={x.name === name} onClick={() => setName(x.name)}>
                  {x.summary.replace(/ (screen|cards)$/i, '')}
                </button>
              ))}
            </div>
            <span style={{ width: 1, alignSelf: 'stretch', background: 'var(--pc-border)' }} />
            <button type="button" className="btn sm primary" disabled={!ready} onClick={plant}>
              <Icon name="dice" size={14} /> Plant 3 mistakes
            </button>
            {lab?.firstCss && (
              <button type="button" className="btn sm subtle" disabled={!ready} onClick={loadFirst} title="Apply the sample's first-build mistakes">
                First build
              </button>
            )}
            <button type="button" className="icon-btn" disabled={!ready || (!edits.length && !mystery)} onClick={reset} aria-label="Reset the page" title="Reset">
              <Icon name="undo" size={15} />
            </button>
          </div>
          {!lab && (
            <div className="empty" style={{ position: 'absolute', inset: 0 }}>
              <Spinner />
            </div>
          )}
          {lab && scale > 0 && (
            <div style={{ position: 'absolute', left: (width - frame.width * scale) / 2, top: 80, width: frame.width * scale, height: frame.height * scale }} className="frame">
              <div style={{ width: frame.width, height: frame.height, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
                <iframe ref={frameRef} title="Live sample page" srcDoc={srcDoc} onLoad={onLoad} style={{ width: frame.width, height: frame.height, border: 0, display: 'block', cursor: 'crosshair' }} />
              </div>
              {hl && <Outline r={hl} s={scale} color="#1d7afc80" />}
              {sl && <Outline r={sl} s={scale} color="var(--pc-build)" width={2} />}
              {fd && list(fd.boxes?.design).map((b, i) => <Outline key={`d${i}`} r={b} s={scale} color="var(--pc-design)" width={2} label={i === 0 ? 'Figma' : null} />)}
              {fd && list(fd.boxes?.build).map((b, i) => <Outline key={`b${i}`} r={toNative(b, res.alignment)} s={scale} color="var(--pc-build)" width={2} />)}
            </div>
          )}
          {!baselineClean && (
            <div className="pill warn" style={{ position: 'absolute', bottom: 16, left: '50%', transform: 'translateX(-50%)' }} title="Press Check is calibrated for Chromium">
              This browser renders the sample slightly differently; those differences are ignored
            </div>
          )}
        </div>
      </section>

      <aside className="side right">
        <div className="scroll grow col gap24" style={{ padding: '20px' }}>
          <div className="row gap16">
            <Ring value={res?.fidelity ?? 100} size={56} stroke={5} label={false} />
            <div className="col">
              <span className="display" style={{ fontSize: 30, lineHeight: '34px' }}>
                {res ? `${res.fidelity}%` : '—'}
              </span>
              <span className="small subtle">{ready ? (rootFindings.length ? plural(rootFindings.length, 'finding') : 'Matches the design') : 'Rendering…'}</span>
            </div>
          </div>
          <MysteryPanel mystery={mystery} onReveal={() => setMystery({ ...mystery, revealed: true })} />
          {sel && <Editor key={sel.selector} sel={sel} doc={doc()} onEdit={addEdit} onClose={() => setSel(null)} />}
          {!sel && !mystery && !edits.length && ready && <span className="small subtle">Click anything on the page to change it.</span>}
          {edits.length > 0 && (
            <div className="col gap6">
              <span className="section-title">Your changes</span>
              <div className="menu">
                {edits.map((e) => (
                  <div key={e.id} className="row gap8 small" style={{ padding: '4px 8px' }}>
                    <span className="grow ellipsis">
                      <span className="strong">{e.selector.split(' > ').slice(-1)[0]}</span> <span className="subtle">{e.prop}: {e.value}</span>
                    </span>
                    <button type="button" className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => removeEdit(e.id)} aria-label="Remove change">
                      <Icon name="x" size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
          {rootFindings.length > 0 && (
            <div className="col gap6">
              <span className="section-title">Found</span>
              <div className="menu" style={{ margin: '0 -10px' }}>
                {rootFindings.map((x) => (
                  <FindingRow key={x.signature} d={{ ...x, status: 'open', figmaName: x.designRef?.name, relation: x.relation }} selected={focusDev === x.id} onClick={() => setFocusDev(focusDev === x.id ? null : x.id)} />
                ))}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

function Outline({ r, s, color, width = 1.5, label }) {
  return (
    <div style={{ position: 'absolute', left: r.x * s, top: r.y * s, width: Math.max(1, r.w * s), height: Math.max(1, r.h * s), boxShadow: `0 0 0 ${width}px ${color}`, borderRadius: 2, pointerEvents: 'none' }}>
      {label && (
        <span className="tiny" style={{ position: 'absolute', top: -16, left: -2, background: color, color: '#fff', padding: '0 4px', borderRadius: 3, fontWeight: 600 }}>
          {label}
        </span>
      )}
    </div>
  );
}

function MysteryPanel({ mystery, onReveal }) {
  if (!mystery) return null;
  const caught = mystery.verdicts.filter((v) => v.caught).length;
  return (
    <div className="soft col gap12" style={{ padding: 16 }}>
      <div className="row between">
        <span className="strong">{mystery.revealed ? `Caught ${caught} of ${mystery.variants.length}` : `${mystery.variants.length} hidden mistakes`}</span>
        {!mystery.revealed && (
          <button type="button" className="btn sm primary" onClick={onReveal}>
            Reveal
          </button>
        )}
      </div>
      {mystery.revealed &&
        mystery.variants.map((v, i) => (
          <div key={v.id} className="row gap8" style={{ alignItems: 'flex-start' }}>
            <Icon name={mystery.verdicts[i]?.caught ? 'check' : 'x'} size={15} stroke={2.6} style={{ marginTop: 2, flex: 'none', color: mystery.verdicts[i]?.caught ? 'var(--pc-ok-icon)' : 'var(--pc-bad-icon)' }} />
            <span className="col" style={{ minWidth: 0 }}>
              <span className="small strong ellipsis">{mystery.verdicts[i]?.by ? `${subjectOf({ ...mystery.verdicts[i].by, figmaName: mystery.verdicts[i].by.designRef?.name })} · ${aspectOf(mystery.verdicts[i].by).toLowerCase()}` : v.selector}</span>
              <span className="small subtle">{v.describe}</span>
            </span>
          </div>
        ))}
    </div>
  );
}

function Editor({ sel, doc, onEdit, onClose }) {
  const win = doc.defaultView;
  const cs = win.getComputedStyle(sel.el);
  const text = sel.el.children.length === 0 ? sel.el.textContent.trim() : null;
  const toHex = (c) => {
    const m = c.match(/\d+(\.\d+)?/g);
    if (!m) return '#000000';
    return `#${m.slice(0, 3).map((x) => Number(x).toString(16).padStart(2, '0')).join('')}`;
  };
  return (
    <div className="soft col gap12 enter" style={{ padding: 16 }}>
      <div className="row between">
        <span className="strong ellipsis" title={sel.selector}>{sel.selector.split(' > ').slice(-1)[0]}</span>
        <button type="button" className="icon-btn" style={{ width: 24, height: 24 }} onClick={onClose} aria-label="Close editor">
          <Icon name="x" size={13} />
        </button>
      </div>
      {CONTROLS.filter((c) => !c.when || c.when(cs)).map((c) => {
        const cur = parseFloat(cs[c.read || camel(c.prop)]) || 0;
        return (
          <div key={c.prop} className="row gap8">
            <span className="small subtle grow">{c.label}</span>
            <button type="button" className="btn sm icon outline" onClick={() => onEdit(sel.selector, c.prop, `${cur - c.step}px`, c.label)} aria-label={`${c.label} minus`}>
              <Icon name="minus" size={12} />
            </button>
            <span className="small tnum strong" style={{ width: 44, textAlign: 'center' }}>{Math.round(cur * 10) / 10}px</span>
            <button type="button" className="btn sm icon outline" onClick={() => onEdit(sel.selector, c.prop, `${cur + c.step}px`, c.label)} aria-label={`${c.label} plus`}>
              <Icon name="plus" size={12} />
            </button>
          </div>
        );
      })}
      <div className="row gap8">
        <span className="small subtle grow">Weight</span>
        <select className="select" style={{ width: 96, padding: '2px 6px' }} value={String(parseInt(cs.fontWeight, 10))} onChange={(e) => onEdit(sel.selector, 'font-weight', e.target.value, 'Font weight')}>
          {[400, 500, 600, 700].map((w) => (
            <option key={w} value={w}>{w}</option>
          ))}
        </select>
      </div>
      <div className="row gap8">
        <span className="small subtle grow">Colour · fill</span>
        <input type="color" value={toHex(cs.color)} onChange={(e) => onEdit(sel.selector, 'color', e.target.value, 'Text colour')} aria-label="Text colour" />
        <input type="color" value={toHex(cs.backgroundColor)} onChange={(e) => onEdit(sel.selector, 'background-color', e.target.value, 'Fill')} aria-label="Fill colour" />
      </div>
      {text && (
        <div className="row gap8">
          <span className="small subtle" style={{ width: 60 }}>Text</span>
          <input className="input" defaultValue={text} onKeyDown={(e) => e.key === 'Enter' && onEdit(sel.selector, 'text', e.currentTarget.value, 'Text')} onBlur={(e) => e.currentTarget.value !== text && onEdit(sel.selector, 'text', e.currentTarget.value, 'Text')} />
        </div>
      )}
      <button type="button" className="btn sm subtle" style={{ alignSelf: 'flex-start' }} onClick={() => onEdit(sel.selector, 'display', 'none', 'Hidden')}>
        <Icon name="eyeOff" size={13} /> Hide
      </button>
    </div>
  );
}

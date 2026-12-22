import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { Icon, Logo } from './icons.jsx';
import { copyText } from './api.js';
import { subjectOf, aspectOf, isColour, swatch, fidelityTone, ago } from './format.js';

export { Icon, Logo };

/** Match ring: the fidelity score, coloured by how close the build is. */
export function Ring({ value, size = 72, stroke = 7, label = true }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const tone = fidelityTone(value);
  const color = tone === 'ok' ? 'var(--pc-ok-icon)' : 'var(--pc-brand)';
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Design match ${value}%`} style={{ flex: 'none' }}>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--pc-neutral)" strokeWidth={stroke} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${(c * value) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} style={{ transition: 'stroke-dasharray .5s ease' }} />
      {label && (
        <text x="50%" y="50%" dy="0.35em" textAnchor="middle" fontSize={size * 0.22} fontWeight="600" fill="var(--pc-text)" style={{ fontFamily: 'var(--pc-font)', fontVariantNumeric: 'tabular-nums' }}>
          {Math.round(value)}%
        </text>
      )}
    </svg>
  );
}

const KIND_ICON = { spacing: 'spacing', font: 'type', size: 'resize', radius: 'corner', stroke: 'border', text: 'lines', wrap: 'lines', missing: 'missing', extra: 'missing', position: 'target' };

/** Kind glyph with a severity dot; colour findings show the two colours instead. */
export function Glyph({ d, sm }) {
  const sev = d.status === 'accepted' ? 'accepted' : d.status === 'consequence' ? 'cosmetic' : d.severity;
  if (isColour(d))
    return (
      <span className={`glyph${sm ? ' sm' : ''}`} style={{ overflow: 'visible', background: 'none', padding: 0 }}>
        <span style={{ width: '100%', height: '100%', borderRadius: 'inherit', overflow: 'hidden', display: 'flex', boxShadow: 'inset 0 0 0 1px #091e4226' }} title={`Figma ${d.expected} · Build ${d.actual}`}>
          <i style={{ flex: 1, background: swatch(d.expected) }} />
          <i style={{ flex: 1, background: swatch(d.actual) }} />
        </span>
        <span className={`sev ${sev}`} />
      </span>
    );
  return (
    <span className={`glyph${sm ? ' sm' : ''}`}>
      <Icon name={KIND_ICON[d.kind] || 'target'} size={sm ? 14 : 16} />
      <span className={`sev ${sev}`} />
    </span>
  );
}

const n1 = (v) => Math.round(v * 10) / 10;
const short1 = (v) => (Math.abs(v) >= 10 ? Math.round(v) : n1(v));

/** Figma value → build value, the way a designer reads it. */
export function Values({ d, big }) {
  const warn = d.status === 'open' && d.severity === 'blocking';
  if (d.kind === 'missing') return <span className={`pill${warn ? ' warn' : ''}`}>Missing</span>;
  if (d.kind === 'extra') return <span className="pill">Extra</span>;
  if (d.kind === 'text') return <span className={`pill${warn ? ' warn' : ''}`}>Text changed</span>;
  if (isColour(d))
    return (
      <span className="vals" title={`Figma ${d.expected} · Build ${d.actual}`}>
        <span className="swatch" style={{ background: swatch(d.expected) }} />
        <span className="arrow">→</span>
        <span className="swatch" style={{ background: swatch(d.actual) }} />
      </span>
    );
  if (typeof d.expected === 'number' && typeof d.actual === 'number') {
    const unit = d.unit === 'px' ? 'px' : '';
    return (
      <span className="vals" style={big ? { fontSize: 15 } : undefined}>
        <span>{short1(d.expected)}</span>
        <span className="arrow">→</span>
        <span className={`to${warn ? ' warn' : ''}`}>
          {short1(d.actual)}
          {unit && <span className="unit">{unit}</span>}
        </span>
      </span>
    );
  }
  // Short word values (font style, border sides, typeface, an elliptical radius): show them as they are.
  const word = (v) => (typeof v === 'number' ? short1(v) : typeof v === 'string' && v.length <= 18 ? v : null);
  if (word(d.expected) != null && word(d.actual) != null) {
    const unit = d.unit === 'px' ? 'px' : '';
    return (
      <span className="vals" style={big ? { fontSize: 15 } : undefined}>
        <span>{word(d.expected)}</span>
        <span className="arrow">→</span>
        <span className={`to${warn ? ' warn' : ''}`}>
          {word(d.actual)}
          {unit && <span className="unit">{unit}</span>}
        </span>
      </span>
    );
  }
  return <span className="pill">Changed</span>;
}

/** One finding: what, where, and Figma → build. No prose. */
export function FindingRow({ d, selected, onClick, sm }) {
  return (
    <button type="button" className={`item${selected ? ' selected' : ''}`} onClick={onClick} aria-current={selected || undefined} title={d.message}>
      <Glyph d={d} sm={sm} />
      <span className="grow col" style={{ minWidth: 0 }}>
        <span className="subj ellipsis">{subjectOf(d)}</span>
        <span className="aspect ellipsis">{aspectOf(d)}</span>
      </span>
      <Values d={d} />
    </button>
  );
}

export function Kbd({ children }) {
  return <kbd className="kbd">{children}</kbd>;
}

export function Spinner({ size = 16 }) {
  return <span className="spinner" style={{ width: size, height: size }} role="status" aria-label="Loading" />;
}

export function LiveBadge({ mode, at, now }) {
  const text = mode === 'live' ? 'Live' : mode === 'polling' ? 'Auto-refresh' : 'Connecting';
  const tip = mode === 'live' ? 'Subscribed to Forge Realtime: new builds and actions appear as they happen.' : mode === 'polling' ? 'Realtime unavailable here, so this view re-reads every 15 seconds.' : 'Connecting to live updates…';
  return (
    <span className="row gap6 small subtle" title={tip}>
      <span className={`dot ${mode === 'live' ? 'live' : mode === 'polling' ? 'ok' : ''}`} />
      <span className="strong" style={{ color: 'var(--pc-text)' }}>{text}</span>
      {at && <span>· updated {ago(at, now)}</span>}
    </span>
  );
}

/** Tiny fidelity trend for the panel header. */
export function Sparkline({ points, width = 96, height = 24 }) {
  if (!points || points.length < 2) return null;
  const min = Math.min(...points, 60);
  const xs = (i) => (i / (points.length - 1)) * (width - 4) + 2;
  const ys = (v) => height - 3 - ((v - min) / (100 - min || 1)) * (height - 6);
  const d = points.map((v, i) => `${i ? 'L' : 'M'}${xs(i).toFixed(1)} ${ys(v).toFixed(1)}`).join(' ');
  const last = points[points.length - 1];
  return (
    <svg width={width} height={height} aria-label={`Match over the last ${points.length} builds: ${points.join(', ')}%`} role="img">
      <path d={d} fill="none" stroke="var(--pc-brand)" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={xs(points.length - 1)} cy={ys(last)} r="2.5" fill={last >= 99.5 ? 'var(--pc-ok-icon)' : 'var(--pc-brand)'} />
    </svg>
  );
}

const ToastCtx = createContext(() => {});
export function ToastHost({ children }) {
  const [toast, setToast] = useState(null);
  const timer = useRef(null);
  const seq = useRef(0);
  const show = useCallback((text, icon = 'check') => {
    clearTimeout(timer.current);
    seq.current += 1;
    setToast({ text, icon, k: seq.current });
    timer.current = setTimeout(() => setToast(null), 2600);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {toast && (
        <div className="toast" role="status" key={toast.k}>
          <Icon name={toast.icon} size={16} />
          {toast.text}
        </div>
      )}
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

export function CopyButton({ text, label = 'Copy', done = 'Copied', className = 'btn sm outline', icon = true }) {
  const toast = useToast();
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        await copyText(text);
        toast(done);
      }}
    >
      {icon && <Icon name="copy" size={14} />}
      {label}
    </button>
  );
}

export function ErrorNote({ error, onRetry }) {
  if (!error) return null;
  return (
    <div className="callout bad" role="alert">
      <Icon name="alert" size={16} style={{ color: 'var(--pc-bad-icon)', marginTop: 2 }} />
      <div className="grow">{error}</div>
      {onRetry && (
        <button type="button" className="btn sm" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function Field({ label, children, hint }) {
  return (
    <label className="col gap4" style={{ display: 'flex' }}>
      <span className="label" style={{ marginBottom: 0 }}>{label}</span>
      {children}
      {hint && <span className="tiny subtlest">{hint}</span>}
    </label>
  );
}

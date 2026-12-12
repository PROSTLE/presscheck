// Drawing surfaces: a frame region scaled to fit, image/wireframe layers, boxes, redlines and a swipe.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { list } from './measure.js';

export function useSize(ref) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setSize({ width: Math.floor(e.contentRect.width), height: Math.floor(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/** Fit `view` (a rect in frame pixels) into width×height; children get the scale via render prop. */
export function Stage({ view, width, height, children, className = 'frame', style, onPointerDown, innerRef }) {
  const scale = Math.max(0.05, Math.min(width / view.w, height / view.h));
  const w = Math.round(view.w * scale);
  const h = Math.round(view.h * scale);
  return (
    <div className={className} style={{ width: w, height: h, ...style }} onPointerDown={onPointerDown} ref={innerRef}>
      <div style={{ position: 'absolute', left: -view.x * scale, top: -view.y * scale, transformOrigin: '0 0' }}>{children(scale)}</div>
    </div>
  );
}

export function FrameImage({ src, frame, scale, elements, alt }) {
  if (src) return <img src={src} alt={alt} width={frame.width * scale} height={frame.height * scale} style={{ display: 'block', width: frame.width * scale, height: frame.height * scale }} draggable={false} />;
  return <Wireframe elements={elements || []} frame={frame} scale={scale} loading={src === null} />;
}

/** Stand-in when no image exists: the measured element boxes, drawn quietly. */
export function Wireframe({ elements, frame, scale, loading }) {
  return (
    <svg width={frame.width * scale} height={frame.height * scale} style={{ display: 'block', background: 'var(--pc-surface)' }} aria-label={loading ? 'Loading image' : 'Wireframe of measured elements'}>
      {elements
        .filter((e) => !e.root)
        .map((e) => (
          <rect key={e.id} x={e.box.x * scale} y={e.box.y * scale} width={Math.max(1, e.box.w * scale)} height={Math.max(1, e.box.h * scale)} rx={e.kind === 'text' ? 2 : 4} fill={e.kind === 'text' ? 'var(--pc-neutral)' : 'none'} stroke="var(--pc-neutral-hover)" />
        ))}
    </svg>
  );
}

export function Boxes({ boxes, scale, color, fill, dashed, width = 1.5, labels }) {
  return list(boxes).map((b, i) => (
    <div
      key={i}
      style={{
        position: 'absolute',
        left: b.x * scale,
        top: b.y * scale,
        width: Math.max(1, b.w * scale),
        height: Math.max(1, b.h * scale),
        boxShadow: `0 0 0 ${width}px ${color}`,
        outline: dashed ? `1px dashed ${color}` : undefined,
        background: fill || 'transparent',
        borderRadius: 2,
        pointerEvents: 'none',
      }}
    >
      {labels?.[i] && (
        <span className="tiny" style={{ position: 'absolute', left: -1, top: -17, padding: '0 4px', borderRadius: 3, background: color, color: '#fff', fontWeight: 600, whiteSpace: 'nowrap' }}>
          {labels[i]}
        </span>
      )}
    </div>
  ));
}

/** A dimension line with end ticks and a value label, in frame coordinates. */
export function Redline({ seg, scale, color, label, shade }) {
  if (!seg) return null;
  const x1 = seg.x1 * scale;
  const y1 = seg.y1 * scale;
  const x2 = seg.x2 * scale;
  const y2 = seg.y2 * scale;
  const v = seg.axis === 'v';
  const t = 5;
  const left = Math.min(x1, x2) - 8;
  const top = Math.min(y1, y2) - 8;
  return (
    <>
      {shade && (
        <div style={{ position: 'absolute', left: v ? x1 - 40 : Math.min(x1, x2), top: v ? Math.min(y1, y2) : y1 - 40, width: v ? 80 : Math.abs(x2 - x1), height: v ? Math.abs(y2 - y1) : 80, background: shade, pointerEvents: 'none' }} />
      )}
      <svg style={{ position: 'absolute', left, top, overflow: 'visible', pointerEvents: 'none' }} width={Math.abs(x2 - x1) + 16} height={Math.abs(y2 - y1) + 16}>
        <g transform={`translate(${-left} ${-top})`} stroke={color} strokeWidth="1.5" strokeLinecap="round">
          <line x1={x1} y1={y1} x2={x2} y2={y2} />
          {v ? (
            <>
              <line x1={x1 - t} y1={y1} x2={x1 + t} y2={y1} />
              <line x1={x2 - t} y1={y2} x2={x2 + t} y2={y2} />
            </>
          ) : (
            <>
              <line x1={x1} y1={y1 - t} x2={x1} y2={y1 + t} />
              <line x1={x2} y1={y2 - t} x2={x2} y2={y2 + t} />
            </>
          )}
        </g>
      </svg>
      {label && (
        <span className="redlabel" style={{ left: v ? x1 + 10 : (x1 + x2) / 2, top: v ? (y1 + y2) / 2 : y1 - 12, transform: v ? 'translate(0, -50%)' : 'translate(-50%, -50%)', background: color }}>
          {label}
        </span>
      )}
    </>
  );
}

/** Two layers of the same size; the right one is revealed from the handle onwards. */
export function Swipe({ width, height, left, right, leftLabel, rightLabel, value, onChange }) {
  const ref = useRef(null);
  const drag = useRef(false);
  const set = (clientX) => {
    const r = ref.current.getBoundingClientRect();
    onChange(Math.min(1, Math.max(0, (clientX - r.left) / r.width)));
  };
  useEffect(() => {
    const up = () => (drag.current = false);
    const move = (e) => drag.current && set(e.clientX);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointermove', move);
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointermove', move);
    };
  });
  return (
    <div
      ref={ref}
      className="frame"
      style={{ width, height, cursor: 'ew-resize', touchAction: 'none' }}
      onPointerDown={(e) => {
        drag.current = true;
        set(e.clientX);
      }}
      role="slider"
      tabIndex={0}
      aria-label="Swipe between the two images"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value * 100)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') onChange(Math.max(0, value - 0.05));
        if (e.key === 'ArrowRight') onChange(Math.min(1, value + 0.05));
      }}
    >
      <div style={{ position: 'absolute', inset: 0 }}>{left}</div>
      <div style={{ position: 'absolute', inset: 0, clipPath: `inset(0 0 0 ${value * 100}%)` }}>{right}</div>
      <span className="swipe-tag" style={{ left: 10 }}>{leftLabel}</span>
      <span className="swipe-tag" style={{ right: 10 }}>{rightLabel}</span>
      <div className="swipe-handle" style={{ left: `calc(${value * 100}% - 1px)` }}>
        <div className="swipe-knob">
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <path d="M5 3L1.5 7 5 11M9 3l3.5 4L9 11" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      </div>
    </div>
  );
}

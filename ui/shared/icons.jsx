// A small stroke icon set (24-unit grid, drawn for Press Check). No brand logos.
import React from 'react';

const P = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  x: 'M6 6l12 12M18 6L6 18',
  alert: 'M12 3.5l9.5 16.5h-19z|M12 10v4.5|M12 17.4v.2',
  info: 'C12 12 9|M12 11v5.5|M12 7.6v.2',
  lock: 'R5 11 14 10 2|M8 11V8a4 4 0 0 1 8 0v3',
  unlock: 'R5 11 14 10 2|M8 11V8a4 4 0 0 1 7.6-1.7',
  shield: 'M12 3l7.5 3v5.5c0 4.7-3.2 8.2-7.5 9.5-4.3-1.3-7.5-4.8-7.5-9.5V6z|M9 12l2.2 2.2L15.5 10',
  agent: 'R3 4.5 18 15 2.5|M9.5 9.5L7 12l2.5 2.5|M14.5 9.5L17 12l-2.5 2.5',
  commit: 'C12 12 3|M3 12h6|M15 12h6',
  branch: 'C6 6 2|C6 18 2|C18 8 2|M6 8v8|M18 10c0 4-6 3-11.2 6.6',
  copy: 'R9 9 11 11 2|M5 15V6a2 2 0 0 1 2-2h9',
  external: 'M14 4h6v6|M20 4l-8.5 8.5|M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  left: 'M15 6l-6 6 6 6',
  right: 'M9 6l6 6-6 6',
  down: 'M6 9l6 6 6-6',
  up: 'M6 15l6-6 6 6',
  refresh: 'M20 12a8 8 0 1 1-2.4-5.7|M20 4.5V9h-4.5',
  zoomIn: 'C11 11 6.5|M20.5 20.5l-5-5|M8.5 11h5|M11 8.5v5',
  zoomOut: 'C11 11 6.5|M20.5 20.5l-5-5|M8.5 11h5',
  fit: 'M4 9V4h5|M15 4h5v5|M20 15v5h-5|M9 20H4v-5',
  layers: 'M12 3.5l9 5-9 5-9-5z|M3 13.5l9 5 9-5',
  frame: 'M8 3.5v17|M16 3.5v17|M3.5 8h17|M3.5 16h17',
  monitor: 'R3 4.5 18 12 2|M8.5 20.5h7|M12 16.5v4',
  clock: 'C12 12 8.5|M12 7.5V12l3 2',
  user: 'C12 8.5 3.5|M5 20c1-3.6 3.8-5.5 7-5.5s6 1.9 7 5.5',
  flask: 'M9.5 3.5h5|M10 3.5v6L4.8 18.3A1.5 1.5 0 0 0 6.1 20.5h11.8a1.5 1.5 0 0 0 1.3-2.2L14 9.5v-6|M7.5 14.5h9',
  wand: 'M5 19L15.5 8.5|M14 5l1.2-2.2L16.4 5l2.2 1.2-2.2 1.2-1.2 2.2-1.2-2.2L11.8 6.2z|M19.5 12.5l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z',
  eye: 'M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12z|C12 12 2.8',
  eyeOff: 'M3.5 3.5l17 17|M10.2 5.7A9.8 9.8 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-3 3.8|M6.6 7.4C3.9 9.2 2.5 12 2.5 12s3.5 6.5 9.5 6.5c1.7 0 3.2-.5 4.4-1.2',
  target: 'C12 12 8.5|C12 12 4.5|C12 12 .8',
  arrowIn: 'M12 3.5v11|M7.5 10l4.5 4.5 4.5-4.5|M4.5 20.5h15',
  message: 'M4.5 5.5h15v10h-9l-4.5 4v-4h-1.5z',
  keyboard: 'R3 6 18 12 2|M7 10h.01|M11 10h.01|M15 10h.01|M7.5 14h9',
  dice: 'R4 4 16 16 3|C9 9 .9|C15 15 .9|C15 9 .9|C9 15 .9',
  download: 'M12 3.5v11|M7.5 10l4.5 4.5 4.5-4.5|M4.5 19.5h15',
  terminal: 'R3 4.5 18 15 2|M7 9.5l3 2.5-3 2.5|M12.5 15h4.5',
  play: 'M8 5.5v13l10.5-6.5z',
  pause: 'M8.5 5.5v13|M15.5 5.5v13',
  plus: 'M12 5v14|M5 12h14',
  minus: 'M5 12h14',
  undo: 'M9 14L4 9l5-5|M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  hash: 'M10 3.5L8 20.5|M16 3.5l-2 17|M4 9h16|M3.5 15h16',
  sparkle: 'M12 3.5l1.9 5.6 5.6 1.9-5.6 1.9L12 18.5l-1.9-5.6L4.5 11l5.6-1.9z',
  link: 'M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1|M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1',
  more: 'C5.5 12 .9|C12 12 .9|C18.5 12 .9',
  gauge: 'M4.5 17a8.5 8.5 0 1 1 15 0|M12 13l4-4.5',
  history: 'M3.5 12a8.5 8.5 0 1 0 2.5-6|M3.5 4.5V9H8|M12 8v4.5l3 1.5',
  spacing: 'M4 4.5h16|M4 19.5h16|M12 8v8|M9.5 10.5L12 8l2.5 2.5|M9.5 13.5L12 16l2.5-2.5',
  type: 'M5 7V5h14v2|M12 5v14|M9 19h6',
  corner: 'M5 19v-7a7 7 0 0 1 7-7h7',
  resize: 'M4 9V4h5|M20 15v5h-5|M4 4l6 6|M20 20l-6-6',
  missing: 'M9 4h6|M9 20h6|M4 9v6|M20 9v6|M4 6.5V4h2.5|M17.5 4H20v2.5|M20 17.5V20h-2.5|M6.5 20H4v-2.5',
  lines: 'M4 7h16|M4 12h10|M4 17h13',
  border: 'R4 4 16 16 3|R8 8 8 8 1',
};

function part(spec, i) {
  const [k, ...rest] = spec.split(' ');
  if (k.startsWith('C')) {
    const [cx, cy, r] = [k.slice(1), ...rest].map(Number);
    return <circle key={i} cx={cx} cy={cy} r={r} />;
  }
  if (k.startsWith('R')) {
    const [x, y, w, h, rx] = [k.slice(1), ...rest].map(Number);
    return <rect key={i} x={x} y={y} width={w} height={h} rx={rx} />;
  }
  return <path key={i} d={spec} />;
}

export function Icon({ name, size = 16, stroke = 2, style, className, title }) {
  const spec = P[name];
  if (!spec) return null;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" style={style} className={className} aria-hidden={title ? undefined : true} role={title ? 'img' : undefined}>
      {title && <title>{title}</title>}
      {spec.split('|').map(part)}
    </svg>
  );
}

/** Press Check mark: a square ruler with a check (from the brand crop the team chose). */
export function Logo({ size = 24, mono }) {
  const stroke = mono || 'var(--pc-logo-stroke, #0c66e4)';
  const fill = mono ? 'none' : 'var(--pc-logo-fill, #cce0ff)';
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path d="M6.5 4.75h3.75a1.25 1.25 0 0 1 1.25 1.25v14.5h14.5a1.25 1.25 0 0 1 1.25 1.25v3.75a1.25 1.25 0 0 1-1.25 1.25H6.5a1.25 1.25 0 0 1-1.25-1.25V6a1.25 1.25 0 0 1 1.25-1.25z" fill={fill} stroke={stroke} strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M11.5 8.25h-2.25M11.5 11h-1.4M11.5 13.75h-2.25M11.5 16.5h-1.4M14.75 20.5v2.25M17.5 20.5v1.4M20.25 20.5v2.25M23 20.5v1.4" stroke={stroke} strokeWidth="1.4" strokeLinecap="round" />
      <path d="M15 12.6l3.4 3.4 8-8" stroke={stroke} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// Wording and number formatting shared by every screen.

const SIDE = { 'inset-top': 'top padding', 'inset-bottom': 'bottom padding', 'inset-left': 'left padding', 'inset-right': 'right padding' };
const ALIGN = { 'align-left': 'left alignment', 'align-right': 'right alignment', 'align-cx': 'horizontal centring', 'align-top': 'top alignment', 'align-bottom': 'bottom alignment', 'align-cy': 'vertical centring', 'pos-x': 'horizontal position' };
const PROP = {
  'font-size': 'font size',
  'font-weight': 'font weight',
  'line-height': 'line height',
  'letter-spacing': 'letter spacing',
  'font-family': 'typeface',
  'font-style': 'font style',
  'page-background': 'page background',
  'border-sides': 'border sides',
  color: 'text colour',
  background: 'fill colour',
  'divider-color': 'divider colour',
  radius: 'corner radius',
  'stroke-width': 'border width',
  'stroke-color': 'border colour',
  width: 'width',
  height: 'height',
  text: 'text',
  wrap: 'line wrapping',
  opacity: 'opacity',
  position: 'position',
  'text-align': 'text alignment',
};

const unquote = (s) => (s || '').replace(/[“”"]/g, '');
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** The element a finding is about, e.g. "Title", "Card", "Email field → Password field". */
export function subjectOf(d) {
  const r = d.relation;
  if (d.kind === 'missing') return d.figmaName || unquote(d.expected);
  if (d.kind === 'extra') return 'Extra element';
  if (r && (d.property === 'gap-v' || d.property === 'gap-h')) {
    const items = (r.items || []).map(unquote);
    return items.length === 2 ? `${items[0]} → ${items[1]}` : r.frame;
  }
  if (r && SIDE[d.property]) return r.frame;
  if (r && ALIGN[d.property]) return unquote((r.items || [])[0]) || d.figmaName || r.frame;
  return d.figmaName || 'Element';
}

/** What about it, e.g. "Gap", "Top padding", "Font weight". */
export function aspectOf(d) {
  if (d.kind === 'missing') return 'Missing';
  if (d.kind === 'extra') return 'Not in the design';
  if (d.property === 'gap-v' || d.property === 'gap-h') return 'Gap';
  return cap(SIDE[d.property] || ALIGN[d.property] || PROP[d.property] || d.property);
}

export const titleOf = (d) => `${subjectOf(d)} · ${aspectOf(d).toLowerCase()}`;

const HEX = /^#[0-9a-f]{6}/i;
/** True when a finding's values are colours. One side may be a gradient or have no paint ("transparent"). */
export const isColour = (d) => [d.expected, d.actual].every((v) => typeof v === 'string' && (HEX.test(v) || v === 'gradient' || v === 'transparent')) && [d.expected, d.actual].some((v) => HEX.test(v));
/** CSS for a colour swatch; a gradient is shown as a generic gradient. */
export const swatch = (v) => (v === 'gradient' ? 'linear-gradient(135deg, #85b8ff, #6e5dc6)' : v);

export const kindLabel = (k) => ({ spacing: 'Spacing', font: 'Type', color: 'Colour', size: 'Size', radius: 'Radius', stroke: 'Border', text: 'Text', wrap: 'Wrapping', missing: 'Missing', extra: 'Extra', position: 'Position' })[k] || cap(k);

const num = (v) => (Math.round(v * 10) / 10).toString();
const signed = (v) => (v > 0 ? `+${num(v)}` : v < 0 ? `−${num(-v)}` : '0');

/** Compact difference for a chip: "−4px", "ΔE 10.1", "+100", "Missing". */
export function deltaOf(d) {
  if (d.kind === 'missing') return 'Missing';
  if (d.kind === 'extra') return 'Extra';
  if (d.unit === 'ΔE') return `ΔE ${num(d.delta ?? 0)}`;
  if (typeof d.delta === 'number') return `${signed(d.delta)}${d.unit === 'px' ? 'px' : ''}`;
  if (d.kind === 'text') return 'Text';
  return 'Changed';
}

/** A value as shown in the inspector. */
export function valueOf(v, unit) {
  if (v == null) return '—';
  if (typeof v === 'number') return `${num(v)}${unit === 'px' ? 'px' : ''}`;
  if (unit === 'px' && /^\d[\d.]* × \d/.test(String(v))) return `${v}px`; // an elliptical corner, "46.5 × 12"
  return String(v);
}

export function ago(iso, now = Date.now()) {
  if (!iso) return '';
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export const clock = (iso) => (iso ? new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '');

export function sourceLabel(c) {
  const s = c.source;
  if (s === 'cli') return c.signed || c.provenance?.signed ? 'Signed push' : 'Push';
  if (s === 'recheck') return 'Re-check';
  if (s === 'sample-first-build') return 'Sample · first build';
  if (s === 'sample-fixed-build') return 'Sample · fixed build';
  return cap(s || 'Build');
}

export const fidelityTone = (f) => (f >= 99.5 ? 'ok' : f >= 90 ? 'warn' : 'bad');

export const short = (hash, n = 10) => (hash ? `${hash.slice(0, n)}…` : '—');

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The engine's fix as a valid CSS declaration (token first, the raw value and alternatives as a comment),
 *  or a plain sentence when the fix is not a property (e.g. "Add the box shown in the design."). */
export function fixParts(d) {
  const f = (d.fix || '').trim();
  const i = f.indexOf(':');
  if (i < 0) return { text: f };
  const props = f.slice(0, i).split('/').map((t) => t.trim());
  if (!props.every((p) => /^[a-z-]+$/.test(p))) return { text: f };
  const rhs = f.slice(i + 1).replace(/\s*—.*$/, '').trim();
  const token = (rhs.match(/\((var\(--[^)]+\))\)/) || [])[1];
  const value = rhs.replace(/\s*\(var\(--[^)]+\)\)/, '').trim();
  const notes = [token ? value : null, props.length > 1 ? `or ${props.slice(1).join(', ')}` : null].filter(Boolean);
  return { decl: `${props[0]}: ${token || value};${notes.length ? ` /* ${notes.join(', ')} */` : ''}` };
}

/**
 * Words for the gate. "Done locked" only once the Press Check validator has run for this project, so the
 * lock is real; before that the panel says the build isn't ready instead of claiming a lock.
 */
export function gateWords(active) {
  return active
    ? { pill: 'Done locked', title: 'Done is locked', clear: 'Done is unlocked.', lockedEvent: 'Done locked', openEvent: 'Done unlocked' }
    : { pill: 'Not ready for Done', title: 'Not ready for Done', clear: 'Ready for Done.', lockedEvent: 'Blocking open', openEvent: 'Nothing blocking' };
}
export const GATE_HINT = 'To make this lock Done, add the Press Check design gate to the Done transition of this project’s workflow.';

/** How the pushed design relates to the Figma link on the work item (service: designLinkStatus). */
export function designLinkText(dl) {
  switch (dl?.status) {
    case 'matches':
      return { tone: 'ok', text: 'Matches the Figma link on this work item' };
    case 'other-frame':
      return { tone: 'neutral', text: 'From the linked Figma file, another frame' };
    case 'mismatch':
      return { tone: 'warn', text: 'Not the Figma file linked on this work item' };
    case 'unverified':
      return { tone: 'warn', text: 'Pushed without a Figma source, so it can’t be matched to the link' };
    case 'unlinked':
      return { tone: 'neutral', text: 'No Figma link on this work item' };
    case 'no-source':
      return { tone: 'neutral', text: 'No Figma source in the pushed design' };
    case 'unknown':
      return { tone: 'neutral', text: 'Couldn’t read the work item’s Figma links' };
    case 'sample':
      return { tone: 'neutral', text: 'Sample design' };
    default:
      return null;
  }
}

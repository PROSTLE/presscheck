// Where to apply a spacing fix. The engine reports "space between A and B" on B's first matched element
// (for example the label inside the second field), but the space is set either on B's own container
// (margin) or on the parent that holds A and B (gap). Applying the value to the label changes nothing.
// This works only from the stored match list, so it leaves the engine and its fingerprint untouched.

const seg = (sel) => (sel || '').split(' > ').map((s) => s.trim()).filter(Boolean);
const isChain = (sel) => /^(body|html)\b/.test(sel || '');

/**
 * @param d       a gap-v / gap-h deviation from the engine
 * @param matches result.matches: [{ design, build, selector }]
 * @returns null, or { prop, value, child, parent } where child/parent are CSS selectors (parent may be null)
 */
export function spacingFixTarget(d, matches) {
  if (!d || (d.property !== 'gap-v' && d.property !== 'gap-h') || !d.selector) return null;
  const sel = new Map((matches || []).map((m) => [m.design, m.selector]));
  const involved = (d.relation?.involved || []).map((id) => sel.get(id)).filter(Boolean);
  const prop = d.property === 'gap-v' ? 'margin-top' : 'margin-left';
  const px = Math.round(Number(d.expected) * 10) / 10;
  const value = d.token ? `var(${d.token})` : `${px}px`;

  const chains = [...new Set(involved.filter(isChain))].map(seg);
  const b = seg(d.selector);
  if (isChain(d.selector) && chains.length >= 2) {
    // Common ancestor of everything in the relation, then B's ancestor right below it.
    let n = 0;
    while (chains.every((c) => c[n] !== undefined && c[n] === chains[0][n])) n++;
    if (n > 0 && n < b.length && b.slice(0, n).join(' > ') === chains[0].slice(0, n).join(' > ')) {
      return { prop, value, child: b.slice(0, n + 1).join(' > '), parent: b.slice(0, n).join(' > ') };
    }
  }
  // Selectors anchored on an id or attribute (e.g. [data-testid="plan-growth"]): A and B are siblings.
  if (involved.length >= 2 && !isChain(d.selector)) return { prop, value, child: d.selector, parent: `:has(> ${d.selector})` };
  return null;
}

/** Last two steps of a selector, as the review shows them. */
export const shortSelector = (s) => seg(s).slice(-2).join(' > ');

/** The CSS a person or an agent should try: B's container first, then the parent's gap. */
export function spacingFixCss(d, t) {
  if (!t) return null;
  const gapProp = d.property === 'gap-v' ? 'row-gap' : 'column-gap';
  const parent = t.parent ? (t.parent.startsWith(':has(') ? t.parent : shortSelector(t.parent)) : null;
  const lines = [`${shortSelector(t.child)} {`, `  ${t.prop}: ${t.value};`, '}'];
  if (parent) lines.push('/* or on the parent, if it is flex or grid */', `${parent} {`, `  ${gapProp}: ${t.value};`, '}');
  return lines.join('\n');
}

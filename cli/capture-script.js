// Runs inside the page (Playwright page.evaluate). Walks the rendered DOM and records every visible
// text block, painted box and graphic with its box and computed styles. Must be self-contained.
export function captureInPage(opts = {}) {
  const frameLeft = opts.frameLeft ?? 0;
  const frameTop = opts.frameTop ?? 0;
  const sx = window.scrollX;
  const sy = window.scrollY;
  const out = [];
  let nextId = 0;

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const colorCache = new Map();
  function color(str) {
    if (!str || str === 'transparent' || str === 'rgba(0, 0, 0, 0)') return null;
    if (colorCache.has(str)) return colorCache.get(str);
    let res = null;
    const m = str.match(/^rgba?\(([^)]+)\)$/);
    if (m) {
      const p = m[1].replace('/', ' ').split(/[\s,]+/).filter(Boolean).map(parseFloat);
      res = { r: Math.round(p[0]), g: Math.round(p[1]), b: Math.round(p[2]), a: p[3] ?? 1 };
    } else {
      // Any other syntax (oklch, lab, color()): let the browser resolve it on a canvas.
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000';
      ctx.fillStyle = str;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      res = { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
    }
    if (res && res.a < 0.004) res = null;
    colorCache.set(str, res);
    return res;
  }
  const px = (v) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
  };

  function selectorOf(el) {
    if (el.dataset && el.dataset.testid) return `[data-testid="${el.dataset.testid}"]`;
    const parts = [];
    let cur = el;
    while (cur && cur.nodeType === 1 && cur !== document.documentElement && parts.length < 6) {
      if (cur.id) {
        parts.unshift(`#${CSS.escape(cur.id)}`);
        break;
      }
      let part = cur.tagName.toLowerCase();
      const cls = [...cur.classList].filter((c) => !/^(is-|has-|js-)/.test(c))[0];
      if (cls) part += `.${CSS.escape(cls)}`;
      const parent = cur.parentElement;
      if (parent) {
        const same = [...parent.children].filter((c) => c.tagName === cur.tagName);
        if (same.length > 1) part += `:nth-of-type(${same.indexOf(cur) + 1})`;
      }
      parts.unshift(part);
      cur = parent;
    }
    return parts.join(' > ');
  }

  // CSS text-transform, for text the browser hands back untransformed (loose text nodes, input values).
  // capitalize upper-cases the first letter after whitespace, as Chrome does ("don't" -> "Don't"). (v4.2)
  function applyTransform(text, t) {
    if (t === 'uppercase') return text.toUpperCase();
    if (t === 'lowercase') return text.toLowerCase();
    if (t === 'capitalize') {
      // Same rule as capitalizeLikeCss in src/core/normalize-figma.js (this script runs in the page, so it
      // can't import it); test/regressions.test.js checks both against Chromium's own rendering.
      const chars = [...text];
      const word = (c) => c != null && /[\p{L}\p{N}\p{M}_]/u.test(c);
      const mid = (c) => c === "'" || c === '\u2019' || c === '\u2018' || c === '\u00b7';
      const digraph = { 'ǆ': 'ǅ', 'Ǆ': 'ǅ', 'ǉ': 'ǈ', 'Ǉ': 'ǈ', 'ǌ': 'ǋ', 'Ǌ': 'ǋ', 'ǳ': 'ǲ', 'Ǳ': 'ǲ' };
      const title = (c) => digraph[c] || (c.toUpperCase().length === c.length ? c.toUpperCase() : c);
      return chars.map((c, i) => (!/\p{L}/u.test(c) || word(chars[i - 1]) || (mid(chars[i - 1]) && word(chars[i - 2])) ? c : title(c))).join('');
    }
    return text;
  }
  // A corner's horizontal and vertical radius in px. CSS resolves a percentage against the width for the
  // horizontal radius and the height for the vertical one, so 50% on a wide box draws elliptical corners.
  // Oversized radii are scaled down in the comparison, as browsers do. (v4.2)
  function radiusXY(v, w, h) {
    const [hx, vy = hx] = String(v || '0').trim().split(/\s+/);
    const len = (t, size) => (t.endsWith('%') ? (parseFloat(t) / 100) * size : px(t));
    return [len(hx, w), len(vy, h)];
  }

  function rectOf(r) {
    return { x: r.left + sx - frameLeft, y: r.top + sy - frameTop, w: r.width, h: r.height };
  }

  const INLINE = new Set(['inline', 'contents']);
  function isTextBlock(el, cs) {
    if (INLINE.has(cs.display) && el.parentElement) {
      // An inline element is part of its parent's text block when the parent is one.
      return false;
    }
    let hasText = false;
    for (const n of el.childNodes) {
      if (n.nodeType === 3 && n.textContent.trim()) hasText = true;
      if (n.nodeType === 1) {
        const ccs = getComputedStyle(n);
        if (ccs.display === 'none') continue;
        if (!INLINE.has(ccs.display) || ['IMG', 'SVG', 'svg', 'INPUT', 'BUTTON', 'SELECT', 'TEXTAREA'].includes(n.tagName)) return false;
        if (n.textContent.trim()) hasText = true;
      }
    }
    return hasText;
  }

  function lineHeightOf(cs, fallbackContent) {
    if (cs.lineHeight === 'normal') return fallbackContent;
    return px(cs.lineHeight);
  }

  function textRecord(el, cs, effOpacity, textValue, contentRectForInput) {
    const fontSize = px(cs.fontSize);
    let rects;
    let glyph;
    let lineTop;
    let lines;
    let lh;
    if (contentRectForInput) {
      lh = lineHeightOf(cs, fontSize * 1.2);
      const cr = contentRectForInput;
      // Measure the text width with the element's font.
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const w = ctx.measureText(textValue).width;
      const align = cs.textAlign;
      let x = cr.x;
      if (align === 'center') x = cr.x + (cr.w - w) / 2;
      if (align === 'right' || align === 'end') x = cr.x + cr.w - w;
      lineTop = cr.y + (cr.h - lh) / 2;
      glyph = { x, w };
      lines = 1;
    } else {
      const range = document.createRange();
      range.selectNodeContents(el);
      rects = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
      if (rects.length === 0) return null;
      const left = Math.min(...rects.map((r) => r.left));
      const right = Math.max(...rects.map((r) => r.right));
      glyph = { x: left + sx - frameLeft, w: right - left };
      const tops = [];
      for (const r of rects) if (!tops.some((t) => Math.abs(t - r.top) < 2)) tops.push(r.top);
      lines = tops.length;
      const first = rects.reduce((a, b) => (b.top < a.top ? b : a));
      const contentArea = first.height;
      lh = lineHeightOf(cs, contentArea);
      // Chrome puts floor(half-leading) above the glyph box (LayoutNG); measured in docs/evidence/line-box-probe.txt.
      lineTop = first.top + sy - frameTop - Math.floor((lh - contentArea) / 2 + 1e-6);
    }
    const textColor = color(cs.color);
    return {
      kind: 'text',
      text: textValue,
      box: { x: glyph.x, y: lineTop, w: glyph.w, h: lines * lh },
      glyph,
      lines,
      font: {
        family: cs.fontFamily,
        size: fontSize,
        weight: parseInt(cs.fontWeight, 10) || 400,
        lineHeight: lh,
        letterSpacing: cs.letterSpacing === 'normal' ? 0 : px(cs.letterSpacing),
        italic: /^(italic|oblique)/.test(cs.fontStyle || ''),
      },
      color: textColor ? { ...textColor, a: textColor.a * effOpacity } : null,
      align: cs.textAlign === 'start' ? 'left' : cs.textAlign === 'end' ? 'right' : cs.textAlign,
      transform: cs.textTransform,
    };
  }

  function walk(el, effOpacity, insideText) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none') return;
    const op = effOpacity * parseFloat(cs.opacity);
    if (op <= 0.001) return;
    // visibility:hidden hides only this element: a child can set visibility:visible and still show. (v4.2)
    if (cs.visibility === 'hidden' || cs.visibility === 'collapse') {
      for (const child of el.children) walk(child, op, insideText);
      return;
    }
    const r = el.getBoundingClientRect();
    // Visually hidden on purpose (screen-reader-only text, skip links parked off the page): not part of what
    // people see, so not part of the comparison. Only for elements that make a box: a display:contents
    // wrapper has an empty rect but its children are on the page. (v4.2)
    if (cs.display !== 'contents' && (r.width > 0 || r.height > 0)) {
      const clipsContent = cs.overflow !== 'visible' || (cs.clip && cs.clip !== 'auto') || (cs.clipPath && cs.clipPath !== 'none');
      if (r.width <= 1 && r.height <= 1 && clipsContent) return;
      if (cs.clip === 'rect(0px, 0px, 0px, 0px)' || /^inset\(50%/.test(cs.clipPath || '')) return;
      // Off the page: skip this element, but still look at its children, which can be placed on the page. An
      // element with no area is not "off the page": the body of an app shell is 0px high when everything in it
      // is position:fixed or absolute, and the whole screen sits inside it.
      if (r.width > 0 && r.height > 0 && (r.right + sx <= 0 || r.bottom + sy <= 0)) {
        for (const child of el.children) walk(child, op, insideText);
        return;
      }
    }
    const tag = el.tagName;
    const selector = selectorOf(el);
    const base = { id: `b:${nextId++}`, tag: tag.toLowerCase(), selector };
    const box = rectOf(r);

    if (tag === 'svg' || tag === 'SVG' || tag === 'IMG' || tag === 'CANVAS' || tag === 'VIDEO' || tag === 'PICTURE') {
      if (r.width > 0 && r.height > 0) out.push({ ...base, kind: 'graphic', box });
      return;
    }

    const bg = color(cs.backgroundColor);
    const bgImage = cs.backgroundImage && cs.backgroundImage !== 'none';
    const gradient = bgImage && /gradient\(/.test(cs.backgroundImage) && !/url\(/.test(cs.backgroundImage);
    const sides = ['Top', 'Right', 'Bottom', 'Left'].map((s) => ({
      side: s.toLowerCase(),
      width: cs[`border${s}Style`] === 'none' || cs[`border${s}Style`] === 'hidden' ? 0 : px(cs[`border${s}Width`]),
      color: color(cs[`border${s}Color`]),
    }));
    const visibleSides = sides.filter((s) => s.width > 0 && s.color);
    const corners = ['TopLeft', 'TopRight', 'BottomRight', 'BottomLeft'].map((k) => radiusXY(cs[`border${k}Radius`], r.width, r.height));
    const radius = corners.map((c) => c[0]);
    const radiusY = corners.some((c) => Math.abs(c[0] - c[1]) > 0.01) ? corners.map((c) => c[1]) : null;

    if (r.width > 0 && r.height > 0) {
      if (bgImage && !bg && !gradient) {
        out.push({ ...base, kind: 'graphic', box });
      } else if (!bg && !gradient && visibleSides.length === 1) {
        const s = visibleSides[0];
        const b = { ...box };
        if (s.side === 'top') b.h = s.width;
        if (s.side === 'bottom') {
          b.y = box.y + box.h - s.width;
          b.h = s.width;
        }
        if (s.side === 'left') b.w = s.width;
        if (s.side === 'right') {
          b.x = box.x + box.w - s.width;
          b.w = s.width;
        }
        out.push({ ...base, kind: 'box', box: b, fill: { ...s.color, a: s.color.a * op }, divider: true, radius: [0, 0, 0, 0] });
      } else if (bg || gradient || visibleSides.length > 0) {
        const uniform = visibleSides.length === 4;
        out.push({
          ...base,
          kind: 'box',
          box,
          fill: bg ? { ...bg, a: bg.a * op } : null,
          stroke: visibleSides.length ? { color: { ...visibleSides[0].color, a: visibleSides[0].color.a * op }, width: Math.max(...visibleSides.map((s) => s.width)), uniform, sides: visibleSides.map((s) => s.side) } : null,
          ...(gradient ? { gradient: true } : {}),
          radius,
          ...(radiusY ? { radiusY } : {}),
          padding: { t: px(cs.paddingTop), r: px(cs.paddingRight), b: px(cs.paddingBottom), l: px(cs.paddingLeft) },
          gap: cs.display.includes('flex') || cs.display.includes('grid') ? { row: px(cs.rowGap), column: px(cs.columnGap) } : null,
        });
      }
    }

    if (tag === 'INPUT' || tag === 'TEXTAREA') {
      // Preserve empty-field placeholders, never serialize a filled password.
      if (el.type === 'password' && el.value) return;
      const value = el.value;
      const placeholder = el.getAttribute('placeholder') || '';
      const shown = value || placeholder;
      if (shown && el.type !== 'checkbox' && el.type !== 'radio' && el.type !== 'hidden') {
        const pcs = value ? cs : getComputedStyle(el, '::placeholder');
        const bl = px(cs.borderLeftWidth);
        const bt = px(cs.borderTopWidth);
        const content = {
          x: box.x + bl + px(cs.paddingLeft),
          y: box.y + bt + px(cs.paddingTop),
          w: box.w - bl - px(cs.borderRightWidth) - px(cs.paddingLeft) - px(cs.paddingRight),
          h: box.h - bt - px(cs.borderBottomWidth) - px(cs.paddingTop) - px(cs.paddingBottom),
        };
        const rec = textRecord(el, { ...cs, color: pcs.color, textAlign: cs.textAlign, fontStyle: cs.fontStyle, fontWeight: cs.fontWeight, fontSize: cs.fontSize, fontFamily: cs.fontFamily, lineHeight: cs.lineHeight, letterSpacing: cs.letterSpacing, textTransform: cs.textTransform }, op, applyTransform(shown.replace(/\s+/g, ' ').trim(), (value ? cs : pcs).textTransform), content);
        if (rec) out.push({ ...base, id: `b:${nextId++}`, ...rec, placeholder: !value });
      }
      return;
    }

    if (!insideText && isTextBlock(el, cs)) {
      const text = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text) {
        const rec = textRecord(el, cs, op, text, null);
        if (rec) out.push({ ...base, id: `b:${nextId++}`, ...rec });
      }
      // Inline children belong to this text block; still visit them for painted boxes (e.g. badges).
      for (const child of el.children) walk(child, op, true);
      return;
    }

    // Text sitting directly in a container that also holds block children (e.g. <li><span class=bullet></span>Text</li>).
    if (!insideText) {
      for (const n of el.childNodes) {
        if (n.nodeType !== 3 || !n.textContent.trim()) continue;
        const rec = anonymousText(n, cs, op);
        if (rec) out.push({ ...base, id: `b:${nextId++}`, ...rec });
      }
    }
    for (const child of el.children) walk(child, op, insideText);
  }

  function anonymousText(node, cs, op) {
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
    if (!rects.length) return null;
    const left = Math.min(...rects.map((r) => r.left));
    const right = Math.max(...rects.map((r) => r.right));
    const tops = [];
    for (const r of rects) if (!tops.some((t) => Math.abs(t - r.top) < 2)) tops.push(r.top);
    const first = rects.reduce((a, b) => (b.top < a.top ? b : a));
    const lh = lineHeightOf(cs, first.height);
    const lineTop = first.top + sy - frameTop - Math.floor((lh - first.height) / 2 + 1e-6);
    const textColor = color(cs.color);
    return {
      kind: 'text',
      text: applyTransform(node.textContent.replace(/\s+/g, ' ').trim(), cs.textTransform),
      box: { x: left + sx - frameLeft, y: lineTop, w: right - left, h: tops.length * lh },
      glyph: { x: left + sx - frameLeft, w: right - left },
      lines: tops.length,
      font: {
        family: cs.fontFamily,
        size: px(cs.fontSize),
        weight: parseInt(cs.fontWeight, 10) || 400,
        lineHeight: lh,
        letterSpacing: cs.letterSpacing === 'normal' ? 0 : px(cs.letterSpacing),
        italic: /^(italic|oblique)/.test(cs.fontStyle || ''),
      },
      color: textColor ? { ...textColor, a: textColor.a * op } : null,
      align: cs.textAlign === 'start' ? 'left' : cs.textAlign === 'end' ? 'right' : cs.textAlign,
      transform: cs.textTransform,
    };
  }

  walk(document.body, 1, false);

  // Page background: the html/body background or white.
  const pageBg = color(getComputedStyle(document.body).backgroundColor) || color(getComputedStyle(document.documentElement).backgroundColor) || { r: 255, g: 255, b: 255, a: 1 };

  // Design tokens: CSS custom properties declared on :root.
  const tokens = {};
  const rootCs = getComputedStyle(document.documentElement);
  for (const sheet of document.styleSheets) {
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of rules) {
      if (rule.selectorText === ':root' || rule.selectorText === 'html') {
        for (const prop of rule.style) {
          if (prop.startsWith('--')) tokens[prop] = rootCs.getPropertyValue(prop).trim();
        }
      }
    }
  }

  return {
    schema: 'presscheck.capture/1',
    url: location.href,
    title: document.title,
    viewport: { w: window.innerWidth, h: window.innerHeight },
    page: { w: document.documentElement.scrollWidth, h: document.documentElement.scrollHeight },
    pageBackground: pageBg,
    tokens,
    elements: out,
  };
}

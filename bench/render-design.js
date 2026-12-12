// Browser-side: draw a Figma REST frame onto a canvas. Used for (1) the design image shown next to the
// build when no Figma PNG export is available and (2) the pixel-diff baseline's reference image.
// It is a different renderer from the DOM, as a Figma PNG export would be.
export function renderFigmaFrame(figma, scale = 1) {
  const entry = Object.values(figma.nodes)[0];
  const root = entry.document;
  const ox = root.absoluteBoundingBox.x;
  const oy = root.absoluteBoundingBox.y;
  const W = Math.round(root.absoluteBoundingBox.width);
  const H = Math.round(root.absoluteBoundingBox.height);
  const canvas = document.createElement('canvas');
  canvas.width = W * scale;
  canvas.height = H * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  const col = (c, op = 1) => `rgba(${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)},${(c.a ?? 1) * op})`;
  const rr = (x, y, w, h, r) => {
    const rad = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, rad);
  };
  function wrap(text, maxW) {
    const words = text.split(' ');
    const lines = [];
    let cur = '';
    for (const w of words) {
      const t = cur ? `${cur} ${w}` : w;
      if (cur && ctx.measureText(t).width > maxW + 0.01) {
        lines.push(cur);
        cur = w;
      } else cur = t;
    }
    lines.push(cur);
    return lines;
  }
  function draw(n) {
    if (n.visible === false) return;
    const b = n.absoluteBoundingBox;
    const x = b.x - ox;
    const y = b.y - oy;
    if (n.type === 'TEXT') {
      const s = n.style;
      ctx.font = `${s.fontWeight} ${s.fontSize}px ${s.fontFamily}`;
      ctx.letterSpacing = `${s.letterSpacing || 0}px`;
      ctx.fillStyle = col(n.fills[0].color);
      const lines = s.textAutoResize === 'WIDTH_AND_HEIGHT' ? [n.characters] : wrap(n.characters, b.width);
      const m = ctx.measureText('Hg');
      const asc = m.fontBoundingBoxAscent;
      const desc = m.fontBoundingBoxDescent;
      lines.forEach((ln, i) => {
        const w = ctx.measureText(ln).width;
        let tx = x;
        if (s.textAlignHorizontal === 'CENTER') tx = x + (b.width - w) / 2;
        if (s.textAlignHorizontal === 'RIGHT') tx = x + b.width - w;
        const top = y + i * s.lineHeightPx;
        ctx.fillText(ln, tx, top + (s.lineHeightPx - (asc + desc)) / 2 + asc);
      });
      return;
    }
    const fill = (n.fills || []).filter((f) => f.visible !== false && f.type === 'SOLID').pop();
    if (fill) {
      ctx.fillStyle = col(fill.color, fill.opacity ?? 1);
      rr(x, y, b.width, b.height, n.cornerRadius || 0);
      ctx.fill();
    }
    const stroke = (n.strokes || []).filter((f) => f.visible !== false && f.type === 'SOLID').pop();
    if (stroke && n.strokeWeight > 0) {
      const sw = n.strokeWeight;
      ctx.strokeStyle = col(stroke.color, stroke.opacity ?? 1);
      ctx.lineWidth = sw;
      if (n.type === 'LINE') {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + b.width, y + b.height);
        ctx.stroke();
      } else {
        rr(x + sw / 2, y + sw / 2, b.width - sw, b.height - sw, Math.max(0, (n.cornerRadius || 0) - sw / 2));
        ctx.stroke();
      }
    }
    for (const c of n.children || []) draw(c);
  }
  draw(root);
  return canvas.toDataURL('image/png');
}

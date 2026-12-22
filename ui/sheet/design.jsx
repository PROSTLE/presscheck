// Design: the Figma layer tree as Press Check read it, with each layer's status, its auto-layout settings
// drawn on the frame (padding and gaps), and the matching measurement from the build.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { call, useImage } from '../shared/api.js';
import { Icon, Spinner, FindingRow } from '../shared/components.jsx';
import { Stage, FrameImage, Boxes, useSize } from '../shared/stage.jsx';
import { fitAspect } from '../shared/measure.js';

function index(root) {
  const byId = new Map();
  const parent = new Map();
  const walk = (n, p) => {
    byId.set(n.id, n);
    if (p) parent.set(n.id, p.id);
    n.children.forEach((c) => walk(c, n));
  };
  walk(root, null);
  return { byId, parent };
}

export function Design({ data, onOpenFinding }) {
  const [tree, setTree] = useState(null);
  const [err, setErr] = useState(null);
  const [sel, setSel] = useState(null);
  const [collapsed, setCollapsed] = useState(() => new Set());
  useEffect(() => {
    call('designTree', { issueKey: data.issueKey, checkId: data.check.id })
      .then((t) => {
        setTree(t);
        setSel(t?.root?.id);
      })
      .catch((e) => setErr(e.message));
  }, [data.check.id]);

  const status = useMemo(() => {
    const open = new Map();
    for (const d of data.deviations) if (d.status === 'open' && d.figmaNode) open.set(d.figmaNode, [...(open.get(d.figmaNode) || []), d]);
    const matched = new Set(data.matches.map((m) => m.design));
    return { open, matched };
  }, [data]);

  if (err) return <div className="empty">{err}</div>;
  if (!tree)
    return (
      <div className="empty">
        <Spinner />
      </div>
    );
  const { byId, parent } = index(tree.root);
  const node = byId.get(sel) || tree.root;
  const hasIssueBelow = (n) => status.open.has(n.id) || n.children.some(hasIssueBelow);
  const nodeDevs = data.deviations.filter((d) => d.figmaNode === node.id || (d.relation && d.relation.frame === node.name && d.status !== 'consequence'));
  const buildEl = (() => {
    const m = data.matches.find((x) => x.design === `d:${node.id}`);
    return m ? data.elements.build.find((e) => e.id === m.build) : null;
  })();

  const Row = ({ n, depth }) => {
    const issue = status.open.has(n.id);
    const below = !issue && hasIssueBelow(n);
    const ok = status.matched.has(`d:${n.id}`);
    const isCollapsed = collapsed.has(n.id);
    return (
      <>
        <div
          role="treeitem"
          aria-selected={n.id === node.id}
          aria-expanded={n.children.length ? !isCollapsed : undefined}
          tabIndex={0}
          className="row gap6"
          onClick={() => setSel(n.id)}
          onKeyDown={(e) => e.key === 'Enter' && setSel(n.id)}
          style={{ height: 32, paddingLeft: 8 + depth * 16, paddingRight: 10, borderRadius: 6, cursor: 'pointer', background: n.id === node.id ? 'var(--pc-selected)' : undefined, color: n.visible ? undefined : 'var(--pc-text-subtlest)' }}
        >
          <button
            type="button"
            className="btn sm icon subtle"
            style={{ visibility: n.children.length ? 'visible' : 'hidden', width: 18, height: 18 }}
            onClick={(e) => {
              e.stopPropagation();
              const next = new Set(collapsed);
              next.has(n.id) ? next.delete(n.id) : next.add(n.id);
              setCollapsed(next);
            }}
            aria-label={isCollapsed ? 'Expand' : 'Collapse'}
          >
            <Icon name={isCollapsed ? 'right' : 'down'} size={12} />
          </button>
          <Icon name={n.type === 'TEXT' ? 'type' : n.layout ? 'layers' : 'frame'} size={13} style={{ color: 'var(--pc-text-subtlest)', flex: 'none' }} />
          <span className="grow ellipsis" style={{ fontWeight: n.id === node.id ? 600 : 400 }}>
            {n.name}
          </span>
          <span className={`dot ${issue ? 'warn' : below ? '' : ok ? 'ok' : ''}`} style={{ opacity: issue || ok ? 1 : below ? 0.8 : 0.35, background: below ? 'var(--pc-warn-icon)' : undefined, transform: below ? 'scale(.7)' : undefined }} title={issue ? 'Open finding on this layer' : below ? 'Open finding inside this layer' : ok ? 'Measured and matched in the build' : 'Not a painted element (structure only)'} />
        </div>
        {!isCollapsed && n.children.map((c) => <Row key={c.id} n={c} depth={depth + 1} />)}
      </>
    );
  };

  return (
    <div className="three" style={{ height: '100%' }}>
      <aside className="side">
        <div className="row between" style={{ padding: '18px 18px 10px' }}>
          <span className="strong">Layers</span>
          {tree.version && <span className="small subtlest">v{tree.version}</span>}
        </div>
        <div className="scroll grow" role="tree" style={{ padding: '0 8px 12px' }}>
          <Row n={tree.root} depth={0} />
        </div>
        {data.check.design.fileKey && data.check.design.fileKey !== 'SAMPLE' && (
          <div className="small" style={{ padding: 14, borderTop: '1px solid var(--pc-border)' }}>
            <a href={`https://www.figma.com/design/${data.check.design.fileKey}?node-id=${encodeURIComponent((node.id || '').replace(':', '-'))}`} target="_blank" rel="noreferrer" className="row gap4">
              Open in Figma <Icon name="external" size={12} />
            </a>
          </div>
        )}
      </aside>
      <section className="col" style={{ minWidth: 0, minHeight: 0 }}>
        <DesignCanvas data={data} node={node} parentNode={byId.get(parent.get(node.id))} buildEl={buildEl} />
      </section>
      <aside className="side right">
        <div className="scroll grow col gap24" style={{ padding: '20px' }}>
          <div className="col gap2">
            <span className="title-lg">{node.name}</span>
            <span className="small subtle">{node.type === 'TEXT' ? 'Text' : node.layout ? `Auto layout · ${node.layout.mode === 'VERTICAL' ? 'vertical' : 'horizontal'}` : 'Frame'}</span>
          </div>
          {node.box && (
            <div className="compare">
              <div>
                <span className="lbl">
                  <i style={{ background: 'var(--pc-design)' }} />
                  Figma
                </span>
                <span className="big" style={{ fontSize: 18 }}>
                  {r1(node.box.w)} × {r1(node.box.h)}
                </span>
              </div>
              <div>
                <span className="lbl">
                  <i style={{ background: 'var(--pc-build)' }} />
                  Build
                </span>
                <span className="big" style={{ fontSize: 18, color: buildEl && (Math.abs(buildEl.box.w - node.box.w) > 2 || Math.abs(buildEl.box.h - node.box.h) > 2) ? 'var(--pc-warn-text)' : undefined }}>
                  {buildEl ? `${r1(buildEl.box.w)} × ${r1(buildEl.box.h)}` : '—'}
                </span>
              </div>
            </div>
          )}
          {node.layout && (
            <Props
              rows={[
                ['Gap', `${node.layout.gap}`],
                ['Padding', padText(node.layout.padding)],
                ['Align', `${align(node.layout.main)} · ${align(node.layout.cross)}`],
                ['Sizing', node.layout.sizing === 'AUTO' ? 'Hug' : node.layout.sizing === 'FIXED' ? 'Fixed' : '—'],
              ]}
            />
          )}
          {node.text && (
            <Props
              rows={[
                ['Font', `${node.text.size} / ${Math.round(node.text.lineHeight * 10) / 10}`],
                ['Weight', `${node.text.weight || ''}`],
              ]}
            />
          )}
          {node.radius != null && node.radius !== 0 && !node.layout && <Props rows={[['Radius', `${node.radius}`]]} />}
          {nodeDevs.length > 0 && (
            <div className="col gap6">
              <span className="section-title">Findings · {nodeDevs.length}</span>
              <div className="menu" style={{ margin: '0 -10px' }}>
                {nodeDevs.map((d) => (
                  <FindingRow key={d.id} d={d} onClick={() => onOpenFinding(d.id)} />
                ))}
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

const r1 = (v) => Math.round(v * 10) / 10;
const padText = (p) => (p.t === p.r && p.r === p.b && p.b === p.l ? `${p.t}` : p.t === p.b && p.l === p.r ? `${p.t} ${p.l}` : `${p.t} ${p.r} ${p.b} ${p.l}`);
const align = (a) => ({ MIN: 'Start', CENTER: 'Centre', MAX: 'End', SPACE_BETWEEN: 'Spread', BASELINE: 'Baseline' })[a] || a;

function Props({ rows }) {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 8 }}>
      {rows.map(([k, v]) => (
        <div key={k} className="soft col" style={{ padding: '10px 12px', borderRadius: 10, gap: 2 }}>
          <span className="tiny subtlest">{k}</span>
          <span className="strong tnum" style={{ fontSize: 15 }}>{v}</span>
        </div>
      ))}
    </div>
  );
}

function DesignCanvas({ data, node, buildEl }) {
  const ref = useRef(null);
  const { width, height } = useSize(ref);
  const frame = data.check.frame;
  const src = useImage(data.issueKey, data.check.id, 'design', data.check.hasImages?.design);
  const box = node.box;
  const pad = 40;
  const zoom = box && (box.w < frame.width * 0.9 || box.h < frame.height * 0.9);
  const view = zoom
    ? fitAspect({ x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad), w: Math.min(frame.width, box.w + pad * 2), h: Math.min(frame.height, box.h + pad * 2) }, (width - 64) / Math.max(1, height - 64), frame)
    : { x: 0, y: 0, w: frame.width, h: frame.height };
  const lay = node.layout;
  const bands = [];
  const gaps = [];
  if (box && lay) {
    const p = lay.padding;
    if (p.t) bands.push({ x: box.x, y: box.y, w: box.w, h: p.t, label: p.t });
    if (p.b) bands.push({ x: box.x, y: box.y + box.h - p.b, w: box.w, h: p.b, label: p.b });
    if (p.l) bands.push({ x: box.x, y: box.y + p.t, w: p.l, h: box.h - p.t - p.b, label: p.l, v: true });
    if (p.r) bands.push({ x: box.x + box.w - p.r, y: box.y + p.t, w: p.r, h: box.h - p.t - p.b, label: p.r, v: true });
    const kids = node.children.filter((c) => c.visible && c.box);
    for (let i = 0; i + 1 < kids.length; i++) {
      const a = kids[i].box;
      const b = kids[i + 1].box;
      if (lay.mode === 'VERTICAL' && b.y > a.y + a.h) gaps.push({ x: box.x + p.l, y: a.y + a.h, w: box.w - p.l - p.r, h: b.y - a.y - a.h });
      if (lay.mode === 'HORIZONTAL' && b.x > a.x + a.w) gaps.push({ x: a.x + a.w, y: box.y + p.t, w: b.x - a.x - a.w, h: box.h - p.t - p.b });
    }
  }
  return (
    <div ref={ref} className="canvas grow" style={{ position: 'relative', minHeight: 0 }}>
      {width > 0 && (
        <div className="col" style={{ position: 'absolute', inset: 0, padding: 32, alignItems: 'center' }}>
          <Stage view={view} width={width - 64} height={height - 64}>
            {(s) => (
              <>
                <FrameImage src={data.check.hasImages?.design ? src : ''} frame={frame} scale={s} elements={data.elements.design} alt="Figma design" />
                {bands.map((b, i) => (
                  <div key={`b${i}`} style={{ position: 'absolute', left: b.x * s, top: b.y * s, width: b.w * s, height: b.h * s, background: 'var(--pc-pad-soft)', display: 'grid', placeItems: 'center', color: 'var(--pc-pad)', font: '600 11px var(--pc-font)', pointerEvents: 'none' }}>
                    {b.h * s > 12 && b.w * s > 18 ? `${b.label}` : ''}
                  </div>
                ))}
                {gaps.map((g, i) => (
                  <div key={`g${i}`} style={{ position: 'absolute', left: g.x * s, top: g.y * s, width: g.w * s, height: g.h * s, background: 'var(--pc-design-soft)', borderTop: '1px dashed var(--pc-design)', borderBottom: '1px dashed var(--pc-design)', display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
                    {g.h * s > 12 && <span className="redlabel" style={{ position: 'static', transform: 'none', background: 'var(--pc-design)' }}>{Math.round(Math.min(g.w, g.h))}</span>}
                  </div>
                ))}
                {box && <Boxes boxes={box} scale={s} color="var(--pc-design)" width={2} labels={[node.name]} />}
                {buildEl && <Boxes boxes={buildEl.box} scale={s} color="var(--pc-build)" dashed width={1} />}
              </>
            )}
          </Stage>
        </div>
      )}
    </div>
  );
}

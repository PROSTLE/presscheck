// Proof: the headline numbers, where this build came from, a re-run in your own browser, and the evidence.
import React, { useState } from 'react';
import { call, download } from '../shared/api.js';
import { Icon, CopyButton, Spinner } from '../shared/components.jsx';
import { short, designLinkText } from '../shared/format.js';
import { Headline, Benchmark, CrossChecks } from '../shared/benchmark.jsx';
import { check } from '../../src/core/index.js';
import { resultFingerprint, sha256Hex } from '../../src/shared/digest.js';

export function Proof({ data }) {
  const c = data.check;
  const p = c.provenance || {};
  const [run, setRun] = useState(null);
  const rerun = async () => {
    setRun({ busy: true });
    try {
      const inp = await call('inputs', { issueKey: data.issueKey, checkId: c.id });
      const t0 = performance.now();
      const result = check(inp.design, inp.capture, { tolerances: inp.tolerances });
      const ms = performance.now() - t0;
      const [fp, dh, ch] = await Promise.all([resultFingerprint(result), sha256Hex(JSON.stringify(inp.design)), sha256Hex(JSON.stringify(inp.capture))]);
      setRun({ fp, dh, ch, ms, inputs: inp });
    } catch (e) {
      setRun({ error: e.message });
    }
  };
  const same = run?.fp && run.fp === c.fingerprints?.result && run.dh === c.fingerprints?.design && run.ch === c.fingerprints?.capture;
  const dl = designLinkText(c.designLink);

  return (
    <div className="scroll" style={{ height: '100%' }}>
      <div className="col" style={{ maxWidth: 880, margin: '0 auto', padding: '40px 32px 64px', gap: 40 }}>
        <Headline />

        <section className="panel-card">
          <div className="row gap16" style={{ padding: 20 }}>
            <span style={{ width: 40, height: 40, borderRadius: 10, display: 'grid', placeItems: 'center', background: p.signed ? 'var(--pc-ok-bg)' : 'var(--pc-neutral)', color: p.signed ? 'var(--pc-ok-icon)' : 'var(--pc-text-subtle)', flex: 'none' }}>
              <Icon name="shield" size={20} />
            </span>
            <span className="col grow" style={{ minWidth: 0 }}>
              <span className="strong">Build #{c.seq}</span>
              <span className="small subtle">{p.signed ? `Signed push, verified ${p.signedAt ? new Date(p.signedAt).toLocaleString() : ''}` : p.method === 'sample' ? 'Sample build, created in the app' : p.method === 'recheck' ? 'Re-check of an earlier build' : 'Unsigned'}</span>
            </span>
            <button type="button" className="btn outline" onClick={rerun} disabled={run?.busy}>
              {run?.busy ? <Spinner size={14} /> : <Icon name="play" size={14} />} Run it here
            </button>
          </div>
          {run?.fp && (
            <div className="row gap12 enter" style={{ padding: '14px 20px', borderTop: '1px solid var(--pc-border)', background: same ? 'var(--pc-ok-bg)' : 'var(--pc-bad-bg)' }}>
              <Icon name={same ? 'check' : 'alert'} size={16} stroke={2.6} style={{ color: same ? 'var(--pc-ok-icon)' : 'var(--pc-bad-icon)' }} />
              <span className="grow small" style={{ color: same ? 'var(--pc-ok-text)' : 'var(--pc-bad-text)' }}>
                <b>{same ? 'Identical result.' : 'Different result.'}</b> Re-measured in your browser in {Math.max(1, Math.round(run.ms))} ms.
              </span>
              <button type="button" className="linklike small" onClick={() => download(`presscheck-${data.issueKey}-${c.seq}-inputs.json`, JSON.stringify(run.inputs))}>
                Download inputs
              </button>
            </div>
          )}
          {run?.error && <div className="small" style={{ padding: '0 20px 16px', color: 'var(--pc-bad-text)' }}>{run.error}</div>}
          {dl && (
            <div className="row gap12 small" style={{ padding: '12px 20px', borderTop: '1px solid var(--pc-border)' }}>
              <Icon name="link" size={15} style={{ flex: 'none', color: dl.tone === 'ok' ? 'var(--pc-ok-icon)' : dl.tone === 'warn' ? 'var(--pc-warn-icon)' : 'var(--pc-text-subtlest)' }} />
              <span className="grow" style={{ color: dl.tone === 'warn' ? 'var(--pc-warn-text)' : undefined }}>
                {dl.text}
                {c.design?.fileKey && c.designLink?.status !== 'sample' && (
                  <span className="subtle">
                    {' · '}
                    <code>{c.design.fileKey}{c.design.nodeId ? ` · ${c.design.nodeId}` : ''}</code>
                  </span>
                )}
              </span>
            </div>
          )}
          <details style={{ borderTop: '1px solid var(--pc-border)' }}>
            <summary className="small subtle" style={{ cursor: 'pointer', padding: '12px 20px' }}>
              Fingerprints
            </summary>
            <div className="col gap6" style={{ padding: '0 20px 16px' }}>
              {[
                ['Design', c.fingerprints?.design],
                ['Capture', c.fingerprints?.capture],
                ['Result', c.fingerprints?.result],
                ['Engine', c.engine?.hash],
              ].map(([k, v]) => (
                <span key={k} className="row gap12 small">
                  <span className="subtle" style={{ width: 64 }}>
                    {k}
                  </span>
                  <code className="grow subtle" title={v}>
                    {short(v, 24)}
                  </code>
                  {v && <CopyButton text={v} label="" className="icon-btn" done="Copied" />}
                </span>
              ))}
            </div>
          </details>
        </section>

        <section className="col gap16">
          <Benchmark />
        </section>

        <section className="col gap12">
          <span className="strong">Maths, checked independently</span>
          <CrossChecks />
        </section>
      </div>
    </div>
  );
}

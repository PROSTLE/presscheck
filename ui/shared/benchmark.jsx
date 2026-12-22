// Evidence, generated from bench/results and docs/evidence (scripts/gen-benchmark.mjs); every number here is
// checked against those files by test/benchmark-summary.test.js.
import React, { useState } from 'react';
import { BENCHMARK, CROSSCHECKS, LAB } from '../../src/generated/benchmark.js';
import { Icon } from './icons.jsx';

export function Headline() {
  const v1 = BENCHMARK.find((r) => r.id === 'v1');
  return (
    <div className="row wrap" style={{ gap: 40 }}>
      <Big value={`${v1.all.detected}%`} label="caught on unseen screens" tone="var(--pc-brand-text)" />
      <Big value={`${v1.all.pixelDesign}%`} label="pixel diff, same test" tone="var(--pc-text-subtlest)" />
      <Big value={`${LAB.caught}/${LAB.total}`} label="caught three at a time" note={`Seeded tamper-lab rounds on the development screens (post-hoc). Evidence: ${LAB.evidence}`} />
    </div>
  );
}

function Big({ value, label, tone, note }) {
  return (
    <div className="col" style={{ gap: 2 }} title={note}>
      <span className="display" style={{ color: tone }}>
        {value}
      </span>
      <span className="small subtle">{label}</span>
    </div>
  );
}

const RUN_NAME = { v1: 'Unseen screens', v2: 'Fresh screen', 'v4.2': 'All screens' };

export function Benchmark() {
  const [id, setId] = useState('v1');
  const run = BENCHMARK.find((r) => r.id === id);
  return (
    <div className="col gap16">
      <div className="row between wrap gap12">
        <span className="strong">By mistake type</span>
        <div className="seg sm" role="group" aria-label="Benchmark run">
          {BENCHMARK.map((r) => (
            <button key={r.id} type="button" aria-pressed={id === r.id} onClick={() => setId(r.id)} title={r.title}>
              {RUN_NAME[r.id] || r.id}
            </button>
          ))}
        </div>
      </div>
      <div className="col gap12" role="table" aria-label="Detection by mistake type">
        {run.families.map((f) => (
          <div key={f.family} className="row gap16" role="row" title={`Press Check ${f.detected}% · pixel diff ${f.pixelDesign}% · ${f.n} cases`}>
            <span className="small" style={{ width: 120 }} role="cell">
              {f.label}
            </span>
            <span className="grow col" style={{ gap: 4 }} role="cell">
              <span className="bar" style={{ height: 6 }}>
                <i style={{ width: `${f.detected}%`, background: 'var(--pc-brand)' }} />
              </span>
              <span className="bar" style={{ height: 3, background: 'transparent' }}>
                <i style={{ width: `${f.pixelDesign}%`, background: 'var(--pc-border-bold)', opacity: 0.6 }} />
              </span>
            </span>
            <span className="small tnum strong" style={{ width: 48, textAlign: 'right' }} role="cell">
              {f.detected}%
            </span>
          </div>
        ))}
      </div>
      <div className="row gap16 tiny subtlest wrap">
        <span className="row gap6">
          <i style={{ width: 12, height: 4, borderRadius: 2, background: 'var(--pc-brand)' }} /> Press Check
        </span>
        <span className="row gap6">
          <i style={{ width: 12, height: 3, borderRadius: 2, background: 'var(--pc-border-bold)', opacity: 0.6 }} /> Pixel diff
        </span>
        <span>
          {run.all.n} planted mistakes · {run.all.detected}% caught (95% CI {run.all.ci[0]}–{run.all.ci[1]}%)
        </span>
      </div>
      <details>
        <summary className="small subtle" style={{ cursor: 'pointer' }}>
          {run.misses.length ? `${run.misses.length} missed` : 'No misses'} · sources
        </summary>
        <div className="col gap4" style={{ marginTop: 8 }}>
          <span className="small subtle">{run.title}. {run.note}</span>
          {run.misses.map((m, i) => (
            <code key={i} className="small subtle">
              {m.injected}
            </code>
          ))}
          <span className="tiny subtlest">
            {run.evidence} · {run.results}/cases.jsonl
          </span>
        </div>
      </details>
    </div>
  );
}

export function CrossChecks() {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
      {CROSSCHECKS.map((c) => (
        <div key={c.what} className="soft col gap6" style={{ padding: 16 }} title={`${c.n} · ${c.evidence}`}>
          <span className="row gap6 small strong">
            <Icon name="check" size={14} stroke={2.6} style={{ color: 'var(--pc-ok-icon)' }} />
            {c.what.replace(' (Hungarian assignment)', '').replace('Colour shifts injected by the benchmark', 'Benchmark colours')}
          </span>
          <span className="small subtle">Matches {c.against.replace(' (Python)', '')}</span>
        </div>
      ))}
    </div>
  );
}

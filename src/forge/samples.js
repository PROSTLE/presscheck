// "Load sample project": creates three work items in a project the admin picks and attaches a first build
// with real deviations to each, so a judge sees the whole flow on an empty site without Figma or a CLI.
import signIn from '../samples/data/sign-in.js';
import pricing from '../samples/data/pricing.js';
import settings from '../samples/data/settings.js';
import { UserError } from './service.js';

export const SAMPLES = { 'sign-in': signIn, pricing, settings };

const adf = (text) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

export async function pickIssueType(jira, projectKey) {
  const res = await jira('GET', `/rest/api/3/issue/createmeta/${encodeURIComponent(projectKey)}/issuetypes`);
  if (res.status !== 200) throw new UserError(`Cannot read issue types for ${projectKey} (${res.status}).`);
  const types = (res.json?.issueTypes || res.json?.values || []).filter((t) => !t.subtask);
  const pref = ['Story', 'Task'];
  return pref.map((n) => types.find((t) => t.name === n)).find(Boolean) || types[0] || null;
}

export async function loadSamples(svc, jira, projectKey) {
  if (!/^[A-Z][A-Z0-9_]{0,19}$/.test(projectKey || '')) throw new UserError('Choose a project.');
  const type = await pickIssueType(jira, projectKey);
  if (!type) throw new UserError(`Project ${projectKey} has no issue type Press Check can use.`);
  const created = [];
  for (const s of Object.values(SAMPLES)) {
    const res = await jira('POST', '/rest/api/3/issue', {
      fields: { project: { key: projectKey }, summary: `[Press Check sample] ${s.summary}`, issuetype: { id: type.id }, description: adf(s.description), labels: ['presscheck-sample'] },
    });
    if (res.status !== 201) throw new UserError(`Could not create a work item in ${projectKey} (${res.status}): ${JSON.stringify(res.json?.errors || res.json?.errorMessages || '')}`);
    const key = res.json.key;
    await svc.runCheck(key, {
      design: s.design,
      capture: s.first.capture,
      screenshot: s.first.screenshot,
      designImage: s.designImage,
      source: 'sample-first-build',
      provenance: { signed: false, method: 'sample', note: 'Created inside the app by “Load sample project” (no CLI push, so nothing to sign).' },
      meta: { note: 'Sample first build: the coding agent’s first attempt' },
    });
    const idx = await svc.store.get(`issue:${key}`);
    await svc.store.set(`issue:${key}`, { ...idx, sample: { name: s.name, fixed: false } });
    created.push({ key, summary: s.summary });
  }
  return created;
}

/** Stands in for the coding agent's fix: attach the corrected build to a sample work item. */
export async function applyFixedBuild(svc, issueKey) {
  const idx = await svc.store.get(`issue:${issueKey}`);
  if (!idx?.sample) throw new UserError('This work item is not a Press Check sample.');
  const s = SAMPLES[idx.sample.name];
  const rec = await svc.runCheck(issueKey, {
    design: s.design,
    capture: s.fixed.capture,
    screenshot: s.fixed.screenshot,
    designImage: s.designImage,
    source: 'sample-fixed-build',
    provenance: { signed: false, method: 'sample', note: 'Sample fixed build attached by “Apply fixed build”, standing in for the coding agent’s fix.' },
    meta: { note: 'Sample fixed build: stands in for the agent’s corrected build' },
  });
  const after = await svc.store.get(`issue:${issueKey}`);
  await svc.store.set(`issue:${issueKey}`, { ...after, sample: { name: s.name, fixed: true } });
  return rec;
}

/** Everything the in-browser tamper lab needs for one sample screen. Public sample content, no Jira data. */
export function labData(name) {
  const s = SAMPLES[name];
  if (!s) throw new UserError(`No sample screen called ${name}.`);
  return { name: s.name, summary: s.summary, design: s.design, html: s.html, firstCss: s.firstCss, targets: s.targets, frame: { width: 960, height: Object.values(s.design.nodes)[0].document.absoluteBoundingBox.height } };
}
export const labScreens = () => Object.values(SAMPLES).map((s) => ({ name: s.name, summary: s.summary }));

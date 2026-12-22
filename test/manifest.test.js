import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT } from './helpers.js';

const require = createRequire(import.meta.url);

function loadYaml(file) {
  // @forge/manifest depends on the yaml package; use it so we parse exactly as Forge tooling does.
  const YAML = require('yaml');
  return YAML.parse(fs.readFileSync(file, 'utf8'));
}

test('manifest.yml validates against the @forge/manifest JSON schema', () => {
  const Ajv = require('ajv');
  const schema = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules/@forge/manifest/out/schema/manifest-schema.json'), 'utf8'));
  const manifest = loadYaml(path.join(ROOT, 'manifest.yml'));
  // Forge CLI 16 asks for app.rovo with rovo:mcp, but the published schema (13.11.0) doesn't know the field yet,
  // so check it by the limits in Atlassian's manifest reference and validate the rest against the schema.
  const { rovo, ...app } = manifest.app;
  assert.ok(rovo.tag.length <= 8 && rovo.description.length <= 100 && rovo.keywords.join('').length <= 50, 'app.rovo limits');
  manifest.app = app;
  const ajv = new Ajv({ allErrors: true, strict: false });
  const validate = ajv.compile(schema);
  const ok = validate(manifest);
  assert.ok(ok, JSON.stringify(validate.errors, null, 1));
});

test('every function handler exists, and every module references defined functions/resources', async () => {
  const manifest = loadYaml(path.join(ROOT, 'manifest.yml'));
  const index = await import('../src/index.js');
  const fnKeys = new Set(manifest.modules.function.map((f) => f.key));
  const resKeys = new Set(manifest.resources.map((r) => r.key));
  for (const f of manifest.modules.function) {
    const [file, name] = f.handler.split('.');
    assert.equal(file, 'index');
    assert.equal(typeof index[name], 'function', `export ${name}`);
  }
  for (const m of [...manifest.modules['jira:issuePanel'], ...manifest.modules['jira:adminPage']]) {
    assert.ok(resKeys.has(m.resource), m.resource);
    assert.ok(fnKeys.has(m.resolver.function));
  }
  for (const a of manifest.modules.action) assert.ok(fnKeys.has(a.function), a.key);
  const actionKeys = new Set(manifest.modules.action.map((a) => a.key));
  for (const t of manifest.modules['rovo:mcp'][0].tools) assert.ok(actionKeys.has(t), t);
  for (const t of manifest.modules['rovo:agent'][0].actions) assert.ok(actionKeys.has(t), t);
  assert.ok(manifest.modules['rovo:mcp'][0].name.length <= 30);
  assert.ok(manifest.modules['rovo:agent'][0].name.length <= 30);
  for (const r of manifest.resources) assert.ok(fs.existsSync(path.join(ROOT, r.path)), `resource path ${r.path}`);
  assert.ok(fs.existsSync(path.join(ROOT, 'src/rovo/prompt.md')));
  assert.ok(fs.existsSync(path.join(ROOT, 'static/panel/icon.svg')));
  for (const k of ['panel', 'admin', 'sheet']) assert.ok(fs.existsSync(path.join(ROOT, 'static', k, 'index.html')), `static/${k}/index.html (run npm run build:ui)`);
});

test('web trigger uses static responses (Runs on Atlassian eligible) covering every output the code returns', () => {
  const manifest = loadYaml(path.join(ROOT, 'manifest.yml'));
  const wt = manifest.modules.webtrigger[0];
  assert.equal(wt.response.type, 'static');
  const outputs = new Set(wt.response.outputs.map((o) => o.key));
  const src = fs.readFileSync(path.join(ROOT, 'src/forge/service.js'), 'utf8');
  const used = new Set([...src.matchAll(/outputKey: (?:e instanceof UserError \? )?'([a-z-]+)'(?: : '([a-z-]+)')?/g)].flatMap((m) => [m[1], m[2]]).filter(Boolean));
  for (const k of used) assert.ok(outputs.has(k), `output ${k} declared`);
});

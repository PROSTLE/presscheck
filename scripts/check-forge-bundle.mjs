// Bundles src/index.js with the installed Forge CLI's own webpack config and loads every handler.
// Catches import-interop crashes that plain `node --test` can't see. Needs @forge/cli installed globally.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(path.resolve('package.json'));
const globalRoot = process.env.FORGE_CLI_ROOT || path.join(execSync('npm root -g', { encoding: 'utf8' }).trim(), '@forge', 'cli');
const bundlerPath = path.join(globalRoot, 'node_modules', '@forge', 'bundler', 'out', 'index.js');
if (!fs.existsSync(bundlerPath)) {
  console.error(`Forge bundler not found at ${bundlerPath}. Install @forge/cli globally or set FORGE_CLI_ROOT.`);
  process.exit(2);
}
const tools = await import(pathToFileURL(bundlerPath));
const manifest = require('yaml').parse(fs.readFileSync('manifest.yml', 'utf8'));
const bundler = tools.getNodeBundler(console, {}, { readConfig: async () => manifest });
const [config] = await (await bundler.getBundler()).getConfigs({ appDirectory: process.cwd(), entryPoints: tools.getEntryPoints([{ module: 'index' }]) });
const compiler = tools.getCompiler(config);
const stats = await new Promise((resolve, reject) => compiler.run((err, s) => (err ? reject(err) : resolve(s))));
await new Promise((resolve) => compiler.close(resolve));
tools.handleWebpackCompilationResult(console, null, stats);
const api = require(path.join(config.output.path, 'index.cjs'));
for (const { handler } of manifest.modules.function) {
  assert.equal(typeof api[handler.split('.')[1]], 'function', handler);
  console.log(`${handler} loads`);
}
const list = await api.handler({ call: { functionKey: 'labScreens' }, context: {} });
assert.equal(list.data.length, 3);
console.log('Forge bundle OK: every handler loads and a resolver answers.');

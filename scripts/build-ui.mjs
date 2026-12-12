// Bundle the Custom UI apps (ui/<app>/main.jsx) into static/<app>/ for Forge. Regenerates the engine
// fingerprint and the benchmark summary first, so the UI always shows the code and evidence it ships with.
import path from 'node:path';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { buildApps, root } from './ui-lib.mjs';

for (const s of ['gen-engine.mjs', 'gen-benchmark.mjs']) execFileSync(process.execPath, [path.join(root, 'scripts', s)], { stdio: 'inherit' });
const sizes = await buildApps({ outDir: path.join(root, 'static') });
for (const [app, bytes] of Object.entries(sizes)) console.log(`static/${app}: ${(bytes / 1024).toFixed(0)} KB`);
fs.copyFileSync(path.join(root, 'ui/shared/brand/app-icon.png'), path.join(root, 'static/panel/app-icon.png'));

// Fails if shipped code contains shortcuts that would fake results.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIRS = ['src/core', 'src/forge', 'src/shared', 'src/index.js', 'cli', 'ui/panel', 'ui/sheet', 'ui/admin', 'ui/shared'];
const RULES = [
  [/Math\.random\(/, 'Math.random in shipped code (results must be deterministic; ids use crypto)'],
  [/TODO:?\s*fake|FAKE_|fakeResult|hardcoded result/i, 'fake/hard-coded result marker'],
  [/fidelity\s*[:=]\s*\d{2,3}\b(?!\s*\))/, 'hard-coded fidelity value'],
  [/catch\s*\{\s*\}/, 'empty catch block'],
  [/console\.log\(/, 'console.log in shipped code (use console.warn/error for logs)'],
];
const files = [];
const walk = (p) => {
  const abs = path.join(root, p);
  if (!fs.existsSync(abs)) return;
  if (fs.statSync(abs).isDirectory()) for (const f of fs.readdirSync(abs)) walk(path.join(p, f));
  else if (/\.(m?js|jsx)$/.test(p)) files.push(p);
};
DIRS.forEach(walk);
const problems = [];
for (const f of files) {
  const isCli = f === path.join('cli', 'presscheck.mjs');
  const lines = fs.readFileSync(path.join(root, f), 'utf8').split('\n');
  lines.forEach((line, i) => {
    for (const [re, why] of RULES) {
      if (isCli && why.startsWith('console.log')) continue; // CLI prints to stdout by design
      if (re.test(line)) problems.push(`${f}:${i + 1}: ${why}\n    ${line.trim()}`);
    }
  });
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`no-fakes: ${files.length} files clean`);

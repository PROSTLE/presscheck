// Shared by build-ui (Forge static/) and preview (.preview/): bundles each Custom UI app with its assets.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const APPS = {
  panel: { title: 'Press Check', page: false, runner: false },
  sheet: { title: 'Press Check', page: true, runner: true },
  admin: { title: 'Press Check settings', page: true, runner: true },
};
const FONTS = ['400', '500', '600', '700'].map((w) => `inter-latin-${w}-normal.woff2`);

export async function buildApps({ outDir, dev = false, alias = {}, apps = Object.keys(APPS), bodyStyle = {} }) {
  const sizes = {};
  for (const app of apps) {
    const cfg = APPS[app];
    const out = path.join(outDir, app);
    fs.mkdirSync(path.join(out, 'fonts'), { recursive: true });
    await esbuild.build({
      entryPoints: [path.join(root, 'ui', app, 'main.jsx')],
      bundle: true,
      minify: !dev,
      format: 'iife',
      target: 'es2020',
      jsx: 'automatic',
      loader: { '.js': 'jsx' },
      alias,
      define: { 'process.env.NODE_ENV': dev ? '"development"' : '"production"' },
      outfile: path.join(out, 'bundle.js'),
      logLevel: 'warning',
    });
    if (cfg.runner) {
      await esbuild.build({ entryPoints: [path.join(root, 'ui/runner/capture-runner.js')], bundle: true, minify: !dev, format: 'iife', target: 'es2020', outfile: path.join(out, 'capture-runner.js'), logLevel: 'warning' });
    }
    fs.copyFileSync(path.join(root, 'ui/shared/base.css'), path.join(out, 'base.css'));
    for (const f of FONTS) fs.copyFileSync(path.join(root, 'bench/fonts', f), path.join(out, 'fonts', f));
    fs.copyFileSync(path.join(root, 'bench/fonts/OFL-LICENSE.txt'), path.join(out, 'fonts', 'OFL-LICENSE.txt'));
    fs.copyFileSync(path.join(root, 'ui/shared/brand/logo.svg'), path.join(out, 'icon.svg'));
    const style = bodyStyle[app] ? ` style="${bodyStyle[app]}"` : '';
    fs.writeFileSync(
      path.join(out, 'index.html'),
      `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${cfg.title}</title>\n<link rel="icon" href="./icon.svg">\n<link rel="stylesheet" href="./base.css">\n</head>\n<body${cfg.page ? ' class="pc-page"' : ''}${style}>\n<div id="root"></div>\n<script src="./bundle.js"></script>\n</body>\n</html>\n`,
    );
    sizes[app] = fs.statSync(path.join(out, 'bundle.js')).size;
  }
  return sizes;
}

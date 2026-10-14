// Builds the server/jobs (Node ESM) and the browser widget (IIFE) with esbuild.
//   node scripts/build.mjs                 full build
//   node scripts/build.mjs --widget-only   widget only
//   node scripts/build.mjs --widget-only --watch
import * as esbuild from 'esbuild';
import { readFileSync } from 'node:fs';

const args = new Set(process.argv.slice(2));
const watch = args.has('--watch');
const widgetOnly = args.has('--widget-only');
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const widget = {
  entryPoints: ['widget/src/index.ts'],
  outfile: 'public/widget/ai-pulse.js',
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2020', 'chrome90', 'safari14', 'firefox90'],
  minify: !watch,
  sourcemap: true,
  legalComments: 'none',
  banner: { js: `/*! DeepPebble AI Pulse widget v${pkg.version} */` },
  logLevel: 'info',
};

const server = {
  entryPoints: {
    server: 'src/server.ts',
    'jobs/run-pipeline': 'src/jobs/run-pipeline.ts',
    'jobs/check-model': 'src/jobs/check-model.ts',
  },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  packages: 'external',
  sourcemap: true,
  logLevel: 'info',
};

if (watch) {
  const ctx = await esbuild.context(widget);
  await ctx.watch();
  console.log('watching widget…');
} else {
  await esbuild.build(widget);
  if (!widgetOnly) await esbuild.build(server);
}

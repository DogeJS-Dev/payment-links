import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';

const common = { logLevel: 'error', bundle: true, target: 'es2022', legalComments: 'none', minify: true };

// Browser <script src>: one self-contained IIFE per page.
for (const [entry, out] of [
  ['src/page-link.ts', 'dist/link.js'],
  ['src/page-pay.ts', 'dist/p.js'],
  ['src/page-tip.ts', 'dist/tip.js'],
  ['src/page-tipjar.ts', 'dist/t.js'],
  ['src/page-forms.ts', 'dist/forms.js'],
]) {
  await build({ ...common, entryPoints: [entry], format: 'iife', outfile: out });
}
// Helpers only (no DOM at module top level), for tests and other tools.
await build({ ...common, entryPoints: ['src/index.ts'], format: 'esm', outfile: 'dist/index.mjs' });
execFileSync('npx', ['tsc', '-p', 'tsconfig.build.json'], { stdio: 'inherit' });

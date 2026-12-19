import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

// Marketplace installs only the JavaScript file, so keep both licenses in it.
const notices = ['LICENSE', 'node_modules/three/LICENSE']
  .map(path => readFileSync(path, 'utf8').trim()).join('\n\n');

await build({
  entryPoints: ['src/index.js'],
  bundle: true,
  minify: true,
  target: 'es2022',
  format: 'esm',
  legalComments: 'inline',
  banner: { js: `/*!\n${notices}\n*/` },
  outfile: 'dist/home-aware-atlas.js',
});

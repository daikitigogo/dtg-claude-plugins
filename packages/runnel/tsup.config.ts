import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { runnel: 'src/index.ts' },
  format: ['esm'],
  outDir: 'dist',
  outExtension: () => ({ js: '.js' }),
  clean: true,
  bundle: true,
  minify: false,
  sourcemap: true,
  banner: { js: '#!/usr/bin/env node' },
  noExternal: [/.*/],
  target: 'node24',
  loader: { '.md': 'text' },
});

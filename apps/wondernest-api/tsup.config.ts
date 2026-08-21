import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/bootstrap.ts'],
  format: ['cjs'],
  outExtension: () => ({ js: '.cjs' }),
  platform: 'node',
  target: 'node22',
  bundle: true,
  sourcemap: true,
  clean: true,
  noExternal: [/^@wonder\//]
});

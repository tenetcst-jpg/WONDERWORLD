import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.cwd());
const required = [
  'domains/reading-experience/src/service.ts',
  'domains/story-media/src/service.ts',
  'domains/founder-operations/src/service.ts',
  'packages/certification/src/index.ts',
  'apps/media-worker/src/bootstrap.ts',
  'apps/certification-runner/src/index.ts',
  'apps/emergency-control/src/bootstrap.ts'
];
for (const path of required) readFileSync(resolve(root, path), 'utf8');

const api = readFileSync(resolve(root, 'apps/wondernest-api/src/app.ts'), 'utf8');
for (const route of [
  '/reading-sessions',
  '/dictionary/',
  '/media-status',
  '/data-workflows/:workflowId/artifact',
  '/founder/emergency/commands'
]) {
  if (!api.includes(route)) throw new Error(`Required Sprint 8 API route missing: ${route}`);
}
process.stdout.write(`Sprint 8 architecture evidence present (${required.length} core files).\n`);

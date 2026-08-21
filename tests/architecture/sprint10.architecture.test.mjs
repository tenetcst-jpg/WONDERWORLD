import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const root = resolve(process.cwd());
const required = [
  'domains/math-adaptation/src/types.ts',
  'domains/math-adaptation/src/knowledge-graph.ts',
  'domains/math-adaptation/src/evidence.ts',
  'domains/math-adaptation/src/misconception.ts',
  'domains/math-adaptation/src/scheduler.ts',
  'domains/math-adaptation/src/selector.ts',
  'domains/math-adaptation/src/summary.ts',
  'domains/math-adaptation/src/service.ts',
  'packages/database/src/migrations/0030_math_adaptation.sql',
  'packages/database/src/migrations/0031_math_adaptation_rls.sql',
  'packages/database/src/migrations/0032_math_adaptation_integrity.sql',
  'codex/locks/WE-S10-ADAPTIVE-MATH-v1.0.lock.md',
  'domains/math-adaptation/SOURCE_HASH.txt'
];
for (const file of required) readFileSync(resolve(root, file), 'utf8');
const sources = required.filter(file => file.endsWith('.ts')).map(file => readFileSync(resolve(root, file), 'utf8')).join('\n');
for (const forbidden of ['@wonder/model-gateway', 'Together', 'OpenAI', 'Math.random(']) {
  if (sources.includes(forbidden)) throw new Error(`Adaptive Math contains forbidden dependency: ${forbidden}`);
}
const api = readFileSync(resolve(root, 'apps/wondernest-api/src/app.ts'), 'utf8');
for (const route of ['/math/adaptation/next', '/math/adaptation/profile', '/math/adaptation/evidence', '/math/adaptation/reset']) {
  if (!api.includes(route)) throw new Error(`Missing route ${route}`);
}
const rls = readFileSync(resolve(root, 'packages/database/src/migrations/0031_math_adaptation_rls.sql'), 'utf8');
for (const table of ['adaptation_evidence', 'adaptation_snapshots', 'misconception_hypotheses', 'adaptation_decisions', 'adaptation_resets']) {
  if (!rls.includes(table)) throw new Error(`Missing RLS evidence ${table}`);
}

const sourceDirectory = resolve(root, 'domains/math-adaptation/src');
const fingerprint = createHash('sha256');
for (const file of readdirSync(sourceDirectory).filter(file => file.endsWith('.ts') && !file.endsWith('.test.ts')).sort()) {
  fingerprint.update(file);
  fingerprint.update('\0');
  fingerprint.update(readFileSync(resolve(sourceDirectory, file)));
  fingerprint.update('\0');
}
const computedSourceHash = fingerprint.digest('hex');
const recordedSourceHash = readFileSync(resolve(root, 'domains/math-adaptation/SOURCE_HASH.txt'), 'utf8').trim();
if (computedSourceHash !== recordedSourceHash) throw new Error('Adaptive Math source fingerprint has drifted. Recertification is required.');
const sprint12Amendment = readFileSync(resolve(root, 'packages/database/src/migrations/0036_sprint12_candidate_source_amendment.sql'), 'utf8');
if (!sprint12Amendment.includes(recordedSourceHash)) throw new Error('Adaptive Math candidate registry does not contain the Sprint 12 source fingerprint.');

process.stdout.write(`Sprint 10 architecture evidence present (${required.length} core files).\n`);

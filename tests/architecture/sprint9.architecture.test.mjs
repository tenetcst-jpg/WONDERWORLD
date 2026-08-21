import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

const root = resolve(process.cwd());
const required = [
  'domains/math-kernel/src/types.ts',
  'domains/math-kernel/src/rational.ts',
  'domains/math-kernel/src/catalog.ts',
  'domains/math-kernel/src/generators.ts',
  'domains/math-kernel/src/verification.ts',
  'domains/math-kernel/src/service.ts',
  'packages/database/src/migrations/0027_math_kernel.sql',
  'packages/database/src/migrations/0028_math_kernel_rls.sql',
  'packages/database/src/migrations/0029_math_kernel_integrity.sql',
  'codex/locks/WE-S9-DETERMINISTIC-MATH-KERNEL-v1.0.lock.md'
];
for (const path of required) readFileSync(resolve(root, path), 'utf8');

const api = readFileSync(resolve(root, 'apps/wondernest-api/src/app.ts'), 'utf8');
for (const route of [
  '/math/problem-sets',
  '/math/problem-sets/:problemSetId',
  '/problems/:problemId/check'
]) {
  if (!api.includes(route)) throw new Error(`Required Sprint 9 API route missing: ${route}`);
}

const mathSources = [
  'rational.ts','catalog.ts','generators.ts','geometry.ts','number-sense.ts','units.ts','verification.ts'
].map(file => readFileSync(resolve(root, `domains/math-kernel/src/${file}`), 'utf8')).join('\n');
for (const forbidden of ['@wonder/model-gateway', 'Together', 'OpenAI', 'Math.random(', 'parseFloat(']) {
  if (mathSources.includes(forbidden)) throw new Error(`Deterministic Math Kernel contains forbidden dependency or operation: ${forbidden}`);
}

const service = readFileSync(resolve(root, 'domains/math-kernel/src/service.ts'), 'utf8');
if (!service.includes('toPublicProblem')) throw new Error('Public problem projection is missing.');
if (!service.includes("problem.answerSpec.kind")) throw new Error('Unit hint projection does not explicitly strip the answer specification.');


const catalog = readFileSync(resolve(root, 'domains/math-kernel/src/catalog.ts'), 'utf8');
const migration = readFileSync(resolve(root, 'packages/database/src/migrations/0027_math_kernel.sql'), 'utf8');
const sprint12Amendment = readFileSync(resolve(root, 'packages/database/src/migrations/0036_sprint12_candidate_source_amendment.sql'), 'utf8');
const catalogIds = [...catalog.matchAll(/concept\('(WE-MATH-[A-Z0-9-]+)'/g)].map(match => match[1]).sort();
const migrationIds = [...migration.matchAll(/\('(WE-MATH-[A-Z0-9-]+)'/g)].map(match => match[1]).sort();
if (catalogIds.length !== 25) throw new Error(`Expected 25 canonical concepts; found ${catalogIds.length}.`);
if (JSON.stringify(catalogIds) !== JSON.stringify(migrationIds)) throw new Error('Code and database mathematics concept registries have drifted.');

const sourceDirectory = resolve(root, 'domains/math-kernel/src');
const fingerprint = createHash('sha256');
for (const file of readdirSync(sourceDirectory).filter(file => file.endsWith('.ts') && !file.endsWith('.test.ts')).sort()) {
  fingerprint.update(file);
  fingerprint.update('\0');
  fingerprint.update(readFileSync(resolve(sourceDirectory, file)));
  fingerprint.update('\0');
}
const computedSourceHash = fingerprint.digest('hex');
const recordedSourceHash = readFileSync(resolve(root, 'domains/math-kernel/SOURCE_HASH.txt'), 'utf8').trim();
if (computedSourceHash !== recordedSourceHash) throw new Error('Math Kernel source fingerprint has drifted. Version or recertify the generator before release.');
if (!sprint12Amendment.includes(recordedSourceHash)) throw new Error('Math Kernel candidate registry does not contain the Sprint 12 source fingerprint.');

const rls = readFileSync(resolve(root, 'packages/database/src/migrations/0028_math_kernel_rls.sql'), 'utf8');
for (const table of ['problem_sets','problem_items','answer_checks']) {
  if (!rls.includes(`ALTER TABLE math.${table} FORCE ROW LEVEL SECURITY`)) throw new Error(`Forced RLS missing for math.${table}`);
}
process.stdout.write(`Sprint 9 architecture evidence present (${required.length} core files).\n`);

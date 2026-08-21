import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.cwd());
const read = path => readFileSync(resolve(root, path), 'utf8');
const packageJson = JSON.parse(read('package.json'));
const api = read('apps/wondernest-api/src/app.ts');
const web = read('apps/wondernest-web/public/app.js');
const html = read('apps/wondernest-web/public/index.html');
const compiler = read('domains/curriculum-planning/src/compiler.ts');
const service = read('domains/curriculum-planning/src/service.ts');
const migration = read('packages/database/src/migrations/0037_parent_learning_plans.sql');
const lock = read('codex/locks/WE-S13-PARENT-LEARNING-PLANS-v1.0.lock.md');

if (Number(packageJson.version.split('.')[1]) < 13) throw new Error('Repository version must retain the Sprint 13 baseline or later.');
for (const path of [
  'domains/curriculum-planning/src/compiler.ts',
  'domains/curriculum-planning/src/service.ts',
  'packages/database/src/migrations/0038_parent_learning_plans_rls.sql',
  'packages/database/src/migrations/0039_parent_learning_plans_integrity.sql',
  'tests/integration/curriculum-planning.integration.test.ts',
  'tests/security/curriculum-planning-tenant.security.test.ts'
]) if (!existsSync(resolve(root, path))) throw new Error(`Sprint 13 artifact missing: ${path}`);

for (const route of ['/learning-plan', '/learning-plans', '/revision', '/approve']) {
  if (!api.includes(route)) throw new Error(`Parent planning API route missing: ${route}`);
}
for (const marker of ['id="parent-plan"', 'id="learning-plan-form"', 'id="approve-learning-plan"']) {
  if (!html.includes(marker)) throw new Error(`Parent planning experience marker missing: ${marker}`);
}
for (const marker of ['usePlanForStory', 'startPlannedMath', 'wonder-active-learning-plan']) {
  if (!web.includes(marker)) throw new Error(`Approved-plan experience bridge missing: ${marker}`);
}
if (compiler.includes('@wonder/model-gateway') || compiler.includes('Math.random(')) {
  throw new Error('The parent plan compiler must remain deterministic and independent of external AI.');
}
for (const marker of ['MATH_CONCEPTS', 'parent must approve', 'permanent trait or diagnosis']) {
  if (!compiler.includes(marker)) throw new Error(`Governed plan compiler marker missing: ${marker}`);
}
if (!service.includes("'parent_explicit'")) throw new Error('Approved plan choices must remain explicit parent preferences.');
if (!migration.includes('one_active_per_child')) throw new Error('Only one approved plan may be active for a child.');
for (const deferred of ['GAW', 'CIOS', 'School Bridge']) {
  if (!lock.includes(`${deferred} remains deferred`)) throw new Error(`${deferred} deferral is not locked.`);
}
for (const area of ['apps', 'domains']) {
  const names = readdirSync(resolve(root, area)).map(value => value.toLowerCase());
  if (names.some(name => name === 'gaw')) throw new Error('GAW 3D must remain deferred.');
  if (Number(packageJson.version.split('.')[1]) < 18 && names.some(name => name === 'cios' || name === 'school-bridge')) throw new Error('CIOS and School Bridge must not be activated before the final sprint.');
}

process.stdout.write('Sprint 13 architecture check passed (parent-guided learning plans locked).\n');

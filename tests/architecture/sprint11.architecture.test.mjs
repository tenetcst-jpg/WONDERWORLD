import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(process.cwd());
const required = [
  'domains/math-teaching/src/types.ts',
  'domains/math-teaching/src/compiler.ts',
  'domains/math-teaching/src/explanations.ts',
  'domains/math-teaching/src/professor-cog.ts',
  'domains/math-teaching/src/projection.ts',
  'domains/math-teaching/src/validation.ts',
  'domains/math-teaching/src/service.ts',
  'apps/wondernest-web/public/math-lab.js',
  'packages/database/src/migrations/0033_math_teaching.sql',
  'packages/database/src/migrations/0034_math_teaching_rls.sql',
  'packages/database/src/migrations/0035_math_teaching_integrity.sql',
  'codex/locks/WE-S11-VISUAL-MATH-PROFESSOR-COG-v1.0.lock.md',
  'domains/math-teaching/SOURCE_HASH.txt'
];
for (const file of required) readFileSync(resolve(root, file), 'utf8');

const sources = required.filter(file => file.endsWith('.ts')).map(file => readFileSync(resolve(root, file), 'utf8')).join('\n');
for (const forbidden of ['@wonder/model-gateway', 'Together', 'OpenAI', 'Math.random(', 'eval(', 'new Function']) {
  if (sources.includes(forbidden)) throw new Error(`Visual Math contains forbidden dependency or operation: ${forbidden}`);
}

const compiler = readFileSync(resolve(root, 'domains/math-teaching/src/compiler.ts'), 'utf8');
for (const primitive of ['counter-cloud','number-line','ten-frame','measurement-beam','fraction-strip','equal-groups','place-value-blocks','clock','coins','shape','bar-chart','equation']) {
  if (!compiler.includes(primitive)) throw new Error(`Missing visual primitive ${primitive}`);
}
if (!compiler.includes("slice(0, 3)")) throw new Error('Representation count is not bounded.');
if (!compiler.includes("slice(0, 160)")) throw new Error('Per-scene node budget is not bounded.');

const projection = readFileSync(resolve(root, 'domains/math-teaching/src/projection.ts'), 'utf8');
if (!projection.includes('ACCESS_LEVEL')) throw new Error('Scene access projection is missing.');
if (!projection.includes('lesson.unlockLevel')) throw new Error('Worked-solution gating is missing.');

const api = readFileSync(resolve(root, 'apps/wondernest-api/src/app.ts'), 'utf8');
for (const route of [
  '/math/teaching/lessons',
  '/math/teaching/lessons/:lessonId',
  '/math/teaching/lessons/:lessonId/events'
]) {
  if (!api.includes(route)) throw new Error(`Missing Sprint 11 API route: ${route}`);
}

const rls = readFileSync(resolve(root, 'packages/database/src/migrations/0034_math_teaching_rls.sql'), 'utf8');
for (const table of ['teaching_lessons','teaching_events']) {
  if (!rls.includes(`ALTER TABLE math.${table} FORCE ROW LEVEL SECURITY`)) throw new Error(`Forced RLS missing for math.${table}`);
}

const web = readFileSync(resolve(root, 'apps/wondernest-web/public/math-lab.js'), 'utf8');
for (const renderer of ['renderCounters','renderNumberLine','renderTenFrame','renderMeasurement','renderFraction','renderGroups','renderPlaceValue','renderClock','renderCoins','renderShape','renderBarChart']) {
  if (!web.includes(renderer)) throw new Error(`Browser renderer ${renderer} is missing.`);
}
const html = readFileSync(resolve(root, 'apps/wondernest-web/public/index.html'), 'utf8');
for (const marker of ['id="math-whiteboard"','aria-labelledby="math-whiteboard-title math-whiteboard-description"','id="cog-message"','id="math-track-switcher"']) {
  if (!html.includes(marker)) throw new Error(`Accessible visual UI marker missing: ${marker}`);
}

const sourceDirectory = resolve(root, 'domains/math-teaching/src');
const fingerprint = createHash('sha256');
for (const file of readdirSync(sourceDirectory).filter(file => file.endsWith('.ts') && !file.endsWith('.test.ts')).sort()) {
  fingerprint.update(file);
  fingerprint.update('\0');
  fingerprint.update(readFileSync(resolve(sourceDirectory, file)));
  fingerprint.update('\0');
}
const computedSourceHash = fingerprint.digest('hex');
const recordedSourceHash = readFileSync(resolve(root, 'domains/math-teaching/SOURCE_HASH.txt'), 'utf8').trim();
if (computedSourceHash !== recordedSourceHash) throw new Error('Visual Math source fingerprint has drifted. Recertification is required.');
const sprint12Amendment = readFileSync(resolve(root, 'packages/database/src/migrations/0036_sprint12_candidate_source_amendment.sql'), 'utf8');
if (!sprint12Amendment.includes(recordedSourceHash)) throw new Error('Visual Math candidate registry does not contain the Sprint 12 source fingerprint.');

process.stdout.write(`Sprint 11 architecture evidence present (${required.length} core files).\n`);

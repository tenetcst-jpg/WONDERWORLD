import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

const root = resolve(process.cwd());
const failures = [];
const checks = [];
const check = (name, condition, detail) => {
  checks.push({ name, passed: Boolean(condition), detail });
  if (!condition) failures.push(`${name}: ${detail}`);
};

const required = [
  'codex/locks/WE-S5-CHILD-STORY-EXPERIENCE-v1.0.lock.md',
  'codex/locks/WE-S6-STORY-MEDIA-CONTINUITY-v1.0.lock.md',
  'codex/locks/WE-S7-FOUNDER-DATA-CONTROL-v1.0.lock.md',
  'codex/locks/WE-S8-PRIVATE-ALPHA-CANDIDATE-v1.0.lock.md',
  'domains/reading-experience/src/service.ts',
  'domains/story-media/src/service.ts',
  'domains/founder-operations/src/service.ts',
  'apps/certification-runner/src/index.ts',
  'infrastructure/docker/media-worker.Dockerfile',
  'infrastructure/docker/founder.Dockerfile',
  'infrastructure/docker/nginx-app.conf',
  'infrastructure/docker/nginx-founder.conf',
  'infrastructure/scripts/backup-postgres.sh',
  'infrastructure/scripts/backup-media.sh',
  'infrastructure/scripts/restore-drill.sh',
  'infrastructure/scripts/restore-media-drill.sh',
  'infrastructure/scripts/emergency-drill.sh',
  'tests/resilience/sprint8-resilience.test.ts',
  'codex/locks/WE-S9-DETERMINISTIC-MATH-KERNEL-v1.0.lock.md',
  'domains/math-kernel/src/generators.ts',
  'domains/math-kernel/src/verification.ts',
  'tests/resilience/math-kernel-resilience.test.ts',
  'codex/locks/WE-S10-ADAPTIVE-MATH-v1.0.lock.md',
  'domains/math-adaptation/src/evidence.ts',
  'domains/math-adaptation/src/misconception.ts',
  'domains/math-adaptation/src/selector.ts',
  'tests/integration/math-adaptation.integration.test.ts',
  'tests/security/math-adaptation-tenant.security.test.ts',
  'tests/resilience/math-adaptation-resilience.test.ts'
  ,'codex/locks/WE-S11-VISUAL-MATH-PROFESSOR-COG-v1.0.lock.md'
  ,'codex/locks/WE-S11.1-PROFESSOR-EXPERIENCE-HOLOSLATE-v1.0.lock.md'
  ,'codex/locks/WE-S12-WONDER-WORLD-FOUNDATION-v1.0.lock.md'
  ,'tests/architecture/sprint12.architecture.test.mjs'
  ,'codex/locks/WE-S13-PARENT-LEARNING-PLANS-v1.0.lock.md'
  ,'domains/curriculum-planning/src/compiler.ts'
  ,'domains/curriculum-planning/src/service.ts'
  ,'tests/architecture/sprint13.architecture.test.mjs'
  ,'tests/integration/curriculum-planning.integration.test.ts'
  ,'tests/security/curriculum-planning-tenant.security.test.ts'
  ,'codex/locks/WE-FINAL-NON-3D-PRODUCT-v1.0.lock.md'
  ,'domains/learning-experience/src/service.ts'
  ,'domains/school-bridge/src/index.ts'
  ,'domains/cios/src/index.ts'
  ,'tests/architecture/final-non-3d.architecture.test.mjs'
  ,'tests/integration/final-non-3d-product.integration.test.ts'
  ,'tests/security/final-non-3d-tenant.security.test.ts'
];
check('required-files', required.every(path => existsSync(join(root, path))), `Required Sprint 5–18 non-3D files present: ${required.filter(path => existsSync(join(root, path))).length}/${required.length}.`);

const migrations = readdirSync(join(root, 'packages/database/src/migrations'))
  .filter(name => /^\d{4}_.+\.sql$/.test(name))
  .sort();
const expectedNumbers = migrations.map(name => Number(name.slice(0, 4)));
check('migration-sequence', expectedNumbers.every((value, index) => value === index + 1), `Migration order: ${migrations.join(', ')}`);
check('migration-count', migrations.length === 42, `Expected 42 migrations, found ${migrations.length}.`);

const rlsFiles = ['0020_reading_experience_rls.sql', '0022_story_media_rls.sql', '0024_founder_operations_rls.sql', '0028_math_kernel_rls.sql', '0031_math_adaptation_rls.sql', '0038_parent_learning_plans_rls.sql', '0041_final_non_3d_rls.sql'];
check('sprint8-rls', rlsFiles.every(file => {
  const sql = readFileSync(join(root, 'packages/database/src/migrations', file), 'utf8');
  return sql.includes('FORCE ROW LEVEL SECURITY') && (sql.includes("current_setting('app.tenant_id',true)") || sql.includes("current_setting(''app.tenant_id'',true)"));
}), 'Reading, media, data-control, mathematics, parent plan, journey, School Bridge and CIOS tables must force tenant RLS.');

const dictionary = readFileSync(join(root, 'packages/preloaded-dictionary/src/data/en-core.ts'), 'utf8');
const entryCount = (dictionary.match(/^ {2}\['/gm) ?? []).length;
check('dictionary-core-count', entryCount >= 140, `Expected at least 140 original entries; found ${entryCount}.`);
check('dictionary-version', dictionary.includes("version: '0.8.0-core'"), 'English dictionary version must be 0.8.0-core.');

const api = readFileSync(join(root, 'apps/wondernest-api/src/app.ts'), 'utf8');
for (const route of [
  '/dictionary/:annotationId',
  '/media-status',
  '/data-workflows/:workflowId/artifact',
  '/founder/emergency/commands',
  '/math/problem-sets',
  '/problems/:problemId/check',
  '/math/adaptation/next',
  '/math/adaptation/profile',
  '/math/adaptation/evidence',
  '/math/adaptation/reset'
  ,'/learning-plan'
  ,'/learning-plans'
  ,'/revision'
  ,'/approve'
  ,'/journey/:date'
  ,'/story-worlds'
  ,'/math/worksheets'
  ,'/math/games'
  ,'/parent-insights'
  ,'/school-bridge'
  ,'/cios/decision'
]) check(`api-route:${route}`, api.includes(route), `API route ${route} present=${api.includes(route)}.`);
check('media-policy', api.includes("'media.create','write_family_content'"), 'Media creation must use a dedicated policy action.');
check('private-export', api.includes("cache-control','private,no-store"), 'Export artifact must be private and no-store.');


const mathGenerator = readFileSync(join(root, 'domains/math-kernel/src/generators.ts'), 'utf8');
const mathVerifier = readFileSync(join(root, 'domains/math-kernel/src/verification.ts'), 'utf8');
const mathCatalog = readFileSync(join(root, 'domains/math-kernel/src/catalog.ts'), 'utf8');
check('math-no-external-ai', !mathGenerator.includes('@wonder/model-gateway') && !mathVerifier.includes('@wonder/model-gateway'), 'Deterministic mathematics must not import the model gateway.');
check('math-no-random', !mathGenerator.includes('Math.random('), 'Mathematics generation must use the seeded generator.');
check('math-concept-count', (mathCatalog.match(/concept\('WE-MATH-/g) ?? []).length === 25, 'Expected 25 canonical Sprint 9 mathematics concepts.');
check('math-public-answer-redaction', readFileSync(join(root, 'domains/math-kernel/src/service.ts'), 'utf8').includes('toPublicProblem'), 'Mathematics must expose a public projection that strips answer specifications.');


const adaptationEvidence = readFileSync(join(root, 'domains/math-adaptation/src/evidence.ts'), 'utf8');
const adaptationSelector = readFileSync(join(root, 'domains/math-adaptation/src/selector.ts'), 'utf8');
const adaptationPackage = JSON.parse(readFileSync(join(root, 'domains/math-adaptation/package.json'), 'utf8'));
check('adaptive-no-external-ai', !adaptationPackage.dependencies?.['@wonder/model-gateway'], 'Routine adaptive mathematics must not import the model gateway.');
check('adaptive-lucky-guess-protection', adaptationEvidence.includes('LUCKY_GUESS_PROTECTION_ACTIVE'), 'A single correct answer must not become mastery.');
check('adaptive-explainable-selection', adaptationSelector.includes('reasonCodes') && adaptationSelector.includes('evidenceIds'), 'Next-practice decisions must carry reasons and evidence references.');
check('adaptive-private-profile', api.includes("math/adaptation/profile',async(request,response)=>{const principal=requireTenantHuman"), 'Full Mathematical DNA profile must require an adult family session.');

const planCompiler = readFileSync(join(root, 'domains/curriculum-planning/src/compiler.ts'), 'utf8');
const planService = readFileSync(join(root, 'domains/curriculum-planning/src/service.ts'), 'utf8');
check('plan-no-external-ai', !planCompiler.includes('@wonder/model-gateway') && !planCompiler.includes('Math.random('), 'Parent learning plans must compile deterministically without external AI.');
check('plan-explicit-approval', planService.includes("SET status='active',parent_approved_at") && planService.includes("'parent_explicit'"), 'Only explicit parent approval may activate and publish plan preferences.');
check('plan-approved-immutable', readFileSync(join(root, 'packages/database/src/migrations/0039_parent_learning_plans_integrity.sql'), 'utf8').includes('Approved learning plan content is immutable'), 'Approved plan content must be immutable.');
const finalCompiler = readFileSync(join(root, 'domains/learning-experience/src/compiler.ts'), 'utf8');
const finalIntegrity = readFileSync(join(root, 'packages/database/src/migrations/0042_final_non_3d_integrity.sql'), 'utf8');
check('daily-journey-pressure-free', finalCompiler.includes('no streak') && finalCompiler.includes('stopping is always okay'), 'Daily journeys must remain pressure-free and stoppable.');
check('worksheet-answer-redaction', finalCompiler.includes('PublicMathProblemSet') && !finalCompiler.includes('answerSpec'), 'Worksheet and game compilers must consume only the answer-redacted Math Kernel projection.');
check('school-parent-approval', finalIntegrity.includes('explicit parent approval'), 'School Bridge activation must require explicit parent approval evidence.');
check('capture-parent-confirmation', finalIntegrity.includes('adult-confirmed transcription'), 'Captured worksheet interpretation must require parent confirmation.');
check('cios-no-engagement-maximization', readFileSync(join(root, 'domains/cios/src/index.ts'), 'utf8').includes('NO_ENGAGEMENT_MAXIMIZATION'), 'CIOS may not optimize addictive engagement.');

const readerApp = readFileSync(join(root, 'apps/wondernest-web/public/app.js'), 'utf8');
const serviceWorker = readFileSync(join(root, 'apps/wondernest-web/public/sw.js'), 'utf8');
check('offline-story-reopen', readerApp.includes('/offline-manifest') && readerApp.includes('Opened your saved offline story'), 'Reader must reopen a cached offline manifest when the primary story API is unavailable.');
check('offline-progress-local', readerApp.includes('wonder-offline-progress:') && readerApp.includes('wonder-offline-reading-events'), 'Offline reading progress and reconnectable events must remain device-scoped.');
check('offline-cache-version', serviceWorker.includes("wonder-world-static-v3") && serviceWorker.includes("wonder-world-stories-v3"), 'Service-worker caches must use the Sprint 12 Wonder World version.');
check('offline-media-cache', serviceWorker.includes('payload?.data?.media') && serviceWorker.includes('mediaResponse.ok'), 'Saving a story must also cache authorized same-origin media when available.');

const files = [];
function walk(directory) {
  for (const name of readdirSync(directory)) {
    if (['node_modules', 'dist', '.git'].includes(name)) continue;
    const path = join(directory, name);
    const status = statSync(path);
    if (status.isDirectory()) walk(path);
    else files.push(path);
  }
}
walk(root);
const manifestsText = files.filter(path => path.endsWith('package.json')).map(path => readFileSync(path,'utf8').toLowerCase()).join('\n');
check('three-d-deferred', !manifestsText.includes('three.js') && !manifestsText.includes('babylonjs') && !manifestsText.includes('@react-three'), 'No deferred 3D engine may enter the final non-3D build.');
const secretPatterns = [
  /sk-[A-Za-z0-9_-]{20,}/g,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g,
  /TOGETHER_API_KEY\s*=\s*[^#\s]+/g
];
const secretHits = [];
for (const path of files) {
  if (!/\.(?:ts|js|mjs|json|md|ya?ml|env|example|sql)$/.test(path)) continue;
  const content = readFileSync(path, 'utf8');
  for (const pattern of secretPatterns) {
    pattern.lastIndex = 0;
    if (pattern.test(content) && !path.endsWith('.env.example')) secretHits.push(relative(root, path));
  }
}
check('secret-scan', secretHits.length === 0, `Secret-pattern hits outside approved placeholders: ${secretHits.length}.`);

const scenarioPath = join(root, 'certification/scenarios/private-alpha.json');
const scenarios = JSON.parse(readFileSync(scenarioPath, 'utf8'));
const liveBlockers = scenarios.filter(item => item.hardGate && String(item.scenarioId).endsWith('-LIVE')).map(item => item.scenarioId);
check('live-gates-preserved', liveBlockers.length === 6, `Expected six hard live blockers; found ${liveBlockers.length}.`);

const evidenceHash = createHash('sha256').update(JSON.stringify(checks)).digest('hex');
const report = {
  mode: 'static-candidate-validation',
  componentVersion: '0.18.0',
  generatedAt: new Date().toISOString(),
  staticChecksPassed: failures.length === 0,
  checks,
  liveCertificationBlockers: liveBlockers,
  releasePassportIssued: false,
  evidenceHash,
  failures
};
writeFileSync(join(root, 'certification/STATIC_VALIDATION_REPORT.json'), JSON.stringify(report, null, 2));
const candidatePassport = {
  passportId: 'WE-GVS-PRIVATE-ALPHA-0.18.0',
  componentId: 'wonder-engine-golden-vertical-slice',
  componentVersion: '0.18.0',
  outcome: 'rejected',
  certificationClass: 'C4',
  blockers: liveBlockers.map(id => `MISSING_RUNTIME_EVIDENCE:${id}`),
  evidenceHash,
  productionActivationAllowed: false,
  issuedAt: null,
  note: 'Implementation candidate only. Run the TypeScript certification runner in the certified release environment.'
};
writeFileSync(join(root, 'certification/REPORT.json'), JSON.stringify({
  mode: 'static-candidate',
  generatedAt: report.generatedAt,
  findings: checks,
  passport: candidatePassport
}, null, 2));
if (failures.length) {
  process.stderr.write(`${failures.join('\n')}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Static candidate validation passed (${checks.length} checks); ${liveBlockers.length} live Release Passport gates remain.\n`);
}

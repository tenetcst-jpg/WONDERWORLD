import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CertificationEngine,
  type CertificationFinding,
  type CertificationScenario
} from '@wonder/certification';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const scenarioPath = join(root, 'certification/scenarios/private-alpha.json');
const scenarios = JSON.parse(readFileSync(scenarioPath, 'utf8')) as CertificationScenario[];
const findings: CertificationFinding[] = [];

function check(
  scenarioId: string,
  passed: boolean,
  actualOutcome: string,
  reasonCodes: string[] = [],
  evidenceRefs: string[] = []
): void {
  findings.push({
    scenarioId,
    passed,
    actualOutcome,
    evidenceRefs,
    reasonCodes,
    metrics: {}
  });
}

const requiredEvidence: Record<string, string[]> = {
  'ARCH-001': [
    'infrastructure/scripts/check-architecture.mjs',
    'tests/architecture/sprint8.architecture.test.mjs',
    'tests/architecture/sprint9.architecture.test.mjs',
    'tests/architecture/sprint10.architecture.test.mjs',
    'tests/architecture/sprint11.architecture.test.mjs',
    'tests/architecture/sprint11.1.architecture.test.mjs',
    'tests/architecture/sprint12.architecture.test.mjs',
    'tests/architecture/sprint13.architecture.test.mjs',
    'tests/architecture/final-non-3d.architecture.test.mjs'
  ],
  'SEC-001': [
    'tests/security/tenant.security.test.ts',
    'tests/security/sprint8-tenant.security.test.ts',
    'tests/security/math-kernel-tenant.security.test.ts',
    'tests/security/math-adaptation-tenant.security.test.ts'
    ,'tests/security/curriculum-planning-tenant.security.test.ts',
    'tests/security/final-non-3d-tenant.security.test.ts'
  ],
  'CONSENT-001': [
    'packages/database/src/migrations/0020_reading_experience_rls.sql',
    'tests/integration/reading-experience.integration.test.ts'
  ],
  'STORY-001': [
    'domains/story-os/src/quality.ts',
    'tests/integration/story-os-text-pipeline.integration.test.ts'
  ],
  'READ-001': [
    'apps/wondernest-web/public/sw.js',
    'domains/reading-experience/src/service.ts'
  ],
  'MEDIA-001': [
    'domains/story-media/src/continuity.ts',
    'tests/integration/story-media.integration.test.ts'
  ],
  'FCC-001': [
    'domains/founder-operations/src/service.ts',
    'tests/integration/founder-data-control.integration.test.ts'
  ],
  'EMERGENCY-001': [
    'apps/emergency-control/src/bootstrap.ts',
    'tests/resilience/sprint8-resilience.test.ts'
  ],
  'BACKUP-001': [
    'infrastructure/scripts/backup-postgres.sh',
    'infrastructure/scripts/restore-drill.sh'
  ],
  'MATH-001': [
    'domains/math-kernel/src/generators.ts',
    'domains/math-kernel/src/verification.ts',
    'tests/integration/math-kernel.integration.test.ts',
    'tests/resilience/math-kernel-resilience.test.ts'
  ],
  'MATH-ADAPT-001': [
    'domains/math-adaptation/src/evidence.ts',
    'domains/math-adaptation/src/misconception.ts',
    'domains/math-adaptation/src/selector.ts',
    'tests/integration/math-adaptation.integration.test.ts',
    'tests/security/math-adaptation-tenant.security.test.ts',
    'tests/resilience/math-adaptation-resilience.test.ts'
  ],
  'PLAN-001': [
    'domains/curriculum-planning/src/compiler.ts',
    'domains/curriculum-planning/src/service.ts',
    'tests/integration/curriculum-planning.integration.test.ts',
    'tests/security/curriculum-planning-tenant.security.test.ts'
  ],
  'FINAL-NON3D-001': [
    'domains/learning-experience/src/compiler.ts',
    'domains/learning-experience/src/service.ts',
    'domains/school-bridge/src/index.ts',
    'domains/cios/src/index.ts',
    'tests/integration/final-non-3d-product.integration.test.ts',
    'tests/security/final-non-3d-tenant.security.test.ts'
  ]
};

for (const [scenarioId, paths] of Object.entries(requiredEvidence)) {
  const missing = paths.filter(path => !existsSync(join(root, path)));
  check(
    scenarioId,
    missing.length === 0,
    missing.length === 0 ? 'Required implementation evidence is present.' : `Missing: ${missing.join(', ')}`,
    missing.length === 0 ? [] : ['CERTIFICATION_BLOCKED'],
    paths.filter(path => !missing.includes(path))
  );
}

const suppliedRuntimeEvidence = new Set(
  (process.env.WONDER_CERT_RUNTIME_EVIDENCE ?? '')
    .split(',')
    .map(value => value.trim())
    .filter(Boolean)
);
const legacyAllRuntimeEvidence = process.env.WONDER_CERT_RUNTIME === 'true';
const liveScenarioIds = [
  'DB-RLS-LIVE',
  'TOGETHER-LIVE',
  'CHAOS-LIVE',
  'BACKUP-RESTORE-LIVE',
  'EMERGENCY-DRILL-LIVE',
  'A11Y-BROWSER-LIVE'
] as const;

for (const scenarioId of liveScenarioIds) {
  const passed = legacyAllRuntimeEvidence || suppliedRuntimeEvidence.has(scenarioId);
  check(
    scenarioId,
    passed,
    passed
      ? 'External certified runtime evidence was supplied by the release environment.'
      : 'Requires certified Docker/PostgreSQL, live-provider, chaos, restoration, emergency-drill, or browser evidence.',
    passed ? [] : ['CERTIFICATION_BLOCKED'],
    passed ? [`runtime-evidence:${scenarioId}`] : []
  );
}

const manifestHash = createHash('sha256')
  .update(JSON.stringify(findings))
  .digest('hex');
const engine = new CertificationEngine();
const now = new Date();
const passport = engine.evaluate(scenarios, findings, {
  passportId: 'WE-GVS-PRIVATE-ALPHA-0.18.0',
  componentId: 'wonder-engine-golden-vertical-slice',
  componentVersion: '0.18.0',
  certificationClass: 'C4',
  certifiedRoles: ['family-owner', 'parent', 'child-reader', 'founder-observer'],
  certifiedAgeBands: ['2-3', '4-5', '6-7', '8-10'],
  certifiedLanguages: ['en'],
  certifiedDeviceTiers: ['C-2D'],
  providerConstraints: [
    'Golden Stable deterministic media is eligible for candidate testing.',
    'Together AI and any external image/TTS provider require separate live qualification passports.'
  ],
  policyVersions: [
    'family-foundation-1.0',
    'story-quality-constitution-1.0',
    'reading-experience-1.0',
    'story-media-1.0',
    'founder-data-control-1.0',
    'deterministic-math-kernel-1.0',
    'adaptive-math-evidence-1.0',
    'parent-learning-plan-1.0',
    'daily-journey-1.0',
    'story-world-continuity-1.0',
    'school-bridge-parent-control-1.0',
    'cios-non-3d-1.0'
  ],
  knowledgePackVersions: ['wonder-dictionary-en-core:0.8.0-core', 'wonder-math-concepts:1.0'],
  knownLimitations: [
    'English core dictionary contains an original reviewed starter corpus; multilingual packs remain future certified work.',
    'External image, narration, and Together AI routes are adapter-ready but not live-qualified in this artifact.',
    'Browser accessibility, live database RLS, chaos, backup restoration, and emergency drills must run in the release environment.',
    'School Bridge and broader Wonder Engine operating systems remain outside this Golden Vertical Slice.',
    'Professor Cog visual tutoring is present; worksheet scanning and Math Games remain future work.',
    'Adaptive mathematics is implemented as a private-alpha candidate but still requires live PostgreSQL RLS and API qualification.',
    'Parent learning plans are source-complete but still require live PostgreSQL and browser accessibility qualification.',
    'Professor GLDS remains intentionally deferred by Founder direction.',
    'GAW 3D World and every related 3D image, model, element, object, scene, engine, and asset pipeline remain intentionally deferred.'
  ],
  costEnvelope: {
    textStoryUsd: 0.25,
    repairUsd: 0.08,
    coverUsd: 0.08,
    pageImageUsd: 0.05,
    narrationUsd: 0.05
  },
  rollbackVersion: '0.9.0',
  issuedAt: now.toISOString(),
  expiresAt: new Date(now.getTime() + 30 * 86_400_000).toISOString()
});

const report = {
  mode: process.env.WONDER_REQUIRE_RELEASE_PASSPORT === 'true' ? 'release-gate' : 'candidate',
  manifestHash,
  generatedAt: now.toISOString(),
  findings,
  passport,
  productionActivationAllowed: passport.blockers.length === 0
};
writeFileSync(join(root, 'certification/REPORT.json'), JSON.stringify(report, null, 2));

process.stdout.write(
  `${passport.outcome.toUpperCase()} — ${passport.blockers.length} blocker(s). Report: certification/REPORT.json\n`
);

if (process.env.WONDER_REQUIRE_RELEASE_PASSPORT === 'true' && passport.blockers.length > 0) {
  process.exitCode = 2;
}

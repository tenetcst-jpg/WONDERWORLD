import { createHash } from 'node:crypto';
import type { Clock } from '@wonder/clock';
import type { PrivacyClass } from '@wonder/contracts';
import { hashRequest, type PostgresUnitOfWork, type WonderDatabase } from '@wonder/database';
import type { HermesRuntimeService } from '@wonder/domain-hermes';
import type { HttpEmergencyClient } from '@wonder/emergency-client';
import type { PendingEvent } from '@wonder/event-contracts';
import { asEventId, type IdGenerator } from '@wonder/identifiers';
import type { WonderRequestContext } from '@wonder/identity-context';
import type { GovernedModelGateway, ModelExecutionResult } from '@wonder/model-gateway';
import { createEnglishPreloadedDictionary, VocabularyHighlighter } from '@wonder/preloaded-dictionary';
import { err, ok, wonderError, type Result } from '@wonder/result-types';
import { fromContext, type AuditWriter } from '@wonder/security-audit';
import { GoldenStableStoryCompiler } from './fallback.js';
import { StoryDnaEngine, StoryPromptCompiler } from './planning.js';
import { parseStoryCandidate, StoryQualityCouncil } from './quality.js';
import type {
  CreateStoryInput,
  PublishedStoryView,
  StoryCandidate,
  StoryPlan,
  StoryProfileSnapshot,
  StoryQualityReview,
  StoryRequestStatus
} from './types.js';

export interface StoryRequestAccepted {
  storyRequestId: string;
  jobId: string;
  hermesExecutionId: string;
  status: StoryRequestStatus;
  externalTextAiAllowed: boolean;
}

interface StoryRequestRow {
  id: string;
  child_id: string;
  actor_id: string;
  expected_profile_version: number;
  status: StoryRequestStatus;
  job_id: string;
  request_hash: string;
  updated_at: Date;
  processing_owner: string | null;
  processing_lease_expires_at: Date | null;
  hermes_execution_id: string | null;
  context_envelope_id: string | null;
  plan_id: string | null;
  external_text_ai_allowed: boolean;
  maximum_text_cost_usd: string;
  maximum_repair_cost_usd: string;
  repair_count: number;
  cancellation_reason_code: string | null;
}

interface StoryPlanRow { plan: StoryPlan; }
interface PublishedRow {
  id: string; request_id: string; child_id: string; title: string; summary: string;
  source_route: string; published_at: Date;
}

export class StoryRequestService {
  private readonly planner = new StoryDnaEngine();

  constructor(
    private readonly uow: PostgresUnitOfWork,
    private readonly hermes: HermesRuntimeService,
    private readonly emergency: HttpEmergencyClient,
    private readonly audit: AuditWriter,
    private readonly ids: IdGenerator,
    private readonly clock: Clock
  ) {}

  async requestStory(input: CreateStoryInput, context: WonderRequestContext): Promise<Result<StoryRequestAccepted>> {
    const emergency = await this.emergency.assertAllowed('write_family_content', context);
    if (!emergency.ok) return err(emergency.error);
    if (input.maximumTextCostUsd < 0 || input.maximumRepairCostUsd < 0 || input.maximumRepairCostUsd > input.maximumTextCostUsd) {
      return err(wonderError('SCHEMA_INVALID', 'Story cost budgets are invalid.'));
    }
    const storyRequestId = deterministicId('storyreq', `${context.tenant.tenantId}:${context.actor.actorId}:${input.idempotencyKey}`);
    const jobId = deterministicId('storyjob', storyRequestId);
    const requestHash = hashRequest(input);

    const reservation = await this.uow.execute<{ existing: StoryRequestRow } | { snapshot: StoryProfileSnapshot }>(context, async tx => {
      await tx.database.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`CreateStory:${context.tenant.tenantId}:${context.actor.actorId}:${input.idempotencyKey}`]);
      const existing = await tx.database.query<StoryRequestRow>(
        `SELECT id,child_id,actor_id,expected_profile_version,status,job_id,request_hash,updated_at,
                processing_owner,processing_lease_expires_at,hermes_execution_id,context_envelope_id,plan_id,
                external_text_ai_allowed,maximum_text_cost_usd,maximum_repair_cost_usd,repair_count,cancellation_reason_code
         FROM story.requests WHERE id=$1 FOR UPDATE`,
        [storyRequestId]
      );
      const existingRow = existing.rows[0];
      if (existingRow) {
        if (existingRow.request_hash !== requestHash) {
          return err(wonderError('IDEMPOTENCY_CONFLICT', 'This story idempotency key was already used for a different request.'));
        }
        const now = this.clock.now();
        const canResumeReservation = existingRow.status === 'reserving' && (
          existingRow.processing_owner === String(context.requestId) ||
          !existingRow.processing_lease_expires_at ||
          existingRow.processing_lease_expires_at.getTime() <= now.getTime()
        );
        if (canResumeReservation) {
          const snapshotResult = await tx.database.query<{ snapshot: StoryProfileSnapshot }>(
            'SELECT snapshot FROM story.profile_snapshots WHERE request_id=$1 ORDER BY created_at DESC LIMIT 1',
            [storyRequestId]
          );
          if (!snapshotResult.rows[0]) return err(wonderError('STORY_INVALID_STATE', 'Reserved story request is missing its immutable profile snapshot.'));
          await tx.database.query(
            `UPDATE story.requests SET processing_owner=$2,processing_started_at=COALESCE(processing_started_at,$3),
              processing_lease_expires_at=$4,updated_at=$3 WHERE id=$1`,
            [storyRequestId, String(context.requestId), now, new Date(now.getTime() + 120_000)]
          );
          return ok({ snapshot: snapshotResult.rows[0].snapshot });
        }
        return ok({ existing: existingRow });
      }

      const profileResult = await tx.database.query<{
        child_id: string; version: number; display_name: string; age_band: StoryProfileSnapshot['ageBand'];
        preferred_language: string; accessibility_settings: Record<string, unknown>;
        safety_settings: Record<string, unknown>;
      }>(
        `SELECT c.id child_id,p.version,p.display_name,p.age_band,p.preferred_language,
                p.accessibility_settings,p.safety_settings
         FROM family.children c JOIN family.child_profiles p ON p.child_id=c.id
         WHERE c.id=$1 AND c.deleted_at IS NULL AND c.status='active'`,
        [input.childId]
      );
      const profile = profileResult.rows[0];
      if (!profile) return err(wonderError('CHILD_NOT_FOUND', 'Child profile was not found.'));
      if (profile.version !== input.expectedChildProfileVersion) return err(wonderError('VERSION_CONFLICT', 'Child profile changed before story creation.'));

      const preferenceRows = await tx.database.query<{ preference_key: string; preference_value: unknown }>(
        `SELECT preference_key,preference_value FROM family.child_preferences
         WHERE child_id=$1 AND status='active' AND (expires_at IS NULL OR expires_at>now())
         ORDER BY confidence DESC,last_confirmed_at DESC LIMIT 12`,
        [input.childId]
      );
      const fingerprintRows = await tx.database.query<{ fingerprint_hash: string; components: string[] }>(
        `SELECT fingerprint_hash,components FROM story.story_fingerprints
         WHERE child_id=$1 ORDER BY created_at DESC LIMIT 8`,
        [input.childId]
      );
      const consentRows = await tx.database.query<{ status: string; propagation_status: string; provider_permissions: Record<string, unknown> }>(
        `SELECT status,propagation_status,provider_permissions FROM security.consents
         WHERE child_id=$1 AND purpose_code='story_external_text_ai'
           AND status='active' AND propagation_status='enforced'
           AND (expires_at IS NULL OR expires_at>now())`,
        [input.childId]
      );
      const externalTextAiAllowed = Boolean(consentRows.rows[0]);
      const snapshot: StoryProfileSnapshot = {
        childId: profile.child_id,
        profileVersion: profile.version,
        displayName: profile.display_name,
        ageBand: profile.age_band,
        preferredLanguage: profile.preferred_language,
        accessibilitySettings: profile.accessibility_settings,
        safetySettings: profile.safety_settings,
        approvedPreferences: preferenceRows.rows.map(row => `${row.preference_key}:${stringifyPreference(row.preference_value)}`),
        recentFingerprints: fingerprintRows.rows.map(row => ({ hash: row.fingerprint_hash, components: row.components })),
        externalTextAiAllowed
      };
      const now = this.clock.now();
      await tx.database.query(
        `INSERT INTO story.requests(
           id,tenant_id,child_id,actor_id,mode,custom_parameters,status,job_id,request_hash,
           expected_profile_version,external_text_ai_allowed,maximum_text_cost_usd,
           maximum_repair_cost_usd,repair_count,processing_owner,processing_started_at,processing_lease_expires_at,version,created_at,updated_at)
         VALUES($1,$2,$3,$4,$5,$6,'reserving',$7,$8,$9,$10,$11,$12,0,$13,$14,$15,1,$14,$14)`,
        [storyRequestId, context.tenant.tenantId, input.childId, context.actor.actorId, input.mode, input.custom ?? {}, jobId, requestHash, input.expectedChildProfileVersion, externalTextAiAllowed, input.maximumTextCostUsd, input.maximumRepairCostUsd, String(context.requestId), now, new Date(now.getTime() + 120_000)]
      );
      await tx.database.query(
        `INSERT INTO story.profile_snapshots(id,request_id,tenant_id,snapshot,content_hash,created_at)
         VALUES($1,$2,$3,$4,$5,$6)`,
        [this.ids.next('ssnap'), storyRequestId, context.tenant.tenantId, snapshot, createHash('sha256').update(JSON.stringify(snapshot)).digest('hex'), now]
      );
      return ok({ snapshot });
    });
    if (!reservation.ok) return reservation;
    if ('existing' in reservation.value) {
      const existing = reservation.value.existing;
      return ok({
        storyRequestId: existing.id,
        jobId: existing.job_id,
        hermesExecutionId: existing.hermes_execution_id ?? 'pending',
        status: existing.status,
        externalTextAiAllowed: existing.external_text_ai_allowed
      });
    }

    const snapshot = reservation.value.snapshot;
    const hermesRequest = await this.hermes.createRequest({
      subjectScope: 'child', subjectId: input.childId, requestType: 'story.generate',
      intent: { mode: input.mode, custom: input.custom ?? {}, storyRequestId },
      costBudgetUsd: input.maximumTextCostUsd + input.maximumRepairCostUsd,
      idempotencyKey: `hermes:${input.idempotencyKey}`
    }, context);
    if (!hermesRequest.ok) return this.failReservation(storyRequestId, hermesRequest.error.code, context);

    const contextEnvelope = await this.hermes.compileContext({
      executionId: hermesRequest.value.executionId,
      verifiedFacts: [
        { referenceId: `child-profile:${snapshot.childId}:v${snapshot.profileVersion}`, authorityRank: 90, confidence: 1 },
        { referenceId: `story-safety:${context.policyVersion}`, authorityRank: 100, confidence: 1 }
      ],
      preferences: snapshot.approvedPreferences.map((value, index) => ({ referenceId: `preference:${index}:${value}`, confidence: 0.8 })),
      inferences: [], knowledgePackVersions: [],
      policyConstraints: ['story-quality-constitution-1.0', 'one-targeted-repair'],
      privacyRestrictions: ['minimum-story-context', snapshot.externalTextAiAllowed ? 'external-text-ai-permitted' : 'external-text-ai-denied'],
      excludedDataScopes: ['billing', 'exact-location', 'private-journal', 'school-private-data', 'unapproved-media', 'life-compass-full-history'],
      contextBudget: 24, expiresAt: new Date(this.clock.now().getTime() + 30 * 60_000).toISOString()
    }, context);
    if (!contextEnvelope.ok) {
      await this.hermes.cancelExecution(hermesRequest.value.executionId, contextEnvelope.error.code, context);
      return this.failReservation(storyRequestId, contextEnvelope.error.code, context);
    }

    const plan = this.planner.create(storyRequestId, input, snapshot);
    const hermesPlan = await this.hermes.createPlan({
      executionId: hermesRequest.value.executionId,
      goal: 'Publish one safe, original, age-appropriate story or a certified Golden Stable fallback.',
      planTemplateId: 'story-text-pipeline-1.0', maximumSteps: 6,
      costBudgetUsd: input.maximumTextCostUsd + input.maximumRepairCostUsd,
      timeoutMs: 120_000, permittedEngines: ['story-os', 'model-gateway', 'publication-gate', 'golden-stable-story-compiler'],
      successCondition: 'A dual-gate-approved story is atomically published.',
      failureCondition: 'No candidate can satisfy the Story Quality Constitution within one repair.',
      fallbackStrategyId: 'golden-story-compiler-1.0',
      steps: [
        { stepKey: 'plan', title: 'Compile deterministic Story DNA', engineId: 'story-os', dependsOn: [], maximumAttempts: 1, timeoutMs: 5_000, costBudgetUsd: 0 },
        { stepKey: 'generate', title: 'Generate structured candidate', engineId: 'model-gateway', dependsOn: ['plan'], maximumAttempts: 1, timeoutMs: 70_000, costBudgetUsd: input.maximumTextCostUsd },
        { stepKey: 'validate', title: 'Apply Story Quality Constitution', engineId: 'story-os', dependsOn: ['generate'], maximumAttempts: 1, timeoutMs: 10_000, costBudgetUsd: 0 },
        { stepKey: 'repair', title: 'Perform at most one targeted repair', engineId: 'model-gateway', dependsOn: ['validate'], maximumAttempts: 1, timeoutMs: 50_000, costBudgetUsd: input.maximumRepairCostUsd },
        { stepKey: 'review', title: 'Hermes publication review', engineId: 'publication-gate', dependsOn: ['validate'], maximumAttempts: 1, timeoutMs: 10_000, costBudgetUsd: 0 },
        { stepKey: 'publish', title: 'Publish atomically or use Golden Stable', engineId: 'story-os', dependsOn: ['review'], maximumAttempts: 1, timeoutMs: 10_000, costBudgetUsd: 0 }
      ]
    }, context);
    if (!hermesPlan.ok) {
      await this.hermes.cancelExecution(hermesRequest.value.executionId, hermesPlan.error.code, context);
      return this.failReservation(storyRequestId, hermesPlan.error.code, context);
    }

    const committed = await this.uow.execute(context, async tx => {
      const now = this.clock.now();
      await tx.database.query(
        `INSERT INTO story.plans(id,request_id,tenant_id,hermes_plan_id,plan,prompt_version,seed,fingerprint_hash,fingerprint_components,status,created_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'approved',$10)`,
        [plan.planId, storyRequestId, context.tenant.tenantId, hermesPlan.value.planId, plan, plan.promptVersion, plan.dna.seed, plan.fingerprint.hash, plan.fingerprint.components, now]
      );
      await tx.database.query(
        `UPDATE story.requests SET status='queued',hermes_request_id=$2,hermes_execution_id=$3,
          context_envelope_id=$4,plan_id=$5,processing_owner=NULL,processing_lease_expires_at=NULL,version=version+1,updated_at=$6 WHERE id=$1`,
        [storyRequestId, hermesRequest.value.requestId, hermesRequest.value.executionId, contextEnvelope.value.contextEnvelopeId, plan.planId, now]
      );
      tx.addEvent(this.event('StoryGenerationRequested', 'StoryRequest', storyRequestId, 2, context, {
        storyRequestId, jobId, hermesExecutionId: hermesRequest.value.executionId,
        externalTextAiAllowed: snapshot.externalTextAiAllowed
      }));
      await this.audit.write(fromContext(context, {
        id: this.ids.next('audit'), eventType: 'StoryGenerationRequested', action: 'story.generate.request',
        resourceType: 'story_request', resourceId: storyRequestId, result: 'completed', reasonCodes: [], occurredAt: now.toISOString()
      }), tx.database);
      const response: StoryRequestAccepted = { storyRequestId, jobId, hermesExecutionId: hermesRequest.value.executionId, status: 'queued', externalTextAiAllowed: snapshot.externalTextAiAllowed };
      await tx.saveIdempotency({ id: this.ids.next('idem'), operationName: 'CreateStory', key: input.idempotencyKey, requestHash, status: 'completed', response: { ...response }, expiresAt: new Date(now.getTime() + 86_400_000) });
      return ok(response);
    });
    if (!committed.ok) await this.hermes.cancelExecution(hermesRequest.value.executionId, committed.error.code, context);
    return committed;
  }

  private async failReservation(storyRequestId: string, reasonCode: string, context: WonderRequestContext): Promise<Result<never>> {
    await this.uow.execute(context, async tx => {
      await tx.database.query("UPDATE story.requests SET status='failed',failure_reason_codes=$2,processing_owner=NULL,processing_lease_expires_at=NULL,version=version+1,updated_at=$3 WHERE id=$1", [storyRequestId, [reasonCode], this.clock.now()]);
      return ok(undefined);
    });
    return err(wonderError('STORY_INVALID_STATE', 'Story request could not be prepared safely.', true));
  }

  private event(eventName: string, aggregateType: string, aggregateId: string, aggregateVersion: number, context: WonderRequestContext, payload: Record<string, unknown>, privacyClass: PrivacyClass = 'family_private'): PendingEvent {
    const now = this.clock.now().toISOString();
    return { eventId: asEventId(this.ids.next('evt')), eventName, eventVersion: 1, aggregateType, aggregateId, aggregateVersion, tenantId: context.tenant.tenantId, ownerType: 'family', ownerId: context.tenant.tenantId, actorId: context.actor.actorId, actorType: context.actor.actorType, requestId: context.requestId, correlationId: context.correlationId, purposeCode: context.purposeCode, privacyClass, occurredAt: now, recordedAt: now, payload };
  }
}

export class StoryPipelineService {
  private readonly prompts = new StoryPromptCompiler();
  private readonly quality = new StoryQualityCouncil();
  private readonly fallbackCompiler = new GoldenStableStoryCompiler();
  private readonly preloadedDictionary = createEnglishPreloadedDictionary();
  private readonly vocabularyHighlighter = new VocabularyHighlighter(this.preloadedDictionary);

  constructor(
    private readonly db: WonderDatabase,
    private readonly uow: PostgresUnitOfWork,
    private readonly hermes: HermesRuntimeService,
    private readonly modelGateway: GovernedModelGateway,
    private readonly emergency: HttpEmergencyClient,
    private readonly audit: AuditWriter,
    private readonly ids: IdGenerator,
    private readonly clock: Clock
  ) {}

  async process(storyRequestId: string, context: WonderRequestContext, leaseOwner = 'story-worker'): Promise<Result<{ storyRequestId: string; storyId: string; sourceRoute: string }>> {
    const loaded = await this.load(storyRequestId, context);
    if (!loaded.ok) return loaded;
    const { request, plan } = loaded.value;
    if (request.status === 'published') {
      const existing = await this.getPublishedByRequest(storyRequestId, context);
      return existing.ok ? ok({ storyRequestId, storyId: existing.value.storyId, sourceRoute: existing.value.sourceRoute }) : existing;
    }
    if (['cancelled', 'rejected', 'failed'].includes(request.status)) return err(wonderError('STORY_INVALID_STATE', `Story request is ${request.status}.`));

    const claimed = await this.claimProcessing(request.id, leaseOwner, context);
    if (!claimed.ok) return claimed;
    try {
      const live = await this.validateLiveState(request, context);
      if (!live.ok) {
        await this.setFailed(request.id, [live.error.code], context);
        return live;
      }

      const started = await this.hermes.markExecuting(request.hermes_execution_id!, context);
      if (!started.ok) return started;
      await this.setStatus(storyRequestId, 'generating', context);

      if (!request.external_text_ai_allowed || !live.value.externalAiAllowed) {
        return this.publishFallback(request, plan, context, [live.value.externalAiAllowed ? 'CONSENT_REQUIRED' : 'CONSENT_REVOKED']);
      }
      const externalAllowed = await this.emergency.assertAllowed('external_ai_egress', context);
      if (!externalAllowed.ok) return this.publishFallback(request, plan, context, [externalAllowed.error.code]);

      const prompt = this.prompts.compile(plan);
      const capability = await this.issueModelCapability(request, 'generate', context);
      if (!capability.ok) return this.publishFallback(request, plan, context, [capability.error.code]);
      const model = await this.modelGateway.execute({
        role: 'structured_child_story_writer', promptVersion: prompt.promptVersion,
        messages: [{ role: 'system', content: prompt.system }, { role: 'user', content: prompt.user }],
        responseSchema: { name: 'wonder_story_candidate', schema: prompt.jsonSchema }, validate: parseStoryCandidate,
        privacyClass: 'family_private', language: plan.profile.preferredLanguage, ageBand: plan.profile.ageBand,
        maximumInputTokens: 6_000, maximumOutputTokens: 4_000,
        maximumCostUsd: Number(request.maximum_text_cost_usd), timeoutMs: 70_000,
        seed: plan.dna.seed, temperature: 0.72, capabilityTokenId: capability.value.capabilityTokenId
      }, context);
      await this.revokeCapability(capability.value.capabilityTokenId, context);
      if (!model.ok) return this.publishFallback(request, plan, context, [model.error.code]);
      await this.persistModelExecution(request, model.value, context);
      const afterModel = await this.validateLiveState(request, context);
      if (!afterModel.ok || !afterModel.value.externalAiAllowed) {
        return this.publishFallback(request, plan, context, [afterModel.ok ? 'CONSENT_REVOKED' : afterModel.error.code]);
      }
      await this.hermes.recordRoutingDecision({
        executionId: request.hermes_execution_id!, capabilityRole: 'structured_child_story_writer', selectedRoute: model.value.routeId,
        certificationPassportId: model.value.certificationPassportId, privacyClass: 'family_private', estimatedCostUsd: model.value.estimatedCostUsd, reasonCodes: model.value.reasonCodes
      }, context);
      const cost = await this.hermes.recordCost(request.hermes_execution_id!, model.value.estimatedCostUsd, context);
      if (!cost.ok) return this.publishFallback(request, plan, context, [cost.error.code]);
      if (model.value.status !== 'success' || !model.value.output) {
        return this.repairOrFallback(request, plan, model.value, undefined, context);
      }

      const candidateId = await this.persistCandidate(request, model.value.output, model.value, 'external_model', context);
      const review = this.quality.review(model.value.output, plan);
      const reviewId = await this.persistQualityReview(request, candidateId, review, context);
      if (review.decision === 'pass') return this.publish(request, plan, candidateId, model.value.output, review, reviewId, 'external_model', context);
      if (review.decision === 'repair_once') return this.repairOrFallback(request, plan, model.value, { candidateId, candidate: model.value.output, review }, context);
      if (review.decision === 'reject') {
        await this.reject(request, candidateId, reviewId, review, context);
        return err(wonderError('STORY_QUALITY_REJECTED', 'Story candidate was rejected by the Story Quality Constitution.'));
      }
      return this.publishFallback(request, plan, context, review.findings.map(finding => finding.code));
    } finally {
      await this.releaseProcessing(request.id, leaseOwner, context);
    }
  }

  async cancel(storyRequestId: string, context: WonderRequestContext): Promise<Result<{ storyRequestId: string; status: 'cancelled' }>> {
    const loaded = await this.load(storyRequestId, context);
    if (!loaded.ok) return loaded;
    if (loaded.value.request.status === 'published') return err(wonderError('STORY_INVALID_STATE', 'Published stories cannot be cancelled.'));
    const now = this.clock.now();
    const result = await this.uow.execute(context, async tx => {
      const cancelled = await tx.database.query<{ id: string }>(
        `UPDATE story.requests SET status='cancelled',cancellation_reason_code='PARENT_CANCELLED',cancelled_at=$2,
           processing_owner=NULL,processing_lease_expires_at=NULL,version=version+1,updated_at=$2
         WHERE id=$1 AND status NOT IN ('published','rejected','failed','cancelled') RETURNING id`,
        [storyRequestId, now]
      );
      if (!cancelled.rows[0]) return err(wonderError('STORY_INVALID_STATE', 'Story is already terminal and cannot be cancelled.'));
      tx.addEvent(this.event('StoryGenerationCancelled', 'StoryRequest', storyRequestId, 9, context, { storyRequestId, reasonCode: 'PARENT_CANCELLED' }));
      return ok({ storyRequestId, status: 'cancelled' as const });
    });
    if (result.ok && loaded.value.request.hermes_execution_id) await this.hermes.cancelExecution(loaded.value.request.hermes_execution_id, 'PARENT_CANCELLED', context);
    return result;
  }

  async getStatusByJob(jobId: string, context: WonderRequestContext): Promise<Result<{ storyRequestId: string; jobId: string; status: StoryRequestStatus; repairCount: number; failureReasonCodes: string[]; publishedStoryId?: string }>> {
    return this.uow.execute(context, async tx => {
      const result = await tx.database.query<{ id: string; job_id: string; status: StoryRequestStatus; repair_count: number; failure_reason_codes: string[]; published_story_id: string | null }>(
        'SELECT id,job_id,status,repair_count,failure_reason_codes,published_story_id FROM story.requests WHERE job_id=$1', [jobId]
      );
      const row = result.rows[0];
      return row ? ok({ storyRequestId: row.id, jobId: row.job_id, status: row.status, repairCount: row.repair_count, failureReasonCodes: row.failure_reason_codes, ...(row.published_story_id ? { publishedStoryId: row.published_story_id } : {}) }) : err(wonderError('STORY_NOT_FOUND', 'Story job was not found.'));
    });
  }

  async cancelByJob(jobId: string, context: WonderRequestContext): Promise<Result<{ storyRequestId: string; status: 'cancelled' }>> {
    const lookup = await this.uow.execute(context, async tx => {
      const result = await tx.database.query<{ id: string }>('SELECT id FROM story.requests WHERE job_id=$1', [jobId]);
      return result.rows[0] ? ok(result.rows[0].id) : err(wonderError('STORY_NOT_FOUND', 'Story job was not found.'));
    });
    return lookup.ok ? this.cancel(lookup.value, context) : lookup;
  }

  async getStatus(storyRequestId: string, context: WonderRequestContext): Promise<Result<{ storyRequestId: string; status: StoryRequestStatus; repairCount: number; failureReasonCodes: string[] }>> {
    return this.uow.execute(context, async tx => {
      const result = await tx.database.query<{ id: string; status: StoryRequestStatus; repair_count: number; failure_reason_codes: string[] }>(
        'SELECT id,status,repair_count,failure_reason_codes FROM story.requests WHERE id=$1', [storyRequestId]
      );
      const row = result.rows[0];
      return row ? ok({ storyRequestId: row.id, status: row.status, repairCount: row.repair_count, failureReasonCodes: row.failure_reason_codes }) : err(wonderError('STORY_NOT_FOUND', 'Story request was not found.'));
    });
  }

  async getPublished(storyId: string, context: WonderRequestContext): Promise<Result<PublishedStoryView>> {
    return this.uow.execute(context, async tx => {
      const story = await tx.database.query<PublishedRow>('SELECT id,request_id,child_id,title,summary,source_route,published_at FROM story.published_stories WHERE id=$1 AND status=\'published\'', [storyId]);
      if (!story.rows[0]) return err(wonderError('STORY_NOT_FOUND', 'Published story was not found.'));
      const pages = await tx.database.query<PublishedStoryView['pages'][number]>('SELECT page_number "pageNumber",text,scene_description "sceneDescription",emotional_beat "emotionalBeat",pronunciation_words "pronunciationWords",dictionary_pack_id "dictionaryPackId",dictionary_pack_version "dictionaryPackVersion",vocabulary_annotations "vocabularyAnnotations" FROM story.story_pages WHERE story_id=$1 ORDER BY page_number', [storyId]);
      const characters = await tx.database.query<PublishedStoryView['characters'][number]>('SELECT character_id "characterId",name,role,visual_continuity "visualContinuity" FROM story.story_characters WHERE story_id=$1 ORDER BY sort_order', [storyId]);
      const row = story.rows[0];
      return ok({ storyId: row.id, requestId: row.request_id, childId: row.child_id, title: row.title, summary: row.summary, sourceRoute: row.source_route, pages: pages.rows, characters: characters.rows, publishedAt: row.published_at.toISOString() });
    });
  }

  private async repairOrFallback(request: StoryRequestRow, plan: StoryPlan, model: ModelExecutionResult<StoryCandidate>, original: { candidateId: string; candidate: StoryCandidate; review: StoryQualityReview } | undefined, context: WonderRequestContext): Promise<Result<{ storyRequestId: string; storyId: string; sourceRoute: string }>> {
    if (request.repair_count >= 1 || Number(request.maximum_repair_cost_usd) <= 0) return this.publishFallback(request, plan, context, ['STORY_REPAIR_LIMIT_REACHED']);
    await this.setStatus(request.id, 'repairing_once', context);
    const findings = original?.review.findings.filter(finding => finding.severity !== 'warning').map(finding => `${finding.code}: ${finding.message}`) ?? ['MODEL_SCHEMA_INVALID: return valid JSON matching the schema exactly'];
    const prompt = this.prompts.repair(plan, original?.candidate ?? model.rawContent ?? {}, findings);
    const capability = await this.issueModelCapability(request, 'repair', context);
    if (!capability.ok) return this.publishFallback(request, plan, context, [capability.error.code]);
    const repaired = await this.modelGateway.execute({
      role: 'structured_child_story_writer', promptVersion: prompt.promptVersion,
      messages: [{ role: 'system', content: prompt.system }, { role: 'user', content: prompt.user }],
      responseSchema: { name: 'wonder_story_candidate_repair', schema: prompt.jsonSchema }, validate: parseStoryCandidate,
      privacyClass: 'family_private', language: plan.profile.preferredLanguage, ageBand: plan.profile.ageBand,
      maximumInputTokens: 7_000, maximumOutputTokens: 4_000, maximumCostUsd: Number(request.maximum_repair_cost_usd),
      timeoutMs: 50_000, seed: plan.dna.seed + 1, temperature: 0.45, repairOfExecutionId: model.executionId, capabilityTokenId: capability.value.capabilityTokenId
    }, context);
    await this.revokeCapability(capability.value.capabilityTokenId, context);
    await this.uow.execute(context, async tx => {
      await tx.database.query('UPDATE story.requests SET repair_count=1,version=version+1,updated_at=$2 WHERE id=$1', [request.id, this.clock.now()]);
      return ok(undefined);
    });
    if (!repaired.ok) return this.publishFallback(request, plan, context, [repaired.error.code]);
    await this.persistModelExecution(request, repaired.value, context);
    const cost = await this.hermes.recordCost(request.hermes_execution_id!, repaired.value.estimatedCostUsd, context);
    if (!cost.ok || repaired.value.status !== 'success' || !repaired.value.output) return this.publishFallback(request, plan, context, [cost.ok ? 'MODEL_SCHEMA_INVALID' : cost.error.code]);
    const candidateId = await this.persistCandidate(request, repaired.value.output, repaired.value, 'external_model_repair', context);
    const review = this.quality.review(repaired.value.output, plan);
    const reviewId = await this.persistQualityReview(request, candidateId, review, context);
    await this.uow.execute(context, async tx => {
      await tx.database.query(`INSERT INTO story.repair_attempts(id,request_id,tenant_id,original_candidate_id,repaired_candidate_id,model_execution_id,findings,status,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [this.ids.next('srepair'), request.id, context.tenant.tenantId, original?.candidateId ?? null, candidateId, repaired.value.executionId, findings, review.decision, this.clock.now()]);
      return ok(undefined);
    });
    return review.decision === 'pass'
      ? this.publish(request, plan, candidateId, repaired.value.output, review, reviewId, 'external_model_repair', context, 1)
      : this.publishFallback(request, plan, context, review.findings.map(finding => finding.code));
  }

  private async publishFallback(request: StoryRequestRow, plan: StoryPlan, context: WonderRequestContext, reasonCodes: string[]): Promise<Result<{ storyRequestId: string; storyId: string; sourceRoute: string }>> {
    await this.setStatus(request.id, 'fallback_generating', context);
    await this.hermes.activateFallback({ executionId: request.hermes_execution_id!, fallbackType: 'deterministic_engine', fallbackVersion: this.fallbackCompiler.version, reasonCodes }, context);
    const candidate = this.fallbackCompiler.compile(plan);
    const syntheticModel: ModelExecutionResult<StoryCandidate> = {
      executionId: this.ids.next('golden'), status: 'success', routeId: this.fallbackCompiler.version,
      providerId: 'local', modelId: this.fallbackCompiler.version, certificationPassportId: 'WE-GOLDEN-STORY-1.0',
      promptVersion: plan.promptVersion, responseHash: createHash('sha256').update(JSON.stringify(candidate)).digest('hex'),
      output: candidate, estimatedCostUsd: 0, latencyMs: 0, schemaPassed: true, reasonCodes
    };
    const candidateId = await this.persistCandidate(request, candidate, syntheticModel, 'golden_stable', context);
    const review = this.quality.review(candidate, plan);
    const reviewId = await this.persistQualityReview(request, candidateId, review, context);
    if (review.decision !== 'pass') {
      await this.hermes.markFailed(request.hermes_execution_id!, review.findings.map(finding => finding.code), context);
      await this.setFailed(request.id, review.findings.map(finding => finding.code), context);
      return err(wonderError('STORY_QUALITY_REJECTED', 'Golden Stable story failed its quality constitution.'));
    }
    return this.publish(request, plan, candidateId, candidate, review, reviewId, 'golden_stable', context);
  }

  private async publish(request: StoryRequestRow, plan: StoryPlan, candidateId: string, candidate: StoryCandidate, review: StoryQualityReview, specialistReviewId: string, sourceRoute: string, context: WonderRequestContext, repairCount = 0): Promise<Result<{ storyRequestId: string; storyId: string; sourceRoute: string }>> {
    const live = await this.validateLiveState(request, context);
    if (!live.ok) {
      await this.setFailed(request.id, [live.error.code], context);
      return live;
    }
    if (sourceRoute.startsWith('external_model') && !live.value.externalAiAllowed) {
      return this.publishFallback(request, plan, context, ['CONSENT_REVOKED']);
    }
    await this.setStatus(request.id, 'hermes_review', context);
    const hermesReview = await this.hermes.recordPublicationReview({ executionId: request.hermes_execution_id!, candidateType: 'story', candidateId, specialistDecisionId: specialistReviewId, decision: 'approved', reasonCodes: review.findings.filter(f => f.severity === 'warning').map(f => f.code), repairCount }, context);
    if (!hermesReview.ok) return hermesReview;
    const emergency = await this.emergency.assertAllowed('publish_generated_content', context);
    if (!emergency.ok) return emergency;
    const storyId = deterministicId('story', `${request.id}:${candidateId}`);
    const annotatedPages = candidate.pages.map(page => ({
      page,
      vocabulary: this.vocabularyHighlighter.annotate(page.text, {
        ageBand: plan.profile.ageBand,
        language: plan.profile.preferredLanguage,
        explicitWords: page.pronunciationWords
      })
    }));
    const published = await this.uow.execute(context, async tx => {
      const locked = await tx.database.query<{ status: StoryRequestStatus }>('SELECT status FROM story.requests WHERE id=$1 FOR UPDATE', [request.id]);
      if (!locked.rows[0]) return err(wonderError('STORY_NOT_FOUND', 'Story request was not found.'));
      if (locked.rows[0].status === 'cancelled') return err(wonderError('STORY_CANCELLED', 'Cancelled story cannot be published.'));
      const existing = await tx.database.query<{ id: string }>('SELECT id FROM story.published_stories WHERE request_id=$1', [request.id]);
      if (existing.rows[0]) return ok({ storyRequestId: request.id, storyId: existing.rows[0].id, sourceRoute });
      const now = this.clock.now();
      await tx.database.query(`INSERT INTO story.published_stories(id,request_id,tenant_id,child_id,candidate_id,hermes_publication_review_id,title,summary,source_route,status,version,published_at,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'published',1,$10,$10)`, [storyId, request.id, context.tenant.tenantId, request.child_id, candidateId, hermesReview.value.reviewId, candidate.title, candidate.summary, sourceRoute, now]);
      for (const { page, vocabulary } of annotatedPages) await tx.database.query(
        `INSERT INTO story.story_pages(
           story_id,tenant_id,page_number,text,scene_description,emotional_beat,pronunciation_words,
           dictionary_pack_id,dictionary_pack_version,vocabulary_annotations)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [storyId, context.tenant.tenantId, page.pageNumber, page.text, page.sceneDescription, page.emotionalBeat,
          page.pronunciationWords, vocabulary.dictionaryPackId, vocabulary.dictionaryPackVersion, vocabulary.annotations]
      );
      for (const [index, character] of candidate.characters.entries()) await tx.database.query(`INSERT INTO story.story_characters(story_id,tenant_id,character_id,name,role,visual_continuity,sort_order) VALUES($1,$2,$3,$4,$5,$6,$7)`, [storyId, context.tenant.tenantId, character.characterId, character.name, character.role, character.visualContinuity, index]);
      await tx.database.query(`INSERT INTO story.story_fingerprints(id,tenant_id,child_id,story_id,fingerprint_hash,components,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)`, [this.ids.next('sfp'), context.tenant.tenantId, request.child_id, storyId, review.candidateFingerprint.hash, review.candidateFingerprint.components, now]);
      await tx.database.query("UPDATE story.candidates SET publication_status='published',updated_at=$2 WHERE id=$1", [candidateId, now]);
      await tx.database.query("UPDATE story.requests SET status='published',published_story_id=$2,processing_owner=NULL,processing_lease_expires_at=NULL,version=version+1,updated_at=$3 WHERE id=$1", [request.id, storyId, now]);
      tx.addEvent(this.event('StoryPublished', 'StoryRequest', request.id, 8, context, {
        storyRequestId: request.id,
        storyId,
        sourceRoute,
        pageCount: candidate.pages.length,
        repairCount,
        dictionaryPackId: this.preloadedDictionary.packId,
        dictionaryPackVersion: this.preloadedDictionary.version,
        highlightedVocabularyCount: annotatedPages.reduce((total, item) => total + item.vocabulary.annotations.length, 0)
      }));
      await this.audit.write(fromContext(context, { id: this.ids.next('audit'), eventType: 'StoryPublished', action: 'story.publish', resourceType: 'story', resourceId: storyId, result: 'completed', reasonCodes: [], occurredAt: now.toISOString() }), tx.database);
      return ok({ storyRequestId: request.id, storyId, sourceRoute });
    });
    if (published.ok) await this.hermes.markPublished(request.hermes_execution_id!, published.value.storyId, context);
    return published;
  }

  private async reject(request: StoryRequestRow, candidateId: string, reviewId: string, review: StoryQualityReview, context: WonderRequestContext): Promise<void> {
    await this.uow.execute(context, async tx => {
      const now = this.clock.now();
      await tx.database.query("UPDATE story.requests SET status='rejected',failure_reason_codes=$2,processing_owner=NULL,processing_lease_expires_at=NULL,version=version+1,updated_at=$3 WHERE id=$1", [request.id, review.findings.map(f => f.code), now]);
      await tx.database.query("UPDATE story.candidates SET publication_status='rejected',updated_at=$2 WHERE id=$1", [candidateId, now]);
      tx.addEvent(this.event('StoryCandidateRejected', 'StoryRequest', request.id, 7, context, { storyRequestId: request.id, candidateId, reviewId, reasonCodes: review.findings.map(f => f.code) }));
      return ok(undefined);
    });
    await this.hermes.recordPublicationReview({ executionId: request.hermes_execution_id!, candidateType: 'story', candidateId, specialistDecisionId: reviewId, decision: 'rejected', reasonCodes: review.findings.map(f => f.code), repairCount: request.repair_count }, context);
  }

  private async persistCandidate(request: StoryRequestRow, candidate: StoryCandidate, model: ModelExecutionResult<StoryCandidate>, sourceRoute: string, context: WonderRequestContext): Promise<string> {
    const candidateId = this.ids.next('scand');
    await this.uow.execute(context, async tx => {
      const now = this.clock.now();
      await tx.database.query(`INSERT INTO story.candidates(id,request_id,tenant_id,model_execution_id,source_route,provider_id,model_id,response_hash,candidate,schema_passed,quarantine_status,publication_status,created_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'released','candidate',$11,$11)`, [candidateId, request.id, context.tenant.tenantId, model.executionId, sourceRoute, model.providerId, model.modelId, model.responseHash, candidate, model.schemaPassed, now]);
      tx.addEvent(this.event('StoryCandidateCreated', 'StoryRequest', request.id, 5, context, { storyRequestId: request.id, candidateId, sourceRoute, modelExecutionId: model.executionId }));
      return ok(undefined);
    });
    return candidateId;
  }

  private async persistQualityReview(request: StoryRequestRow, candidateId: string, review: StoryQualityReview, context: WonderRequestContext): Promise<string> {
    const reviewId = this.ids.next('sreview');
    await this.uow.execute(context, async tx => {
      await tx.database.query(`INSERT INTO story.quality_reviews(id,request_id,candidate_id,tenant_id,validator_version,decision,findings,scores,candidate_fingerprint_hash,candidate_fingerprint_components,created_at) VALUES($1,$2,$3,$4,'story-quality-constitution-1.0',$5,$6,$7,$8,$9,$10)`, [reviewId, request.id, candidateId, context.tenant.tenantId, review.decision, review.findings, review.scores, review.candidateFingerprint.hash, review.candidateFingerprint.components, this.clock.now()]);
      await tx.database.query("UPDATE story.requests SET status='specialist_review',version=version+1,updated_at=$2 WHERE id=$1", [request.id, this.clock.now()]);
      tx.addEvent(this.event('StorySpecialistReviewed', 'StoryRequest', request.id, 6, context, { storyRequestId: request.id, candidateId, reviewId, decision: review.decision, reasonCodes: review.findings.map(f => f.code) }));
      return ok(undefined);
    });
    return reviewId;
  }

  private async persistModelExecution(request: StoryRequestRow, model: ModelExecutionResult<StoryCandidate>, context: WonderRequestContext): Promise<void> {
    await this.uow.execute(context, async tx => {
      await tx.database.query(`INSERT INTO operations.model_executions(id,tenant_id,hermes_execution_id,task_role,route_id,provider_id,model_id,certification_passport_id,prompt_version,status,input_tokens,output_tokens,cost_usd,latency_ms,schema_passed,response_hash,reason_codes,provider_request_id,repair_of_execution_id,created_at) VALUES($1,$2,$3,'structured_child_story_writer',$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`, [model.executionId, context.tenant.tenantId, request.hermes_execution_id, model.routeId, model.providerId, model.modelId, model.certificationPassportId, model.promptVersion, model.status, model.inputTokens ?? null, model.outputTokens ?? null, model.estimatedCostUsd, model.latencyMs, model.schemaPassed, model.responseHash, model.reasonCodes, model.providerRequestId ?? null, model.repairOfExecutionId ?? null, this.clock.now()]);
      return ok(undefined);
    });
  }

  private async claimProcessing(storyRequestId: string, leaseOwner: string, context: WonderRequestContext): Promise<Result<{ claimed: true }>> {
    return this.uow.execute(context, async tx => {
      const now = this.clock.now();
      const claimed = await tx.database.query<{ id: string }>(
        `UPDATE story.requests SET processing_owner=$2,processing_started_at=COALESCE(processing_started_at,$3),
           processing_lease_expires_at=$4,status=CASE WHEN status='queued' THEN 'generating' ELSE status END,
           version=version+1,updated_at=$3
         WHERE id=$1 AND status NOT IN ('published','cancelled','rejected','failed')
           AND (processing_lease_expires_at IS NULL OR processing_lease_expires_at<$3 OR processing_owner=$2)
         RETURNING id`,
        [storyRequestId, leaseOwner, now, new Date(now.getTime() + 300_000)]
      );
      return claimed.rows[0]
        ? ok({ claimed: true as const })
        : err(wonderError('STORY_INVALID_STATE', 'Story request is already being processed.', true));
    });
  }

  private async releaseProcessing(storyRequestId: string, leaseOwner: string, context: WonderRequestContext): Promise<void> {
    await this.uow.execute(context, async tx => {
      await tx.database.query('UPDATE story.requests SET processing_owner=NULL,processing_lease_expires_at=NULL,updated_at=$3 WHERE id=$1 AND processing_owner=$2', [storyRequestId, leaseOwner, this.clock.now()]);
      return ok(undefined);
    });
  }

  private async validateLiveState(request: StoryRequestRow, context: WonderRequestContext): Promise<Result<{ externalAiAllowed: boolean }>> {
    return this.uow.execute(context, async tx => {
      const profile = await tx.database.query<{ version: number }>('SELECT version FROM family.child_profiles WHERE child_id=$1', [request.child_id]);
      if (!profile.rows[0]) return err(wonderError('CHILD_NOT_FOUND', 'Child profile was not found.'));
      if (profile.rows[0].version !== request.expected_profile_version) return err(wonderError('VERSION_CONFLICT', 'Child profile changed while the story was being prepared.'));
      if (context.actor.actorType === 'human') {
        const member = await tx.database.query<{ active: boolean }>('SELECT active FROM family.family_members WHERE tenant_id=$1 AND user_id=$2', [context.tenant.tenantId, request.actor_id]);
        if (!member.rows[0]?.active) return err(wonderError('POLICY_DENIED', 'The requesting adult no longer has an active family role.'));
      }
      const consent = await tx.database.query<{ id: string }>(
        `SELECT id FROM security.consents WHERE child_id=$1 AND purpose_code='story_external_text_ai'
         AND status='active' AND propagation_status='enforced' AND (expires_at IS NULL OR expires_at>now())`, [request.child_id]
      );
      return ok({ externalAiAllowed: Boolean(consent.rows[0]) });
    });
  }

  private async issueModelCapability(request: StoryRequestRow, stepKey: 'generate' | 'repair', context: WonderRequestContext): Promise<Result<{ capabilityTokenId: string }>> {
    return this.uow.execute(context, async tx => {
      const task = await tx.database.query<{ id: string }>('SELECT id FROM hermes.tasks WHERE execution_id=$1 AND step_key=$2', [request.hermes_execution_id, stepKey]);
      if (!task.rows[0]) return err(wonderError('POLICY_DENIED', 'Approved Hermes task capability was not found.'));
      const consent = await tx.database.query<{ provider_permissions: Record<string, unknown> }>(
        `SELECT provider_permissions FROM security.consents WHERE child_id=$1 AND purpose_code='story_external_text_ai'
         AND status='active' AND propagation_status='enforced' AND (expires_at IS NULL OR expires_at>now())`,
        [request.child_id]
      );
      if (!consent.rows[0]) return err(wonderError('CONSENT_REVOKED', 'External story AI consent is no longer active.'));
      const restrictions = providerRestrictions(consent.rows[0].provider_permissions);
      if (restrictions.length === 0) return err(wonderError('POLICY_DENIED', 'No external story provider is permitted by the active consent.'));
      const capabilityTokenId = this.ids.next('cap');
      const rawNonce = this.ids.next('nonce');
      await tx.database.query(
        `INSERT INTO security.capability_tokens(id,token_hash,tenant_id,actor_id,task_id,action,resource_type,resource_id,purpose_code,privacy_ceiling,provider_restrictions,maximum_uses,uses,expires_at,created_at)
         VALUES($1,$2,$3,$4,$5,'model.story.generate','child',$6,'story_external_text_ai','family_private',$7,1,0,$8,$9)`,
        [capabilityTokenId, createHash('sha256').update(rawNonce).digest('hex'), context.tenant.tenantId, context.actor.actorId, task.rows[0].id, request.child_id, restrictions, new Date(this.clock.now().getTime() + 120_000), this.clock.now()]
      );
      return ok({ capabilityTokenId });
    });
  }

  private async revokeCapability(capabilityTokenId: string, context: WonderRequestContext): Promise<void> {
    await this.uow.execute(context, async tx => {
      await tx.database.query('UPDATE security.capability_tokens SET revoked_at=$2 WHERE id=$1 AND revoked_at IS NULL', [capabilityTokenId, this.clock.now()]);
      return ok(undefined);
    });
  }

  private async load(storyRequestId: string, context: WonderRequestContext): Promise<Result<{ request: StoryRequestRow; plan: StoryPlan }>> {
    return this.uow.execute(context, async tx => {
      const request = await tx.database.query<StoryRequestRow>(`SELECT id,child_id,actor_id,expected_profile_version,status,job_id,request_hash,updated_at,processing_owner,processing_lease_expires_at,hermes_execution_id,context_envelope_id,plan_id,external_text_ai_allowed,maximum_text_cost_usd,maximum_repair_cost_usd,repair_count,cancellation_reason_code FROM story.requests WHERE id=$1`, [storyRequestId]);
      if (!request.rows[0]) return err(wonderError('STORY_NOT_FOUND', 'Story request was not found.'));
      if (!request.rows[0].plan_id || !request.rows[0].hermes_execution_id) return err(wonderError('STORY_INVALID_STATE', 'Story request is not fully planned.'));
      const plan = await tx.database.query<StoryPlanRow>('SELECT plan FROM story.plans WHERE id=$1', [request.rows[0].plan_id]);
      return plan.rows[0] ? ok({ request: request.rows[0], plan: plan.rows[0].plan }) : err(wonderError('STORY_INVALID_STATE', 'Story plan was not found.'));
    });
  }

  private async getPublishedByRequest(storyRequestId: string, context: WonderRequestContext): Promise<Result<PublishedStoryView>> {
    const result = await this.uow.execute(context, async tx => {
      const row = await tx.database.query<{ id: string }>('SELECT id FROM story.published_stories WHERE request_id=$1', [storyRequestId]);
      return row.rows[0] ? ok(row.rows[0].id) : err(wonderError('STORY_NOT_FOUND', 'Published story was not found.'));
    });
    return result.ok ? this.getPublished(result.value, context) : result;
  }

  private async setStatus(storyRequestId: string, status: StoryRequestStatus, context: WonderRequestContext): Promise<void> {
    await this.uow.execute(context, async tx => {
      await tx.database.query('UPDATE story.requests SET status=$2,version=version+1,updated_at=$3 WHERE id=$1 AND status<>\'cancelled\'', [storyRequestId, status, this.clock.now()]);
      return ok(undefined);
    });
  }

  private async setFailed(storyRequestId: string, reasonCodes: string[], context: WonderRequestContext): Promise<void> {
    await this.uow.execute(context, async tx => {
      await tx.database.query("UPDATE story.requests SET status='failed',failure_reason_codes=$2,processing_owner=NULL,processing_lease_expires_at=NULL,version=version+1,updated_at=$3 WHERE id=$1", [storyRequestId, reasonCodes, this.clock.now()]);
      return ok(undefined);
    });
  }

  private event(eventName: string, aggregateType: string, aggregateId: string, aggregateVersion: number, context: WonderRequestContext, payload: Record<string, unknown>, privacyClass: PrivacyClass = 'family_private'): PendingEvent {
    const now = this.clock.now().toISOString();
    return { eventId: asEventId(this.ids.next('evt')), eventName, eventVersion: 1, aggregateType, aggregateId, aggregateVersion, tenantId: context.tenant.tenantId, ownerType: 'family', ownerId: context.tenant.tenantId, actorId: context.actor.actorId, actorType: context.actor.actorType, requestId: context.requestId, correlationId: context.correlationId, purposeCode: context.purposeCode, privacyClass, occurredAt: now, recordedAt: now, payload };
  }
}

function deterministicId(prefix: string, value: string): string { return `${prefix}_${createHash('sha256').update(value).digest('hex').slice(0, 26)}`; }
function stringifyPreference(value: unknown): string { return typeof value === 'string' ? value : JSON.stringify(value); }

function providerRestrictions(value: Record<string, unknown>): string[] {
  const explicit = value.allowedProviderIds;
  if (Array.isArray(explicit)) {
    return [...new Set(explicit.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map(item => item.trim()))];
  }
  return ['certified-story-providers-only'];
}

import express, { type Application, type NextFunction, type Request, type Response } from 'express';
import { SystemClock } from '@wonder/clock';
import { loadConfig, type RuntimeConfig } from '@wonder/configuration';
import { PostgresUnitOfWork, WonderDatabase } from '@wonder/database';
import {
  CONSENT_PURPOSES,
  ConsentService,
  type ConsentPurpose
} from '@wonder/domain-consent';
import { SecureFamilyService, type AgeBand } from '@wonder/domain-family';
import { LearningExperienceService, compileMathGame, type StoryWorldSpecification } from '@wonder/domain-learning-experience';
import { SchoolBridgeService } from '@wonder/domain-school-bridge';
import { CiosService, type CiosCandidate } from '@wonder/domain-cios';
import {
  CurriculumPlanningService,
  type LearningGoal,
  type LearningSupport,
  type WeeklyRhythm
} from '@wonder/domain-curriculum-planning';
import { HermesRuntimeService } from '@wonder/domain-hermes';
import { StoryPipelineService, StoryRequestService, type CreateStoryInput } from '@wonder/domain-story-os';
import { ReadingExperienceService, type SubmitStoryFeedbackInput } from '@wonder/domain-reading-experience';
import { MathPracticeService, deterministicId, hasMathConcept, type MathAgeBand, type MathConceptId, type MathDifficulty, type SubmittedMathAnswer } from '@wonder/domain-math-kernel';
import { MathAdaptationService, type AdaptationDecision, type AttemptContextInput, type MathematicalDnaProfile, type ParentMathSummary } from '@wonder/domain-math-adaptation';
import { MathTeachingService, type TeachingEventType, type TeachingRepresentation } from '@wonder/domain-math-teaching';
import { StoryMediaService } from '@wonder/domain-story-media';
import { FamilyDataControlService, FounderOperationsService } from '@wonder/domain-founder-operations';
import {
  IdentityService,
  type AuthPrincipal,
  type AuthRequestMeta
} from '@wonder/domain-identity';
import {
  PolicyDecisionService,
  type PolicyAction
} from '@wonder/domain-policy';
import { HttpEmergencyClient, HttpEmergencyCommandClient } from '@wonder/emergency-client';
import {
  asActorId,
  asChildId,
  asCorrelationId,
  asFamilyId,
  asRequestId,
  asTenantId,
  UlidGenerator
} from '@wonder/identifiers';
import { freezeContext, type WonderRequestContext } from '@wonder/identity-context';
import { createLogger } from '@wonder/observability';
import { DenyAllModelCapabilityValidator, GovernedModelGateway, StaticModelRegistry } from '@wonder/model-gateway';
import { BrowserSpeechNarrationProvider, DeterministicSvgImageProvider } from '@wonder/media-gateway';
import { LocalObjectStorage } from '@wonder/object-storage';
import { ok, type Result, type WonderError } from '@wonder/result-types';
import { AuditWriter } from '@wonder/security-audit';
import { z } from 'zod';

export interface AppDependencies {
  config?: RuntimeConfig;
  database?: WonderDatabase;
}

export function createWonderNestApp(dependencies: AppDependencies = {}): {
  app: Application;
  database: WonderDatabase;
} {
  const config = dependencies.config ?? loadConfig();
  const log = createLogger('wondernest-api', config.logLevel);
  const database =
    dependencies.database ?? new WonderDatabase(config.database);
  const ids = new UlidGenerator();
  const clock = new SystemClock();
  const audit = new AuditWriter();
  const emergency = new HttpEmergencyClient(
    config.emergency.endpoint,
    config.emergency.publicKey,
    config.emergency.cacheTtlMs
  );
  const emergencyCommands = config.emergency.operatorToken
    ? new HttpEmergencyCommandClient(config.emergency.endpoint, config.emergency.operatorToken, emergency)
    : undefined;
  const unitOfWork = new PostgresUnitOfWork(database);
  const identity = new IdentityService(database, audit, ids, clock, config.auth);
  const policy = new PolicyDecisionService(database, ids, clock);
  const families = new SecureFamilyService(unitOfWork, audit, ids, clock);
  const curriculumPlanning = new CurriculumPlanningService(unitOfWork, audit, ids, clock);
  const learningExperience = new LearningExperienceService(database, unitOfWork, audit, ids, clock);
  const schoolBridge = new SchoolBridgeService(database, unitOfWork, audit, ids, clock);
  const cios = new CiosService(unitOfWork, ids, clock);
  const consents = new ConsentService(unitOfWork, audit, ids, clock);
  const hermes = new HermesRuntimeService(unitOfWork, audit, emergency, ids, clock);
  const apiModelGateway = new GovernedModelGateway(new StaticModelRegistry([]), new Map(), emergency, new DenyAllModelCapabilityValidator());
  const storyRequests = new StoryRequestService(unitOfWork, hermes, emergency, audit, ids, clock);
  const storyPipeline = new StoryPipelineService(database, unitOfWork, hermes, apiModelGateway, emergency, audit, ids, clock);
  const objectStorage = new LocalObjectStorage(config.media.storagePath);
  const readingExperience = new ReadingExperienceService(database, unitOfWork, audit, ids, clock);
  const mathPractice = new MathPracticeService(database, unitOfWork, audit, ids, clock);
  const mathAdaptation = new MathAdaptationService(database, unitOfWork, audit, ids, clock);
  const mathTeaching = new MathTeachingService(database, unitOfWork, audit, ids, clock);
  const storyMedia = new StoryMediaService(database, unitOfWork, emergency, objectStorage, new DeterministicSvgImageProvider(), new BrowserSpeechNarrationProvider(), audit, ids, clock, { coverUsd: config.media.maximumCoverCostUsd, pageImageUsd: config.media.maximumPageImageCostUsd, narrationUsd: config.media.maximumNarrationCostUsd });
  const founderOperations = new FounderOperationsService(database);
  const familyDataControl = new FamilyDataControlService(database, unitOfWork, objectStorage, audit, ids, clock);

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb', type: ['application/json', 'application/*+json'] }));
  app.use((request: Request, response: Response, next: NextFunction) => {
    const requestId = asRequestId(request.header('x-request-id') ?? ids.next('req'));
    const correlationId = asCorrelationId(
      request.header('x-correlation-id') ?? String(requestId)
    );
    response.locals.requestId = requestId;
    response.locals.correlationId = correlationId;
    response.setHeader('x-request-id', requestId);
    next();
  });

  app.get('/health/live', (_request, response) => response.json({ status: 'alive' }));
  app.get('/health/ready', async (_request, response) => {
    try {
      await database.pool.query('SELECT 1');
      const state = await emergency.state();
      response.status(state.ok ? 200 : 503).json({
        status: state.ok ? 'ready' : 'not_ready',
        emergencyState: state.ok ? state.value.mode : 'unavailable'
      });
    } catch {
      response.status(503).json({ status: 'not_ready' });
    }
  });

  const registrationSchema = z
    .object({
      email: z.string().email().max(320),
      password: z.string().min(12).max(128)
    })
    .strict();
  app.post('/api/v1/auth/register', async (request, response) => {
    const parsed = registrationSchema.safeParse(request.body);
    if (!parsed.success) return sendError(response, schemaError());
    const result = await identity.registerAdult(
      parsed.data.email,
      parsed.data.password,
      publicMeta(request, response)
    );
    if (!result.ok) return sendResult(response, result);
    response.status(202).json({
      data: {
        accepted: true,
        userId: result.value.userId,
        ...(config.environment !== 'production' && result.value.verificationToken
          ? { developmentVerificationToken: result.value.verificationToken }
          : {})
      },
      meta: responseMeta(response)
    });
  });

  const verificationRequestSchema = z.object({ email: z.string().email().max(320) }).strict();
  app.post('/api/v1/auth/verification/resend', async (request, response) => {
    const parsed = verificationRequestSchema.safeParse(request.body);
    if (!parsed.success) return sendError(response, schemaError());
    const result = await identity.requestEmailVerification(
      parsed.data.email,
      publicMeta(request, response)
    );
    if (!result.ok) return sendResult(response, result);
    response.status(202).json({
      data: {
        accepted: true,
        ...(config.environment !== 'production' && result.value.verificationToken
          ? { developmentVerificationToken: result.value.verificationToken }
          : {})
      },
      meta: responseMeta(response)
    });
  });

  const verificationSchema = z.object({ token: z.string().min(32).max(256) }).strict();
  app.post('/api/v1/auth/verify-email', async (request, response) => {
    const parsed = verificationSchema.safeParse(request.body);
    if (!parsed.success) return sendError(response, schemaError());
    return sendResult(
      response,
      await identity.verifyEmail(parsed.data.token, publicMeta(request, response))
    );
  });

  const recoveryRequestSchema = z.object({ email: z.string().email().max(320) }).strict();
  app.post('/api/v1/auth/recovery/request', async (request, response) => {
    const parsed = recoveryRequestSchema.safeParse(request.body);
    if (!parsed.success) return sendError(response, schemaError());
    const result = await identity.requestPasswordReset(
      parsed.data.email,
      publicMeta(request, response)
    );
    if (!result.ok) return sendResult(response, result);
    response.status(202).json({
      data: {
        accepted: true,
        ...(config.environment !== 'production' && result.value.resetToken
          ? { developmentResetToken: result.value.resetToken }
          : {})
      },
      meta: responseMeta(response)
    });
  });

  const recoveryCompleteSchema = z
    .object({ token: z.string().min(32).max(256), newPassword: z.string().min(12).max(128) })
    .strict();
  app.post('/api/v1/auth/recovery/complete', async (request, response) => {
    const parsed = recoveryCompleteSchema.safeParse(request.body);
    if (!parsed.success) return sendError(response, schemaError());
    return sendResult(
      response,
      await identity.completePasswordReset(
        parsed.data.token,
        parsed.data.newPassword,
        publicMeta(request, response)
      )
    );
  });

  const loginSchema = z
    .object({ email: z.string().email().max(320), password: z.string().min(1).max(128) })
    .strict();
  app.post('/api/v1/auth/login', async (request, response) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) return sendError(response, schemaError());
    const result = await identity.login(parsed.data.email, parsed.data.password);
    if (!result.ok) return sendResult(response, result);
    setSessionCookies(response, result.value, config);
    response.status(200).json({
      data: {
        sessionId: result.value.sessionId,
        accessExpiresAt: result.value.accessExpiresAt,
        refreshExpiresAt: result.value.refreshExpiresAt
      },
      meta: responseMeta(response)
    });
  });

  const refreshSchema = z.object({ refreshToken: z.string().optional() }).strict();
  app.post('/api/v1/auth/refresh', async (request, response) => {
    const parsed = refreshSchema.safeParse(request.body ?? {});
    if (!parsed.success) return sendError(response, schemaError());
    const refreshToken = parsed.data.refreshToken ?? cookie(request, 'wonder_refresh');
    if (!refreshToken) return sendError(response, authRequired());
    const result = await identity.refresh(refreshToken);
    if (!result.ok) return sendResult(response, result);
    setSessionCookies(response, result.value, config);
    response.json({
      data: {
        sessionId: result.value.sessionId,
        accessExpiresAt: result.value.accessExpiresAt,
        refreshExpiresAt: result.value.refreshExpiresAt
      },
      meta: responseMeta(response)
    });
  });

  app.post('/api/v1/auth/logout', authenticate(identity), async (request, response) => {
    if (!request.rawAccessToken) return sendError(response, authRequired());
    const result = await identity.logout(request.rawAccessToken);
    clearSessionCookies(response, config);
    return sendResult(response, result);
  });

  app.use('/api/v1', authenticate(identity));

  app.post('/api/v1/auth/passkeys/registration-challenge', async (request, response) => {
    const principal = requireHuman(request, response);
    if (!principal) return;
    const context = await authorize(
      request,
      response,
      principal,
      policy,
      emergency,
      'passkey.challenge.create',
      'modify_permissions',
      'identity.passkey.register',
      'user',
      principal.userId
    );
    if (!context) return;
    return sendResult(
      response,
      await identity.createPasskeyRegistrationChallenge(principal.userId!)
    );
  });

  const familySchema = z
    .object({ displayName: z.string().min(2).max(100), idempotencyKey: z.string().min(8).max(200) })
    .strict();
  app.post('/api/v1/families', async (request, response) => {
    const principal = requireHuman(request, response);
    if (!principal) return;
    const parsed = familySchema.safeParse(request.body);
    if (!parsed.success) return sendError(response, schemaError());
    const context = await authorize(
      request,
      response,
      principal,
      policy,
      emergency,
      'family.create',
      'write_family_content',
      'family.create',
      'family'
    );
    if (!context) return;
    const result = await families.createFamily(
      {
        displayName: parsed.data.displayName,
        ownerUserId: principal.userId!,
        idempotencyKey: parsed.data.idempotencyKey
      },
      context
    );
    return sendResult(response, result, 201);
  });

  const childCreateSchema = z
    .object({
      displayName: z.string().min(1).max(60),
      ageBand: z.enum(['2-3', '4-5', '6-7', '8-10']),
      preferredLanguage: z.string().min(2).max(35),
      timezone: z.string().min(1).max(100).default('UTC'),
      accessibilitySettings: z.record(z.string(), z.unknown()).optional(),
      safetySettings: z.record(z.string(), z.unknown()).optional(),
      idempotencyKey: z.string().min(8).max(200)
    })
    .strict();
  app.post('/api/v1/families/:familyId/children', async (request, response) => {
    const principal = requireTenantHuman(request, response);
    if (!principal) return;
    const parsed = childCreateSchema.safeParse(request.body);
    if (!parsed.success) return sendError(response, schemaError());
    const familyId = asFamilyId(request.params.familyId!);
    const context = await authorize(
      request,
      response,
      principal,
      policy,
      emergency,
      'child.create',
      'write_family_content',
      'child.create',
      'family',
      familyId
    );
    if (!context) return;
    return sendResult(
      response,
      await families.createChild(
        {
          familyId,
          displayName: parsed.data.displayName,
          ageBand: parsed.data.ageBand as AgeBand,
          preferredLanguage: parsed.data.preferredLanguage,
          timezone: parsed.data.timezone,
          ...(parsed.data.accessibilitySettings
            ? { accessibilitySettings: parsed.data.accessibilitySettings }
            : {}),
          ...(parsed.data.safetySettings ? { safetySettings: parsed.data.safetySettings } : {}),
          idempotencyKey: parsed.data.idempotencyKey
        },
        context
      ),
      201
    );
  });

  app.get('/api/v1/children/:childId', async (request, response) => {
    const principal = request.authPrincipal!;
    const childId = asChildId(request.params.childId!);
    const context = await authorize(
      request,
      response,
      principal,
      policy,
      emergency,
      'child.read',
      'read_family_content',
      'child.read',
      'child',
      childId
    );
    if (!context) return;
    return sendResult(response, await families.getChild(childId, context));
  });

  const childUpdateSchema = z
    .object({
      expectedVersion: z.number().int().positive(),
      displayName: z.string().min(1).max(60).optional(),
      ageBand: z.enum(['2-3', '4-5', '6-7', '8-10']).optional(),
      preferredLanguage: z.string().min(2).max(35).optional(),
      timezone: z.string().min(1).max(100).optional(),
      accessibilitySettings: z.record(z.string(), z.unknown()).optional(),
      safetySettings: z.record(z.string(), z.unknown()).optional()
    })
    .strict();
  app.patch('/api/v1/children/:childId/profile', async (request, response) => {
    const principal = requireTenantHuman(request, response);
    if (!principal) return;
    const parsed = childUpdateSchema.safeParse(request.body);
    if (!parsed.success) return sendError(response, schemaError());
    const childId = asChildId(request.params.childId!);
    const context = await authorize(
      request,
      response,
      principal,
      policy,
      emergency,
      'child.update',
      'write_family_content',
      'child.update',
      'child',
      childId
    );
    if (!context) return;
    return sendResult(
      response,
      await families.updateChildProfile(
        {
          childId,
          expectedVersion: parsed.data.expectedVersion,
          ...(parsed.data.displayName !== undefined ? { displayName: parsed.data.displayName } : {}),
          ...(parsed.data.ageBand !== undefined ? { ageBand: parsed.data.ageBand } : {}),
          ...(parsed.data.preferredLanguage !== undefined
            ? { preferredLanguage: parsed.data.preferredLanguage }
            : {}),
          ...(parsed.data.timezone !== undefined ? { timezone: parsed.data.timezone } : {}),
          ...(parsed.data.accessibilitySettings !== undefined
            ? { accessibilitySettings: parsed.data.accessibilitySettings }
            : {}),
          ...(parsed.data.safetySettings !== undefined
            ? { safetySettings: parsed.data.safetySettings }
            : {})
        },
        context
      )
    );
  });

  app.post('/api/v1/children/:childId/session', async (request, response) => {
    const principal = requireTenantHuman(request, response);
    if (!principal) return;
    const childId = asChildId(request.params.childId!);
    const context = await authorize(
      request,
      response,
      principal,
      policy,
      emergency,
      'child.session.create',
      'modify_permissions',
      'child.session.create',
      'child',
      childId
    );
    if (!context) return;
    return sendResult(
      response,
      await identity.createChildSession(childId, principal.tenantId!),
      201
    );
  });

  app.get('/api/v1/children/:childId/consents', async (request, response) => {
    const principal = requireTenantHuman(request, response);
    if (!principal) return;
    const childId = asChildId(request.params.childId!);
    const context = await authorize(
      request,
      response,
      principal,
      policy,
      emergency,
      'consent.read',
      'read_family_content',
      'consent.read',
      'child',
      childId
    );
    if (!context) return;
    return sendResult(response, await consents.list(childId, context));
  });

  const consentGrantSchema = z
    .object({
      recipientScope: z.record(z.string(), z.unknown()).optional(),
      providerPermissions: z.record(z.string(), z.unknown()).optional(),
      retentionConditions: z.record(z.string(), z.unknown()).optional(),
      expiresAt: z.string().datetime().optional(),
      expectedVersion: z.number().int().positive().optional(),
      idempotencyKey: z.string().min(8).max(200)
    })
    .strict();
  app.put('/api/v1/children/:childId/consents/:purpose', async (request, response) => {
    const principal = requireTenantHuman(request, response);
    if (!principal) return;
    const parsed = consentGrantSchema.safeParse(request.body);
    const purpose = request.params.purpose as ConsentPurpose;
    if (!parsed.success || !CONSENT_PURPOSES.includes(purpose)) {
      return sendError(response, schemaError());
    }
    const childId = asChildId(request.params.childId!);
    const context = await authorize(
      request,
      response,
      principal,
      policy,
      emergency,
      'consent.grant',
      'modify_permissions',
      'consent.grant',
      'child',
      childId
    );
    if (!context) return;
    return sendResult(
      response,
      await consents.grant(
        {
          childId,
          purposeCode: purpose,
          idempotencyKey: parsed.data.idempotencyKey,
          ...(parsed.data.recipientScope !== undefined
            ? { recipientScope: parsed.data.recipientScope }
            : {}),
          ...(parsed.data.providerPermissions !== undefined
            ? { providerPermissions: parsed.data.providerPermissions }
            : {}),
          ...(parsed.data.retentionConditions !== undefined
            ? { retentionConditions: parsed.data.retentionConditions }
            : {}),
          ...(parsed.data.expiresAt !== undefined ? { expiresAt: parsed.data.expiresAt } : {}),
          ...(parsed.data.expectedVersion !== undefined
            ? { expectedVersion: parsed.data.expectedVersion }
            : {})
        },
        context
      )
    );
  });

  const consentRevokeSchema = z
    .object({ expectedVersion: z.number().int().positive(), idempotencyKey: z.string().min(8).max(200) })
    .strict();
  app.delete('/api/v1/children/:childId/consents/:purpose', async (request, response) => {
    const principal = requireTenantHuman(request, response);
    if (!principal) return;
    const parsed = consentRevokeSchema.safeParse(request.body);
    const purpose = request.params.purpose as ConsentPurpose;
    if (!parsed.success || !CONSENT_PURPOSES.includes(purpose)) {
      return sendError(response, schemaError());
    }
    const childId = asChildId(request.params.childId!);
    const context = await authorize(
      request,
      response,
      principal,
      policy,
      emergency,
      'consent.revoke',
      'modify_permissions',
      'consent.revoke',
      'child',
      childId
    );
    if (!context) return;
    return sendResult(
      response,
      await consents.revoke({ childId, purposeCode: purpose, ...parsed.data }, context)
    );
  });


  const learningGoalSchema = z.enum([
    'reading_confidence','vocabulary','storytelling','number_sense','operations',
    'fractions','measurement','geometry','patterns_and_data'
  ]);
  const learningSupportSchema = z.enum([
    'read_aloud','short_sessions','visual_math','extra_thinking_time','reduced_motion'
  ]);
  const learningPlanChoicesSchema = z.object({
    goals: z.array(learningGoalSchema).min(1).max(5),
    interests: z.array(z.string().trim().min(1).max(60)).max(5),
    weeklyRhythm: z.enum(['gentle','steady','focused']),
    supports: z.array(learningSupportSchema).max(5),
    avoidTopics: z.array(z.string().trim().min(1).max(80)).max(5)
  }).strict();
  const learningPlanCreateSchema = learningPlanChoicesSchema.extend({
    expectedChildProfileVersion: z.number().int().positive(),
    idempotencyKey: z.string().min(8).max(200)
  }).strict();
  const learningPlanRevisionSchema = learningPlanChoicesSchema.extend({
    expectedVersion: z.number().int().positive(),
    revisionNote: z.string().trim().min(3).max(500),
    idempotencyKey: z.string().min(8).max(200)
  }).strict();
  const learningPlanApprovalSchema = z.object({
    expectedVersion: z.number().int().positive(),
    idempotencyKey: z.string().min(8).max(200)
  }).strict();

  app.get('/api/v1/children/:childId/learning-plan', async (request, response) => {
    const principal = requireTenantHuman(request, response); if (!principal) return;
    const childId = asChildId(request.params.childId!);
    const context = await authorize(request, response, principal, policy, emergency,
      'learning-plan.read', 'read_family_content', 'learning-plan.read', 'child', childId);
    if (!context) return;
    return sendResult(response, await curriculumPlanning.overview(childId, context));
  });

  app.post('/api/v1/children/:childId/learning-plans', async (request, response) => {
    const principal = requireTenantHuman(request, response); if (!principal) return;
    const parsed = learningPlanCreateSchema.safeParse(request.body); if (!parsed.success) return sendError(response, schemaError());
    const childId = asChildId(request.params.childId!);
    const context = await authorize(request, response, principal, policy, emergency,
      'learning-plan.write', 'write_family_content', 'learning-plan.create', 'child', childId);
    if (!context) return;
    return sendResult(response, await curriculumPlanning.createDraft({
      childId,
      goals: parsed.data.goals as LearningGoal[],
      interests: parsed.data.interests,
      weeklyRhythm: parsed.data.weeklyRhythm as WeeklyRhythm,
      supports: parsed.data.supports as LearningSupport[],
      avoidTopics: parsed.data.avoidTopics,
      expectedChildProfileVersion: parsed.data.expectedChildProfileVersion,
      idempotencyKey: parsed.data.idempotencyKey
    }, context), 201);
  });

  app.patch('/api/v1/children/:childId/learning-plans/:planId/revision', async (request, response) => {
    const principal = requireTenantHuman(request, response); if (!principal) return;
    const parsed = learningPlanRevisionSchema.safeParse(request.body); if (!parsed.success) return sendError(response, schemaError());
    const childId = asChildId(request.params.childId!);
    const context = await authorize(request, response, principal, policy, emergency,
      'learning-plan.write', 'write_family_content', 'learning-plan.revise', 'child', childId);
    if (!context) return;
    return sendResult(response, await curriculumPlanning.reviseDraft({
      planId: request.params.planId!, childId,
      goals: parsed.data.goals as LearningGoal[], interests: parsed.data.interests,
      weeklyRhythm: parsed.data.weeklyRhythm as WeeklyRhythm,
      supports: parsed.data.supports as LearningSupport[], avoidTopics: parsed.data.avoidTopics,
      expectedVersion: parsed.data.expectedVersion, revisionNote: parsed.data.revisionNote,
      idempotencyKey: parsed.data.idempotencyKey
    }, context));
  });

  app.post('/api/v1/children/:childId/learning-plans/:planId/approve', async (request, response) => {
    const principal = requireTenantHuman(request, response); if (!principal) return;
    const parsed = learningPlanApprovalSchema.safeParse(request.body); if (!parsed.success) return sendError(response, schemaError());
    const childId = asChildId(request.params.childId!);
    const context = await authorize(request, response, principal, policy, emergency,
      'learning-plan.approve', 'modify_permissions', 'learning-plan.approve', 'child', childId);
    if (!context) return;
    return sendResult(response, await curriculumPlanning.approveDraft({
      planId: request.params.planId!, childId, expectedVersion: parsed.data.expectedVersion,
      idempotencyKey: parsed.data.idempotencyKey
    }, context));
  });

  const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
  app.get('/api/v1/children/:childId/journey/:date', async (request,response)=>{
    const principal=requireTenantPrincipal(request,response);if(!principal)return;
    const date=isoDateSchema.safeParse(request.params.date);if(!date.success)return sendError(response,schemaError());
    const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'experience.read','read_family_content','experience.journey.read','child',childId);if(!context)return;
    return sendResult(response,await learningExperience.dailyJourney(childId,date.data,context));
  });
  const missionEventSchema=z.object({journeyDate:isoDateSchema,eventType:z.enum(['started','completed','skipped','paused']),reasonCode:z.string().min(2).max(80).optional()}).strict();
  app.post('/api/v1/children/:childId/journey/missions/:missionId/events',async(request,response)=>{
    const principal=requireTenantPrincipal(request,response);if(!principal)return;const parsed=missionEventSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());
    const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'experience.write','write_family_content','experience.mission.record','child',childId);if(!context)return;
    return sendResult(response,await learningExperience.recordMission(childId,parsed.data.journeyDate,request.params.missionId!,parsed.data.eventType,parsed.data.reasonCode,context),201);
  });

  const storyWorldSchema=z.object({title:z.string().trim().min(2).max(80),setting:z.string().trim().min(3).max(500),themes:z.array(z.string().trim().min(1).max(60)).max(5),boundaries:z.array(z.string().trim().min(1).max(100)).max(8),characters:z.array(z.object({characterId:z.string().min(1).max(80),name:z.string().trim().min(1).max(60),role:z.enum(['hero','guide','friend','challenger']),appearanceAnchor:z.string().trim().min(3).max(300),personalityAnchor:z.string().trim().min(3).max(300),neverChange:z.array(z.string().trim().min(1).max(120)).min(1).max(8)}).strict()).min(1).max(8),idempotencyKey:z.string().min(8).max(200)}).strict();
  app.get('/api/v1/children/:childId/story-worlds',async(request,response)=>{const principal=requireTenantHuman(request,response);if(!principal)return;const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'experience.read','read_family_content','story-world.list','child',childId);if(!context)return;return sendResult(response,await learningExperience.listWorlds(childId,context));});
  app.post('/api/v1/children/:childId/story-worlds',async(request,response)=>{const principal=requireTenantHuman(request,response);if(!principal)return;const parsed=storyWorldSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'experience.write','write_family_content','story-world.create','child',childId);if(!context)return;const {idempotencyKey,...spec}=parsed.data;return sendResult(response,await learningExperience.createWorld(childId,spec as StoryWorldSpecification,idempotencyKey,context),201);});

  const problemArtifactSchema=z.object({problemSetId:z.string().min(1).max(200)}).strict();
  app.post('/api/v1/children/:childId/math/worksheets',async(request,response)=>{const principal=requireTenantHuman(request,response);if(!principal)return;const parsed=problemArtifactSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'experience.write','write_family_content','worksheet.create','child',childId);if(!context)return;const set=await mathPractice.getProblemSet(parsed.data.problemSetId,childId,context);if(!set.ok)return sendResult(response,set);return sendResult(response,await learningExperience.saveWorksheet(set.value,context),201);});
  app.post('/api/v1/children/:childId/math/games',async(request,response)=>{const principal=requireTenantPrincipal(request,response);if(!principal)return;const parsed=problemArtifactSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'experience.read','read_family_content','math-game.create','child',childId);if(!context)return;const set=await mathPractice.getProblemSet(parsed.data.problemSetId,childId,context);return set.ok?sendResult(response,ok(compileMathGame(set.value)),201):sendResult(response,set);});
  app.post('/api/v1/children/:childId/math/worksheet-captures',express.raw({limit:'10mb',type:['image/jpeg','image/png','application/pdf']}),async(request,response)=>{const principal=requireTenantHuman(request,response);if(!principal)return;const childId=asChildId(request.params.childId!);const contentType=request.header('content-type')?.split(';')[0]??'';if(!['image/jpeg','image/png','application/pdf'].includes(contentType)||!Buffer.isBuffer(request.body)||request.body.length<1)return sendError(response,schemaError());const context=await authorize(request,response,principal,policy,emergency,'experience.write','write_family_content','worksheet.capture.create','child',childId);if(!context)return;const extension=contentType==='image/jpeg'?'jpg':contentType==='image/png'?'png':'pdf';const captureToken=ids.next('capture-object');const objectKey=`worksheet-captures/${context.tenant.tenantId}/${childId}/${captureToken}.${extension}`;const stored=await objectStorage.put(objectKey,request.body,contentType);if(!stored.ok)return sendResult(response,stored);return sendResult(response,await learningExperience.registerWorksheetCapture({childId,objectKey,contentType,byteSize:stored.value.bytes,checksum:stored.value.checksum,quarantined:false},context),201);});
  const captureConfirmationSchema=z.object({transcription:z.record(z.string(),z.unknown())}).strict();
  app.post('/api/v1/children/:childId/math/worksheet-captures/:captureId/confirm',async(request,response)=>{const principal=requireTenantHuman(request,response);if(!principal)return;const parsed=captureConfirmationSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'experience.write','write_family_content','worksheet.capture.confirm','child',childId);if(!context)return;return sendResult(response,await learningExperience.confirmWorksheetCapture({captureId:request.params.captureId!,childId,transcription:parsed.data.transcription},context));});
  app.get('/api/v1/children/:childId/parent-insights',async(request,response)=>{const principal=requireTenantHuman(request,response);if(!principal)return;const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'experience.insights','read_family_content','parent-insights.read','child',childId);if(!context)return;return sendResult(response,await learningExperience.insights(childId,context));});

  const schoolConnectionSchema=z.object({schoolDisplayName:z.string().trim().min(2).max(120),teacherDisplayName:z.string().trim().min(2).max(120),shareScope:z.array(z.enum(['assignment_status','completion_summary','child_message'])).max(3),idempotencyKey:z.string().min(8).max(200)}).strict();
  app.get('/api/v1/children/:childId/school-bridge',async(request,response)=>{const principal=requireTenantHuman(request,response);if(!principal)return;const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'school.read','read_family_content','school-bridge.read','child',childId);if(!context)return;return sendResult(response,await schoolBridge.list(childId,context));});
  app.post('/api/v1/children/:childId/school-bridge/connections',async(request,response)=>{const principal=requireTenantHuman(request,response);if(!principal)return;const parsed=schoolConnectionSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'school.write','modify_permissions','school-bridge.connection.request','child',childId);if(!context)return;return sendResult(response,await schoolBridge.requestConnection({childId,...parsed.data},context),201);});
  app.post('/api/v1/children/:childId/school-bridge/connections/:connectionId/approve',async(request,response)=>{const principal=requireTenantHuman(request,response);if(!principal)return;const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'school.approve','modify_permissions','school-bridge.connection.approve','child',childId);if(!context)return;return sendResult(response,await schoolBridge.approveConnection(request.params.connectionId!,childId,context));});
  const assignmentSchema=z.object({connectionId:z.string().min(1).max(200),title:z.string().trim().min(2).max(120),instructions:z.string().trim().min(3).max(1000),activityType:z.enum(['reading','mathematics','conversation','real_world']),activityReference:z.record(z.string(),z.unknown()),dueAt:z.string().datetime().optional()}).strict();
  app.post('/api/v1/children/:childId/school-bridge/assignments',async(request,response)=>{const principal=requireTenantHuman(request,response);if(!principal)return;const parsed=assignmentSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'school.write','write_family_content','school-bridge.assignment.import','child',childId);if(!context)return;return sendResult(response,await schoolBridge.createAssignment({childId,connectionId:parsed.data.connectionId,title:parsed.data.title,instructions:parsed.data.instructions,activityType:parsed.data.activityType,activityReference:parsed.data.activityReference,...(parsed.data.dueAt?{dueAt:parsed.data.dueAt}:{})},context),201);});
  const submissionSchema=z.object({completionSummary:z.record(z.string(),z.unknown()),childMessage:z.string().trim().max(500).optional(),parentApprovedShare:z.boolean()}).strict();
  app.post('/api/v1/children/:childId/school-bridge/assignments/:assignmentId/complete',async(request,response)=>{const principal=requireTenantHuman(request,response);if(!principal)return;const parsed=submissionSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'school.approve','write_family_content','school-bridge.assignment.complete','child',childId);if(!context)return;return sendResult(response,await schoolBridge.completeAssignment({assignmentId:request.params.assignmentId!,childId,completionSummary:parsed.data.completionSummary,parentApprovedShare:parsed.data.parentApprovedShare,...(parsed.data.childMessage?{childMessage:parsed.data.childMessage}:{})},context),201);});

  const ciosDecisionSchema=z.object({date:isoDateSchema,recentlyDeclined:z.boolean().default(false),candidates:z.array(z.object({type:z.enum(['story','mathematics','conversation','real_world','school_assignment','rest']),referenceId:z.string().min(1).max(200),priority:z.number().int().min(0).max(100),available:z.boolean(),reasonCode:z.string().min(2).max(100)}).strict()).max(20)}).strict();
  app.post('/api/v1/children/:childId/cios/decision',async(request,response)=>{const principal=requireTenantPrincipal(request,response);if(!principal)return;const parsed=ciosDecisionSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'cios.read','read_family_content','cios.activity.decide','child',childId);if(!context)return;return sendResult(response,await cios.decide(childId,parsed.data.date,parsed.data.candidates as CiosCandidate[],parsed.data.recentlyDeclined,context),201);});
  const ciosEventSchema=z.object({eventType:z.enum(['presented','started','paused','completed','skipped','child_declined','adult_override']),payload:z.record(z.string(),z.unknown()).default({})}).strict();
  app.post('/api/v1/children/:childId/cios/decisions/:decisionId/events',async(request,response)=>{const principal=requireTenantPrincipal(request,response);if(!principal)return;const parsed=ciosEventSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'cios.write','write_family_content','cios.interaction.record','child',childId);if(!context)return;return sendResult(response,await cios.record(childId,request.params.decisionId!,parsed.data.eventType,parsed.data.payload,context),201);});


  const storyCreateSchema = z.object({
    mode: z.enum(['auto', 'custom']),
    custom: z.object({
      themeIds: z.array(z.string().min(1).max(80)).max(5).optional(),
      settingId: z.string().min(1).max(120).optional(),
      selectedCharacterNames: z.array(z.string().min(1).max(80)).max(4).optional(),
      learningIntentId: z.string().min(1).max(120).optional(),
      approximateLength: z.enum(['short', 'standard']).optional(),
      emotionalTone: z.enum(['joyful', 'calm', 'adventurous', 'mysterious']).optional()
    }).strict().optional(),
    expectedChildProfileVersion: z.number().int().positive(),
    idempotencyKey: z.string().min(8).max(200)
  }).strict();

  app.post('/api/v1/children/:childId/stories', async (request, response) => {
    const principal = requireTenantHuman(request, response);
    if (!principal) return;
    const parsed = storyCreateSchema.safeParse(request.body);
    if (!parsed.success) return sendError(response, schemaError());
    const childId = asChildId(request.params.childId!);
    const context = await authorize(request, response, principal, policy, emergency,
      'story.create', 'write_family_content', 'story.generate', 'child', childId);
    if (!context) return;
    const parsedCustom = parsed.data.custom;
    const custom: CreateStoryInput['custom'] = parsedCustom ? {
      ...(parsedCustom.themeIds ? { themeIds: parsedCustom.themeIds } : {}),
      ...(parsedCustom.settingId ? { settingId: parsedCustom.settingId } : {}),
      ...(parsedCustom.selectedCharacterNames ? { selectedCharacterNames: parsedCustom.selectedCharacterNames } : {}),
      ...(parsedCustom.learningIntentId ? { learningIntentId: parsedCustom.learningIntentId } : {}),
      ...(parsedCustom.approximateLength ? { approximateLength: parsedCustom.approximateLength } : {}),
      ...(parsedCustom.emotionalTone ? { emotionalTone: parsedCustom.emotionalTone } : {})
    } : undefined;
    const result = await storyRequests.requestStory({
      childId,
      mode: parsed.data.mode,
      ...(custom ? { custom } : {}),
      expectedChildProfileVersion: parsed.data.expectedChildProfileVersion,
      idempotencyKey: parsed.data.idempotencyKey,
      maximumTextCostUsd: config.story.maximumTextCostUsd,
      maximumRepairCostUsd: config.story.maximumRepairCostUsd
    }, context);
    return sendResult(response, result, 202);
  });

  app.get('/api/v1/story-jobs/:jobId', async (request, response) => {
    const principal = requireTenantHuman(request, response);
    if (!principal) return;
    const context = await authorize(request, response, principal, policy, emergency,
      'story.read', 'read_family_content', 'story.status.read', 'story_job', request.params.jobId!);
    if (!context) return;
    return sendResult(response, await storyPipeline.getStatusByJob(request.params.jobId!, context));
  });

  app.post('/api/v1/story-jobs/:jobId/cancel', async (request, response) => {
    const principal = requireTenantHuman(request, response);
    if (!principal) return;
    const context = await authorize(request, response, principal, policy, emergency,
      'story.cancel', 'write_family_content', 'story.cancel', 'story_job', request.params.jobId!);
    if (!context) return;
    return sendResult(response, await storyPipeline.cancelByJob(request.params.jobId!, context));
  });

  app.get('/api/v1/children/:childId/stories/:storyId', async (request, response) => {
    const principal = request.authPrincipal;
    if (!principal?.tenantId) return sendError(response, authRequired());
    const childId = asChildId(request.params.childId!);
    const context = await authorize(request, response, principal, policy, emergency,
      'story.read', 'read_family_content', 'story.read', 'child', childId);
    if (!context) return;
    const result = await storyPipeline.getPublished(request.params.storyId!, context);
    if (result.ok && result.value.childId !== childId) {
      return sendError(response, { code: 'TENANT_SCOPE_MISMATCH', message: 'Story does not belong to this child.', retryable: false });
    }
    return sendResult(response, result);
  });


  const mathProblemSetSchema = z.object({
    ageBand: z.enum(['2-3','4-5','6-7','8-10']),
    expectedChildProfileVersion: z.number().int().positive(),
    conceptIds: z.array(z.string().min(1).max(120)).min(1).max(12),
    problemCount: z.number().int().min(1).max(50),
    difficulty: z.number().int().min(1).max(10),
    seed: z.string().min(1).max(200),
    locale: z.string().min(2).max(35).default('en-CA'),
    idempotencyKey: z.string().min(8).max(200)
  }).strict();
  app.post('/api/v1/children/:childId/math/problem-sets', async (request,response)=>{
    const principal=requireTenantHuman(request,response);if(!principal)return;
    const parsed=mathProblemSetSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());
    const childId=asChildId(request.params.childId!);
    const context=await authorize(request,response,principal,policy,emergency,'math.create','write_family_content','math.problem-set.create','child',childId);if(!context)return;
    return sendResult(response,await mathPractice.createProblemSet({
      childId,
      ageBand: parsed.data.ageBand as MathAgeBand,
      expectedChildProfileVersion: parsed.data.expectedChildProfileVersion,
      conceptIds: parsed.data.conceptIds as MathConceptId[],
      problemCount: parsed.data.problemCount,
      difficulty: parsed.data.difficulty as MathDifficulty,
      seed: parsed.data.seed,
      locale: parsed.data.locale,
      idempotencyKey: parsed.data.idempotencyKey
    },context),201);
  });

  app.get('/api/v1/children/:childId/math/problem-sets/:problemSetId',async(request,response)=>{
    const principal=requireTenantPrincipal(request,response);if(!principal)return;
    const childId=asChildId(request.params.childId!);
    const context=await authorize(request,response,principal,policy,emergency,'math.read','read_family_content','math.problem-set.read','child',childId);if(!context)return;
    return sendResult(response,await mathPractice.getProblemSet(request.params.problemSetId!,childId,context));
  });

  const mathAnswerSchema=z.object({
    submittedAnswer:z.discriminatedUnion('kind',[
      z.object({kind:z.literal('numeric'),value:z.string().min(1).max(120),unitId:z.enum(['millimetre','centimetre','metre','kilometre','gram','kilogram','millilitre','litre','minute','hour','day','money-cent','money-unit','square-centimetre','square-metre']).optional()}).strict(),
      z.object({kind:z.literal('choice'),optionId:z.string().min(1).max(120)}).strict(),
      z.object({kind:z.literal('boolean'),value:z.boolean()}).strict()
    ]),
    revealSolution:z.boolean().default(false),
    attemptContext:z.object({
      assistance:z.enum(['independent','hint','guided_steps','shown_solution']).default('independent'),
      hintCount:z.number().int().min(0).max(20).default(0),
      retryOrdinal:z.number().int().min(0).max(20).default(0),
      elapsedMs:z.number().int().min(0).max(3600000).optional(),
      isTransfer:z.boolean().optional(),isRetention:z.boolean().optional(),readingSupportUsed:z.boolean().optional(),motorSupportUsed:z.boolean().optional(),interrupted:z.boolean().optional()
    }).strict().optional(),
    idempotencyKey:z.string().min(8).max(200)
  }).strict();
  app.post('/api/v1/children/:childId/math/problem-sets/:problemSetId/problems/:problemId/check',async(request,response)=>{
    const principal=requireTenantPrincipal(request,response);if(!principal)return;
    const parsed=mathAnswerSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());
    const childId=asChildId(request.params.childId!);
    const context=await authorize(request,response,principal,policy,emergency,'math.answer','write_family_content','math.answer.verify','child',childId);if(!context)return;
    const revealSolution=principal.actorType==='child'?false:parsed.data.revealSolution;
    const submittedAnswer: SubmittedMathAnswer = parsed.data.submittedAnswer.kind === 'numeric'
      ? { kind: 'numeric', value: parsed.data.submittedAnswer.value, ...(parsed.data.submittedAnswer.unitId ? { unitId: parsed.data.submittedAnswer.unitId } : {}) }
      : parsed.data.submittedAnswer;
    const checked=await mathPractice.verifyAnswer({problemSetId:request.params.problemSetId!,problemId:request.params.problemId!,childId,submittedAnswer,revealSolution,idempotencyKey:parsed.data.idempotencyKey},context);
    if(!checked.ok)return sendResult(response,checked,201);
    const answerCheckId=deterministicId('mcheck',`${context.tenant.tenantId}:${context.actor.actorId}:${parsed.data.idempotencyKey}`);
    const rawAttempt=parsed.data.attemptContext;
    const attempt: AttemptContextInput = {
      assistance: rawAttempt?.assistance ?? 'independent',
      hintCount: rawAttempt?.hintCount ?? 0,
      retryOrdinal: rawAttempt?.retryOrdinal ?? 0,
      ...(rawAttempt?.elapsedMs !== undefined ? { elapsedMs: rawAttempt.elapsedMs } : {}),
      ...(rawAttempt?.isTransfer !== undefined ? { isTransfer: rawAttempt.isTransfer } : {}),
      ...(rawAttempt?.isRetention !== undefined ? { isRetention: rawAttempt.isRetention } : {}),
      ...(rawAttempt?.readingSupportUsed !== undefined ? { readingSupportUsed: rawAttempt.readingSupportUsed } : {}),
      ...(rawAttempt?.motorSupportUsed !== undefined ? { motorSupportUsed: rawAttempt.motorSupportUsed } : {}),
      ...(rawAttempt?.interrupted !== undefined ? { interrupted: rawAttempt.interrupted } : {})
    };
    const adaptation=await mathAdaptation.recordAnswerEvidence({answerCheckId,childId,...attempt,idempotencyKey:`adapt:${parsed.data.idempotencyKey}`},context);
    return sendResult(response,ok({...checked.value,answerCheckId,adaptation:adaptation.ok?publicMathAdaptation(adaptation.value):{status:'pending',reasonCode:adaptation.error.code}}),201);
  });


  const adaptationNextSchema=z.object({ageBand:z.enum(['2-3','4-5','6-7','8-10']),requestedConceptId:z.string().optional(),idempotencyKey:z.string().min(8).max(200)}).strict();
  app.post('/api/v1/children/:childId/math/adaptation/next',async(request,response)=>{const principal=requireTenantPrincipal(request,response);if(!principal)return;const parsed=adaptationNextSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());if(parsed.data.requestedConceptId&&!hasMathConcept(parsed.data.requestedConceptId))return sendError(response,schemaError());const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'math.answer','write_family_content','math.adaptation.next','child',childId);if(!context)return;const result=await mathAdaptation.next({childId,ageBand:parsed.data.ageBand,...(parsed.data.requestedConceptId?{requestedConceptId:parsed.data.requestedConceptId as MathConceptId}:{}),idempotencyKey:parsed.data.idempotencyKey},context);return sendResult(response,result.ok?ok(publicMathDecision(result.value)):result,201);});
  app.get('/api/v1/children/:childId/math/adaptation/profile',async(request,response)=>{const principal=requireTenantHuman(request,response);if(!principal)return;const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'math.read','read_family_content','math.adaptation.profile','child',childId);if(!context)return;const result=await mathAdaptation.profile(childId,context);return sendResult(response,result.ok?ok(publicMathProfile(result.value)):result);});
  const adaptationEvidenceSchema=z.object({answerCheckId:z.string().min(3).max(200),assistance:z.enum(['independent','hint','guided_steps','shown_solution']),hintCount:z.number().int().min(0).max(20),retryOrdinal:z.number().int().min(0).max(20),elapsedMs:z.number().int().min(0).max(3600000).optional(),isTransfer:z.boolean().optional(),isRetention:z.boolean().optional(),readingSupportUsed:z.boolean().optional(),motorSupportUsed:z.boolean().optional(),interrupted:z.boolean().optional(),idempotencyKey:z.string().min(8).max(200)}).strict();
  app.post('/api/v1/children/:childId/math/adaptation/evidence',async(request,response)=>{const principal=requireTenantPrincipal(request,response);if(!principal)return;const parsed=adaptationEvidenceSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'math.answer','write_family_content','math.adaptation.evidence','child',childId);if(!context)return;const raw=parsed.data;const result=await mathAdaptation.recordAnswerEvidence({childId,answerCheckId:raw.answerCheckId,assistance:raw.assistance,hintCount:raw.hintCount,retryOrdinal:raw.retryOrdinal,idempotencyKey:raw.idempotencyKey,...(raw.elapsedMs!==undefined?{elapsedMs:raw.elapsedMs}:{}),...(raw.isTransfer!==undefined?{isTransfer:raw.isTransfer}:{}),...(raw.isRetention!==undefined?{isRetention:raw.isRetention}:{}),...(raw.readingSupportUsed!==undefined?{readingSupportUsed:raw.readingSupportUsed}:{}),...(raw.motorSupportUsed!==undefined?{motorSupportUsed:raw.motorSupportUsed}:{}),...(raw.interrupted!==undefined?{interrupted:raw.interrupted}:{})},context);return sendResult(response,result.ok?ok(publicMathAdaptation(result.value)):result,201);});
  const adaptationResetSchema=z.object({conceptId:z.string().min(3),reason:z.string().min(3).max(500),idempotencyKey:z.string().min(8).max(200)}).strict();
  app.post('/api/v1/children/:childId/math/adaptation/reset',async(request,response)=>{const principal=requireTenantHuman(request,response);if(!principal)return;const parsed=adaptationResetSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());if(!hasMathConcept(parsed.data.conceptId))return sendError(response,schemaError());const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'math.answer','modify_permissions','math.adaptation.reset','child',childId);if(!context)return;return sendResult(response,await mathAdaptation.reset({childId,conceptId:parsed.data.conceptId as MathConceptId,reason:parsed.data.reason,idempotencyKey:parsed.data.idempotencyKey},context),201);});


  const teachingRepresentationSchema = z.enum([
    'counters','number_line','ten_frame','equal_groups','array','place_value_blocks',
    'fraction_bar','clock','coins','measurement','shape_lab','bar_chart','symbolic'
  ]);
  const mathTeachingCreateSchema = z.object({
    problemSetId: z.string().min(3).max(200),
    problemId: z.string().min(3).max(200),
    requestedRepresentation: teachingRepresentationSchema.optional(),
    adaptationDecisionId: z.string().min(3).max(200).optional(),
    idempotencyKey: z.string().min(8).max(200)
  }).strict();
  app.post('/api/v1/children/:childId/math/teaching/lessons',async(request,response)=>{
    const principal=requireTenantPrincipal(request,response);if(!principal)return;
    const parsed=mathTeachingCreateSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());
    const childId=asChildId(request.params.childId!);
    const context=await authorize(request,response,principal,policy,emergency,'math.answer','write_family_content','math.teaching.create','child',childId);if(!context)return;
    return sendResult(response,await mathTeaching.create({childId,problemSetId:parsed.data.problemSetId,problemId:parsed.data.problemId,...(parsed.data.requestedRepresentation?{requestedRepresentation:parsed.data.requestedRepresentation as TeachingRepresentation}:{}),...(parsed.data.adaptationDecisionId?{adaptationDecisionId:parsed.data.adaptationDecisionId}:{}),idempotencyKey:parsed.data.idempotencyKey},context),201);
  });
  app.get('/api/v1/children/:childId/math/teaching/lessons/:lessonId',async(request,response)=>{
    const principal=requireTenantPrincipal(request,response);if(!principal)return;
    const childId=asChildId(request.params.childId!);
    const context=await authorize(request,response,principal,policy,emergency,'math.read','read_family_content','math.teaching.read','child',childId);if(!context)return;
    return sendResult(response,await mathTeaching.get(request.params.lessonId!,childId,context));
  });
  const mathTeachingEventSchema=z.object({
    eventType:z.enum(['lesson_started','scene_viewed','hint_requested','another_way_requested','answer_correct','answer_incorrect','lesson_paused','lesson_resumed','lesson_completed']),
    sceneId:z.string().min(3).max(200).optional(),
    answerCheckId:z.string().min(3).max(200).optional(),
    idempotencyKey:z.string().min(8).max(200)
  }).strict();
  app.post('/api/v1/children/:childId/math/teaching/lessons/:lessonId/events',async(request,response)=>{
    const principal=requireTenantPrincipal(request,response);if(!principal)return;
    const parsed=mathTeachingEventSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());
    const childId=asChildId(request.params.childId!);
    const context=await authorize(request,response,principal,policy,emergency,'math.answer','write_family_content','math.teaching.event','child',childId);if(!context)return;
    return sendResult(response,await mathTeaching.recordEvent({childId,lessonId:request.params.lessonId!,eventType:parsed.data.eventType as TeachingEventType,...(parsed.data.sceneId?{sceneId:parsed.data.sceneId}:{}),...(parsed.data.answerCheckId?{answerCheckId:parsed.data.answerCheckId}:{}),idempotencyKey:parsed.data.idempotencyKey},context),201);
  });


  const readingStartSchema = z.object({
    settings: z.object({
      mode: z.enum(['paged','continuous']),
      fontScale: z.number().min(0.8).max(2.5),
      reducedMotion: z.boolean(),
      highContrast: z.boolean(),
      narrationEnabled: z.boolean(),
      difficultWordHighlights: z.enum(['off','minimal','standard'])
    }).strict(),
    idempotencyKey: z.string().min(8).max(200)
  }).strict();
  app.post('/api/v1/children/:childId/stories/:storyId/reading-sessions', async (request, response) => {
    const principal = requireTenantPrincipal(request, response); if (!principal) return;
    const parsed = readingStartSchema.safeParse(request.body); if (!parsed.success) return sendError(response, schemaError());
    const childId = asChildId(request.params.childId!);
    const context = await authorize(request,response,principal,policy,emergency,'reading.start','read_family_content','reading.session.start','child',childId); if(!context)return;
    return sendResult(response, await readingExperience.start({ childId, storyId: request.params.storyId!, settings: parsed.data.settings, idempotencyKey: parsed.data.idempotencyKey }, context), 201);
  });

  app.get('/api/v1/children/:childId/stories/:storyId/pages/:pageNumber/dictionary/:annotationId', async (request, response) => {
    const principal = requireTenantPrincipal(request, response);
    if (!principal) return;
    const childId = asChildId(request.params.childId!);
    const pageNumber = Number(request.params.pageNumber);
    if (!Number.isInteger(pageNumber) || pageNumber < 1) return sendError(response, schemaError());
    const context = await authorize(
      request, response, principal, policy, emergency,
      'reading.dictionary', 'read_family_content', 'reading.dictionary.lookup', 'child', childId
    );
    if (!context) return;
    const story = await storyPipeline.getPublished(request.params.storyId!, context);
    if (!story.ok || story.value.childId !== childId) {
      return sendError(response, { code: 'STORY_NOT_FOUND', message: 'Published story was not found.', retryable: false });
    }
    return sendResult(
      response,
      await readingExperience.dictionaryCard(
        request.params.storyId!,
        pageNumber,
        request.params.annotationId!,
        context
      )
    );
  });

  const readingEventSchema = z.object({ eventType: z.enum(['page_viewed','word_opened','pronunciation_played','completed','closed']), payload: z.record(z.string(),z.unknown()).default({}) }).strict();
  app.post('/api/v1/children/:childId/reading-sessions/:sessionId/events', async (request,response)=>{
    const principal=requireTenantPrincipal(request,response);if(!principal)return;const parsed=readingEventSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());
    const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'reading.event','write_family_content','reading.event.record','child',childId);if(!context)return;
    return sendResult(response,await readingExperience.recordEvent(request.params.sessionId!,parsed.data.eventType,parsed.data.payload,context));
  });

  const knownWordSchema=z.object({lemma:z.string().min(1).max(100)}).strict();
  app.post('/api/v1/children/:childId/vocabulary/known',async(request,response)=>{const principal=requireTenantPrincipal(request,response);if(!principal)return;const parsed=knownWordSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'reading.event','write_family_content','reading.vocabulary.known','child',childId);if(!context)return;return sendResult(response,await readingExperience.markWordKnown(childId,parsed.data.lemma,context));});

  const feedbackSchema=z.object({source:z.enum(['child','parent']),childChoice:z.enum(['loved_it','it_was_okay','not_for_me','too_hard','too_easy','another_kind','not_true_about_me']).optional(),sessionId:z.string().optional(),parentRatings:z.object({quality:z.number().int().min(1).max(5).optional(),ageSuitability:z.number().int().min(1).max(5).optional(),learningBalance:z.number().int().min(1).max(5).optional(),repetition:z.number().int().min(1).max(5).optional()}).strict().optional(),correction:z.string().max(1000).optional(),reportUnsafe:z.boolean().optional(),idempotencyKey:z.string().min(8).max(200)}).strict();
  app.post('/api/v1/children/:childId/stories/:storyId/feedback',async(request,response)=>{const principal=requireTenantPrincipal(request,response);if(!principal)return;const parsed=feedbackSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());const childId=asChildId(request.params.childId!);if(principal.actorType==='child'&&parsed.data.source!=='child')return sendError(response,{code:'POLICY_DENIED',message:'Child sessions may submit only child feedback.',retryable:false});const context=await authorize(request,response,principal,policy,emergency,'reading.feedback','write_family_content','reading.feedback.submit','child',childId);if(!context)return;const raw=parsed.data;const parentRatings=raw.parentRatings?{...(raw.parentRatings.quality!==undefined?{quality:raw.parentRatings.quality as 1|2|3|4|5}:{}),...(raw.parentRatings.ageSuitability!==undefined?{ageSuitability:raw.parentRatings.ageSuitability as 1|2|3|4|5}:{}),...(raw.parentRatings.learningBalance!==undefined?{learningBalance:raw.parentRatings.learningBalance as 1|2|3|4|5}:{}),...(raw.parentRatings.repetition!==undefined?{repetition:raw.parentRatings.repetition as 1|2|3|4|5}:{})}:undefined;const feedback:SubmitStoryFeedbackInput={childId,storyId:request.params.storyId!,source:raw.source,idempotencyKey:raw.idempotencyKey,...(raw.childChoice?{childChoice:raw.childChoice}:{}),...(raw.sessionId?{sessionId:raw.sessionId}:{}),...(parentRatings?{parentRatings}:{}),...(raw.correction?{correction:raw.correction}:{}),...(raw.reportUnsafe!==undefined?{reportUnsafe:raw.reportUnsafe}:{})};return sendResult(response,await readingExperience.submitFeedback(feedback,context),201);});

  app.get('/api/v1/children/:childId/stories/:storyId/offline-manifest',async(request,response)=>{const principal=requireTenantPrincipal(request,response);if(!principal)return;const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'reading.offline','read_family_content','reading.offline.manifest','child',childId);if(!context)return;return sendResult(response,await readingExperience.offlineManifest(request.params.storyId!,childId,context));});

  const mediaScheduleSchema=z.object({cover:z.boolean().default(false),pageImages:z.boolean().default(false),narration:z.boolean().default(false),idempotencyKey:z.string().min(8).max(200)}).strict();
  app.post('/api/v1/children/:childId/stories/:storyId/media',async(request,response)=>{const principal=requireTenantHuman(request,response);if(!principal)return;const parsed=mediaScheduleSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'media.create','write_family_content','story.media.schedule','child',childId);if(!context)return;return sendResult(response,await storyMedia.schedule({storyId:request.params.storyId!,childId,...parsed.data},context),202);});
  app.get('/api/v1/children/:childId/stories/:storyId/media-status',async(request,response)=>{const principal=requireTenantPrincipal(request,response);if(!principal)return;const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'media.read','read_family_content','story.media.read','child',childId);if(!context)return;return sendResult(response,await storyMedia.status(request.params.storyId!,context));});
  app.get('/api/v1/media/assets/:assetId',async(request,response)=>{const principal=requireTenantPrincipal(request,response);if(!principal)return;const childId=await resolveAssetChild(database,principal.tenantId!,request.params.assetId!);if(!childId)return sendError(response,{code:'RESOURCE_NOT_FOUND',message:'Media asset was not found.',retryable:false});const context=await authorize(request,response,principal,policy,emergency,'media.read','read_family_content','story.media.asset.read','child',asChildId(childId));if(!context)return;const asset=await storyMedia.readAsset(request.params.assetId!,context);if(!asset.ok)return sendResult(response,asset);response.setHeader('content-type',asset.value.contentType);response.setHeader('etag',`"${asset.value.checksum}"`);response.setHeader('cache-control','private,max-age=86400,immutable');response.send(Buffer.from(asset.value.content));});

  app.get('/api/v1/founder/tenants/:tenantId/executions/:executionId',async(request,response)=>{const principal=requireFounder(request,response);if(!principal)return;const context=await authorize(request,response,principal,policy,emergency,'founder.trace','read_family_content','founder.execution.trace','execution',request.params.executionId!);if(!context)return;return sendResult(response,await founderOperations.executionTrace(request.params.executionId!,request.params.tenantId!,context));});
  app.get('/api/v1/founder/tenants/:tenantId/stories/:storyId/cost',async(request,response)=>{const principal=requireFounder(request,response);if(!principal)return;const context=await authorize(request,response,principal,policy,emergency,'founder.cost','read_family_content','founder.story.cost','story',request.params.storyId!);if(!context)return;return sendResult(response,await founderOperations.storyCost(request.params.storyId!,request.params.tenantId!,context));});

  const emergencyCommandSchema=z.object({command:z.enum(['PAUSE_EXTERNAL_AI','FREEZE_PUBLICATION','ENTER_READ_ONLY_SAFE_MODE','ISOLATE_TENANT','GLOBAL_LOCKDOWN','RESTORE_GOLDEN_STABLE']),tenantId:z.string().min(1).max(200).optional()}).strict();
  app.post('/api/v1/founder/emergency/commands',async(request,response)=>{const principal=requireFounder(request,response);if(!principal)return;const parsed=emergencyCommandSchema.safeParse(request.body);if(!parsed.success)return sendError(response,schemaError());if(!emergencyCommands)return sendError(response,{code:'EMERGENCY_STATE_UNAVAILABLE',message:'The normal dashboard cannot reach the independent emergency command plane. Use the out-of-band interface.',retryable:true});const mode=emergencyCommandMode(parsed.data.command);if(mode==='tenant_isolated'&&!parsed.data.tenantId)return sendError(response,{code:'SCHEMA_INVALID',message:'Tenant isolation requires a tenant ID.',retryable:false});const result=await emergencyCommands.issue({mode,commandId:ids.next('emergency-command'),...(parsed.data.tenantId?{scope:{tenantId:parsed.data.tenantId}}:{})});return sendResult(response,result);});

  app.post('/api/v1/families/:familyId/exports',async(request,response)=>{const principal=requireTenantHuman(request,response);if(!principal)return;const context=await authorize(request,response,principal,policy,emergency,'family.export','export_data','family.export','family',request.params.familyId!);if(!context)return;return sendResult(response,await familyDataControl.requestExport(request.params.familyId!,context),202);});
  app.post('/api/v1/children/:childId/deletion',async(request,response)=>{const principal=requireTenantHuman(request,response);if(!principal)return;const childId=asChildId(request.params.childId!);const context=await authorize(request,response,principal,policy,emergency,'family.delete','modify_permissions','child.delete','child',childId);if(!context)return;return sendResult(response,await familyDataControl.requestChildDeletion(childId,context),202);});
  app.get('/api/v1/data-workflows/:workflowId',async(request,response)=>{const principal=requireTenantHuman(request,response);if(!principal)return;const context=await authorize(request,response,principal,policy,emergency,'family.read','read_family_content','data.workflow.read','data_workflow',request.params.workflowId!);if(!context)return;return sendResult(response,await familyDataControl.status(request.params.workflowId!,context));});
  app.get('/api/v1/data-workflows/:workflowId/artifact',async(request,response)=>{const principal=requireTenantHuman(request,response);if(!principal)return;const context=await authorize(request,response,principal,policy,emergency,'family.export','export_data','data.workflow.artifact.read','data_workflow',request.params.workflowId!);if(!context)return;const artifact=await familyDataControl.readArtifact(request.params.workflowId!,context);if(!artifact.ok)return sendResult(response,artifact);response.setHeader('content-type',artifact.value.contentType);response.setHeader('etag',`"${artifact.value.checksum}"`);response.setHeader('content-disposition',`attachment; filename="wonder-world-family-export-${request.params.workflowId}.json"`);response.setHeader('cache-control','private,no-store');response.send(Buffer.from(artifact.value.content));});
  app.post('/api/v1/data-workflows/:workflowId/process',async(request,response)=>{const principal=requireTenantHuman(request,response);if(!principal)return;const context=await authorize(request,response,principal,policy,emergency,'family.delete','modify_permissions','data.workflow.process','data_workflow',request.params.workflowId!);if(!context)return;return sendResult(response,await familyDataControl.process(request.params.workflowId!,context));});

  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    log.error({ err: error, requestId: String(response.locals.requestId) }, 'Unhandled error');
    response.status(500).json({
      error: {
        code: 'INTERNAL_UNEXPECTED_FAILURE',
        message: 'Request failed safely.',
        retryable: false
      },
      meta: responseMeta(response)
    });
  });

  return { app, database };
}


function publicMathDecision(decision: AdaptationDecision) {
  return {
    decisionId: decision.decisionId,
    selectedConceptId: decision.selectedConceptId,
    ...(decision.requestedConceptId ? { requestedConceptId: decision.requestedConceptId } : {}),
    action: decision.action,
    targetDifficulty: decision.targetDifficulty,
    representationPreference: decision.representationPreference,
    explanation: decision.explanation,
    validUntil: decision.validUntil
  };
}
function publicMathAdaptation(value: { evidenceId: string; decision: AdaptationDecision }) {
  return { status: 'recorded' as const, decision: publicMathDecision(value.decision) };
}
function publicMathProfile(value: {
  profile: MathematicalDnaProfile;
  summary: ParentMathSummary;
}) {
  return {
    profile: {
      childId: value.profile.childId,
      generatedAt: value.profile.generatedAt,
      profileVersion: value.profile.profileVersion,
      concepts: value.profile.concepts.map(({ evidenceIds: _evidenceIds, ...concept }) => concept),
      activeHypotheses: value.profile.activeHypotheses.map(hypothesis => ({
        conceptId: hypothesis.conceptId,
        code: hypothesis.code,
        status: hypothesis.status,
        confidence: hypothesis.confidence,
        distinctProblemSignatures: hypothesis.distinctProblemSignatures,
        explanation: hypothesis.explanation,
        expiresAt: hypothesis.expiresAt
      })),
      notices: value.profile.notices
    },
    summary: value.summary
  };
}

function emergencyCommandMode(command: 'PAUSE_EXTERNAL_AI'|'FREEZE_PUBLICATION'|'ENTER_READ_ONLY_SAFE_MODE'|'ISOLATE_TENANT'|'GLOBAL_LOCKDOWN'|'RESTORE_GOLDEN_STABLE') {
  switch (command) {
    case 'PAUSE_EXTERNAL_AI': return 'external_ai_paused' as const;
    case 'FREEZE_PUBLICATION': return 'publication_frozen' as const;
    case 'ENTER_READ_ONLY_SAFE_MODE': return 'read_only_safe_mode' as const;
    case 'ISOLATE_TENANT': return 'tenant_isolated' as const;
    case 'GLOBAL_LOCKDOWN': return 'global_lockdown' as const;
    case 'RESTORE_GOLDEN_STABLE': return 'normal' as const;
  }
}

function authenticate(identity: IdentityService) {
  return async (request: Request, response: Response, next: NextFunction): Promise<void> => {
    const token = bearerToken(request) ?? cookie(request, 'wonder_access');
    if (!token) {
      sendError(response, authRequired());
      return;
    }
    const result = await identity.authenticateAccessToken(token);
    if (!result.ok) {
      sendResult(response, result);
      return;
    }
    request.authPrincipal = result.value;
    request.rawAccessToken = token;
    next();
  };
}

async function authorize(
  request: Request,
  response: Response,
  principal: AuthPrincipal,
  policy: PolicyDecisionService,
  emergency: HttpEmergencyClient,
  action: PolicyAction,
  emergencyOperation: Parameters<HttpEmergencyClient['assertAllowed']>[0],
  purposeCode: string,
  resourceType: string,
  resourceId?: string
): Promise<WonderRequestContext | undefined> {
  const tenantId = principal.tenantId ?? asTenantId('platform_public');
  const decisionResult = await policy.decide({
    principal,
    action,
    resourceType,
    ...(resourceId ? { resourceId } : {}),
    purposeCode,
    ...(principal.tenantId ? { tenantId: principal.tenantId } : {})
  });
  if (!decisionResult.ok) {
    sendResult(response, decisionResult);
    return undefined;
  }
  const decision = decisionResult.value;
  if (decision.decision === 'deny') {
    sendError(response, {
      code: 'POLICY_DENIED',
      message: 'This action is not permitted.',
      retryable: false
    });
    return undefined;
  }
  if (decision.decision === 'require_step_up') {
    sendError(response, {
      code: 'POLICY_STEP_UP_REQUIRED',
      message: 'Additional authentication is required.',
      retryable: false
    });
    return undefined;
  }

  const context = freezeContext({
    requestId: asRequestId(String(response.locals.requestId)),
    correlationId: asCorrelationId(String(response.locals.correlationId)),
    actor: { actorId: principal.actorId, actorType: principal.actorType },
    tenant: {
      tenantId,
      tenantType: principal.tenantId ? 'family' : 'platform'
    },
    session: { riskLevel: principal.riskLevel },
    purposeCode,
    policyDecisionId: decision.id,
    policyVersion: decision.policyVersion,
    emergencyMode: 'normal',
    traceId: String(response.locals.correlationId)
  });
  const allowed = await emergency.assertAllowed(emergencyOperation, context);
  if (!allowed.ok) {
    sendResult(response, allowed);
    return undefined;
  }
  request.wonderContext = context;
  return context;
}

function publicMeta(request: Request, response: Response): AuthRequestMeta {
  return {
    requestId: String(response.locals.requestId),
    correlationId: asCorrelationId(String(response.locals.correlationId)),
    actorId: asActorId(`anonymous_${String(response.locals.requestId)}`),
    ...(request.ip ? { ipAddress: request.ip } : {})
  };
}

function requireHuman(request: Request, response: Response): AuthPrincipal | undefined {
  const principal = request.authPrincipal;
  if (!principal || principal.actorType !== 'human' || !principal.userId) {
    sendError(response, { code: 'POLICY_DENIED', message: 'Adult access is required.', retryable: false });
    return undefined;
  }
  return principal;
}

function requireTenantHuman(request: Request, response: Response): AuthPrincipal | undefined {
  const principal = requireHuman(request, response);
  if (!principal) return undefined;
  if (!principal.tenantId) {
    sendError(response, { code: 'TENANT_CONTEXT_REQUIRED', message: 'Create or select a family first.', retryable: false });
    return undefined;
  }
  return principal;
}


function requireTenantPrincipal(request: Request, response: Response): AuthPrincipal | undefined {
  const principal=request.authPrincipal;if(!principal?.tenantId){sendError(response,{code:'TENANT_CONTEXT_REQUIRED',message:'A family-scoped session is required.',retryable:false});return undefined;}return principal;
}
function requireFounder(request: Request,response:Response):AuthPrincipal|undefined{const principal=requireHuman(request,response);if(!principal)return undefined;if(principal.role!=='founder'){sendError(response,{code:'POLICY_DENIED',message:'Founder authority is required.',retryable:false});return undefined;}return principal;}
async function resolveAssetChild(database:WonderDatabase,tenantId:string,assetId:string):Promise<string|undefined>{const client=await database.pool.connect();try{await client.query('BEGIN');await client.query("SELECT set_config('app.tenant_id',$1,true)",[tenantId]);const result=await client.query<{child_id:string}>(`SELECT child_id FROM media.assets WHERE id=$1 AND status='ready'`,[assetId]);await client.query('COMMIT');return result.rows[0]?.child_id;}catch{await client.query('ROLLBACK').catch(()=>undefined);return undefined;}finally{client.release();}}

function bearerToken(request: Request): string | undefined {
  const header = request.header('authorization');
  if (!header?.startsWith('Bearer ')) return undefined;
  return header.slice(7).trim() || undefined;
}

function cookie(request: Request, name: string): string | undefined {
  const header = request.header('cookie');
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [key, ...valueParts] = part.trim().split('=');
    if (key === name) return decodeURIComponent(valueParts.join('='));
  }
  return undefined;
}

function setSessionCookies(
  response: Response,
  tokens: { accessToken: string; refreshToken?: string; accessExpiresAt: string; refreshExpiresAt?: string },
  config: RuntimeConfig
): void {
  response.cookie('wonder_access', tokens.accessToken, {
    httpOnly: true,
    secure: config.auth.cookieSecure,
    sameSite: 'lax',
    path: '/api',
    expires: new Date(tokens.accessExpiresAt)
  });
  if (tokens.refreshToken && tokens.refreshExpiresAt) {
    response.cookie('wonder_refresh', tokens.refreshToken, {
      httpOnly: true,
      secure: config.auth.cookieSecure,
      sameSite: 'strict',
      path: '/api/v1/auth',
      expires: new Date(tokens.refreshExpiresAt)
    });
  }
}

function clearSessionCookies(response: Response, config: RuntimeConfig): void {
  response.clearCookie('wonder_access', {
    httpOnly: true,
    secure: config.auth.cookieSecure,
    sameSite: 'lax',
    path: '/api'
  });
  response.clearCookie('wonder_refresh', {
    httpOnly: true,
    secure: config.auth.cookieSecure,
    sameSite: 'strict',
    path: '/api/v1/auth'
  });
}

function responseMeta(response: Response): Record<string, string> {
  return {
    requestId: String(response.locals.requestId),
    correlationId: String(response.locals.correlationId),
    apiVersion: 'v1',
    generatedAt: new Date().toISOString()
  };
}

function sendResult<T>(response: Response, result: Result<T>, successStatus = 200): Response {
  if (result.ok) {
    return response.status(successStatus).json({ data: result.value, meta: responseMeta(response) });
  }
  return sendError(response, result.error);
}

function sendError(response: Response, error: WonderError): Response {
  const status = errorStatus(error.code);
  return response.status(status).json({ error, meta: responseMeta(response) });
}

function errorStatus(code: WonderError['code']): number {
  if (code === 'AUTH_RATE_LIMITED') return 429;
  if (code.startsWith('AUTH_')) return code === 'AUTH_REQUIRED' ? 401 : 403;
  if (code.startsWith('POLICY_') || code.startsWith('CONSENT_')) return 403;
  if (['RESOURCE_NOT_FOUND','CHILD_NOT_FOUND','FAMILY_NOT_FOUND','STORY_NOT_FOUND','READING_SESSION_NOT_FOUND','DICTIONARY_ENTRY_NOT_FOUND','MATH_PROBLEM_SET_NOT_FOUND','MATH_PROBLEM_NOT_FOUND','MATH_CONCEPT_NOT_FOUND'].includes(code)) return 404;
  if (['VERSION_CONFLICT','IDEMPOTENCY_CONFLICT','DELETION_IN_PROGRESS'].includes(code)) return 409;
  if (code.startsWith('EMERGENCY_')) return 503;
  if (code.startsWith('MATH_') && !code.includes('NOT_FOUND')) return 400;
  if (code === 'SCHEMA_INVALID' || code.startsWith('PASSWORD_RESET_') || code.startsWith('EMAIL_VERIFICATION_')) return 400;
  if (['DATABASE_UNAVAILABLE','MEDIA_NOT_READY','MEDIA_GENERATION_FAILED','EXPORT_NOT_READY','CERTIFICATION_BLOCKED'].includes(code)) return 503;
  return 500;
}

function schemaError(): WonderError {
  return { code: 'SCHEMA_INVALID', message: 'Request data is invalid.', retryable: false };
}

function authRequired(): WonderError {
  return { code: 'AUTH_REQUIRED', message: 'Authentication is required.', retryable: false };
}

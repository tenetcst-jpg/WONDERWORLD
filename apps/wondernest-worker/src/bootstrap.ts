import { SystemClock } from '@wonder/clock';
import { loadConfig } from '@wonder/configuration';
import { PostgresUnitOfWork, WonderDatabase } from '@wonder/database';
import { HermesRuntimeService } from '@wonder/domain-hermes';
import {
  GoldenStableStoryCompiler,
  StoryPipelineService,
  type StoryPlan
} from '@wonder/domain-story-os';
import { HttpEmergencyClient } from '@wonder/emergency-client';
import {
  asActorId,
  asCorrelationId,
  asRequestId,
  asTenantId,
  UlidGenerator
} from '@wonder/identifiers';
import { freezeContext } from '@wonder/identity-context';
import {
  DeterministicMockAdapter,
  GovernedModelGateway,
  StaticModelRegistry,
  TogetherRestAdapter,
  type ModelCapabilityValidator,
  type ModelProviderAdapter,
  type ModelRoute,
  type ProviderExecutionRequest,
  type StructuredModelRequirement
} from '@wonder/model-gateway';
import { createLogger } from '@wonder/observability';
import { AuditWriter } from '@wonder/security-audit';
import { err, ok, wonderError, type Result } from '@wonder/result-types';
import {
  LoggingEventPublisher,
  OutboxRelay,
  type EventPublisher,
  type OutboxEventRow
} from '@wonder/transactional-outbox';


class PostgresModelCapabilityValidator implements ModelCapabilityValidator {
  constructor(private readonly uow: PostgresUnitOfWork) {}

  consume<T>(
    capabilityTokenId: string,
    requirement: StructuredModelRequirement<T>,
    route: ModelRoute,
    context: ReturnType<typeof freezeContext>
  ): Promise<Result<void>> {
    return this.uow.execute(context, async tx => {
      const consumed = await tx.database.query<{ id: string }>(
        `UPDATE security.capability_tokens c
         SET uses=uses+1
         FROM hermes.tasks t
         WHERE c.id=$1 AND c.tenant_id=$2 AND c.actor_id=$3
           AND c.task_id=t.id AND t.execution_id IS NOT NULL
           AND t.engine_id='model-gateway' AND t.status IN ('pending','running')
           AND c.action='model.story.generate'
           AND c.purpose_code='story_external_text_ai'
           AND c.privacy_ceiling=$4
           AND c.revoked_at IS NULL AND c.expires_at>now() AND c.uses<c.maximum_uses
           AND (c.provider_restrictions ? 'certified-story-providers-only' OR c.provider_restrictions ? $5)
         RETURNING c.id`,
        [capabilityTokenId, context.tenant.tenantId, context.actor.actorId, requirement.privacyClass, route.providerId]
      );
      return consumed.rows[0]
        ? ok(undefined)
        : err(wonderError('POLICY_DENIED', 'Model capability is invalid, expired, already used, or outside its approved scope.'));
    });
  }
}

class StoryAwarePublisher implements EventPublisher {
  constructor(
    private readonly storyPipeline: StoryPipelineService,
    private readonly fallback: EventPublisher,
    private readonly logger: ReturnType<typeof createLogger>
  ) {}

  async publish(stream: string, event: OutboxEventRow): Promise<void> {
    if (event.event_name !== 'StoryGenerationRequested') {
      await this.fallback.publish(stream, event);
      return;
    }
    const storyRequestId = stringValue(event.payload.storyRequestId);
    if (!storyRequestId) throw new Error('StoryGenerationRequested is missing storyRequestId.');
    const headers = event.headers;
    const context = freezeContext({
      requestId: asRequestId(stringValue(headers.requestId) ?? `req_${event.id}`),
      correlationId: asCorrelationId(stringValue(headers.correlationId) ?? event.id),
      actor: {
        actorId: asActorId(stringValue(headers.actorId) ?? 'service_story_worker'),
        actorType: actorType(headers.actorType)
      },
      tenant: { tenantId: asTenantId(event.tenant_id), tenantType: 'family' },
      session: { riskLevel: 'normal' },
      purposeCode: stringValue(headers.purposeCode) ?? 'story.generate',
      policyDecisionId: stringValue(headers.policyDecisionId) ?? 'worker_reauthorization_required',
      policyVersion: stringValue(headers.policyVersion) ?? 'unknown',
      emergencyMode: emergencyMode(headers.emergencyMode),
      traceId: stringValue(headers.correlationId) ?? event.id
    });
    const result = await this.storyPipeline.process(storyRequestId, context, `worker-${process.pid}:${event.id}`);
    if (!result.ok) {
      this.logger.error({ eventId: event.id, storyRequestId, reasonCode: result.error.code }, 'Story pipeline did not complete');
      if (result.error.retryable) throw new Error(result.error.code);
      return;
    }
    this.logger.info({ eventId: event.id, storyRequestId, storyId: result.value.storyId, sourceRoute: result.value.sourceRoute }, 'Story pipeline completed');
  }
}

function developmentStoryResponse(request: ProviderExecutionRequest): unknown {
  const userMessage = [...request.messages].reverse().find(message => message.role === 'user');
  if (!userMessage) return {};
  const parsed = JSON.parse(userMessage.content) as Record<string, unknown>;
  if (stringValue(parsed.assignment)?.startsWith('Repair') && isRecord(parsed.originalCandidate)) {
    const candidate = structuredClone(parsed.originalCandidate);
    if (isRecord(candidate.ending)) {
      candidate.ending.emotionalPayoff = `${stringValue(candidate.ending.emotionalPayoff) ?? ''} The final quiet moment shows the characters choosing one another again without explaining a moral.`;
    }
    candidate.signatureMoment = `${stringValue(candidate.signatureMoment) ?? ''} The change is visible, specific, and caused by every character's contribution.`;
    return candidate;
  }
  const dna = parsed.storyDNA;
  const characters = parsed.characters;
  const pagePlan = parsed.pagePlan;
  if (!isRecord(dna) || !Array.isArray(characters) || !Array.isArray(pagePlan)) return {};
  const protagonist = isRecord(characters[0]) ? stringValue(characters[0].name) ?? 'Kira' : 'Kira';
  const plan: StoryPlan = {
    planId: 'development-mock-plan',
    requestId: 'development-mock-request',
    profile: {
      childId: 'development-child',
      profileVersion: 1,
      displayName: protagonist,
      ageBand: ageBand(parsed.ageBand),
      preferredLanguage: stringValue(parsed.language) ?? 'en',
      accessibilitySettings: {},
      safetySettings: {},
      approvedPreferences: [],
      recentFingerprints: [],
      externalTextAiAllowed: true
    },
    dna: dna as unknown as StoryPlan['dna'],
    characters: characters as unknown as StoryPlan['characters'],
    pages: pagePlan as unknown as StoryPlan['pages'],
    fingerprint: { hash: 'development', components: [] },
    promptVersion: 'development-mock-1.0'
  };
  return new GoldenStableStoryCompiler().compile(plan);
}

function actorType(value: unknown): 'human' | 'child' | 'service' | 'agent' | 'device' {
  return value === 'human' || value === 'child' || value === 'service' || value === 'agent' || value === 'device' ? value : 'service';
}
function emergencyMode(value: unknown): 'normal' | 'external_ai_paused' | 'publication_frozen' | 'read_only_safe_mode' | 'tenant_isolated' | 'global_lockdown' {
  return value === 'external_ai_paused' || value === 'publication_frozen' || value === 'read_only_safe_mode' || value === 'tenant_isolated' || value === 'global_lockdown' ? value : 'normal';
}
function ageBand(value: unknown): StoryPlan['profile']['ageBand'] {
  return value === '2-3' || value === '4-5' || value === '6-7' || value === '8-10' ? value : '6-7';
}
function stringValue(value: unknown): string | undefined { return typeof value === 'string' && value ? value : undefined; }
function isRecord(value: unknown): value is Record<string, unknown> { return Boolean(value) && typeof value === 'object' && !Array.isArray(value); }
function sleep(milliseconds: number): Promise<void> { return new Promise(resolve => setTimeout(resolve, milliseconds)); }



function createModelGateway(): GovernedModelGateway {
  if (config.model.provider === 'disabled') {
    return new GovernedModelGateway(new StaticModelRegistry([]), new Map(), emergency, new PostgresModelCapabilityValidator(unitOfWork));
  }
  const route = {
    routeId: `${config.model.provider}:story-primary`,
    providerId: config.model.provider,
    modelId: config.model.storyModelId,
    roles: ['structured_child_story_writer'],
    certificationPassportId: config.model.storyCertificationPassportId,
    enabled: true,
    structuredOutputs: true,
    privacyCeiling: 'family_private' as const,
    languages: ['*'],
    inputCostPerMillionTokensUsd: config.model.inputCostPerMillionTokensUsd,
    outputCostPerMillionTokensUsd: config.model.outputCostPerMillionTokensUsd,
    maximumOutputTokens: 4_000
  };
  const adapter: ModelProviderAdapter = config.model.provider === 'together'
    ? new TogetherRestAdapter(config.model.togetherApiKey ?? '', config.model.togetherBaseUrl)
    : new DeterministicMockAdapter(developmentStoryResponse);
  return new GovernedModelGateway(
    new StaticModelRegistry([route]),
    new Map([[adapter.providerId, adapter]]),
    emergency,
    new PostgresModelCapabilityValidator(unitOfWork)
  );
}

const config = loadConfig();
const log = createLogger('wondernest-worker', config.logLevel);
const database = new WonderDatabase(config.database);
const unitOfWork = new PostgresUnitOfWork(database);
const ids = new UlidGenerator();
const clock = new SystemClock();
const audit = new AuditWriter();
const emergency = new HttpEmergencyClient(
  config.emergency.endpoint,
  config.emergency.publicKey,
  config.emergency.cacheTtlMs
);
const hermes = new HermesRuntimeService(unitOfWork, audit, emergency, ids, clock);
const modelGateway = createModelGateway();
const stories = new StoryPipelineService(
  database,
  unitOfWork,
  hermes,
  modelGateway,
  emergency,
  audit,
  ids,
  clock
);
const fallbackPublisher = new LoggingEventPublisher(log);
const publisher = new StoryAwarePublisher(stories, fallbackPublisher, log);
const storyRelay = new OutboxRelay(
  database,
  publisher,
  'story-generation',
  `${config.redis.prefix}:story-generation`,
  `story-worker-${process.pid}`,
  log
);
const platformRelay = new OutboxRelay(
  database,
  fallbackPublisher,
  'platform-events',
  `${config.redis.prefix}:platform-events`,
  `platform-worker-${process.pid}`,
  log
);

let stopping = false;
void run();

async function run(): Promise<void> {
  while (!stopping) {
    try {
      const [storyProcessed, platformProcessed] = await Promise.all([storyRelay.batch(), platformRelay.batch()]);
      if (storyProcessed + platformProcessed === 0) await sleep(config.story.workerPollMs);
    } catch (error) {
      log.error({ err: error }, 'Worker relay failed safely');
      await sleep(Math.max(1000, config.story.workerPollMs));
    }
  }
}

async function shutdown(): Promise<void> {
  stopping = true;
  await database.close();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());

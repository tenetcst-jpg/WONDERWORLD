import { SystemClock } from '@wonder/clock';
import { loadConfig } from '@wonder/configuration';
import { PostgresUnitOfWork, WonderDatabase } from '@wonder/database';
import { StoryMediaService } from '@wonder/domain-story-media';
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
  BrowserSpeechNarrationProvider,
  DeterministicSvgImageProvider
} from '@wonder/media-gateway';
import { LocalObjectStorage } from '@wonder/object-storage';
import { createLogger } from '@wonder/observability';
import { AuditWriter } from '@wonder/security-audit';
import {
  LoggingEventPublisher,
  OutboxRelay,
  type EventPublisher,
  type OutboxEventRow
} from '@wonder/transactional-outbox';

class MediaEventPublisher implements EventPublisher {
  constructor(
    private readonly media: StoryMediaService,
    private readonly fallback: EventPublisher,
    private readonly logger: ReturnType<typeof createLogger>
  ) {}

  async publish(stream: string, event: OutboxEventRow): Promise<void> {
    if (event.event_name !== 'StoryMediaRequested') {
      await this.fallback.publish(stream, event);
      return;
    }
    const jobId = stringValue(event.payload.jobId);
    if (!jobId) throw new Error('StoryMediaRequested is missing jobId.');
    const headers = event.headers;
    const requestId = asRequestId(stringValue(headers.requestId) ?? `req_${event.id}`);
    const context = freezeContext({
      requestId,
      correlationId: asCorrelationId(stringValue(headers.correlationId) ?? event.id),
      actor: {
        actorId: asActorId('service_media_worker'),
        actorType: 'service'
      },
      tenant: { tenantId: asTenantId(event.tenant_id), tenantType: 'family' },
      session: { riskLevel: 'normal' },
      purposeCode: stringValue(headers.purposeCode) ?? 'media.generate',
      policyDecisionId: stringValue(headers.policyDecisionId) ?? 'service-certified-media-worker',
      policyVersion: stringValue(headers.policyVersion) ?? 'media-worker-1.0',
      emergencyMode: emergencyMode(headers.emergencyMode),
      traceId: stringValue(headers.correlationId) ?? event.id
    });
    const outcome = await this.media.process(jobId, context, `media-worker-${process.pid}:${event.id}`);
    if (!outcome.ok) {
      this.logger.warn({ jobId, code: outcome.error.code }, 'Media job did not complete');
      if (outcome.error.retryable) throw new Error(outcome.error.code);
      return;
    }
    this.logger.info(
      { jobId, role: outcome.value.role, providerId: outcome.value.providerId },
      'Media job completed'
    );
  }
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value ? value : undefined;
}

function emergencyMode(
  value: unknown
): 'normal' | 'external_ai_paused' | 'publication_frozen' | 'read_only_safe_mode' | 'tenant_isolated' | 'global_lockdown' {
  return value === 'external_ai_paused' ||
    value === 'publication_frozen' ||
    value === 'read_only_safe_mode' ||
    value === 'tenant_isolated' ||
    value === 'global_lockdown'
    ? value
    : 'normal';
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, milliseconds));
}

const config = loadConfig();
const log = createLogger('media-worker', config.logLevel);
const database = new WonderDatabase(config.database);
const ids = new UlidGenerator();
const clock = new SystemClock();
const emergency = new HttpEmergencyClient(
  config.emergency.endpoint,
  config.emergency.publicKey,
  config.emergency.cacheTtlMs
);
const media = new StoryMediaService(
  database,
  new PostgresUnitOfWork(database),
  emergency,
  new LocalObjectStorage(config.media.storagePath),
  new DeterministicSvgImageProvider(),
  new BrowserSpeechNarrationProvider(),
  new AuditWriter(),
  ids,
  clock,
  {
    coverUsd: config.media.maximumCoverCostUsd,
    pageImageUsd: config.media.maximumPageImageCostUsd,
    narrationUsd: config.media.maximumNarrationCostUsd
  }
);
const fallback = new LoggingEventPublisher(log);
const relay = new OutboxRelay(
  database,
  new MediaEventPublisher(media, fallback, log),
  'story-media',
  `${config.redis.prefix}:story-media`,
  `media-worker-${process.pid}`,
  log
);

let stopping = false;
void run();

async function run(): Promise<void> {
  while (!stopping) {
    try {
      const processed = await relay.batch();
      if (processed === 0) await sleep(config.media.workerPollMs);
    } catch (error) {
      log.error({ err: error }, 'Media worker relay failed safely');
      await sleep(Math.max(1_000, config.media.workerPollMs));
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

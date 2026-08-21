import { createHash } from 'node:crypto';
import type { Clock } from '@wonder/clock';
import type { PrivacyClass } from '@wonder/contracts';
import {
  hashRequest,
  type PostgresUnitOfWork,
  type TenantSession,
  type WonderDatabase
} from '@wonder/database';
import type { HttpEmergencyClient } from '@wonder/emergency-client';
import type { PendingEvent } from '@wonder/event-contracts';
import { asEventId, type IdGenerator } from '@wonder/identifiers';
import type { WonderRequestContext } from '@wonder/identity-context';
import type { ImageProviderPort, NarrationProviderPort } from '@wonder/media-gateway';
import type { ObjectStoragePort } from '@wonder/object-storage';
import { err, ok, wonderError, type Result } from '@wonder/result-types';
import { fromContext, type AuditWriter } from '@wonder/security-audit';
import { CharacterContinuityEngine } from './continuity.js';
import type {
  ScheduleStoryMediaInput,
  StoryMediaJobView,
  StoryMediaRole,
  StoryMediaStatus,
  StoryMediaStatusView
} from './types.js';

interface MediaJobRow {
  id: string;
  story_id: string;
  child_id: string;
  role: StoryMediaRole;
  page_number: number | null;
  status: StoryMediaStatus;
  provider_id: string | null;
  asset_id: string | null;
  failure_reason_codes: string[];
  maximum_cost_usd: string;
  cost_usd: string;
  attempts: number;
  maximum_attempts: number;
  lease_expires_at: Date | null;
}

interface StoryMediaContext {
  title: string;
  coverScene: string;
  characters: Array<{ characterId: string; name: string; visualContinuity: string }>;
  pages: Array<{ pageNumber: number; text: string; sceneDescription: string }>;
}

export class StoryMediaService {
  private readonly continuity = new CharacterContinuityEngine();

  constructor(
    private readonly db: WonderDatabase,
    private readonly uow: PostgresUnitOfWork,
    private readonly emergency: HttpEmergencyClient,
    private readonly storage: ObjectStoragePort,
    private readonly imageProvider: ImageProviderPort,
    private readonly narrationProvider: NarrationProviderPort,
    private readonly audit: AuditWriter,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly budgets: { coverUsd: number; pageImageUsd: number; narrationUsd: number }
  ) {}

  async schedule(
    input: ScheduleStoryMediaInput,
    context: WonderRequestContext
  ): Promise<Result<StoryMediaStatusView>> {
    const requestHash = hashRequest(input);
    return this.uow.execute(context, async tx => {
      await tx.database.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `ScheduleStoryMedia:${context.tenant.tenantId}:${context.actor.actorId}:${input.idempotencyKey}`
      ]);
      const prior = await tx.database.query<{ request_hash: string }>(
        `SELECT request_hash FROM platform.idempotency_records
         WHERE tenant_id=$1 AND actor_id=$2 AND operation_name='ScheduleStoryMedia'
           AND idempotency_key=$3 AND expires_at>now()`,
        [context.tenant.tenantId, context.actor.actorId, input.idempotencyKey]
      );
      if (prior.rows[0]) {
        if (prior.rows[0].request_hash !== requestHash) {
          return err(wonderError('IDEMPOTENCY_CONFLICT', 'This media request key was already used for different options.'));
        }
        return ok(await this.statusWithinTx(input.storyId, tx.database));
      }

      const story = await tx.database.query<{ id: string; child_id: string }>(
        `SELECT id,child_id FROM story.published_stories WHERE id=$1 AND child_id=$2`,
        [input.storyId, input.childId]
      );
      if (!story.rows[0]) return err(wonderError('STORY_NOT_FOUND', 'Published story was not found.'));

      const consent = await tx.database.query<{ purpose_code: string }>(
        `SELECT purpose_code FROM security.consents
         WHERE child_id=$1 AND status='active' AND propagation_status='enforced'
           AND (expires_at IS NULL OR expires_at>now())
           AND purpose_code = ANY($2::text[])`,
        [input.childId, ['story_cover_generation', 'story_page_images', 'story_narration']]
      );
      const allowed = new Set(consent.rows.map(row => row.purpose_code));
      const pages = await tx.database.query<{ page_number: number }>(
        `SELECT page_number FROM story.story_pages WHERE story_id=$1 ORDER BY page_number`,
        [input.storyId]
      );

      const jobs: Array<{ role: StoryMediaRole; pageNumber?: number }> = [];
      if (input.cover && allowed.has('story_cover_generation')) jobs.push({ role: 'cover' });
      if (input.pageImages && allowed.has('story_page_images')) {
        for (const page of pages.rows) jobs.push({ role: 'page_scene', pageNumber: page.page_number });
      }
      if (input.narration && allowed.has('story_narration')) jobs.push({ role: 'narration_manifest' });

      const requestedButNotAllowed = [
        input.cover && !allowed.has('story_cover_generation'),
        input.pageImages && !allowed.has('story_page_images'),
        input.narration && !allowed.has('story_narration')
      ].some(Boolean);
      if (jobs.length === 0 && requestedButNotAllowed) {
        return err(wonderError('CONSENT_REQUIRED', 'The requested story media needs active parental consent.'));
      }

      const now = this.clock.now();
      for (const job of jobs) {
        const id = deterministicId(
          'mediajob',
          `${context.tenant.tenantId}:${input.storyId}:${job.role}:${job.pageNumber ?? 0}`
        );
        await tx.database.query(
          `INSERT INTO media.jobs(
             id,tenant_id,story_id,child_id,role,page_number,status,request_hash,
             maximum_cost_usd,maximum_attempts,attempts,created_at,updated_at)
           VALUES($1,$2,$3,$4,$5,$6,'queued',$7,$8,2,0,$9,$9)
           ON CONFLICT(id) DO NOTHING`,
          [
            id,
            context.tenant.tenantId,
            input.storyId,
            input.childId,
            job.role,
            job.pageNumber ?? null,
            requestHash,
            budgetFor(job.role, this.budgets),
            now
          ]
        );
        tx.addEvent(
          this.event('StoryMediaRequested', 'MediaJob', id, context, {
            jobId: id,
            storyId: input.storyId,
            childId: input.childId,
            role: job.role,
            pageNumber: job.pageNumber ?? null
          })
        );
      }
      await tx.saveIdempotency({
        id: this.ids.next('idem'),
        operationName: 'ScheduleStoryMedia',
        key: input.idempotencyKey,
        requestHash,
        status: 'completed',
        response: { storyId: input.storyId, jobCount: jobs.length },
        expiresAt: new Date(now.getTime() + 90 * 86_400_000)
      });
      return ok(await this.statusWithinTx(input.storyId, tx.database));
    });
  }

  async process(
    jobId: string,
    context: WonderRequestContext,
    leaseOwner = 'media-worker'
  ): Promise<Result<StoryMediaJobView>> {
    const emergencyDecision = await this.emergency.assertAllowed('external_ai_egress', context);
    const externalPaused = !emergencyDecision.ok;
    const claimed = await this.claim(jobId, leaseOwner, context);
    if (!claimed.ok) return claimed;
    const job = claimed.value;

    try {
      const data = await this.loadStoryData(job.story_id, context);
      if (!data.ok) return this.fail(job, [data.error.code], context);

      const genomes = data.value.characters.map(character =>
        this.continuity.create(character, job.story_id)
      );
      const savedGenomes = await this.persistGenomes(job.story_id, genomes, context);
      if (!savedGenomes.ok) return this.fail(job, [savedGenomes.error.code], context);

      const maximumCostUsd = Number(job.maximum_cost_usd);
      const generated =
        job.role === 'narration_manifest'
          ? await this.narrationProvider.generate({
              jobId,
              storyId: job.story_id,
              title: data.value.title,
              pages: data.value.pages.map(page => ({ pageNumber: page.pageNumber, text: page.text })),
              voiceProfile: 'warm-neutral-child-safe',
              maximumCostUsd
            })
          : await this.imageProvider.generate({
              jobId,
              role: job.role,
              title: data.value.title,
              sceneDescription:
                job.role === 'cover'
                  ? data.value.coverScene
                  : data.value.pages.find(page => page.pageNumber === job.page_number)?.sceneDescription ??
                    data.value.coverScene,
              characters: genomes,
              width: job.role === 'cover' ? 1024 : 960,
              height: job.role === 'cover' ? 1280 : 720,
              maximumCostUsd
            });

      if (!generated.ok) return this.fail(job, [generated.error.code], context);
      if (
        externalPaused &&
        !generated.value.providerId.startsWith('golden-stable') &&
        generated.value.providerId !== 'browser-speech-manifest'
      ) {
        return this.fail(job, ['EMERGENCY_OPERATION_FROZEN'], context);
      }
      if (generated.value.costUsd > maximumCostUsd) {
        return this.fail(job, ['MODEL_BUDGET_EXCEEDED'], context);
      }

      const safe = validateMedia(generated.value.content, generated.value.contentType, job.role);
      if (!safe.ok) return this.fail(job, [safe.error.code], context);

      const assetId = deterministicId(
        'asset',
        `${job.id}:${generated.value.providerId}:${generated.value.extension}`
      );
      const key = `families/${context.tenant.tenantId}/stories/${job.story_id}/${assetId}.${generated.value.extension}`;
      const stored = await this.storage.put(key, generated.value.content, generated.value.contentType);
      if (!stored.ok) return this.fail(job, [stored.error.code], context);

      const committed = await this.uow.execute(context, async tx => {
        const now = this.clock.now();
        const publicUrl = `/api/v1/media/assets/${assetId}`;
        await tx.database.query(
          `INSERT INTO media.assets(
             id,tenant_id,story_id,child_id,role,content_type,storage_key,public_url,
             checksum,bytes,provider_id,certification_passport_id,status,metadata,created_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'ready',$13,$14)
           ON CONFLICT(id) DO NOTHING`,
          [
            assetId,
            context.tenant.tenantId,
            job.story_id,
            job.child_id,
            job.role,
            generated.value.contentType,
            key,
            publicUrl,
            stored.value.checksum,
            stored.value.bytes,
            generated.value.providerId,
            generated.value.certificationPassportId,
            generated.value.metadata,
            now
          ]
        );
        await tx.database.query(
          `INSERT INTO media.story_links(
             id,tenant_id,story_id,child_id,role,page_number,asset_id,status,public_url,checksum,created_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,'ready',$8,$9,$10)
           ON CONFLICT(story_id,role,(COALESCE(page_number,0)))
           DO UPDATE SET asset_id=EXCLUDED.asset_id,status='ready',public_url=EXCLUDED.public_url,checksum=EXCLUDED.checksum`,
          [
            this.ids.next('mlink'),
            context.tenant.tenantId,
            job.story_id,
            job.child_id,
            job.role,
            job.page_number,
            assetId,
            publicUrl,
            stored.value.checksum,
            now
          ]
        );
        await tx.database.query(
          `UPDATE media.jobs SET status='ready',provider_id=$2,asset_id=$3,cost_usd=$4,
             lease_owner=NULL,lease_expires_at=NULL,completed_at=$5,updated_at=$5 WHERE id=$1`,
          [job.id, generated.value.providerId, assetId, generated.value.costUsd, now]
        );
        tx.addEvent(
          this.event('StoryMediaReady', 'MediaJob', job.id, context, {
            jobId: job.id,
            storyId: job.story_id,
            role: job.role,
            pageNumber: job.page_number,
            assetId,
            providerId: generated.value.providerId,
            costUsd: generated.value.costUsd
          })
        );
        await this.audit.write(
          fromContext(context, {
            id: this.ids.next('audit'),
            eventType: 'StoryMediaReady',
            action: 'media.generate',
            resourceType: 'story_media',
            resourceId: assetId,
            result: 'completed',
            reasonCodes: [],
            occurredAt: now.toISOString()
          }),
          tx.database
        );
        return ok(
          toJobView({
            ...job,
            status: 'ready',
            provider_id: generated.value.providerId,
            asset_id: assetId,
            failure_reason_codes: [],
            cost_usd: String(generated.value.costUsd)
          })
        );
      });
      if (!committed.ok) await this.storage.delete(key);
      return committed;
    } catch {
      return this.fail(job, ['INTERNAL_UNEXPECTED_FAILURE'], context);
    }
  }

  async status(storyId: string, context: WonderRequestContext): Promise<Result<StoryMediaStatusView>> {
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id',$1,true)", [context.tenant.tenantId]);
      const result = await this.statusWithinTx(storyId, {
        query: <R extends Record<string, unknown> = Record<string, unknown>>(
          sql: string,
          values: unknown[] = []
        ) => client.query<R>(sql, values)
      });
      await client.query('COMMIT');
      return ok(result);
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
      return err(wonderError('DATABASE_UNAVAILABLE', 'Media status could not be loaded.', true));
    } finally {
      client.release();
    }
  }

  async readAsset(
    assetId: string,
    context: WonderRequestContext
  ): Promise<Result<{ contentType: string; content: Uint8Array; checksum: string }>> {
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id',$1,true)", [context.tenant.tenantId]);
      const result = await client.query<{
        storage_key: string;
        content_type: string;
        checksum: string;
      }>(`SELECT storage_key,content_type,checksum FROM media.assets WHERE id=$1 AND status='ready'`, [
        assetId
      ]);
      await client.query('COMMIT');
      const row = result.rows[0];
      if (!row) return err(wonderError('RESOURCE_NOT_FOUND', 'Media asset was not found.'));
      const object = await this.storage.read(row.storage_key);
      if (!object.ok) return object;
      if (object.value.object.checksum !== row.checksum) {
        return err(wonderError('MEDIA_ASSET_REJECTED', 'Media integrity check failed.'));
      }
      return ok({ contentType: row.content_type, content: object.value.content, checksum: row.checksum });
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
      return err(wonderError('DATABASE_UNAVAILABLE', 'Media asset could not be loaded.', true));
    } finally {
      client.release();
    }
  }

  private async claim(
    jobId: string,
    owner: string,
    context: WonderRequestContext
  ): Promise<Result<MediaJobRow>> {
    return this.uow.execute(context, async tx => {
      const result = await tx.database.query<MediaJobRow>(
        `SELECT id,story_id,child_id,role,page_number,status,provider_id,asset_id,
           failure_reason_codes,maximum_cost_usd,cost_usd,attempts,maximum_attempts,lease_expires_at
         FROM media.jobs WHERE id=$1 FOR UPDATE`,
        [jobId]
      );
      const row = result.rows[0];
      if (!row) return err(wonderError('RESOURCE_NOT_FOUND', 'Media job was not found.'));
      if (row.status === 'ready') return ok(row);
      if (row.status === 'failed' || row.status === 'cancelled') {
        return err(wonderError('MEDIA_GENERATION_FAILED', `Media job is ${row.status}.`));
      }
      if (row.lease_expires_at && row.lease_expires_at > this.clock.now()) {
        return err(wonderError('MEDIA_NOT_READY', 'Media job is already being processed.', true));
      }
      if (row.attempts >= row.maximum_attempts) {
        return err(wonderError('MEDIA_GENERATION_FAILED', 'Media job exhausted its bounded attempts.'));
      }
      const now = this.clock.now();
      await tx.database.query(
        `UPDATE media.jobs SET status='processing',lease_owner=$2,lease_expires_at=$3,
           attempts=attempts+1,updated_at=$4 WHERE id=$1`,
        [jobId, owner, new Date(now.getTime() + 120_000), now]
      );
      return ok({ ...row, status: 'processing', attempts: row.attempts + 1 });
    });
  }

  private async fail(
    job: MediaJobRow,
    reasons: string[],
    context: WonderRequestContext
  ): Promise<Result<never>> {
    await this.uow.execute(context, async tx => {
      const finalStatus: StoryMediaStatus =
        job.attempts >= job.maximum_attempts ? 'failed' : 'queued';
      await tx.database.query(
        `UPDATE media.jobs SET status=$2,failure_reason_codes=$3,lease_owner=NULL,
           lease_expires_at=NULL,updated_at=$4 WHERE id=$1`,
        [job.id, finalStatus, reasons, this.clock.now()]
      );
      tx.addEvent(
        this.event(
          finalStatus === 'failed' ? 'StoryMediaFailed' : 'StoryMediaRetryQueued',
          'MediaJob',
          job.id,
          context,
          { jobId: job.id, storyId: job.story_id, role: job.role, reasonCodes: reasons }
        )
      );
      return ok(undefined);
    });
    return err(
      wonderError(
        'MEDIA_GENERATION_FAILED',
        'Media generation did not complete safely.',
        job.attempts < job.maximum_attempts
      )
    );
  }

  private async loadStoryData(
    storyId: string,
    context: WonderRequestContext
  ): Promise<Result<StoryMediaContext>> {
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id',$1,true)", [context.tenant.tenantId]);
      const story = await client.query<{ title: string }>(
        `SELECT title FROM story.published_stories WHERE id=$1 AND status='published'`,
        [storyId]
      );
      const characters = await client.query<{
        character_id: string;
        name: string;
        visual_continuity: string;
      }>(
        `SELECT character_id,name,visual_continuity FROM story.story_characters
         WHERE story_id=$1 ORDER BY character_id`,
        [storyId]
      );
      const pages = await client.query<{
        page_number: number;
        text: string;
        scene_description: string;
      }>(
        `SELECT page_number,text,scene_description FROM story.story_pages
         WHERE story_id=$1 ORDER BY page_number`,
        [storyId]
      );
      await client.query('COMMIT');
      if (!story.rows[0]) return err(wonderError('STORY_NOT_FOUND', 'Published story was not found.'));
      return ok({
        title: story.rows[0].title,
        coverScene: pages.rows.map(page => page.scene_description).join(' ').slice(0, 600),
        characters: characters.rows.map(character => ({
          characterId: character.character_id,
          name: character.name,
          visualContinuity: character.visual_continuity
        })),
        pages: pages.rows.map(page => ({
          pageNumber: page.page_number,
          text: page.text,
          sceneDescription: page.scene_description
        }))
      });
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
      return err(wonderError('DATABASE_UNAVAILABLE', 'Story media context could not be loaded.', true));
    } finally {
      client.release();
    }
  }

  private persistGenomes(
    storyId: string,
    genomes: ReturnType<CharacterContinuityEngine['create']>[],
    context: WonderRequestContext
  ): Promise<Result<void>> {
    return this.uow.execute(context, async tx => {
      for (const genome of genomes) {
        await tx.database.query(
          `INSERT INTO story.character_visual_profiles(
             id,tenant_id,story_id,character_id,genome,genome_version,approved_at)
           VALUES($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT(story_id,character_id)
           DO UPDATE SET genome=EXCLUDED.genome,genome_version=EXCLUDED.genome_version,
             approved_at=EXCLUDED.approved_at`,
          [
            this.ids.next('cvisual'),
            context.tenant.tenantId,
            storyId,
            genome.characterId,
            genome,
            genome.version,
            this.clock.now()
          ]
        );
      }
      return ok(undefined);
    });
  }

  private async statusWithinTx(
    storyId: string,
    db: Pick<TenantSession, 'query'>
  ): Promise<StoryMediaStatusView> {
    const result = await db.query<MediaJobRow>(
      `SELECT id,story_id,child_id,role,page_number,status,provider_id,asset_id,
         failure_reason_codes,maximum_cost_usd,cost_usd,attempts,maximum_attempts,lease_expires_at
       FROM media.jobs WHERE story_id=$1 ORDER BY role,page_number NULLS FIRST`,
      [storyId]
    );
    const jobs = result.rows.map(toJobView);
    const statuses = jobs.map(job => job.status);
    const overallStatus: StoryMediaStatus =
      statuses.length === 0
        ? 'not_requested'
        : statuses.every(status => status === 'ready')
          ? 'ready'
          : statuses.some(status => status === 'processing')
            ? 'processing'
            : statuses.some(status => status === 'queued')
              ? 'queued'
              : statuses.some(status => status === 'ready')
                ? 'partial'
                : statuses.every(status => status === 'cancelled')
                  ? 'cancelled'
                  : 'failed';
    return { storyId, overallStatus, jobs };
  }

  private event(
    eventName: string,
    aggregateType: string,
    aggregateId: string,
    context: WonderRequestContext,
    payload: Record<string, unknown>,
    privacyClass: PrivacyClass = 'family_private'
  ): PendingEvent {
    const now = this.clock.now().toISOString();
    return {
      eventId: asEventId(this.ids.next('evt')),
      eventName,
      eventVersion: 1,
      aggregateType,
      aggregateId,
      aggregateVersion: 1,
      tenantId: context.tenant.tenantId,
      ownerType: 'family',
      ownerId: context.tenant.tenantId,
      actorId: context.actor.actorId,
      actorType: context.actor.actorType,
      requestId: context.requestId,
      correlationId: context.correlationId,
      purposeCode: context.purposeCode,
      privacyClass,
      occurredAt: now,
      recordedAt: now,
      payload
    };
  }
}

function budgetFor(
  role: StoryMediaRole,
  budgets: { coverUsd: number; pageImageUsd: number; narrationUsd: number }
): number {
  return role === 'cover'
    ? budgets.coverUsd
    : role === 'page_scene'
      ? budgets.pageImageUsd
      : budgets.narrationUsd;
}

function toJobView(row: MediaJobRow): StoryMediaJobView {
  return {
    jobId: row.id,
    storyId: row.story_id,
    role: row.role,
    ...(row.page_number !== null ? { pageNumber: row.page_number } : {}),
    status: row.status,
    ...(row.provider_id ? { providerId: row.provider_id } : {}),
    ...(row.asset_id ? { assetId: row.asset_id } : {}),
    failureReasonCodes: row.failure_reason_codes ?? [],
    costUsd: Number(row.cost_usd)
  };
}

function deterministicId(prefix: string, value: string): string {
  return `${prefix}_${createHash('sha256').update(value).digest('hex').slice(0, 24)}`;
}

function validateMedia(
  content: Uint8Array,
  contentType: string,
  role: StoryMediaRole
): Result<void> {
  if (content.byteLength === 0 || content.byteLength > 10_000_000) {
    return err(wonderError('MEDIA_ASSET_REJECTED', 'Media size failed validation.'));
  }
  if (role === 'narration_manifest' && contentType !== 'application/json') {
    return err(wonderError('MEDIA_ASSET_REJECTED', 'Narration manifest type is invalid.'));
  }
  if (role !== 'narration_manifest' && !contentType.startsWith('image/')) {
    return err(wonderError('MEDIA_ASSET_REJECTED', 'Image media type is invalid.'));
  }
  const text = new TextDecoder().decode(content.slice(0, 4_000)).toLowerCase();
  if (text.includes('<script') || text.includes('javascript:')) {
    return err(wonderError('MEDIA_ASSET_REJECTED', 'Executable media content was rejected.'));
  }
  return ok(undefined);
}

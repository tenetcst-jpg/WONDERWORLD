import { createHash } from 'node:crypto';
import type { Clock } from '@wonder/clock';
import type { PrivacyClass } from '@wonder/contracts';
import { hashRequest, type PostgresUnitOfWork, type WonderDatabase } from '@wonder/database';
import type { PendingEvent } from '@wonder/event-contracts';
import { asEventId, type IdGenerator } from '@wonder/identifiers';
import type { WonderRequestContext } from '@wonder/identity-context';
import { err, ok, wonderError, type Result } from '@wonder/result-types';
import { fromContext, type AuditWriter } from '@wonder/security-audit';
import { FeedbackNormalizer } from './feedback.js';
import type {
  DictionaryCardView,
  OfflineStoryManifest,
  ReadingSessionView,
  StartReadingInput,
  SubmitStoryFeedbackInput
} from './types.js';

interface ReadingSessionRow {
  id: string;
  child_id: string;
  story_id: string;
  status: 'active' | 'completed' | 'closed';
  current_page: number;
  settings: ReadingSessionView['settings'];
  started_at: Date;
  completed_at: Date | null;
}

export class ReadingExperienceService {
  private readonly normalizer: FeedbackNormalizer;

  constructor(
    private readonly db: WonderDatabase,
    private readonly uow: PostgresUnitOfWork,
    private readonly audit: AuditWriter,
    private readonly ids: IdGenerator,
    private readonly clock: Clock
  ) {
    this.normalizer = new FeedbackNormalizer(ids);
  }

  async start(input: StartReadingInput, context: WonderRequestContext): Promise<Result<ReadingSessionView>> {
    if (input.settings.fontScale < 0.8 || input.settings.fontScale > 2.5) {
      return err(wonderError('SCHEMA_INVALID', 'Reader font scale is outside the supported range.'));
    }
    const requestHash = hashRequest(input);
    const sessionId = deterministicId('read', `${context.tenant.tenantId}:${context.actor.actorId}:${input.idempotencyKey}`);
    return this.uow.execute(context, async tx => {
      await tx.database.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `StartReadingSession:${context.tenant.tenantId}:${context.actor.actorId}:${input.idempotencyKey}`
      ]);
      const prior = await tx.database.query<{ request_hash: string; response_reference: unknown }>(
        `SELECT request_hash,response_reference FROM platform.idempotency_records
         WHERE tenant_id=$1 AND actor_id=$2 AND operation_name='StartReadingSession'
           AND idempotency_key=$3 AND expires_at>now()`,
        [context.tenant.tenantId, context.actor.actorId, input.idempotencyKey]
      );
      if (prior.rows[0]) {
        if (prior.rows[0].request_hash !== requestHash) {
          return err(wonderError('IDEMPOTENCY_CONFLICT', 'This reading-session key was already used for different settings.'));
        }
        const existing = await tx.database.query<ReadingSessionRow>(
          `SELECT id,child_id,story_id,status,current_page,settings,started_at,completed_at
           FROM reading.sessions WHERE id=$1`,
          [sessionId]
        );
        if (!existing.rows[0]) {
          return err(wonderError('VERSION_CONFLICT', 'Stored reading-session result is incomplete.', true));
        }
        return ok(toView(existing.rows[0]));
      }
      const story = await tx.database.query<{ id: string; child_id: string }>(
        `SELECT id,child_id FROM story.published_stories WHERE id=$1 AND child_id=$2`,
        [input.storyId, input.childId]
      );
      if (!story.rows[0]) return err(wonderError('STORY_NOT_FOUND', 'Published story was not found.'));
      const now = this.clock.now();
      await tx.database.query(
        `INSERT INTO reading.sessions(id,tenant_id,child_id,story_id,actor_id,status,current_page,settings,request_hash,started_at,updated_at)
         VALUES($1,$2,$3,$4,$5,'active',1,$6,$7,$8,$8)`,
        [sessionId, context.tenant.tenantId, input.childId, input.storyId, context.actor.actorId, input.settings, requestHash, now]
      );
      tx.addEvent(this.event('StoryReadingStarted', 'ReadingSession', sessionId, context, { sessionId, storyId: input.storyId, childId: input.childId, mode: input.settings.mode }));
      await this.audit.write(fromContext(context, {
        id: this.ids.next('audit'), eventType: 'StoryReadingStarted', action: 'reading.session.start', resourceType: 'story', resourceId: input.storyId,
        result: 'completed', reasonCodes: [], occurredAt: now.toISOString()
      }), tx.database);
      await tx.saveIdempotency({ id: this.ids.next('idem'), operationName: 'StartReadingSession', key: input.idempotencyKey, requestHash, status: 'completed', response: { sessionId }, expiresAt: new Date(now.getTime() + 30 * 86_400_000) });
      return ok({ sessionId, childId: input.childId, storyId: input.storyId, status: 'active', currentPage: 1, startedAt: now.toISOString(), settings: input.settings });
    });
  }

  async recordEvent(sessionId: string, eventType: 'page_viewed' | 'word_opened' | 'pronunciation_played' | 'completed' | 'closed', payload: Record<string, unknown>, context: WonderRequestContext): Promise<Result<ReadingSessionView>> {
    return this.uow.execute(context, async tx => {
      const result = await tx.database.query<ReadingSessionRow>(
        `SELECT id,child_id,story_id,status,current_page,settings,started_at,completed_at FROM reading.sessions WHERE id=$1 FOR UPDATE`, [sessionId]
      );
      const session = result.rows[0];
      if (!session) return err(wonderError('READING_SESSION_NOT_FOUND', 'Reading session was not found.'));
      const page = eventType === 'page_viewed' && typeof payload.pageNumber === 'number' ? Math.max(1, Math.floor(payload.pageNumber)) : session.current_page;
      const nextStatus = eventType === 'completed' ? 'completed' : eventType === 'closed' ? 'closed' : session.status;
      const now = this.clock.now();
      await tx.database.query(
        `INSERT INTO reading.events(id,tenant_id,session_id,child_id,story_id,event_type,page_number,payload,occurred_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [this.ids.next('revent'), context.tenant.tenantId, sessionId, session.child_id, session.story_id, eventType, page, payload, now]
      );
      await tx.database.query(
        `UPDATE reading.sessions SET status=$2,current_page=$3,completed_at=CASE WHEN $2='completed' THEN COALESCE(completed_at,$4) ELSE completed_at END,updated_at=$4 WHERE id=$1`,
        [sessionId, nextStatus, page, now]
      );
      tx.addEvent(this.event(eventName(eventType), 'ReadingSession', sessionId, context, { sessionId, storyId: session.story_id, childId: session.child_id, pageNumber: page }));
      return ok({
        sessionId, childId: session.child_id, storyId: session.story_id, status: nextStatus, currentPage: page,
        startedAt: session.started_at.toISOString(), ...(nextStatus === 'completed' ? { completedAt: (session.completed_at ?? now).toISOString() } : {}), settings: session.settings
      });
    });
  }

  async dictionaryCard(storyId: string, pageNumber: number, annotationId: string, context: WonderRequestContext): Promise<Result<DictionaryCardView>> {
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id',$1,true)", [context.tenant.tenantId]);
      const page = await client.query<{ vocabulary_annotations: Array<Record<string, unknown>> }>(
        `SELECT vocabulary_annotations FROM story.story_pages p JOIN story.published_stories s ON s.id=p.story_id
         WHERE p.story_id=$1 AND p.page_number=$2`, [storyId, pageNumber]
      );
      await client.query('COMMIT');
      const annotations = page.rows[0]?.vocabulary_annotations ?? [];
      const annotation = annotations.find(item => item.annotationId === annotationId);
      if (!annotation) return err(wonderError('DICTIONARY_ENTRY_NOT_FOUND', 'This word is not available in the downloaded dictionary pack.'));
      const card: DictionaryCardView = {
        annotationId: String(annotation.annotationId), surface: String(annotation.surface), lemma: String(annotation.lemma),
        partOfSpeech: String(annotation.partOfSpeech), pronunciation: String(annotation.pronunciation), meaning: String(annotation.meaning),
        pageNumber, storyId, dictionaryPackVersion: String(annotation.dictionaryPackVersion),
        ...(typeof annotation.example === 'string' ? { example: annotation.example } : {})
      };
      return ok(card);
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
      return err(wonderError('DATABASE_UNAVAILABLE', 'Dictionary card could not be loaded.', true));
    } finally { client.release(); }
  }

  async markWordKnown(childId: string, lemma: string, context: WonderRequestContext): Promise<Result<{ childId: string; lemma: string; status: 'known' }>> {
    const normalized = lemma.trim().toLocaleLowerCase('en');
    if (!normalized || normalized.length > 100) return err(wonderError('SCHEMA_INVALID', 'Word is invalid.'));
    return this.uow.execute(context, async tx => {
      const now = this.clock.now();
      await tx.database.query(
        `INSERT INTO reading.known_words(id,tenant_id,child_id,lemma,status,source,last_confirmed_at,created_at)
         VALUES($1,$2,$3,$4,'known','child_explicit',$5,$5)
         ON CONFLICT(child_id,lemma) DO UPDATE SET status='known',source='child_explicit',last_confirmed_at=EXCLUDED.last_confirmed_at`,
        [this.ids.next('known'), context.tenant.tenantId, childId, normalized, now]
      );
      tx.addEvent(this.event('VocabularyWordKnown', 'ChildVocabulary', childId, context, { childId, lemma: normalized }));
      return ok({ childId, lemma: normalized, status: 'known' });
    });
  }

  async submitFeedback(input: SubmitStoryFeedbackInput, context: WonderRequestContext): Promise<Result<{ feedbackId: string; evidenceIds: string[]; acknowledgement: string }>> {
    if (input.source === 'child' && !input.childChoice) return err(wonderError('FEEDBACK_INVALID', 'Choose one feedback option.'));
    const requestHash = hashRequest(input);
    const feedbackId = deterministicId('feedback', `${context.tenant.tenantId}:${context.actor.actorId}:${input.idempotencyKey}`);
    const evidence = this.normalizer.normalize(input, this.clock.now());
    return this.uow.execute(context, async tx => {
      await tx.database.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `SubmitStoryFeedback:${context.tenant.tenantId}:${context.actor.actorId}:${input.idempotencyKey}`
      ]);
      const prior = await tx.database.query<{ request_hash: string; response_reference: unknown }>(
        `SELECT request_hash,response_reference FROM platform.idempotency_records
         WHERE tenant_id=$1 AND actor_id=$2 AND operation_name='SubmitStoryFeedback'
           AND idempotency_key=$3 AND expires_at>now()`,
        [context.tenant.tenantId, context.actor.actorId, input.idempotencyKey]
      );
      if (prior.rows[0]) {
        if (prior.rows[0].request_hash !== requestHash) {
          return err(wonderError('IDEMPOTENCY_CONFLICT', 'This feedback key was already used for different feedback.'));
        }
        return ok({ feedbackId, evidenceIds: [], acknowledgement: 'Thank you for telling WonderNest honestly.' });
      }
      const story = await tx.database.query<{ id: string }>(`SELECT id FROM story.published_stories WHERE id=$1 AND child_id=$2`, [input.storyId, input.childId]);
      if (!story.rows[0]) return err(wonderError('STORY_NOT_FOUND', 'Published story was not found.'));
      const now = this.clock.now();
      await tx.database.query(
        `INSERT INTO reading.feedback(id,tenant_id,child_id,story_id,session_id,actor_id,source,child_choice,parent_ratings,correction,report_unsafe,request_hash,created_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT(id) DO NOTHING`,
        [feedbackId, context.tenant.tenantId, input.childId, input.storyId, input.sessionId ?? null, context.actor.actorId, input.source, input.childChoice ?? null, input.parentRatings ?? {}, input.correction ?? null, input.reportUnsafe ?? false, requestHash, now]
      );
      for (const item of evidence) {
        await tx.database.query(
          `INSERT INTO evaluation.normalized_evidence(id,tenant_id,child_id,story_id,source,observation,confidence,alternative_explanations,candidate_effects,status,valid_until,created_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [item.evidenceId, context.tenant.tenantId, item.childId, item.storyId, item.source, item.observation, item.confidence, item.alternativeExplanations, item.candidateEffects, item.status, item.validUntil ? new Date(item.validUntil) : null, now]
        );
      }
      tx.addEvent(this.event('StoryFeedbackSubmitted', 'StoryFeedback', feedbackId, context, { feedbackId, childId: input.childId, storyId: input.storyId, source: input.source, evidenceIds: evidence.map(item => item.evidenceId), safetyReviewRequired: Boolean(input.reportUnsafe) }));
      await tx.saveIdempotency({ id: this.ids.next('idem'), operationName: 'SubmitStoryFeedback', key: input.idempotencyKey, requestHash, status: 'completed', response: { feedbackId }, expiresAt: new Date(now.getTime() + 90 * 86_400_000) });
      return ok({ feedbackId, evidenceIds: evidence.map(item => item.evidenceId), acknowledgement: 'Thank you for telling WonderNest honestly.' });
    });
  }

  async offlineManifest(storyId: string, childId: string, context: WonderRequestContext): Promise<Result<OfflineStoryManifest>> {
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id',$1,true)", [context.tenant.tenantId]);
      const story = await client.query<{ id: string; child_id: string; title: string; version: number; published_at: Date }>(
        `SELECT id,child_id,title,version,published_at FROM story.published_stories WHERE id=$1 AND child_id=$2`, [storyId, childId]
      );
      if (!story.rows[0]) { await client.query('ROLLBACK'); return err(wonderError('STORY_NOT_FOUND', 'Published story was not found.')); }
      const pages = await client.query<{ page_number: number; text: string; vocabulary_annotations: unknown[] }>(
        `SELECT page_number,text,vocabulary_annotations FROM story.story_pages WHERE story_id=$1 ORDER BY page_number`, [storyId]
      );
      const media = await client.query<{ role: string; asset_id: string; status: string; public_url: string | null; checksum: string | null }>(
        `SELECT role,asset_id,status,public_url,checksum FROM media.story_links WHERE story_id=$1 AND status IN ('ready','partial') ORDER BY role`, [storyId]
      ).catch(() => ({ rows: [] as Array<{ role: string; asset_id: string; status: string; public_url: string | null; checksum: string | null }> }));
      await client.query('COMMIT');
      const row = story.rows[0];
      const content = { storyId, version: row.version, pages: pages.rows.map(p => [p.page_number, p.text]) };
      return ok({
        manifestVersion: 1, storyId, childId, title: row.title, storyVersion: row.version,
        cacheKey: `story:${storyId}:v${row.version}:${createHash('sha256').update(JSON.stringify(content)).digest('hex').slice(0, 16)}`,
        generatedAt: this.clock.now().toISOString(),
        pages: pages.rows.map(page => ({ pageNumber: page.page_number, text: page.text, vocabularyAnnotations: page.vocabulary_annotations })),
        media: media.rows.map(item => ({ role: item.role, assetId: item.asset_id, status: item.status, ...(item.public_url ? { url: item.public_url } : {}), ...(item.checksum ? { checksum: item.checksum } : {}) }))
      });
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
      return err(wonderError('DATABASE_UNAVAILABLE', 'Offline story manifest could not be prepared.', true));
    } finally { client.release(); }
  }

  private event(eventName: string, aggregateType: string, aggregateId: string, context: WonderRequestContext, payload: Record<string, unknown>, privacyClass: PrivacyClass = 'family_private'): PendingEvent {
    const now = this.clock.now().toISOString();
    return { eventId: asEventId(this.ids.next('evt')), eventName, eventVersion: 1, aggregateType, aggregateId, aggregateVersion: 1, tenantId: context.tenant.tenantId, ownerType: 'family', ownerId: context.tenant.tenantId, actorId: context.actor.actorId, actorType: context.actor.actorType, requestId: context.requestId, correlationId: context.correlationId, purposeCode: context.purposeCode, privacyClass, occurredAt: now, recordedAt: now, payload };
  }
}

function toView(row: ReadingSessionRow): ReadingSessionView {
  return { sessionId: row.id, childId: row.child_id, storyId: row.story_id, status: row.status, currentPage: row.current_page, startedAt: row.started_at.toISOString(), ...(row.completed_at ? { completedAt: row.completed_at.toISOString() } : {}), settings: row.settings };
}
function eventName(type: string): string {
  return ({ page_viewed: 'StoryPageViewed', word_opened: 'DictionaryWordOpened', pronunciation_played: 'WordPronunciationPlayed', completed: 'StoryReadingCompleted', closed: 'StoryReadingClosed' } as Record<string, string>)[type] ?? 'ReadingEventRecorded';
}
function deterministicId(prefix: string, value: string): string { return `${prefix}_${createHash('sha256').update(value).digest('hex').slice(0, 24)}`; }

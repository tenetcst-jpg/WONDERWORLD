import type { Clock } from '@wonder/clock';
import type { PrivacyClass } from '@wonder/contracts';
import { hashRequest, tenantSession, type PostgresUnitOfWork, type TenantSession, type WonderDatabase } from '@wonder/database';
import type { AdaptationDecision } from '@wonder/domain-math-adaptation';
import type { GeneratedMathProblem } from '@wonder/domain-math-kernel';
import type { PendingEvent } from '@wonder/event-contracts';
import { asEventId, type IdGenerator } from '@wonder/identifiers';
import type { WonderRequestContext } from '@wonder/identity-context';
import { err, ok, wonderError, type Result } from '@wonder/result-types';
import { fromContext, type AuditWriter } from '@wonder/security-audit';
import { compileMathTeachingLesson } from './compiler.js';
import { transitionProfessorCog } from './professor-cog.js';
import { projectMathTeachingLesson } from './projection.js';
import type {
  CreateMathTeachingLessonInput,
  MathTeachingLesson,
  PublicMathTeachingLesson,
  RecordMathTeachingEventInput,
  TeachingRepresentation
} from './types.js';
import { validateMathTeachingLesson } from './validation.js';

interface ProblemRow { problem_set_id: string; child_id: string; problem: GeneratedMathProblem; }
interface LessonRow { lesson: MathTeachingLesson; created_at: Date; request_hash: string; }

export class MathTeachingService {
  constructor(
    private readonly database: WonderDatabase,
    private readonly uow: PostgresUnitOfWork,
    private readonly audit: AuditWriter,
    private readonly ids: IdGenerator,
    private readonly clock: Clock
  ) {}

  async create(
    input: CreateMathTeachingLessonInput,
    context: WonderRequestContext
  ): Promise<Result<PublicMathTeachingLesson>> {
    const requestHash = hashRequest(input);
    return this.uow.execute(context, async tx => {
      await tx.database.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `MathTeaching:${context.tenant.tenantId}:${context.actor.actorId}:${input.idempotencyKey}`
      ]);
      const prior = await tx.database.query<LessonRow>(
        `SELECT lesson,created_at,request_hash FROM math.teaching_lessons
         WHERE tenant_id=$1 AND actor_id=$2 AND idempotency_key=$3`,
        [context.tenant.tenantId, context.actor.actorId, input.idempotencyKey]
      );
      if (prior.rows[0]) {
        if (prior.rows[0].request_hash !== requestHash) {
          return err(wonderError('IDEMPOTENCY_CONFLICT', 'This lesson key was already used for different settings.'));
        }
        return ok(projectMathTeachingLesson({ ...prior.rows[0].lesson, createdAt: prior.rows[0].created_at.toISOString() }));
      }

      const problemResult = await tx.database.query<ProblemRow>(
        `SELECT p.problem_set_id,p.child_id,p.problem
         FROM math.problem_items p
         WHERE p.id=$1 AND p.problem_set_id=$2 AND p.child_id=$3`,
        [input.problemId, input.problemSetId, input.childId]
      );
      const row = problemResult.rows[0];
      if (!row) return err(wonderError('MATH_PROBLEM_NOT_FOUND', 'The mathematics problem was not found.'));

      let adaptation: AdaptationDecision | undefined;
      if (input.adaptationDecisionId) {
        const decisionResult = await tx.database.query<{ decision: AdaptationDecision }>(
          `SELECT decision FROM math.adaptation_decisions WHERE id=$1 AND child_id=$2`,
          [input.adaptationDecisionId, input.childId]
        );
        adaptation = decisionResult.rows[0]?.decision;
      }

      const lessonId = this.ids.next('mlesson');
      const lesson = compileMathTeachingLesson({
        lessonId,
        childId: input.childId,
        problemSetId: input.problemSetId,
        problem: row.problem,
        ...(input.requestedRepresentation ? { requestedRepresentation: input.requestedRepresentation } : {}),
        ...(adaptation ? { adaptationPreference: adaptation.representationPreference, adaptationReasonCodes: adaptation.reasonCodes } : {})
      });
      const report = validateMathTeachingLesson(lesson);
      if (!report.valid) {
        return err(wonderError('MATH_TEACHING_PLAN_INVALID', 'The visual lesson failed deterministic quality validation.'));
      }

      await tx.database.query(
        `INSERT INTO math.teaching_lessons(
           id,tenant_id,actor_id,child_id,problem_set_id,problem_id,concept_id,active_representation,
           unlock_level,professor_state,lesson,compiler_version,content_hash,idempotency_key,request_hash,created_at,updated_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$16)`,
        [
          lessonId, context.tenant.tenantId, context.actor.actorId, input.childId, input.problemSetId,
          input.problemId, row.problem.conceptId, lesson.activeRepresentation, lesson.unlockLevel,
          lesson.professor.state, lesson, lesson.compilerVersion, lesson.contentHash, input.idempotencyKey,
          requestHash, this.clock.now()
        ]
      );
      tx.addEvent(this.event('MathTeachingLessonCreated', 'MathTeachingLesson', lessonId, context, {
        lessonId, childId: input.childId, problemId: input.problemId,
        conceptId: row.problem.conceptId, representation: lesson.activeRepresentation
      }));
      await this.audit.write(fromContext(context, {
        id: this.ids.next('audit'), eventType: 'MathTeachingLessonCreated', action: 'math.teaching.create',
        resourceType: 'math_teaching_lesson', resourceId: lessonId, result: 'completed', reasonCodes: [],
        occurredAt: this.clock.now().toISOString()
      }), tx.database);
      await tx.saveIdempotency({
        id: this.ids.next('idem'), operationName: 'CreateMathTeachingLesson', key: input.idempotencyKey,
        requestHash, status: 'completed', response: { lessonId },
        expiresAt: new Date(this.clock.now().getTime() + 30 * 86_400_000)
      });
      return ok(projectMathTeachingLesson({ ...lesson, createdAt: this.clock.now().toISOString() }));
    });
  }

  async get(lessonId: string, childId: string, context: WonderRequestContext): Promise<Result<PublicMathTeachingLesson>> {
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id',$1,true)", [context.tenant.tenantId]);
      const result = await tenantSession(client).query<LessonRow>(
        `SELECT lesson,created_at,request_hash FROM math.teaching_lessons WHERE id=$1 AND child_id=$2`,
        [lessonId, childId]
      );
      await client.query('COMMIT');
      const row = result.rows[0];
      return row
        ? ok(projectMathTeachingLesson({ ...row.lesson, createdAt: row.created_at.toISOString() }))
        : err(wonderError('MATH_TEACHING_LESSON_NOT_FOUND', 'The visual mathematics lesson was not found.'));
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
      return err(wonderError('DATABASE_UNAVAILABLE', 'The visual mathematics lesson could not be loaded.', true));
    } finally {
      client.release();
    }
  }

  async recordEvent(
    input: RecordMathTeachingEventInput,
    context: WonderRequestContext
  ): Promise<Result<PublicMathTeachingLesson>> {
    const requestHash = hashRequest(input);
    return this.uow.execute(context, async tx => {
      await tx.database.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `MathTeachingEvent:${context.tenant.tenantId}:${input.lessonId}`
      ]);
      const existing = await tx.database.query<{ request_hash: string }>(
        `SELECT request_hash FROM math.teaching_events
         WHERE tenant_id=$1 AND actor_id=$2 AND idempotency_key=$3`,
        [context.tenant.tenantId, context.actor.actorId, input.idempotencyKey]
      );
      if (existing.rows[0] && existing.rows[0].request_hash !== requestHash) {
        return err(wonderError('IDEMPOTENCY_CONFLICT', 'This lesson event key was already used for a different event.'));
      }

      const rows = await tx.database.query<LessonRow & { id: string }>(
        `SELECT id,lesson,created_at,request_hash FROM math.teaching_lessons
         WHERE id=$1 AND child_id=$2 FOR UPDATE`,
        [input.lessonId, input.childId]
      );
      const row = rows.rows[0];
      if (!row) return err(wonderError('MATH_TEACHING_LESSON_NOT_FOUND', 'The visual mathematics lesson was not found.'));
      if (existing.rows[0]) return ok(projectMathTeachingLesson({ ...row.lesson, createdAt: row.created_at.toISOString() }));

      const eventValidation = await validateTeachingEvent(input, row.lesson, tx.database);
      if (!eventValidation.ok) return eventValidation;

      const transition = transitionProfessorCog(row.lesson, input.eventType);
      const updated: MathTeachingLesson = {
        ...row.lesson,
        professor: transition.professor,
        unlockLevel: transition.unlockLevel,
        activeRepresentation: transition.activeRepresentation
      };
      const eventId = this.ids.next('mtevent');
      await tx.database.query(
        `INSERT INTO math.teaching_events(
           id,tenant_id,actor_id,child_id,lesson_id,event_type,scene_id,answer_check_id,
           representation,unlock_level,professor_state,reason_codes,idempotency_key,request_hash,occurred_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [eventId, context.tenant.tenantId, context.actor.actorId, input.childId, input.lessonId,
          input.eventType, input.sceneId ?? null, input.answerCheckId ?? null, updated.activeRepresentation,
          updated.unlockLevel, updated.professor.state, transition.reasonCodes, input.idempotencyKey,
          requestHash, this.clock.now()]
      );
      await tx.database.query(
        `UPDATE math.teaching_lessons SET lesson=$1,active_representation=$2,unlock_level=$3,
           professor_state=$4,updated_at=$5 WHERE id=$6`,
        [updated, updated.activeRepresentation, updated.unlockLevel, updated.professor.state, this.clock.now(), input.lessonId]
      );
      tx.addEvent(this.event('MathTeachingEventRecorded', 'MathTeachingLesson', input.lessonId, context, {
        eventId, lessonId: input.lessonId, childId: input.childId, eventType: input.eventType,
        representation: updated.activeRepresentation, unlockLevel: updated.unlockLevel
      }));
      await this.audit.write(fromContext(context, {
        id: this.ids.next('audit'), eventType: 'MathTeachingEventRecorded', action: 'math.teaching.event',
        resourceType: 'math_teaching_lesson', resourceId: input.lessonId, result: 'completed', reasonCodes: [],
        occurredAt: this.clock.now().toISOString()
      }), tx.database);
      return ok(projectMathTeachingLesson({ ...updated, createdAt: row.created_at.toISOString() }));
    });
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
      ownerId: String(context.tenant.tenantId),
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

export function isTeachingRepresentation(value: string): value is TeachingRepresentation {
  return ['counters','number_line','ten_frame','equal_groups','array','place_value_blocks','fraction_bar','clock','coins','measurement','shape_lab','bar_chart','symbolic'].includes(value);
}

const SCENE_ACCESS_LEVEL = { initial: 0, hint_1: 1, hint_2: 2, worked_solution: 3 } as const;

async function validateTeachingEvent(
  input: RecordMathTeachingEventInput,
  lesson: MathTeachingLesson,
  database: Pick<TenantSession, 'query'>
): Promise<Result<void>> {
  if (input.eventType === 'scene_viewed') {
    if (!input.sceneId) {
      return err(wonderError('MATH_TEACHING_EVENT_INVALID', 'A viewed scene must include its scene ID.'));
    }
    const activeTrack = lesson.tracks.find(track => track.representation === lesson.activeRepresentation);
    const scene = activeTrack?.scenes.find(candidate => candidate.sceneId === input.sceneId);
    if (!scene || SCENE_ACCESS_LEVEL[scene.access] > lesson.unlockLevel) {
      return err(wonderError('MATH_TEACHING_EVENT_INVALID', 'That scene is not currently available in this lesson.'));
    }
  }

  if (input.eventType === 'answer_correct' || input.eventType === 'answer_incorrect') {
    if (!input.answerCheckId) {
      return err(wonderError('MATH_TEACHING_EVENT_INVALID', 'Answer events require a verified mathematics answer reference.'));
    }
    const answer = await database.query<{ is_correct: boolean }>(
      `SELECT is_correct FROM math.answer_checks
       WHERE id=$1 AND child_id=$2 AND problem_id=$3`,
      [input.answerCheckId, input.childId, lesson.problemId]
    );
    const verified = answer.rows[0];
    if (!verified || verified.is_correct !== (input.eventType === 'answer_correct')) {
      return err(wonderError('MATH_TEACHING_EVENT_INVALID', 'The lesson event does not match the verified mathematics answer.'));
    }
  }

  if (input.eventType === 'lesson_completed' && lesson.professor.state !== 'celebrate') {
    return err(wonderError('MATH_TEACHING_EVENT_INVALID', 'The lesson can finish only after a verified correct answer.'));
  }
  if (input.eventType === 'lesson_resumed' && lesson.professor.state !== 'paused') {
    return err(wonderError('MATH_TEACHING_EVENT_INVALID', 'Only a paused lesson can be resumed.'));
  }

  return ok(undefined);
}

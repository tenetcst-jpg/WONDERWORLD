import type { Clock } from '@wonder/clock';
import type { PrivacyClass } from '@wonder/contracts';
import { hashRequest, tenantSession, type PostgresUnitOfWork, type TenantSession, type WonderDatabase } from '@wonder/database';
import type { PendingEvent } from '@wonder/event-contracts';
import { asEventId, type IdGenerator } from '@wonder/identifiers';
import type { WonderRequestContext } from '@wonder/identity-context';
import { err, ok, wonderError, type Result } from '@wonder/result-types';
import { fromContext, type AuditWriter } from '@wonder/security-audit';
import { generateMathProblemSet } from './generators.js';
import { deterministicId, stableHash } from './random.js';
import { verifyMathAnswer } from './verification.js';
import type {
  GenerateMathProblemSetInput,
  GeneratedMathProblem,
  GeneratedMathProblemSet,
  MathAnswerCheck,
  PublicMathProblem,
  PublicMathProblemSet,
  VerifyMathAnswerInput
} from './types.js';

interface ProblemSetRow {
  id: string;
  child_id: string;
  age_band: PublicMathProblemSet['ageBand'];
  concept_ids: PublicMathProblemSet['conceptIds'];
  difficulty: PublicMathProblemSet['difficulty'];
  generator_version: string;
  content_hash: string;
  created_at: Date;
}

interface ProblemItemRow {
  problem: GeneratedMathProblem;
}

export class MathKernelService {
  generate(input: GenerateMathProblemSetInput): Result<GeneratedMathProblemSet> {
    return generateMathProblemSet(input);
  }

  verify(problem: GeneratedMathProblem, input: VerifyMathAnswerInput): Result<MathAnswerCheck> {
    return verifyMathAnswer(problem, input.submittedAnswer, input.revealSolution);
  }

  publicProjection(problemSet: GeneratedMathProblemSet): PublicMathProblemSet {
    return toPublicSet(problemSet);
  }
}

export class MathPracticeService {
  private readonly kernel = new MathKernelService();

  constructor(
    private readonly database: WonderDatabase,
    private readonly uow: PostgresUnitOfWork,
    private readonly audit: AuditWriter,
    private readonly ids: IdGenerator,
    private readonly clock: Clock
  ) {}

  async createProblemSet(
    input: GenerateMathProblemSetInput,
    context: WonderRequestContext
  ): Promise<Result<PublicMathProblemSet>> {
    const generated = this.kernel.generate(input);
    if (!generated.ok) return generated;
    const requestHash = hashRequest(input);
    const set = generated.value;

    return this.uow.execute(context, async tx => {
      await tx.database.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `CreateMathProblemSet:${context.tenant.tenantId}:${context.actor.actorId}:${input.idempotencyKey}`
      ]);
      const prior = await tx.database.query<{ request_hash: string; response_reference: { problemSetId?: string } | null }>(
        `SELECT request_hash,response_reference FROM platform.idempotency_records
         WHERE tenant_id=$1 AND actor_id=$2 AND operation_name='CreateMathProblemSet'
           AND idempotency_key=$3 AND expires_at>now()`,
        [context.tenant.tenantId, context.actor.actorId, input.idempotencyKey]
      );
      if (prior.rows[0]) {
        if (prior.rows[0].request_hash !== requestHash) {
          return err(wonderError('IDEMPOTENCY_CONFLICT', 'This mathematics problem-set key was already used for different settings.'));
        }
        const existingId = prior.rows[0].response_reference?.problemSetId ?? set.problemSetId;
        return this.readProblemSetInTransaction(existingId, input.childId, tx.database);
      }

      const child = await tx.database.query<{ version: number; age_band: GenerateMathProblemSetInput['ageBand'] }>(
        `SELECT p.version,p.age_band
         FROM family.children c JOIN family.child_profiles p ON p.child_id=c.id
         WHERE c.id=$1 AND c.status='active' AND c.deleted_at IS NULL`,
        [input.childId]
      );
      const profile = child.rows[0];
      if (!profile) return err(wonderError('CHILD_NOT_FOUND', 'Child profile was not found.'));
      if (profile.version !== input.expectedChildProfileVersion) {
        return err(wonderError('VERSION_CONFLICT', 'Child profile changed before the mathematics set was created.'));
      }
      if (profile.age_band !== input.ageBand) {
        return err(wonderError('MATH_PROBLEM_INVALID', 'The requested age band does not match the current child profile.'));
      }

      const now = this.clock.now();
      await tx.database.query(
        `INSERT INTO math.problem_sets(
           id,tenant_id,child_id,actor_id,age_band,concept_ids,difficulty,seed_hash,
           generator_version,content_hash,problem_count,status,request_hash,created_at,updated_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'ready',$12,$13,$13)`,
        [
          set.problemSetId,
          context.tenant.tenantId,
          input.childId,
          context.actor.actorId,
          input.ageBand,
          input.conceptIds,
          input.difficulty,
          stableHash(input.seed),
          set.generatorVersion,
          set.contentHash,
          set.problems.length,
          requestHash,
          now
        ]
      );
      for (let sequence = 0; sequence < set.problems.length; sequence += 1) {
        const problem = set.problems[sequence]!;
        await tx.database.query(
          `INSERT INTO math.problem_items(
             id,tenant_id,problem_set_id,child_id,sequence_number,concept_id,difficulty,
             generator_id,generator_version,signature,problem,created_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [
            problem.problemId,
            context.tenant.tenantId,
            set.problemSetId,
            input.childId,
            sequence + 1,
            problem.conceptId,
            problem.difficulty,
            problem.metadata.generatorId,
            problem.metadata.generatorVersion,
            problem.signature,
            problem,
            now
          ]
        );
      }

      tx.addEvent(this.event('MathProblemSetCreated', 'MathProblemSet', set.problemSetId, context, {
        problemSetId: set.problemSetId,
        childId: input.childId,
        conceptIds: input.conceptIds,
        problemCount: set.problems.length,
        generatorVersion: set.generatorVersion,
        contentHash: set.contentHash
      }));
      await this.audit.write(fromContext(context, {
        id: this.ids.next('audit'),
        eventType: 'MathProblemSetCreated',
        action: 'math.problem-set.create',
        resourceType: 'math_problem_set',
        resourceId: set.problemSetId,
        result: 'completed',
        reasonCodes: [],
        occurredAt: now.toISOString()
      }), tx.database);
      await tx.saveIdempotency({
        id: this.ids.next('idem'),
        operationName: 'CreateMathProblemSet',
        key: input.idempotencyKey,
        requestHash,
        status: 'completed',
        response: { problemSetId: set.problemSetId },
        expiresAt: new Date(now.getTime() + 90 * 86_400_000)
      });

      return ok(toPublicSet({ ...set, createdAt: now.toISOString() }));
    });
  }

  async getProblemSet(
    problemSetId: string,
    childId: string,
    context: WonderRequestContext
  ): Promise<Result<PublicMathProblemSet>> {
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id',$1,true)", [context.tenant.tenantId]);
      const session = tenantSession(client);
      const result = await this.readProblemSetInTransaction(problemSetId, childId, session);
      await client.query('COMMIT');
      return result;
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
      return err(wonderError('DATABASE_UNAVAILABLE', 'The mathematics problem set could not be loaded.', true));
    } finally {
      client.release();
    }
  }

  async verifyAnswer(
    input: VerifyMathAnswerInput,
    context: WonderRequestContext
  ): Promise<Result<MathAnswerCheck>> {
    const requestHash = hashRequest(input);
    const checkId = deterministicId('mcheck', `${context.tenant.tenantId}:${context.actor.actorId}:${input.idempotencyKey}`);
    return this.uow.execute(context, async tx => {
      await tx.database.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `VerifyMathAnswer:${context.tenant.tenantId}:${context.actor.actorId}:${input.idempotencyKey}`
      ]);
      const prior = await tx.database.query<{ request_hash: string; response_reference: { checkId?: string } | null }>(
        `SELECT request_hash,response_reference FROM platform.idempotency_records
         WHERE tenant_id=$1 AND actor_id=$2 AND operation_name='VerifyMathAnswer'
           AND idempotency_key=$3 AND expires_at>now()`,
        [context.tenant.tenantId, context.actor.actorId, input.idempotencyKey]
      );
      if (prior.rows[0]) {
        if (prior.rows[0].request_hash !== requestHash) {
          return err(wonderError('IDEMPOTENCY_CONFLICT', 'This mathematics answer key was already used for a different answer.'));
        }
        const priorCheck = await tx.database.query<{ result: MathAnswerCheck }>(
          `SELECT result FROM math.answer_checks WHERE id=$1`,
          [prior.rows[0].response_reference?.checkId ?? checkId]
        );
        return priorCheck.rows[0]
          ? ok(priorCheck.rows[0].result)
          : err(wonderError('VERSION_CONFLICT', 'The stored mathematics answer result is incomplete.', true));
      }

      const problemResult = await tx.database.query<ProblemItemRow>(
        `SELECT i.problem
         FROM math.problem_items i JOIN math.problem_sets s ON s.id=i.problem_set_id
         WHERE i.id=$1 AND i.problem_set_id=$2 AND i.child_id=$3 AND s.status='ready'`,
        [input.problemId, input.problemSetId, input.childId]
      );
      const problem = problemResult.rows[0]?.problem;
      if (!problem) return err(wonderError('MATH_PROBLEM_NOT_FOUND', 'The mathematics problem was not found.'));
      const checked = this.kernel.verify(problem, input);
      if (!checked.ok) return checked;
      const now = this.clock.now();
      await tx.database.query(
        `INSERT INTO math.answer_checks(
           id,tenant_id,problem_set_id,problem_id,child_id,actor_id,submitted_answer,
           normalized_answer,is_correct,feedback_code,mistake,result,verifier_version,request_hash,created_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          checkId,
          context.tenant.tenantId,
          input.problemSetId,
          input.problemId,
          input.childId,
          context.actor.actorId,
          input.submittedAnswer,
          checked.value.normalizedSubmittedAnswer ?? null,
          checked.value.correct,
          checked.value.feedbackCode,
          checked.value.mistake ?? null,
          checked.value,
          checked.value.verificationVersion,
          requestHash,
          now
        ]
      );
      tx.addEvent(this.event('MathAnswerChecked', 'MathAnswerCheck', checkId, context, {
        checkId,
        problemSetId: input.problemSetId,
        problemId: input.problemId,
        childId: input.childId,
        correct: checked.value.correct,
        feedbackCode: checked.value.feedbackCode,
        mistakeCode: checked.value.mistake?.code ?? null
      }));
      await tx.saveIdempotency({
        id: this.ids.next('idem'),
        operationName: 'VerifyMathAnswer',
        key: input.idempotencyKey,
        requestHash,
        status: 'completed',
        response: { checkId },
        expiresAt: new Date(now.getTime() + 30 * 86_400_000)
      });
      return checked;
    });
  }

  private async readProblemSetInTransaction(
    problemSetId: string,
    childId: string,
    database: Pick<TenantSession, 'query'>
  ): Promise<Result<PublicMathProblemSet>> {
    const setResult = await database.query<ProblemSetRow>(
      `SELECT id,child_id,age_band,concept_ids,difficulty,generator_version,content_hash,created_at
       FROM math.problem_sets WHERE id=$1 AND child_id=$2 AND status='ready'`,
      [problemSetId, childId]
    );
    const row = setResult.rows[0];
    if (!row) return err(wonderError('MATH_PROBLEM_SET_NOT_FOUND', 'The mathematics problem set was not found.'));
    const itemResult = await database.query<ProblemItemRow>(
      `SELECT problem FROM math.problem_items WHERE problem_set_id=$1 ORDER BY sequence_number`,
      [problemSetId]
    );
    return ok({
      problemSetId: row.id,
      childId: row.child_id,
      ageBand: row.age_band,
      conceptIds: row.concept_ids,
      difficulty: row.difficulty,
      generatorVersion: row.generator_version,
      createdAt: row.created_at.toISOString(),
      problems: itemResult.rows.map(item => toPublicProblem(item.problem)),
      contentHash: row.content_hash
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

export function toPublicProblem(problem: GeneratedMathProblem): PublicMathProblem {
  return {
    problemId: problem.problemId,
    conceptId: problem.conceptId,
    ageBand: problem.ageBand,
    difficulty: problem.difficulty,
    prompt: problem.prompt,
    responseType: problem.responseType,
    options: problem.options,
    visualModels: problem.visualModels,
    ...(problem.answerSpec.kind === 'rational' && problem.answerSpec.unitId ? { unitHint: problem.answerSpec.unitId } : {})
  };
}

export function toPublicSet(problemSet: GeneratedMathProblemSet): PublicMathProblemSet {
  return {
    problemSetId: problemSet.problemSetId,
    childId: problemSet.childId,
    ageBand: problemSet.ageBand,
    conceptIds: problemSet.conceptIds,
    difficulty: problemSet.difficulty,
    generatorVersion: problemSet.generatorVersion,
    ...(problemSet.createdAt ? { createdAt: problemSet.createdAt } : {}),
    problems: problemSet.problems.map(toPublicProblem),
    contentHash: problemSet.contentHash
  };
}

import type { Clock } from '@wonder/clock';
import {
  hashRequest,
  tenantSession,
  type PostgresUnitOfWork,
  type TenantSession,
  type WonderDatabase
} from '@wonder/database';
import {
  hasMathConcept,
  type GeneratedMathProblem,
  type MathAgeBand,
  type MathConceptId,
  type MathMistakeClassification
} from '@wonder/domain-math-kernel';
import type { PendingEvent } from '@wonder/event-contracts';
import { asEventId, type IdGenerator } from '@wonder/identifiers';
import type { WonderRequestContext } from '@wonder/identity-context';
import { err, ok, wonderError, type Result } from '@wonder/result-types';
import { fromContext, type AuditWriter } from '@wonder/security-audit';
import { buildConceptSnapshot, normalizeAttempt } from './evidence.js';
import { buildMisconceptionHypotheses } from './misconception.js';
import { nextReviewAt } from './scheduler.js';
import { selectNextPractice } from './selector.js';
import { buildParentSummary } from './summary.js';
import type {
  AdaptationDecision,
  ConceptEvidenceSnapshot,
  MathematicalDnaProfile,
  MisconceptionHypothesis,
  NormalizedAttemptEvidence,
  ParentMathSummary,
  RecordAnswerEvidenceInput,
  RequestNextPracticeInput,
  ResetMathAdaptationInput
} from './types.js';

type QueryPort = Pick<TenantSession, 'query'>;

interface CheckRow {
  check_id: string;
  child_id: string;
  is_correct: boolean;
  mistake: MathMistakeClassification | null;
  created_at: Date;
  problem: GeneratedMathProblem;
}

export class MathAdaptationService {
  constructor(
    private readonly database: WonderDatabase,
    private readonly uow: PostgresUnitOfWork,
    private readonly audit: AuditWriter,
    private readonly ids: IdGenerator,
    private readonly clock: Clock
  ) {}

  async recordAnswerEvidence(
    input: RecordAnswerEvidenceInput,
    context: WonderRequestContext
  ): Promise<Result<{ evidenceId: string; snapshot: ConceptEvidenceSnapshot; decision: AdaptationDecision }>> {
    const requestHash = hashRequest(input);

    return this.uow.execute(context, async tx => {
      await tx.database.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `MathAdaptation:${context.tenant.tenantId}:${input.answerCheckId}`
      ]);

      const existing = await tx.database.query<{
        id: string;
        concept_id: MathConceptId;
        request_hash: string;
      }>(
        `SELECT id,concept_id,request_hash
         FROM math.adaptation_evidence
         WHERE answer_check_id=$1 AND child_id=$2`,
        [input.answerCheckId, input.childId]
      );
      if (existing.rows[0]) {
        if (existing.rows[0].request_hash !== requestHash) {
          return err(
            wonderError(
              'IDEMPOTENCY_CONFLICT',
              'This answer evidence was already recorded with different attempt context.'
            )
          );
        }
        const profile = await this.profileInTx(input.childId, tx.database);
        const snapshot = profile.concepts.find(
          item => item.conceptId === existing.rows[0]!.concept_id
        );
        if (!snapshot) {
          return err(
            wonderError(
              'MATH_ADAPTATION_STATE_NOT_FOUND',
              'Adaptation evidence exists but its snapshot could not be reconstructed.'
            )
          );
        }
        const currentAgeBand = await this.ageBand(input.childId, tx.database);
        if (!currentAgeBand) {
          return err(wonderError('CHILD_NOT_FOUND', 'Child profile was not found.'));
        }
        const decision = selectNextPractice({
          childId: input.childId,
          ageBand: currentAgeBand,
          requestedConceptId: snapshot.conceptId,
          snapshots: profile.concepts,
          hypotheses: profile.activeHypotheses,
          now: this.clock.now()
        });
        return ok({ evidenceId: existing.rows[0].id, snapshot, decision });
      }

      const check = await tx.database.query<CheckRow>(
        `SELECT a.id check_id,a.child_id,a.is_correct,a.mistake,a.created_at,p.problem
         FROM math.answer_checks a
         JOIN math.problem_items p ON p.id=a.problem_id AND p.tenant_id=a.tenant_id
         WHERE a.id=$1 AND a.child_id=$2`,
        [input.answerCheckId, input.childId]
      );
      const row = check.rows[0];
      if (!row) {
        return err(
          wonderError('MATH_PROBLEM_NOT_FOUND', 'The verified answer evidence was not found.')
        );
      }

      const evidenceId = this.ids.next('mev');
      const normalized = normalizeAttempt({
        evidenceId,
        answerCheckId: row.check_id,
        childId: row.child_id,
        conceptId: row.problem.conceptId,
        problemId: row.problem.problemId,
        problemSignature: row.problem.signature,
        difficulty: row.problem.difficulty,
        ageBand: row.problem.ageBand,
        correct: row.is_correct,
        assistance: input.assistance,
        hintCount: input.hintCount,
        retryOrdinal: input.retryOrdinal,
        ...(input.elapsedMs !== undefined ? { elapsedMs: input.elapsedMs } : {}),
        isTransfer: input.isTransfer ?? false,
        isRetention: input.isRetention ?? false,
        readingSupportUsed: input.readingSupportUsed ?? false,
        motorSupportUsed: input.motorSupportUsed ?? false,
        interrupted: input.interrupted ?? false,
        ...(row.mistake ? { mistake: row.mistake } : {}),
        occurredAt: row.created_at.toISOString()
      });

      await tx.database.query(
        `INSERT INTO math.adaptation_evidence(
           id,tenant_id,child_id,answer_check_id,concept_id,problem_id,problem_signature,
           difficulty,age_band,evidence,validity,evidence_weight,request_hash,occurred_at,created_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [
          evidenceId,
          context.tenant.tenantId,
          input.childId,
          row.check_id,
          row.problem.conceptId,
          row.problem.problemId,
          row.problem.signature,
          row.problem.difficulty,
          row.problem.ageBand,
          normalized,
          normalized.validity,
          normalized.evidenceWeight,
          requestHash,
          row.created_at,
          this.clock.now()
        ]
      );

      const attempts = await this.evidence(input.childId, row.problem.conceptId, tx.database);
      const prior = await tx.database.query<{ v: number }>(
        `SELECT COALESCE(MAX(version),0)::int v
         FROM math.adaptation_snapshots
         WHERE child_id=$1 AND concept_id=$2`,
        [input.childId, row.problem.conceptId]
      );
      const baseSnapshot = buildConceptSnapshot(
        input.childId,
        row.problem.conceptId,
        attempts,
        (prior.rows[0]?.v ?? 0) + 1
      );
      const reviewAt = nextReviewAt(baseSnapshot, this.clock.now());
      const snapshot: ConceptEvidenceSnapshot = {
        ...baseSnapshot,
        ...(reviewAt ? { nextReviewAt: reviewAt } : {})
      };
      await tx.database.query(
        `INSERT INTO math.adaptation_snapshots(
           id,tenant_id,child_id,concept_id,version,snapshot,confidence,stage,next_review_at,created_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          this.ids.next('msnap'),
          context.tenant.tenantId,
          input.childId,
          row.problem.conceptId,
          snapshot.version,
          snapshot,
          snapshot.confidence,
          snapshot.stage,
          snapshot.nextReviewAt ?? null,
          this.clock.now()
        ]
      );

      const hypotheses = buildMisconceptionHypotheses(
        input.childId,
        row.problem.conceptId,
        attempts,
        this.clock.now()
      );
      for (const hypothesis of hypotheses) {
        await tx.database.query(
          `INSERT INTO math.misconception_hypotheses(
             id,tenant_id,child_id,concept_id,code,status,confidence,hypothesis,expires_at,created_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           ON CONFLICT(id) DO NOTHING`,
          [
            hypothesis.hypothesisId,
            context.tenant.tenantId,
            input.childId,
            row.problem.conceptId,
            hypothesis.code,
            hypothesis.status,
            hypothesis.confidence,
            hypothesis,
            hypothesis.expiresAt,
            this.clock.now()
          ]
        );
      }

      const profile = await this.profileInTx(input.childId, tx.database);
      const decision = selectNextPractice({
        childId: input.childId,
        ageBand: row.problem.ageBand,
        requestedConceptId: row.problem.conceptId,
        snapshots: mergeSnapshot(profile.concepts, snapshot),
        hypotheses: mergeHypotheses(profile.activeHypotheses, hypotheses),
        now: this.clock.now()
      });
      await this.persistDecision(decision, context, tx.database);

      tx.addEvent(
        this.event('MathAdaptationEvidenceRecorded', 'MathAdaptationEvidence', evidenceId, context, {
          evidenceId,
          childId: input.childId,
          conceptId: row.problem.conceptId,
          validity: normalized.validity,
          decisionId: decision.decisionId
        })
      );
      await this.audit.write(
        fromContext(context, {
          id: this.ids.next('audit'),
          eventType: 'MathAdaptationEvidenceRecorded',
          action: 'math.adaptation.evidence.record',
          resourceType: 'math_adaptation_evidence',
          resourceId: evidenceId,
          result: 'completed',
          reasonCodes: [],
          occurredAt: this.clock.now().toISOString()
        }),
        tx.database
      );
      await tx.saveIdempotency({
        id: this.ids.next('idem'),
        operationName: 'RecordMathAdaptationEvidence',
        key: input.idempotencyKey,
        requestHash,
        status: 'completed',
        response: { evidenceId, decisionId: decision.decisionId },
        expiresAt: new Date(this.clock.now().getTime() + 90 * 86_400_000)
      });

      return ok({ evidenceId, snapshot, decision });
    });
  }

  async next(
    input: RequestNextPracticeInput,
    context: WonderRequestContext
  ): Promise<Result<AdaptationDecision>> {
    if (input.requestedConceptId && !hasMathConcept(input.requestedConceptId)) {
      return err(
        wonderError('MATH_CONCEPT_NOT_FOUND', 'The requested mathematics concept is not registered.')
      );
    }
    const requestHash = hashRequest(input);

    return this.uow.execute(context, async tx => {
      await tx.database.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `SelectNextMathPractice:${context.tenant.tenantId}:${context.actor.actorId}:${input.idempotencyKey}`
      ]);
      const prior = await tx.database.query<{
        request_hash: string;
        response_reference: { decisionId?: string } | null;
      }>(
        `SELECT request_hash,response_reference
         FROM platform.idempotency_records
         WHERE tenant_id=$1 AND actor_id=$2 AND operation_name='SelectNextMathPractice'
           AND idempotency_key=$3 AND expires_at>now()`,
        [context.tenant.tenantId, context.actor.actorId, input.idempotencyKey]
      );
      if (prior.rows[0]) {
        if (prior.rows[0].request_hash !== requestHash) {
          return err(
            wonderError(
              'IDEMPOTENCY_CONFLICT',
              'This next-practice key was already used for different settings.'
            )
          );
        }
        const decisionId = prior.rows[0].response_reference?.decisionId;
        if (!decisionId) {
          return err(
            wonderError(
              'MATH_ADAPTATION_STATE_NOT_FOUND',
              'The saved next-practice decision reference is incomplete.'
            )
          );
        }
        const saved = await tx.database.query<{ decision: AdaptationDecision }>(
          `SELECT decision FROM math.adaptation_decisions WHERE id=$1 AND child_id=$2`,
          [decisionId, input.childId]
        );
        return saved.rows[0]
          ? ok(saved.rows[0].decision)
          : err(
              wonderError(
                'MATH_ADAPTATION_STATE_NOT_FOUND',
                'The saved next-practice decision was not found.'
              )
            );
      }

      const actualAgeBand = await this.ageBand(input.childId, tx.database);
      if (!actualAgeBand) {
        return err(wonderError('CHILD_NOT_FOUND', 'Child profile was not found.'));
      }
      if (actualAgeBand !== input.ageBand) {
        return err(
          wonderError(
            'VERSION_CONFLICT',
            'The child age band changed before adaptive practice was selected.'
          )
        );
      }
      const profile = await this.profileInTx(input.childId, tx.database);
      const decision = selectNextPractice({
        childId: input.childId,
        ageBand: actualAgeBand,
        ...(input.requestedConceptId ? { requestedConceptId: input.requestedConceptId } : {}),
        snapshots: profile.concepts,
        hypotheses: profile.activeHypotheses,
        now: this.clock.now()
      });
      await this.persistDecision(decision, context, tx.database);
      tx.addEvent(
        this.event('MathAdaptationDecisionCreated', 'MathAdaptationDecision', decision.decisionId, context, {
          decisionId: decision.decisionId,
          childId: input.childId,
          conceptId: decision.selectedConceptId,
          action: decision.action
        })
      );
      await tx.saveIdempotency({
        id: this.ids.next('idem'),
        operationName: 'SelectNextMathPractice',
        key: input.idempotencyKey,
        requestHash,
        status: 'completed',
        response: { decisionId: decision.decisionId },
        expiresAt: new Date(this.clock.now().getTime() + 7 * 86_400_000)
      });
      return ok(decision);
    });
  }

  async profile(
    childId: string,
    context: WonderRequestContext
  ): Promise<Result<{ profile: MathematicalDnaProfile; summary: ParentMathSummary }>> {
    const client = await this.database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id',$1,true)", [
        context.tenant.tenantId
      ]);
      const profile = await this.profileInTx(childId, tenantSession(client));
      await client.query('COMMIT');
      return ok({ profile, summary: buildParentSummary(profile) });
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
      return err(
        wonderError('DATABASE_UNAVAILABLE', 'Mathematical evidence could not be loaded.', true)
      );
    } finally {
      client.release();
    }
  }

  async reset(
    input: ResetMathAdaptationInput,
    context: WonderRequestContext
  ): Promise<Result<{ resetId: string }>> {
    if (!hasMathConcept(input.conceptId)) {
      return err(
        wonderError('MATH_CONCEPT_NOT_FOUND', 'The mathematics concept is not registered.')
      );
    }
    const requestHash = hashRequest(input);

    return this.uow.execute(context, async tx => {
      await tx.database.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `ResetMathAdaptation:${context.tenant.tenantId}:${context.actor.actorId}:${input.idempotencyKey}`
      ]);
      const prior = await tx.database.query<{
        request_hash: string;
        response_reference: { resetId?: string } | null;
      }>(
        `SELECT request_hash,response_reference
         FROM platform.idempotency_records
         WHERE tenant_id=$1 AND actor_id=$2 AND operation_name='ResetMathAdaptation'
           AND idempotency_key=$3 AND expires_at>now()`,
        [context.tenant.tenantId, context.actor.actorId, input.idempotencyKey]
      );
      if (prior.rows[0]) {
        if (prior.rows[0].request_hash !== requestHash) {
          return err(
            wonderError(
              'IDEMPOTENCY_CONFLICT',
              'This reset key was already used for a different correction.'
            )
          );
        }
        const resetId = prior.rows[0].response_reference?.resetId;
        return resetId
          ? ok({ resetId })
          : err(
              wonderError(
                'MATH_ADAPTATION_STATE_NOT_FOUND',
                'The saved reset reference is incomplete.'
              )
            );
      }

      const currentAgeBand = await this.ageBand(input.childId, tx.database);
      if (!currentAgeBand) {
        return err(wonderError('CHILD_NOT_FOUND', 'Child profile was not found.'));
      }
      const resetId = this.ids.next('mreset');
      await tx.database.query(
        `INSERT INTO math.adaptation_resets(
           id,tenant_id,child_id,concept_id,reason,actor_id,created_at)
         VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [
          resetId,
          context.tenant.tenantId,
          input.childId,
          input.conceptId,
          input.reason,
          context.actor.actorId,
          this.clock.now()
        ]
      );
      tx.addEvent(
        this.event('MathAdaptationReset', 'MathAdaptationReset', resetId, context, {
          resetId,
          childId: input.childId,
          conceptId: input.conceptId
        })
      );
      await this.audit.write(
        fromContext(context, {
          id: this.ids.next('audit'),
          eventType: 'MathAdaptationReset',
          action: 'math.adaptation.reset',
          resourceType: 'math_adaptation_profile',
          resourceId: input.childId,
          result: 'completed',
          reasonCodes: [],
          occurredAt: this.clock.now().toISOString()
        }),
        tx.database
      );
      await tx.saveIdempotency({
        id: this.ids.next('idem'),
        operationName: 'ResetMathAdaptation',
        key: input.idempotencyKey,
        requestHash,
        status: 'completed',
        response: { resetId },
        expiresAt: new Date(this.clock.now().getTime() + 90 * 86_400_000)
      });
      return ok({ resetId });
    });
  }

  private async evidence(
    childId: string,
    conceptId: MathConceptId,
    database: QueryPort
  ): Promise<NormalizedAttemptEvidence[]> {
    const reset = await database.query<{ created_at: Date }>(
      `SELECT created_at
       FROM math.adaptation_resets
       WHERE child_id=$1 AND concept_id=$2
       ORDER BY created_at DESC LIMIT 1`,
      [childId, conceptId]
    );
    const rows = await database.query<{ evidence: NormalizedAttemptEvidence }>(
      `SELECT evidence
       FROM math.adaptation_evidence
       WHERE child_id=$1 AND concept_id=$2
         AND occurred_at>=COALESCE($3,'-infinity'::timestamptz)
       ORDER BY occurred_at,id`,
      [childId, conceptId, reset.rows[0]?.created_at ?? null]
    );
    return rows.rows.map(item => item.evidence);
  }

  private async profileInTx(
    childId: string,
    database: QueryPort
  ): Promise<MathematicalDnaProfile> {
    const snapshots = await database.query<{ snapshot: ConceptEvidenceSnapshot }>(
      `SELECT DISTINCT ON(s.concept_id) s.snapshot
       FROM math.adaptation_snapshots s
       WHERE s.child_id=$1
         AND NOT EXISTS(
           SELECT 1 FROM math.adaptation_resets r
           WHERE r.child_id=s.child_id AND r.concept_id=s.concept_id
             AND r.created_at>=s.created_at)
       ORDER BY s.concept_id,s.version DESC`,
      [childId]
    );
    const hypotheses = await database.query<{ hypothesis: MisconceptionHypothesis }>(
      `SELECT DISTINCT ON(h.concept_id,h.code) h.hypothesis
       FROM math.misconception_hypotheses h
       WHERE h.child_id=$1 AND h.expires_at>now()
         AND NOT EXISTS(
           SELECT 1 FROM math.adaptation_resets r
           WHERE r.child_id=h.child_id AND r.concept_id=h.concept_id
             AND r.created_at>=h.created_at)
       ORDER BY h.concept_id,h.code,h.created_at DESC`,
      [childId]
    );
    return {
      childId,
      generatedAt: this.clock.now().toISOString(),
      profileVersion: 'mathematical-dna-1.0.0',
      concepts: snapshots.rows.map(item => item.snapshot),
      activeHypotheses: hypotheses.rows
        .map(item => item.hypothesis)
        .filter(item => item.status !== 'superseded'),
      notices: [
        'Evidence is private, revisable, purpose-limited, and never an IQ score or diagnosis.'
      ]
    };
  }

  private async ageBand(
    childId: string,
    database: QueryPort
  ): Promise<MathAgeBand | undefined> {
    const row = await database.query<{ age_band: MathAgeBand }>(
      `SELECT p.age_band
       FROM family.child_profiles p
       JOIN family.children c ON c.id=p.child_id
       WHERE p.child_id=$1 AND c.status='active' AND c.deleted_at IS NULL`,
      [childId]
    );
    return row.rows[0]?.age_band;
  }

  private async persistDecision(
    decision: AdaptationDecision,
    context: WonderRequestContext,
    database: QueryPort
  ): Promise<void> {
    await database.query(
      `INSERT INTO math.adaptation_decisions(
         id,tenant_id,child_id,selected_concept_id,action,target_difficulty,
         decision,valid_until,created_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT(id) DO NOTHING`,
      [
        decision.decisionId,
        context.tenant.tenantId,
        decision.childId,
        decision.selectedConceptId,
        decision.action,
        decision.targetDifficulty,
        decision,
        decision.validUntil,
        this.clock.now()
      ]
    );
  }

  private event(
    eventName: string,
    aggregateType: string,
    aggregateId: string,
    context: WonderRequestContext,
    payload: Record<string, unknown>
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
      privacyClass: 'child_sensitive',
      occurredAt: now,
      recordedAt: now,
      payload
    };
  }
}

function mergeSnapshot(
  values: ConceptEvidenceSnapshot[],
  snapshot: ConceptEvidenceSnapshot
): ConceptEvidenceSnapshot[] {
  return [...values.filter(item => item.conceptId !== snapshot.conceptId), snapshot];
}

function mergeHypotheses(
  existing: MisconceptionHypothesis[],
  current: MisconceptionHypothesis[]
): MisconceptionHypothesis[] {
  const byKey = new Map<string, MisconceptionHypothesis>();
  for (const item of [...existing, ...current]) {
    byKey.set(`${item.conceptId}:${item.code}`, item);
  }
  return [...byKey.values()];
}

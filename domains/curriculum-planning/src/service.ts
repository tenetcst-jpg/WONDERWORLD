import { createHash } from 'node:crypto';
import type { Clock } from '@wonder/clock';
import { hashRequest, type PostgresUnitOfWork, type TenantSession } from '@wonder/database';
import type { MathAgeBand } from '@wonder/domain-math-kernel';
import type { PendingEvent } from '@wonder/event-contracts';
import { asEventId, type IdGenerator } from '@wonder/identifiers';
import type { WonderRequestContext } from '@wonder/identity-context';
import { err, ok, wonderError, type Result } from '@wonder/result-types';
import { fromContext, type AuditWriter } from '@wonder/security-audit';
import { compileLearningPlan, LEARNING_GOAL_CATALOG } from './compiler.js';
import type {
  ApproveLearningPlanInput,
  CreateLearningPlanInput,
  LearningPlanOverview,
  LearningPlanSpecification,
  LearningPlanStatus,
  LearningPlanView,
  ReviseLearningPlanInput
} from './types.js';

interface PlanRow {
  id: string;
  child_id: string;
  status: LearningPlanStatus;
  version: number;
  specification: LearningPlanSpecification;
  compiled_plan: LearningPlanView['plan'];
  parent_approved_at: Date | null;
  created_at: Date;
  updated_at: Date;
  request_hash: string;
}

interface ProfileRow {
  age_band: MathAgeBand;
  version: number;
}

export class CurriculumPlanningService {
  constructor(
    private readonly uow: PostgresUnitOfWork,
    private readonly audit: AuditWriter,
    private readonly ids: IdGenerator,
    private readonly clock: Clock
  ) {}

  async createDraft(
    input: CreateLearningPlanInput,
    context: WonderRequestContext
  ): Promise<Result<LearningPlanView>> {
    const planId = deterministicId('lplan', `${context.tenant.tenantId}:${context.actor.actorId}:${input.idempotencyKey}`);
    const requestHash = hashRequest(input);
    return this.uow.execute(context, async tx => {
      await tx.database.query('SELECT pg_advisory_xact_lock(hashtext($1))', [
        `LearningPlanDraft:${context.tenant.tenantId}:${input.childId}`
      ]);
      const existing = await this.planById(planId, input.childId, tx.database);
      if (existing) {
        if (existing.request_hash !== requestHash) return err(wonderError('IDEMPOTENCY_CONFLICT', 'This plan request key was already used with different choices.'));
        return ok(toView(existing));
      }
      const currentDraft = await this.planByStatus(input.childId, 'draft', tx.database);
      if (currentDraft) return err(wonderError('VERSION_CONFLICT', 'A plan is already waiting for review. Revise or approve it before starting another.'));
      const profile = await this.profile(input.childId, tx.database);
      if (!profile) return err(wonderError('CHILD_NOT_FOUND', 'Child profile was not found.'));
      if (profile.version !== input.expectedChildProfileVersion) return err(wonderError('VERSION_CONFLICT', 'The child profile changed before this plan was prepared.'));
      const specification = specificationFrom(input);
      const plan = compileLearningPlan(specification, profile.age_band);
      const now = this.clock.now();
      await tx.database.query(
        `INSERT INTO family.learning_plans(
           id,tenant_id,child_id,actor_id,status,version,specification,compiled_plan,
           content_hash,idempotency_key,request_hash,created_at,updated_at)
         VALUES($1,$2,$3,$4,'draft',1,$5,$6,$7,$8,$9,$10,$10)`,
        [planId, context.tenant.tenantId, input.childId, context.actor.actorId, specification, plan, plan.contentHash, input.idempotencyKey, requestHash, now]
      );
      await this.insertRevision(planId, input.childId, 1, specification, plan, 'Initial parent draft.', context, tx.database);
      tx.addEvent(this.event('LearningPlanDrafted', planId, 1, input.childId, context, { planId, childId: input.childId, goalCount: specification.goals.length }));
      await this.audit.write(fromContext(context, {
        id: this.ids.next('audit'), eventType: 'LearningPlanDrafted', action: 'learning-plan.create',
        resourceType: 'learning_plan', resourceId: planId, result: 'completed', reasonCodes: [], occurredAt: now.toISOString()
      }), tx.database);
      await tx.saveIdempotency({
        id: this.ids.next('idem'), operationName: 'CreateLearningPlan', key: input.idempotencyKey,
        requestHash, status: 'completed', response: { planId }, expiresAt: new Date(now.getTime() + 90 * 86_400_000)
      });
      const row = await this.planById(planId, input.childId, tx.database);
      return row ? ok(toView(row)) : err(wonderError('DATABASE_UNAVAILABLE', 'The prepared plan could not be reloaded.', true));
    });
  }

  async reviseDraft(
    input: ReviseLearningPlanInput,
    context: WonderRequestContext
  ): Promise<Result<LearningPlanView>> {
    const requestHash = hashRequest(input);
    return this.uow.execute(context, async tx => {
      await tx.database.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`LearningPlan:${input.planId}`]);
      const prior = await this.idempotentResponse('ReviseLearningPlan', input.idempotencyKey, requestHash, tx.database);
      if (!prior.ok) return prior;
      if (prior.value) {
        const replay = await this.planById(input.planId, input.childId, tx.database);
        return replay ? ok(toView(replay)) : err(wonderError('RESOURCE_NOT_FOUND', 'Learning plan was not found.'));
      }
      const row = await this.planById(input.planId, input.childId, tx.database);
      if (!row) return err(wonderError('RESOURCE_NOT_FOUND', 'Learning plan was not found.'));
      if (row.status !== 'draft') return err(wonderError('VERSION_CONFLICT', 'Only a draft plan can be revised. Create a new draft to replace an active plan.'));
      if (row.version !== input.expectedVersion) return err(wonderError('VERSION_CONFLICT', 'The draft changed before this revision was saved.'));
      const profile = await this.profile(input.childId, tx.database);
      if (!profile) return err(wonderError('CHILD_NOT_FOUND', 'Child profile was not found.'));
      const specification = specificationFrom(input);
      const plan = compileLearningPlan(specification, profile.age_band);
      const nextVersion = row.version + 1;
      const now = this.clock.now();
      await tx.database.query(
        `UPDATE family.learning_plans SET version=$3,specification=$4,compiled_plan=$5,
           content_hash=$6,request_hash=$7,updated_at=$8
         WHERE id=$1 AND child_id=$2 AND status='draft' AND version=$9`,
        [input.planId, input.childId, nextVersion, specification, plan, plan.contentHash, requestHash, now, row.version]
      );
      await this.insertRevision(input.planId, input.childId, nextVersion, specification, plan, input.revisionNote.trim(), context, tx.database);
      tx.addEvent(this.event('LearningPlanRevised', input.planId, nextVersion, input.childId, context, { planId: input.planId, childId: input.childId, revisionNote: input.revisionNote.trim() }));
      await tx.saveIdempotency({
        id: this.ids.next('idem'), operationName: 'ReviseLearningPlan', key: input.idempotencyKey,
        requestHash, status: 'completed', response: { planId: input.planId, version: nextVersion }, expiresAt: new Date(now.getTime() + 90 * 86_400_000)
      });
      const updated = await this.planById(input.planId, input.childId, tx.database);
      return updated ? ok(toView(updated)) : err(wonderError('DATABASE_UNAVAILABLE', 'The revised plan could not be reloaded.', true));
    });
  }

  async approveDraft(
    input: ApproveLearningPlanInput,
    context: WonderRequestContext
  ): Promise<Result<LearningPlanView>> {
    const requestHash = hashRequest(input);
    return this.uow.execute(context, async tx => {
      await tx.database.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`LearningPlanApproval:${context.tenant.tenantId}:${input.childId}`]);
      const prior = await this.idempotentResponse('ApproveLearningPlan', input.idempotencyKey, requestHash, tx.database);
      if (!prior.ok) return prior;
      if (prior.value) {
        const replay = await this.planById(input.planId, input.childId, tx.database);
        return replay ? ok(toView(replay)) : err(wonderError('RESOURCE_NOT_FOUND', 'Learning plan was not found.'));
      }
      const row = await this.planById(input.planId, input.childId, tx.database);
      if (!row) return err(wonderError('RESOURCE_NOT_FOUND', 'Learning plan was not found.'));
      if (row.status !== 'draft') return err(wonderError('VERSION_CONFLICT', 'Only a reviewed draft can be approved.'));
      if (row.version !== input.expectedVersion) return err(wonderError('VERSION_CONFLICT', 'The draft changed before approval. Review the latest version first.'));
      const now = this.clock.now();
      await tx.database.query(
        `UPDATE family.learning_plans SET status='superseded',updated_at=$3
         WHERE child_id=$1 AND tenant_id=$2 AND status='active'`,
        [input.childId, context.tenant.tenantId, now]
      );
      await tx.database.query(
        `UPDATE family.learning_plans SET status='active',parent_approved_at=$3,
           approved_by_actor_id=$4,updated_at=$3
         WHERE id=$1 AND child_id=$2 AND status='draft' AND version=$5`,
        [input.planId, input.childId, now, context.actor.actorId, row.version]
      );
      await this.publishPreferences(input.childId, input.planId, row.compiled_plan, now, context, tx.database);
      tx.addEvent(this.event('LearningPlanApproved', input.planId, row.version, input.childId, context, { planId: input.planId, childId: input.childId, contentHash: row.compiled_plan.contentHash }));
      await this.audit.write(fromContext(context, {
        id: this.ids.next('audit'), eventType: 'LearningPlanApproved', action: 'learning-plan.approve',
        resourceType: 'learning_plan', resourceId: input.planId, result: 'completed', reasonCodes: [], occurredAt: now.toISOString()
      }), tx.database);
      await tx.saveIdempotency({
        id: this.ids.next('idem'), operationName: 'ApproveLearningPlan', key: input.idempotencyKey,
        requestHash, status: 'completed', response: { planId: input.planId, version: row.version }, expiresAt: new Date(now.getTime() + 90 * 86_400_000)
      });
      const approved = await this.planById(input.planId, input.childId, tx.database);
      return approved ? ok(toView(approved)) : err(wonderError('DATABASE_UNAVAILABLE', 'The approved plan could not be reloaded.', true));
    });
  }

  async overview(childId: string, context: WonderRequestContext): Promise<Result<LearningPlanOverview>> {
    return this.uow.execute(context, async tx => {
      const child = await this.profile(childId, tx.database);
      if (!child) return err(wonderError('CHILD_NOT_FOUND', 'Child profile was not found.'));
      const [active, draft] = await Promise.all([
        this.planByStatus(childId, 'active', tx.database),
        this.planByStatus(childId, 'draft', tx.database)
      ]);
      return ok({ active: active ? toView(active) : null, draft: draft ? toView(draft) : null, goalCatalog: LEARNING_GOAL_CATALOG });
    });
  }

  private async profile(childId: string, database: TenantSession): Promise<ProfileRow | undefined> {
    const result = await database.query<ProfileRow>(
      `SELECT p.age_band,p.version FROM family.child_profiles p
       JOIN family.children c ON c.id=p.child_id AND c.tenant_id=p.tenant_id
       WHERE p.child_id=$1 AND c.status='active' AND c.deleted_at IS NULL`,
      [childId]
    );
    return result.rows[0];
  }

  private async planById(planId: string, childId: string, database: TenantSession): Promise<PlanRow | undefined> {
    const result = await database.query<PlanRow>(
      `SELECT id,child_id,status,version,specification,compiled_plan,parent_approved_at,
              created_at,updated_at,request_hash
       FROM family.learning_plans WHERE id=$1 AND child_id=$2`,
      [planId, childId]
    );
    return result.rows[0];
  }

  private async planByStatus(childId: string, status: 'active' | 'draft', database: TenantSession): Promise<PlanRow | undefined> {
    const result = await database.query<PlanRow>(
      `SELECT id,child_id,status,version,specification,compiled_plan,parent_approved_at,
              created_at,updated_at,request_hash
       FROM family.learning_plans WHERE child_id=$1 AND status=$2 ORDER BY updated_at DESC LIMIT 1`,
      [childId, status]
    );
    return result.rows[0];
  }

  private async insertRevision(
    planId: string,
    childId: string,
    version: number,
    specification: LearningPlanSpecification,
    plan: LearningPlanView['plan'],
    note: string,
    context: WonderRequestContext,
    database: TenantSession
  ): Promise<void> {
    await database.query(
      `INSERT INTO family.learning_plan_revisions(
         id,tenant_id,plan_id,child_id,version,specification,compiled_plan,content_hash,
         revision_note,created_by_actor_id,created_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [this.ids.next('lprev'), context.tenant.tenantId, planId, childId, version, specification, plan, plan.contentHash, note, context.actor.actorId, this.clock.now()]
    );
  }

  private async publishPreferences(
    childId: string,
    planId: string,
    plan: LearningPlanView['plan'],
    now: Date,
    context: WonderRequestContext,
    database: TenantSession
  ): Promise<void> {
    const preferences: Array<[string, unknown]> = [
      ['learning-plan.story-intents', plan.storyLearningIntentIds],
      ['learning-plan.interests', plan.interests],
      ['learning-plan.math-concepts', plan.mathConceptIds],
      ['learning-plan.avoid-topics', plan.avoidTopics]
    ];
    for (const [key, value] of preferences) {
      await database.query(
        `INSERT INTO family.child_preferences(
           id,child_id,tenant_id,preference_key,preference_value,source_type,
           confidence,status,first_observed_at,last_confirmed_at)
         VALUES($1,$2,$3,$4,$5,'parent_explicit',1,'active',$6,$6)
         ON CONFLICT(child_id,preference_key,source_type) DO UPDATE SET
           preference_value=EXCLUDED.preference_value,confidence=1,status='active',
           last_confirmed_at=EXCLUDED.last_confirmed_at,expires_at=NULL`,
        [this.ids.next('pref'), childId, context.tenant.tenantId, key, { planId, value }, now]
      );
    }
  }

  private async idempotentResponse(
    operationName: string,
    key: string,
    requestHash: string,
    database: TenantSession
  ): Promise<Result<boolean>> {
    const result = await database.query<{ request_hash: string }>(
      `SELECT request_hash FROM platform.idempotency_records
       WHERE operation_name=$1 AND idempotency_key=$2
         AND actor_id=current_setting('app.actor_id',true) AND expires_at>now()`,
      [operationName, key]
    );
    const prior = result.rows[0];
    if (!prior) return ok(false);
    return prior.request_hash === requestHash
      ? ok(true)
      : err(wonderError('IDEMPOTENCY_CONFLICT', 'This request key was already used with different plan choices.'));
  }

  private event(
    eventName: string,
    planId: string,
    version: number,
    childId: string,
    context: WonderRequestContext,
    payload: Record<string, unknown>
  ): PendingEvent {
    const now = this.clock.now().toISOString();
    return {
      eventId: asEventId(this.ids.next('evt')), eventName, eventVersion: 1,
      aggregateType: 'LearningPlan', aggregateId: planId, aggregateVersion: version,
      tenantId: context.tenant.tenantId, ownerType: 'family', ownerId: childId,
      actorId: context.actor.actorId, actorType: context.actor.actorType,
      requestId: context.requestId, correlationId: context.correlationId,
      purposeCode: context.purposeCode, privacyClass: 'child_sensitive',
      occurredAt: now, recordedAt: now, payload
    };
  }
}

function specificationFrom(input: LearningPlanSpecification): LearningPlanSpecification {
  return {
    goals: [...new Set(input.goals)].slice(0, 5),
    interests: input.interests.map(value => value.trim()).filter(Boolean).slice(0, 5),
    weeklyRhythm: input.weeklyRhythm,
    supports: [...new Set(input.supports)].slice(0, 5),
    avoidTopics: input.avoidTopics.map(value => value.trim()).filter(Boolean).slice(0, 5)
  };
}

function deterministicId(prefix: string, material: string): string {
  return `${prefix}_${createHash('sha256').update(material).digest('hex').slice(0, 26)}`;
}

function toView(row: PlanRow): LearningPlanView {
  return {
    planId: row.id,
    childId: row.child_id,
    status: row.status,
    version: row.version,
    specification: row.specification,
    plan: row.compiled_plan,
    ...(row.parent_approved_at ? { parentApprovedAt: row.parent_approved_at.toISOString() } : {}),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString()
  };
}

import { createHash } from 'node:crypto';
import type { Clock } from '@wonder/clock';
import type { PrivacyClass } from '@wonder/contracts';
import { hashRequest, type PostgresUnitOfWork, type TenantSession } from '@wonder/database';
import type { HttpEmergencyClient } from '@wonder/emergency-client';
import type { PendingEvent } from '@wonder/event-contracts';
import { asEventId, type IdGenerator } from '@wonder/identifiers';
import type { WonderRequestContext } from '@wonder/identity-context';
import { err, ok, wonderError, type Result } from '@wonder/result-types';
import { fromContext, type AuditWriter } from '@wonder/security-audit';

export type HermesExecutionStatus =
  | 'received'
  | 'authorized'
  | 'context_compiled'
  | 'planned'
  | 'executing'
  | 'specialist_validation'
  | 'publication_review'
  | 'awaiting_human_approval'
  | 'published'
  | 'rejected'
  | 'failed'
  | 'cancelled'
  | 'fallback_completed';

export type HermesPublicationDecision =
  | 'approved'
  | 'approved_with_constraints'
  | 'repair_once'
  | 'awaiting_human_approval'
  | 'delayed'
  | 'rejected'
  | 'fallback_required';

export interface CreateHermesRequestCommand {
  subjectScope: 'child' | 'family' | 'class' | 'school' | 'platform';
  subjectId: string;
  requestType: string;
  intent: Record<string, unknown>;
  costBudgetUsd: number;
  deadlineAt?: string;
  idempotencyKey: string;
}

export interface CompileContextCommand {
  executionId: string;
  verifiedFacts: Array<{ referenceId: string; authorityRank: number; confidence: number }>;
  preferences: Array<{ referenceId: string; confidence: number }>;
  inferences: Array<{ referenceId: string; confidence: number }>;
  knowledgePackVersions: string[];
  policyConstraints: string[];
  privacyRestrictions: string[];
  excludedDataScopes: string[];
  contextBudget: number;
  expiresAt: string;
}

export interface CreateBoundedPlanCommand {
  executionId: string;
  goal: string;
  planTemplateId: string;
  maximumSteps: number;
  costBudgetUsd: number;
  timeoutMs: number;
  permittedEngines: string[];
  successCondition: string;
  failureCondition: string;
  fallbackStrategyId: string;
  steps: Array<{
    stepKey: string;
    title: string;
    engineId: string;
    dependsOn: string[];
    maximumAttempts: number;
    timeoutMs: number;
    costBudgetUsd: number;
  }>;
}

export interface RecordPublicationReviewCommand {
  executionId: string;
  candidateType: string;
  candidateId: string;
  specialistDecisionId: string;
  decision: HermesPublicationDecision;
  reasonCodes: string[];
  constraints?: string[];
  repairCount: number;
}


export interface RecordRoutingDecisionCommand {
  executionId: string;
  taskId?: string;
  capabilityRole: string;
  selectedRoute: string;
  certificationPassportId?: string;
  privacyClass: PrivacyClass;
  estimatedCostUsd?: number;
  reasonCodes: string[];
}

export interface ActivateFallbackCommand {
  executionId: string;
  fallbackType: 'alternate_certified_route' | 'deterministic_engine' | 'approved_library' | 'golden_stable';
  fallbackVersion: string;
  reasonCodes: string[];
}

const sha = (value: unknown): string => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export class HermesRuntimeService {
  constructor(
    private readonly uow: PostgresUnitOfWork,
    private readonly audit: AuditWriter,
    private readonly emergency: HttpEmergencyClient,
    private readonly ids: IdGenerator,
    private readonly clock: Clock
  ) {}

  async createRequest(command: CreateHermesRequestCommand, context: WonderRequestContext): Promise<Result<{ requestId: string; executionId: string; status: HermesExecutionStatus }>> {
    const emergency = await this.emergency.assertAllowed('write_family_content', context);
    if (!emergency.ok) return err(emergency.error);
    if (!Number.isFinite(command.costBudgetUsd) || command.costBudgetUsd < 0) {
      return err(wonderError('SCHEMA_INVALID', 'Hermes cost budget must be zero or greater.'));
    }
    const requestHash = hashRequest(command);
    const requestId = this.ids.next('hreq');
    const executionId = this.ids.next('hexec');
    const now = this.clock.now();
    return this.uow.execute(context, async tx => {
      await tx.database.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`CreateHermesRequest:${context.tenant.tenantId}:${context.actor.actorId}:${command.idempotencyKey}`]);
      const prior = await tx.database.query<{ request_hash: string; response_reference: unknown }>(
        `SELECT request_hash,response_reference FROM platform.idempotency_records
         WHERE tenant_id=$1 AND actor_id=$2 AND operation_name='CreateHermesRequest' AND idempotency_key=$3 AND expires_at>now()`,
        [context.tenant.tenantId, context.actor.actorId, command.idempotencyKey]
      );
      if (prior.rows[0]) {
        if (prior.rows[0].request_hash !== requestHash) {
          return err(wonderError('IDEMPOTENCY_CONFLICT', 'This Hermes idempotency key was already used for a different request.'));
        }
        const reference = prior.rows[0].response_reference;
        if (!isRecord(reference) || typeof reference.requestId !== 'string' || typeof reference.executionId !== 'string') {
          return err(wonderError('VERSION_CONFLICT', 'Stored Hermes idempotency result is incomplete.', true));
        }
        const existing = await tx.database.query<{ status: HermesExecutionStatus }>('SELECT status FROM hermes.executions WHERE id=$1', [reference.executionId]);
        if (!existing.rows[0]) return err(wonderError('VERSION_CONFLICT', 'Stored Hermes execution no longer exists.', true));
        return ok({ requestId: reference.requestId, executionId: reference.executionId, status: existing.rows[0].status });
      }
      await tx.database.query(
        `INSERT INTO hermes.requests(id,tenant_id,actor_id,subject_scope,subject_id,request_type,intent,purpose_code,policy_decision_id,status,version,created_at,updated_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'received',1,$10,$10)`,
        [requestId, context.tenant.tenantId, context.actor.actorId, command.subjectScope, command.subjectId, command.requestType, command.intent, context.purposeCode, context.policyDecisionId, now]
      );
      await tx.database.query(
        `INSERT INTO hermes.executions(id,request_id,tenant_id,status,cost_budget_usd,cost_used_usd,deadline_at,emergency_mode,version,started_at,updated_at)
         VALUES($1,$2,$3,'received',$4,0,$5,$6,1,$7,$7)`,
        [executionId, requestId, context.tenant.tenantId, command.costBudgetUsd, command.deadlineAt ?? null, context.emergencyMode, now]
      );
      tx.addEvent(this.event('HermesRequestCreated', 'HermesRequest', requestId, 1, context, { requestId, executionId, requestType: command.requestType, subjectScope: command.subjectScope, subjectId: command.subjectId }));
      await this.audit.write(fromContext(context, {
        id: this.ids.next('audit'), eventType: 'HermesRequestCreated', action: 'hermes.request.create', resourceType: 'hermes_execution', resourceId: executionId, result: 'completed', reasonCodes: [], occurredAt: now.toISOString()
      }), tx.database);
      const response = { requestId, executionId, status: 'received' as const };
      await tx.saveIdempotency({ id: this.ids.next('idem'), operationName: 'CreateHermesRequest', key: command.idempotencyKey, requestHash, status: 'completed', response, expiresAt: new Date(now.getTime() + 86_400_000) });
      return ok(response);
    });
  }

  async compileContext(command: CompileContextCommand, context: WonderRequestContext): Promise<Result<{ contextEnvelopeId: string; contentHash: string }>> {
    const emergency = await this.emergency.assertAllowed('read_family_content', context);
    if (!emergency.ok) return err(emergency.error);
    if (command.contextBudget < 1) return err(wonderError('SCHEMA_INVALID', 'Context budget must be positive.'));
    const { expiresAt: _expiresAt, ...hashableContext } = command;
    const contentHash = sha(hashableContext);
    const envelopeId = this.ids.next('hctx');
    const now = this.clock.now();
    return this.uow.execute(context, async tx => {
      const execution = await tx.database.query<{ status: HermesExecutionStatus }>('SELECT status FROM hermes.executions WHERE id=$1 FOR UPDATE', [command.executionId]);
      if (!execution.rows[0]) return err(wonderError('RESOURCE_NOT_FOUND', 'Hermes execution was not found.'));
      const existingEnvelope = await tx.database.query<{ id: string }>(
        'SELECT id FROM hermes.context_envelopes WHERE execution_id=$1 AND content_hash=$2 AND expires_at>now() ORDER BY created_at LIMIT 1',
        [command.executionId, contentHash]
      );
      if (existingEnvelope.rows[0]) return ok({ contextEnvelopeId: existingEnvelope.rows[0].id, contentHash });
      if (['cancelled', 'rejected', 'failed', 'published'].includes(execution.rows[0].status)) return err(wonderError('VERSION_CONFLICT', 'Execution is already terminal.'));
      await tx.database.query(
        `INSERT INTO hermes.context_envelopes(id,execution_id,tenant_id,content_hash,context_budget,knowledge_pack_versions,policy_constraints,privacy_restrictions,excluded_data_scopes,created_at,expires_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [envelopeId, command.executionId, context.tenant.tenantId, contentHash, command.contextBudget, command.knowledgePackVersions, command.policyConstraints, command.privacyRestrictions, command.excludedDataScopes, now, command.expiresAt]
      );
      const items = [
        ...command.verifiedFacts.map(v => ({ category: 'verified_fact', ...v })),
        ...command.preferences.map(v => ({ category: 'preference', authorityRank: 50, ...v })),
        ...command.inferences.map(v => ({ category: 'inference', authorityRank: 20, ...v }))
      ];
      for (const item of items) {
        await tx.database.query(
          `INSERT INTO hermes.context_items(id,envelope_id,tenant_id,category,reference_id,confidence,authority_rank,inclusion_reason)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
          [this.ids.next('hitem'), envelopeId, context.tenant.tenantId, item.category, item.referenceId, item.confidence, item.authorityRank, 'explicitly_compiled_for_request']
        );
      }
      await this.transition(tx.database, command.executionId, 'context_compiled', now);
      tx.addEvent(this.event('HermesContextCompiled', 'HermesExecution', command.executionId, 2, context, { executionId: command.executionId, contextEnvelopeId: envelopeId, contentHash, itemCount: items.length }));
      return ok({ contextEnvelopeId: envelopeId, contentHash });
    });
  }

  async createPlan(command: CreateBoundedPlanCommand, context: WonderRequestContext): Promise<Result<{ planId: string; taskIds: string[] }>> {
    if (command.steps.length < 1 || command.steps.length > command.maximumSteps) return err(wonderError('SCHEMA_INVALID', 'Plan steps exceed the approved maximum.'));
    if (command.steps.reduce((sum, s) => sum + s.costBudgetUsd, 0) > command.costBudgetUsd) return err(wonderError('SCHEMA_INVALID', 'Step budgets exceed the plan budget.'));
    const stepKeys = new Set(command.steps.map(s => s.stepKey));
    if (stepKeys.size !== command.steps.length || command.steps.some(s => s.dependsOn.some(d => !stepKeys.has(d)))) return err(wonderError('SCHEMA_INVALID', 'Plan dependency graph is invalid.'));
    const planId = this.ids.next('hplan');
    const now = this.clock.now();
    return this.uow.execute(context, async tx => {
      const execution = await tx.database.query<{ status: HermesExecutionStatus; cost_budget_usd: string }>('SELECT status,cost_budget_usd FROM hermes.executions WHERE id=$1 FOR UPDATE', [command.executionId]);
      if (!execution.rows[0]) return err(wonderError('RESOURCE_NOT_FOUND', 'Hermes execution was not found.'));
      const existingPlan = await tx.database.query<{
        id: string; goal: string; plan_template_id: string; maximum_steps: number;
        cost_budget_usd: string; timeout_ms: number; fallback_strategy_id: string;
      }>('SELECT id,goal,plan_template_id,maximum_steps,cost_budget_usd,timeout_ms,fallback_strategy_id FROM hermes.plans WHERE execution_id=$1', [command.executionId]);
      if (existingPlan.rows[0]) {
        const current = existingPlan.rows[0];
        const same = current.goal === command.goal && current.plan_template_id === command.planTemplateId &&
          current.maximum_steps === command.maximumSteps && Number(current.cost_budget_usd) === command.costBudgetUsd &&
          current.timeout_ms === command.timeoutMs && current.fallback_strategy_id === command.fallbackStrategyId;
        if (!same) return err(wonderError('VERSION_CONFLICT', 'Hermes execution already has a different bounded plan.'));
        const tasks = await tx.database.query<{ id: string }>('SELECT id FROM hermes.tasks WHERE plan_id=$1 ORDER BY created_at', [current.id]);
        return ok({ planId: current.id, taskIds: tasks.rows.map(row => row.id) });
      }
      if (Number(execution.rows[0].cost_budget_usd) < command.costBudgetUsd) return err(wonderError('VERSION_CONFLICT', 'Plan budget exceeds execution budget.'));
      await tx.database.query(
        `INSERT INTO hermes.plans(id,execution_id,tenant_id,goal,plan_template_id,status,maximum_steps,cost_budget_usd,timeout_ms,permitted_engines,success_condition,failure_condition,fallback_strategy_id,version,created_at,updated_at)
         VALUES($1,$2,$3,$4,$5,'approved',$6,$7,$8,$9,$10,$11,$12,1,$13,$13)`,
        [planId, command.executionId, context.tenant.tenantId, command.goal, command.planTemplateId, command.maximumSteps, command.costBudgetUsd, command.timeoutMs, command.permittedEngines, command.successCondition, command.failureCondition, command.fallbackStrategyId, now]
      );
      const taskIds: string[] = [];
      const byKey = new Map<string, string>();
      for (const step of command.steps) {
        const taskId = this.ids.next('htask'); taskIds.push(taskId); byKey.set(step.stepKey, taskId);
        await tx.database.query(
          `INSERT INTO hermes.tasks(id,plan_id,execution_id,tenant_id,step_key,title,engine_id,status,maximum_attempts,attempts,timeout_ms,cost_budget_usd,cost_used_usd,version,created_at,updated_at)
           VALUES($1,$2,$3,$4,$5,$6,$7,'pending',$8,0,$9,$10,0,1,$11,$11)`,
          [taskId, planId, command.executionId, context.tenant.tenantId, step.stepKey, step.title, step.engineId, step.maximumAttempts, step.timeoutMs, step.costBudgetUsd, now]
        );
      }
      for (const step of command.steps) {
        for (const dependency of step.dependsOn) {
          await tx.database.query('INSERT INTO hermes.task_dependencies(task_id,depends_on_task_id,tenant_id) VALUES($1,$2,$3)', [byKey.get(step.stepKey), byKey.get(dependency), context.tenant.tenantId]);
        }
      }
      await this.transition(tx.database, command.executionId, 'planned', now);
      tx.addEvent(this.event('HermesPlanCreated', 'HermesExecution', command.executionId, 3, context, { executionId: command.executionId, planId, taskCount: taskIds.length, fallbackStrategyId: command.fallbackStrategyId }));
      return ok({ planId, taskIds });
    });
  }

  async recordPublicationReview(command: RecordPublicationReviewCommand, context: WonderRequestContext): Promise<Result<{ reviewId: string; decision: HermesPublicationDecision }>> {
    const operation = command.decision === 'approved' || command.decision === 'approved_with_constraints' ? 'publish_generated_content' : 'write_family_content';
    const emergency = await this.emergency.assertAllowed(operation, context);
    if (!emergency.ok) return err(emergency.error);
    if (command.repairCount > 1) return err(wonderError('VERSION_CONFLICT', 'Only one targeted repair is permitted.'));
    const reviewId = this.ids.next('hpub');
    const now = this.clock.now();
    return this.uow.execute(context, async tx => {
      const execution = await tx.database.query<{ status: HermesExecutionStatus }>('SELECT status FROM hermes.executions WHERE id=$1 FOR UPDATE', [command.executionId]);
      if (!execution.rows[0]) return err(wonderError('RESOURCE_NOT_FOUND', 'Hermes execution was not found.'));
      await tx.database.query(
        `INSERT INTO hermes.publication_reviews(id,execution_id,tenant_id,candidate_type,candidate_id,specialist_decision_id,decision,reason_codes,constraints,repair_count,policy_version,created_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [reviewId, command.executionId, context.tenant.tenantId, command.candidateType, command.candidateId, command.specialistDecisionId, command.decision, command.reasonCodes, command.constraints ?? [], command.repairCount, context.policyVersion, now]
      );
      const status: HermesExecutionStatus = command.decision === 'approved' || command.decision === 'approved_with_constraints' ? 'publication_review' : command.decision === 'awaiting_human_approval' ? 'awaiting_human_approval' : command.decision === 'rejected' ? 'rejected' : command.decision === 'fallback_required' ? 'executing' : 'publication_review';
      await this.transition(tx.database, command.executionId, status, now);
      tx.addEvent(this.event('HermesPublicationReviewed', 'HermesExecution', command.executionId, 4, context, { executionId: command.executionId, reviewId, decision: command.decision, reasonCodes: command.reasonCodes }));
      return ok({ reviewId, decision: command.decision });
    });
  }

  async cancelExecution(executionId: string, reasonCode: string, context: WonderRequestContext): Promise<Result<{ executionId: string; status: 'cancelled' }>> {
    const now = this.clock.now();
    return this.uow.execute(context, async tx => {
      const execution = await tx.database.query<{ status: HermesExecutionStatus }>('SELECT status FROM hermes.executions WHERE id=$1 FOR UPDATE', [executionId]);
      if (!execution.rows[0]) return err(wonderError('RESOURCE_NOT_FOUND', 'Hermes execution was not found.'));
      if (['published', 'rejected', 'failed', 'cancelled', 'fallback_completed'].includes(execution.rows[0].status)) return err(wonderError('VERSION_CONFLICT', 'Execution is already terminal.'));
      await tx.database.query("UPDATE hermes.executions SET status='cancelled',cancelled_at=$2,cancellation_reason_code=$3,version=version+1,updated_at=$2 WHERE id=$1", [executionId, now, reasonCode]);
      await tx.database.query("UPDATE hermes.tasks SET status='cancelled',version=version+1,updated_at=$2 WHERE execution_id=$1 AND status IN ('pending','ready','running')", [executionId, now]);
      await tx.database.query("UPDATE security.capability_tokens SET revoked_at=$2 WHERE task_id IN (SELECT id FROM hermes.tasks WHERE execution_id=$1) AND revoked_at IS NULL", [executionId, now]);
      tx.addEvent(this.event('HermesExecutionCancelled', 'HermesExecution', executionId, 5, context, { executionId, reasonCode }));
      return ok({ executionId, status: 'cancelled' as const });
    });
  }

  async activateFallback(command: ActivateFallbackCommand, context: WonderRequestContext): Promise<Result<{ fallbackId: string; status: 'fallback_completed' }>> {
    const fallbackId = this.ids.next('hfall');
    const now = this.clock.now();
    return this.uow.execute(context, async tx => {
      const execution = await tx.database.query<{ status: HermesExecutionStatus }>('SELECT status FROM hermes.executions WHERE id=$1 FOR UPDATE', [command.executionId]);
      if (!execution.rows[0]) return err(wonderError('RESOURCE_NOT_FOUND', 'Hermes execution was not found.'));
      await tx.database.query(
        `INSERT INTO hermes.fallback_activations(id,execution_id,tenant_id,fallback_type,fallback_version,reason_codes,activated_at)
         VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [fallbackId, command.executionId, context.tenant.tenantId, command.fallbackType, command.fallbackVersion, command.reasonCodes, now]
      );
      await this.transition(tx.database, command.executionId, 'fallback_completed', now);
      tx.addEvent(this.event('HermesFallbackActivated', 'HermesExecution', command.executionId, 6, context, { executionId: command.executionId, fallbackId, fallbackType: command.fallbackType, fallbackVersion: command.fallbackVersion, reasonCodes: command.reasonCodes }));
      return ok({ fallbackId, status: 'fallback_completed' as const });
    });
  }


  async markExecuting(executionId: string, context: WonderRequestContext): Promise<Result<{ executionId: string; status: 'executing' }>> {
    const now = this.clock.now();
    return this.uow.execute(context, async tx => {
      const current = await tx.database.query<{ status: HermesExecutionStatus }>('SELECT status FROM hermes.executions WHERE id=$1 FOR UPDATE', [executionId]);
      if (!current.rows[0]) return err(wonderError('RESOURCE_NOT_FOUND', 'Hermes execution was not found.'));
      if (['cancelled', 'rejected', 'failed', 'published'].includes(current.rows[0].status)) return err(wonderError('VERSION_CONFLICT', 'Execution is already terminal.'));
      await this.transition(tx.database, executionId, 'executing', now);
      await tx.database.query("UPDATE hermes.tasks SET status='running',attempts=attempts+1,version=version+1,updated_at=$2 WHERE execution_id=$1 AND status IN ('pending','ready')", [executionId, now]);
      tx.addEvent(this.event('HermesExecutionStarted', 'HermesExecution', executionId, 4, context, { executionId }));
      return ok({ executionId, status: 'executing' as const });
    });
  }

  async recordRoutingDecision(command: RecordRoutingDecisionCommand, context: WonderRequestContext): Promise<Result<{ routingDecisionId: string }>> {
    const routingDecisionId = this.ids.next('hroute');
    const now = this.clock.now();
    return this.uow.execute(context, async tx => {
      const execution = await tx.database.query('SELECT id FROM hermes.executions WHERE id=$1', [command.executionId]);
      if (!execution.rows[0]) return err(wonderError('RESOURCE_NOT_FOUND', 'Hermes execution was not found.'));
      await tx.database.query(
        `INSERT INTO hermes.routing_decisions(id,execution_id,task_id,tenant_id,capability_role,selected_route,certification_passport_id,privacy_class,estimated_cost_usd,reason_codes,created_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [routingDecisionId, command.executionId, command.taskId ?? null, context.tenant.tenantId, command.capabilityRole, command.selectedRoute, command.certificationPassportId ?? null, command.privacyClass, command.estimatedCostUsd ?? null, command.reasonCodes, now]
      );
      tx.addEvent(this.event('HermesRouteSelected', 'HermesExecution', command.executionId, 4, context, { executionId: command.executionId, routingDecisionId, selectedRoute: command.selectedRoute, capabilityRole: command.capabilityRole }));
      return ok({ routingDecisionId });
    });
  }

  async recordCost(executionId: string, costUsd: number, context: WonderRequestContext): Promise<Result<{ executionId: string; costUsedUsd: number }>> {
    if (!Number.isFinite(costUsd) || costUsd < 0) return err(wonderError('SCHEMA_INVALID', 'Execution cost must be zero or greater.'));
    const now = this.clock.now();
    return this.uow.execute(context, async tx => {
      const updated = await tx.database.query<{ cost_used_usd: string }>(
        `UPDATE hermes.executions SET cost_used_usd=cost_used_usd+$2,version=version+1,updated_at=$3
         WHERE id=$1 AND cost_used_usd+$2<=cost_budget_usd RETURNING cost_used_usd`,
        [executionId, costUsd, now]
      );
      if (!updated.rows[0]) return err(wonderError('MODEL_BUDGET_EXCEEDED', 'Execution cost would exceed the approved budget.'));
      return ok({ executionId, costUsedUsd: Number(updated.rows[0].cost_used_usd) });
    });
  }

  async markPublished(executionId: string, publicationId: string, context: WonderRequestContext): Promise<Result<{ executionId: string; status: 'published' }>> {
    const emergency = await this.emergency.assertAllowed('publish_generated_content', context);
    if (!emergency.ok) return err(emergency.error);
    const now = this.clock.now();
    return this.uow.execute(context, async tx => {
      const current = await tx.database.query<{ status: HermesExecutionStatus }>('SELECT status FROM hermes.executions WHERE id=$1 FOR UPDATE', [executionId]);
      if (!current.rows[0]) return err(wonderError('RESOURCE_NOT_FOUND', 'Hermes execution was not found.'));
      if (current.rows[0].status === 'cancelled') return err(wonderError('STORY_CANCELLED', 'Cancelled execution cannot be published.'));
      await tx.database.query("UPDATE hermes.tasks SET status='completed',version=version+1,updated_at=$2 WHERE execution_id=$1 AND status<>'cancelled'", [executionId, now]);
      await tx.database.query("UPDATE hermes.executions SET status='published',completed_at=$2,version=version+1,updated_at=$2 WHERE id=$1", [executionId, now]);
      tx.addEvent(this.event('HermesExecutionPublished', 'HermesExecution', executionId, 7, context, { executionId, publicationId }));
      return ok({ executionId, status: 'published' as const });
    });
  }

  async markFailed(executionId: string, reasonCodes: string[], context: WonderRequestContext): Promise<Result<{ executionId: string; status: 'failed' }>> {
    const now = this.clock.now();
    return this.uow.execute(context, async tx => {
      const current = await tx.database.query<{ status: HermesExecutionStatus }>('SELECT status FROM hermes.executions WHERE id=$1 FOR UPDATE', [executionId]);
      if (!current.rows[0]) return err(wonderError('RESOURCE_NOT_FOUND', 'Hermes execution was not found.'));
      await tx.database.query("UPDATE hermes.tasks SET status='failed',version=version+1,updated_at=$2 WHERE execution_id=$1 AND status NOT IN ('completed','cancelled')", [executionId, now]);
      await tx.database.query("UPDATE hermes.executions SET status='failed',completed_at=$2,version=version+1,updated_at=$2 WHERE id=$1", [executionId, now]);
      tx.addEvent(this.event('HermesExecutionFailed', 'HermesExecution', executionId, 7, context, { executionId, reasonCodes }));
      return ok({ executionId, status: 'failed' as const });
    });
  }

  private async transition(database: TenantSession, executionId: string, status: HermesExecutionStatus, now: Date): Promise<void> {
    await database.query('UPDATE hermes.executions SET status=$2,version=version+1,updated_at=$3 WHERE id=$1', [executionId, status, now]);
  }

  private event(eventName: string, aggregateType: string, aggregateId: string, aggregateVersion: number, context: WonderRequestContext, payload: Record<string, unknown>, privacyClass: PrivacyClass = 'family_private'): PendingEvent {
    const now = this.clock.now().toISOString();
    return { eventId: asEventId(this.ids.next('evt')), eventName, eventVersion: 1, aggregateType, aggregateId, aggregateVersion, tenantId: context.tenant.tenantId, ownerType: context.tenant.tenantType === 'platform' ? 'platform' : context.tenant.tenantType, ownerId: context.tenant.tenantId, actorId: context.actor.actorId, actorType: context.actor.actorType, requestId: context.requestId, correlationId: context.correlationId, purposeCode: context.purposeCode, privacyClass, occurredAt: now, recordedAt: now, payload };
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

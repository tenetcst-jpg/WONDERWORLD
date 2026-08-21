import { createHash } from 'node:crypto';
import type { Clock } from '@wonder/clock';
import { type PostgresUnitOfWork, type WonderDatabase } from '@wonder/database';
import type { PendingEvent } from '@wonder/event-contracts';
import { asEventId, type IdGenerator } from '@wonder/identifiers';
import type { WonderRequestContext } from '@wonder/identity-context';
import type { ObjectStoragePort } from '@wonder/object-storage';
import { err, ok, wonderError, type Result } from '@wonder/result-types';
import { fromContext, type AuditWriter } from '@wonder/security-audit';
import type { DataWorkflowView, FounderExecutionTrace, StoryCostSummary } from './types.js';

export class FounderOperationsService {
  constructor(private readonly db: WonderDatabase) {}

  async executionTrace(
    executionId: string,
    tenantId: string,
    _context: WonderRequestContext
  ): Promise<Result<FounderExecutionTrace>> {
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id',$1,true)", [tenantId]);
      const execution = await client.query<{
        id: string;
        status: string;
        cost_budget_usd: string;
        cost_used_usd: string;
        started_at: Date;
        completed_at: Date | null;
        request_type: string;
        subject_scope: string;
      }>(
        `SELECT execution.id,execution.status,execution.cost_budget_usd,execution.cost_used_usd,
           execution.started_at,execution.completed_at,request.request_type,request.subject_scope
         FROM hermes.executions execution
         JOIN hermes.requests request ON request.id=execution.request_id
         WHERE execution.id=$1`,
        [executionId]
      );
      const row = execution.rows[0];
      if (!row) {
        await client.query('ROLLBACK');
        return err(wonderError('RESOURCE_NOT_FOUND', 'Execution trace was not found.'));
      }

      const tasks = await client.query<{
        title: string;
        status: string;
        updated_at: Date;
        engine_id: string;
      }>(
        `SELECT title,status,updated_at,engine_id FROM hermes.tasks
         WHERE execution_id=$1 ORDER BY created_at`,
        [executionId]
      );
      const models = await client.query<{
        provider_id: string;
        model_id: string;
        task_role: string;
        status: string;
        cost_usd: string;
        latency_ms: number;
        schema_passed: boolean;
        reason_codes: string[];
      }>(
        `SELECT provider_id,model_id,task_role,status,cost_usd,latency_ms,schema_passed,reason_codes
         FROM operations.model_executions WHERE hermes_execution_id=$1 ORDER BY created_at`,
        [executionId]
      );
      const publication = await client.query<{
        decision: string;
        reason_codes: string[];
        repair_count: number;
        policy_version: string;
        created_at: Date;
      }>(
        `SELECT decision,reason_codes,repair_count,policy_version,created_at
         FROM hermes.publication_reviews WHERE execution_id=$1 ORDER BY created_at DESC LIMIT 1`,
        [executionId]
      );
      const fallbacks = await client.query<{
        activated_at: Date;
        fallback_type: string;
        fallback_version: string;
        reason_codes: string[];
      }>(
        `SELECT activated_at,fallback_type,fallback_version,reason_codes
         FROM hermes.fallback_activations WHERE execution_id=$1 ORDER BY activated_at`,
        [executionId]
      );
      const story = await client.query<{ id: string }>(
        `SELECT published.id FROM story.published_stories published
         JOIN story.requests request ON request.id=published.request_id
         WHERE request.hermes_execution_id=$1 LIMIT 1`,
        [executionId]
      );
      const storyId = story.rows[0]?.id;
      const media = storyId
        ? await client.query<{
            role: string;
            status: string;
            provider_id: string | null;
            cost_usd: string;
          }>(
            `SELECT role,status,provider_id,cost_usd FROM media.jobs
             WHERE story_id=$1 ORDER BY role,page_number`,
            [storyId]
          )
        : { rows: [] };
      const feedback = storyId
        ? await client.query<{ total: string; safety: string; corrections: string }>(
            `SELECT count(*)::text total,
               count(*) FILTER(WHERE report_unsafe)::text safety,
               count(*) FILTER(WHERE correction IS NOT NULL)::text corrections
             FROM reading.feedback WHERE story_id=$1`,
            [storyId]
          )
        : { rows: [{ total: '0', safety: '0', corrections: '0' }] };
      await client.query('COMMIT');

      const timeline: FounderExecutionTrace['timeline'] = [
        {
          at: row.started_at.toISOString(),
          stage: 'Hermes execution',
          status: 'started',
          reasonCodes: [],
          versionReferences: {}
        }
      ];
      for (const task of tasks.rows) {
        timeline.push({
          at: task.updated_at.toISOString(),
          stage: task.title,
          status: task.status,
          reasonCodes: [],
          versionReferences: { engine: task.engine_id }
        });
      }
      for (const item of fallbacks.rows) {
        timeline.push({
          at: item.activated_at.toISOString(),
          stage: 'Golden Stable fallback',
          status: 'activated',
          reasonCodes: item.reason_codes ?? [],
          versionReferences: { fallback: item.fallback_version, type: item.fallback_type }
        });
      }
      if (publication.rows[0]) {
        timeline.push({
          at: publication.rows[0].created_at.toISOString(),
          stage: 'Publication review',
          status: publication.rows[0].decision,
          reasonCodes: publication.rows[0].reason_codes ?? [],
          versionReferences: { policy: publication.rows[0].policy_version }
        });
      }
      if (row.completed_at) {
        timeline.push({
          at: row.completed_at.toISOString(),
          stage: 'Hermes execution',
          status: row.status,
          reasonCodes: [],
          versionReferences: {}
        });
      }
      const feedbackSummary = feedback.rows[0] ?? { total: '0', safety: '0', corrections: '0' };
      return ok({
        executionId,
        tenantId,
        status: row.status,
        requestType: row.request_type,
        subjectScope: row.subject_scope,
        costBudgetUsd: Number(row.cost_budget_usd),
        costUsedUsd: Number(row.cost_used_usd),
        fallbackActive: fallbacks.rows.length > 0,
        timeline: timeline.sort((left, right) => left.at.localeCompare(right.at)),
        providerCalls: models.rows.map(model => ({
          providerId: model.provider_id,
          modelId: model.model_id,
          role: model.task_role,
          status: model.status,
          costUsd: Number(model.cost_usd),
          latencyMs: model.latency_ms,
          schemaPassed: model.schema_passed,
          reasonCodes: model.reason_codes ?? []
        })),
        ...(publication.rows[0]
          ? {
              publication: {
                decision: publication.rows[0].decision,
                reasonCodes: publication.rows[0].reason_codes ?? [],
                repairCount: publication.rows[0].repair_count
              }
            }
          : {}),
        media: media.rows.map(item => ({
          role: item.role,
          status: item.status,
          ...(item.provider_id ? { providerId: item.provider_id } : {}),
          costUsd: Number(item.cost_usd)
        })),
        feedbackSummary: {
          total: Number(feedbackSummary.total),
          safetyReports: Number(feedbackSummary.safety),
          corrections: Number(feedbackSummary.corrections)
        }
      });
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
      return err(wonderError('DATABASE_UNAVAILABLE', 'Execution trace could not be loaded.', true));
    } finally {
      client.release();
    }
  }

  async storyCost(
    storyId: string,
    tenantId: string,
    _context: WonderRequestContext
  ): Promise<Result<StoryCostSummary>> {
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id',$1,true)", [tenantId]);
      const result = await client.query<{
        execution_id: string;
        text_cost: string;
        repair_cost: string;
        failed_cost: string;
        media_cost: string;
      }>(
        `SELECT request.hermes_execution_id execution_id,
           COALESCE(sum(model.cost_usd) FILTER(
             WHERE model.repair_of_execution_id IS NULL AND model.status='success'),0)::text text_cost,
           COALESCE(sum(model.cost_usd) FILTER(
             WHERE model.repair_of_execution_id IS NOT NULL AND model.status='success'),0)::text repair_cost,
           COALESCE(sum(model.cost_usd) FILTER(WHERE model.status<>'success'),0)::text failed_cost,
           COALESCE((SELECT sum(job.cost_usd) FROM media.jobs job WHERE job.story_id=published.id),0)::text media_cost
         FROM story.published_stories published
         JOIN story.requests request ON request.id=published.request_id
         LEFT JOIN operations.model_executions model
           ON model.hermes_execution_id=request.hermes_execution_id
         WHERE published.id=$1
         GROUP BY request.hermes_execution_id,published.id`,
        [storyId]
      );
      await client.query('COMMIT');
      const row = result.rows[0];
      if (!row) return err(wonderError('STORY_NOT_FOUND', 'Published story was not found.'));
      const text = Number(row.text_cost);
      const repair = Number(row.repair_cost);
      const failed = Number(row.failed_cost);
      const media = Number(row.media_cost);
      return ok({
        storyId,
        executionId: row.execution_id,
        textGenerationUsd: text,
        repairUsd: repair,
        mediaUsd: media,
        failedCallUsd: failed,
        acceptedResultUsd: text + repair + failed + media
      });
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
      return err(wonderError('DATABASE_UNAVAILABLE', 'Story cost could not be calculated.', true));
    } finally {
      client.release();
    }
  }
}

export class FamilyDataControlService {
  constructor(
    private readonly db: WonderDatabase,
    private readonly uow: PostgresUnitOfWork,
    private readonly storage: ObjectStoragePort,
    private readonly audit: AuditWriter,
    private readonly ids: IdGenerator,
    private readonly clock: Clock
  ) {}

  requestExport(familyId: string, context: WonderRequestContext): Promise<Result<DataWorkflowView>> {
    return this.createWorkflow('family_export', familyId, context);
  }

  requestChildDeletion(childId: string, context: WonderRequestContext): Promise<Result<DataWorkflowView>> {
    return this.createWorkflow('child_deletion', childId, context);
  }

  async process(
    workflowId: string,
    context: WonderRequestContext
  ): Promise<Result<DataWorkflowView>> {
    const workflow = await this.loadWorkflow(workflowId, context);
    if (!workflow.ok || workflow.value.status === 'completed') return workflow;
    if (workflow.value.status === 'processing') {
      return err(wonderError('DELETION_IN_PROGRESS', 'This data workflow is already processing.', true));
    }
    return workflow.value.type === 'family_export'
      ? this.processExport(workflow.value, context)
      : this.processDeletion(workflow.value, context);
  }

  status(workflowId: string, context: WonderRequestContext): Promise<Result<DataWorkflowView>> {
    return this.loadWorkflow(workflowId, context);
  }

  async readArtifact(
    workflowId: string,
    context: WonderRequestContext
  ): Promise<Result<{ content: Uint8Array; contentType: string; checksum: string }>> {
    const workflow = await this.loadWorkflow(workflowId, context);
    if (!workflow.ok) return workflow;
    if (workflow.value.type !== 'family_export' || workflow.value.status !== 'completed') {
      return err(wonderError('EXPORT_NOT_READY', 'The family export is not ready.', true));
    }
    const key = exportObjectKey(context.tenant.tenantId, workflowId);
    const object = await this.storage.read(key);
    if (!object.ok) return object;
    return ok({
      content: object.value.content,
      contentType: object.value.object.contentType,
      checksum: object.value.object.checksum
    });
  }

  private createWorkflow(
    type: 'family_export' | 'child_deletion',
    subjectId: string,
    context: WonderRequestContext
  ): Promise<Result<DataWorkflowView>> {
    const workflowId = deterministicId('dataflow', `${context.tenant.tenantId}:${type}:${subjectId}`);
    return this.uow.execute(context, async tx => {
      const existing = await tx.database.query<WorkflowRow>(
        `SELECT id,type,status,tenant_id,subject_id,current_step,completed_steps,
           failure_reason_codes,artifact_url,created_at,completed_at
         FROM operations.data_workflows WHERE id=$1`,
        [workflowId]
      );
      if (existing.rows[0]) return ok(toWorkflow(existing.rows[0]));

      if (type === 'family_export') {
        const family = await tx.database.query<{ id: string }>(
          `SELECT id FROM family.families WHERE id=$1 AND deleted_at IS NULL`,
          [subjectId]
        );
        if (!family.rows[0]) return err(wonderError('FAMILY_NOT_FOUND', 'Family was not found.'));
      } else {
        const child = await tx.database.query<{ id: string }>(
          `SELECT id FROM family.children WHERE id=$1 AND status<>'deleted'`,
          [subjectId]
        );
        if (!child.rows[0]) return err(wonderError('CHILD_NOT_FOUND', 'Child was not found.'));
      }

      const now = this.clock.now();
      await tx.database.query(
        `INSERT INTO operations.data_workflows(
           id,tenant_id,type,subject_id,status,current_step,completed_steps,
           failure_reason_codes,requested_by_actor_id,created_at,updated_at)
         VALUES($1,$2,$3,$4,'requested','authorization_verified','[]','[]',$5,$6,$6)`,
        [workflowId, context.tenant.tenantId, type, subjectId, context.actor.actorId, now]
      );
      tx.addEvent(
        dataEvent(
          this.ids,
          this.clock,
          type === 'family_export' ? 'FamilyExportRequested' : 'ChildDeletionRequested',
          workflowId,
          context,
          { workflowId, subjectId }
        )
      );
      await this.audit.write(
        fromContext(context, {
          id: this.ids.next('audit'),
          eventType: type === 'family_export' ? 'FamilyExportRequested' : 'ChildDeletionRequested',
          action: type === 'family_export' ? 'family.export' : 'child.delete',
          resourceType: type === 'family_export' ? 'family' : 'child',
          resourceId: subjectId,
          result: 'completed',
          reasonCodes: [],
          occurredAt: now.toISOString()
        }),
        tx.database
      );
      return ok({
        workflowId,
        type,
        status: 'requested',
        tenantId: context.tenant.tenantId,
        subjectId,
        currentStep: 'authorization_verified',
        completedSteps: [],
        failureReasonCodes: [],
        createdAt: now.toISOString()
      });
    });
  }

  private async processExport(
    workflow: DataWorkflowView,
    context: WonderRequestContext
  ): Promise<Result<DataWorkflowView>> {
    const reserved = await this.reserveWorkflow(workflow.workflowId, context);
    if (!reserved.ok) return reserved;
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id',$1,true)", [context.tenant.tenantId]);
      const family = await client.query(
        `SELECT id,display_name,version,created_at FROM family.families WHERE id=$1`,
        [workflow.subjectId]
      );
      if (!family.rows[0]) {
        await client.query('ROLLBACK');
        return this.failWorkflow(workflow.workflowId, ['FAMILY_NOT_FOUND'], context);
      }
      const members = await client.query(
        `SELECT user_id,role,active FROM family.family_members WHERE family_id=$1`,
        [workflow.subjectId]
      );
      const children = await client.query(
        `SELECT child.id,child.status,child.version,profile.display_name,profile.age_band,
           profile.preferred_language,profile.accessibility_settings,profile.safety_settings
         FROM family.children child
         LEFT JOIN family.child_profiles profile ON profile.child_id=child.id
         WHERE child.family_id=$1`,
        [workflow.subjectId]
      );
      const consents = await client.query(
        `SELECT child_id,purpose_code,status,version,recipient_scope,provider_permissions,
           retention_conditions,expires_at,revoked_at
         FROM security.consents WHERE tenant_id=$1`,
        [context.tenant.tenantId]
      );
      const stories = await client.query(
        `SELECT published.id,published.child_id,published.title,published.summary,published.source_route,
           published.version,published.published_at,
           jsonb_agg(jsonb_build_object(
             'pageNumber',page.page_number,'text',page.text,
             'vocabularyAnnotations',page.vocabulary_annotations
           ) ORDER BY page.page_number) pages
         FROM story.published_stories published
         JOIN story.story_pages page ON page.story_id=published.id
         WHERE published.status='published'
         GROUP BY published.id`,
        []
      );
      await client.query('COMMIT');

      const bundle = {
        exportVersion: 1,
        generatedAt: this.clock.now().toISOString(),
        family: family.rows[0],
        members: members.rows,
        children: children.rows,
        consents: consents.rows,
        stories: stories.rows
      };
      const content = new TextEncoder().encode(JSON.stringify(bundle, null, 2));
      const assetKey = exportObjectKey(context.tenant.tenantId, workflow.workflowId);
      const stored = await this.storage.put(assetKey, content, 'application/json');
      if (!stored.ok) return this.failWorkflow(workflow.workflowId, [stored.error.code], context);

      return this.uow.execute(context, async tx => {
        const now = this.clock.now();
        const artifactUrl = `/api/v1/data-workflows/${workflow.workflowId}/artifact`;
        const steps = [
          'authorization_verified',
          'snapshot_created',
          'artifact_scoped',
          'completed'
        ];
        await tx.database.query(
          `UPDATE operations.data_workflows
           SET status='completed',current_step='completed',completed_steps=$2,artifact_url=$3,
             artifact_checksum=$4,completed_at=$5,updated_at=$5 WHERE id=$1`,
          [workflow.workflowId, steps, artifactUrl, stored.value.checksum, now]
        );
        tx.addEvent(
          dataEvent(this.ids, this.clock, 'FamilyExportCompleted', workflow.workflowId, context, {
            workflowId: workflow.workflowId,
            checksum: stored.value.checksum
          })
        );
        return ok({
          ...workflow,
          status: 'completed',
          currentStep: 'completed',
          completedSteps: steps,
          artifactUrl,
          completedAt: now.toISOString()
        });
      });
    } catch {
      await client.query('ROLLBACK').catch(() => undefined);
      return this.failWorkflow(workflow.workflowId, ['DATABASE_UNAVAILABLE'], context);
    } finally {
      client.release();
    }
  }

  private async processDeletion(
    workflow: DataWorkflowView,
    context: WonderRequestContext
  ): Promise<Result<DataWorkflowView>> {
    const reserved = await this.reserveWorkflow(workflow.workflowId, context);
    if (!reserved.ok) return reserved;
    let storageKeys: string[] = [];
    const removed = await this.uow.execute(context, async tx => {
      const child = await tx.database.query<{ id: string }>(
        `SELECT id FROM family.children WHERE id=$1 FOR UPDATE`,
        [workflow.subjectId]
      );
      if (!child.rows[0]) return err(wonderError('CHILD_NOT_FOUND', 'Child was not found.'));

      const media = await tx.database.query<{ storage_key: string }>(
        `SELECT storage_key FROM media.assets WHERE child_id=$1 AND deleted_at IS NULL`,
        [workflow.subjectId]
      );
      storageKeys = media.rows.map(row => row.storage_key);
      const now = this.clock.now();
      await tx.database.query(
        `UPDATE family.children SET status='deleting',deleted_at=COALESCE(deleted_at,$2),updated_at=$2 WHERE id=$1`,
        [workflow.subjectId, now]
      );
      await tx.database.query(
        `UPDATE identity.sessions SET revoked_at=COALESCE(revoked_at,$2) WHERE child_id=$1`,
        [workflow.subjectId, now]
      );
      await tx.database.query(
        `UPDATE security.capability_tokens SET revoked_at=COALESCE(revoked_at,$2)
         WHERE resource_id=$1 OR task_id IN(
           SELECT task.id FROM hermes.tasks task
           WHERE task.execution_id IN(
             SELECT request.hermes_execution_id FROM story.requests request WHERE request.child_id=$1
           )
         )`,
        [workflow.subjectId, now]
      );
      await tx.database.query(
        `UPDATE story.requests SET status='cancelled',cancellation_reason_code='DELETION_IN_PROGRESS',
           cancelled_at=$2,updated_at=$2
         WHERE child_id=$1 AND status NOT IN('published','cancelled','failed','rejected')`,
        [workflow.subjectId, now]
      );
      await tx.database.query(
        `UPDATE media.jobs SET status='cancelled',lease_owner=NULL,lease_expires_at=NULL,updated_at=$2
         WHERE child_id=$1 AND status IN('queued','processing')`,
        [workflow.subjectId, now]
      );

      await tx.database.query(`DELETE FROM reading.events WHERE child_id=$1`, [workflow.subjectId]);
      await tx.database.query(`DELETE FROM reading.sessions WHERE child_id=$1`, [workflow.subjectId]);
      await tx.database.query(`DELETE FROM reading.known_words WHERE child_id=$1`, [workflow.subjectId]);
      await tx.database.query(`DELETE FROM evaluation.normalized_evidence WHERE child_id=$1`, [workflow.subjectId]);
      await tx.database.query(`DELETE FROM reading.feedback WHERE child_id=$1`, [workflow.subjectId]);
      await tx.database.query(`DELETE FROM media.story_links WHERE child_id=$1`, [workflow.subjectId]);
      await tx.database.query(`DELETE FROM media.assets WHERE child_id=$1`, [workflow.subjectId]);
      await tx.database.query(`DELETE FROM media.jobs WHERE child_id=$1`, [workflow.subjectId]);

      const requests = await tx.database.query<{ id: string; hermes_execution_id: string | null }>(
        `SELECT id,hermes_execution_id FROM story.requests WHERE child_id=$1`,
        [workflow.subjectId]
      );
      const requestIds = requests.rows.map(row => row.id);
      const executionIds = requests.rows
        .map(row => row.hermes_execution_id)
        .filter((id): id is string => Boolean(id));
      if (requestIds.length > 0) {
        await tx.database.query(
          `UPDATE story.requests SET published_story_id=NULL,plan_id=NULL WHERE id=ANY($1::text[])`,
          [requestIds]
        );
        await tx.database.query(
          `DELETE FROM story.published_stories WHERE request_id=ANY($1::text[])`,
          [requestIds]
        );
        await tx.database.query(`DELETE FROM story.repair_attempts WHERE request_id=ANY($1::text[])`, [requestIds]);
        await tx.database.query(`DELETE FROM story.quality_reviews WHERE request_id=ANY($1::text[])`, [requestIds]);
        await tx.database.query(`DELETE FROM story.candidates WHERE request_id=ANY($1::text[])`, [requestIds]);
        await tx.database.query(`DELETE FROM story.plans WHERE request_id=ANY($1::text[])`, [requestIds]);
        await tx.database.query(`DELETE FROM story.profile_snapshots WHERE request_id=ANY($1::text[])`, [requestIds]);
        await tx.database.query(`DELETE FROM story.requests WHERE id=ANY($1::text[])`, [requestIds]);
      }
      if (executionIds.length > 0) {
        await tx.database.query(
          `DELETE FROM hermes.context_items WHERE envelope_id IN(
             SELECT id FROM hermes.context_envelopes WHERE execution_id=ANY($1::text[])
           )`,
          [executionIds]
        );
        await tx.database.query(
          `UPDATE hermes.requests SET intent='{}'::jsonb,status='privacy_scrubbed',updated_at=$2
           WHERE id IN(SELECT request_id FROM hermes.executions WHERE id=ANY($1::text[]))`,
          [executionIds, now]
        );
      }
      await tx.database.query(`DELETE FROM security.consents WHERE child_id=$1`, [workflow.subjectId]);
      await tx.database.query(`DELETE FROM family.child_preferences WHERE child_id=$1`, [workflow.subjectId]);
      await tx.database.query(`DELETE FROM family.child_profiles WHERE child_id=$1`, [workflow.subjectId]);

      const steps = [
        'authorization_verified',
        'new_processing_frozen',
        'sessions_and_capabilities_revoked',
        'active_data_removed'
      ];
      await tx.database.query(
        `UPDATE operations.data_workflows
         SET status='processing',current_step='object_deletion',completed_steps=$2,updated_at=$3
         WHERE id=$1`,
        [workflow.workflowId, steps, now]
      );
      return ok(undefined);
    });
    if (!removed.ok) return removed;

    const failures: string[] = [];
    for (const key of storageKeys) {
      const deleted = await this.storage.delete(key);
      if (!deleted.ok) failures.push(deleted.error.code);
    }
    if (failures.length > 0) return this.failWorkflow(workflow.workflowId, failures, context);

    return this.uow.execute(context, async tx => {
      const now = this.clock.now();
      await tx.database.query(
        `UPDATE family.children SET status='deleted',updated_at=$2 WHERE id=$1`,
        [workflow.subjectId, now]
      );
      const steps = [
        'authorization_verified',
        'new_processing_frozen',
        'sessions_and_capabilities_revoked',
        'active_data_removed',
        'object_deletion',
        'completed'
      ];
      await tx.database.query(
        `UPDATE operations.data_workflows
         SET status='completed',current_step='completed',completed_steps=$2,completed_at=$3,updated_at=$3
         WHERE id=$1`,
        [workflow.workflowId, steps, now]
      );
      tx.addEvent(
        dataEvent(this.ids, this.clock, 'ChildDeletionCompleted', workflow.workflowId, context, {
          workflowId: workflow.workflowId,
          childId: workflow.subjectId
        })
      );
      return ok({
        ...workflow,
        status: 'completed',
        currentStep: 'completed',
        completedSteps: steps,
        completedAt: now.toISOString()
      });
    });
  }

  private reserveWorkflow(workflowId: string, context: WonderRequestContext): Promise<Result<void>> {
    return this.uow.execute(context, async tx => {
      const reserved = await tx.database.query<{ id: string }>(
        `UPDATE operations.data_workflows
         SET status='processing',updated_at=$2
         WHERE id=$1 AND status IN('requested','failed')
         RETURNING id`,
        [workflowId, this.clock.now()]
      );
      return reserved.rows[0]
        ? ok(undefined)
        : err(wonderError('DELETION_IN_PROGRESS', 'This data workflow is already processing.', true));
    });
  }

  private loadWorkflow(
    id: string,
    context: WonderRequestContext
  ): Promise<Result<DataWorkflowView>> {
    return this.uow.execute(context, async tx => {
      const row = await tx.database.query<WorkflowRow>(
        `SELECT id,type,status,tenant_id,subject_id,current_step,completed_steps,
           failure_reason_codes,artifact_url,created_at,completed_at
         FROM operations.data_workflows WHERE id=$1`,
        [id]
      );
      return row.rows[0]
        ? ok(toWorkflow(row.rows[0]))
        : err(wonderError('RESOURCE_NOT_FOUND', 'Data workflow was not found.'));
    });
  }

  private async failWorkflow(
    id: string,
    reasons: string[],
    context: WonderRequestContext
  ): Promise<Result<never>> {
    await this.uow.execute(context, async tx => {
      await tx.database.query(
        `UPDATE operations.data_workflows
         SET status='failed',failure_reason_codes=$2,updated_at=$3 WHERE id=$1`,
        [id, reasons, this.clock.now()]
      );
      return ok(undefined);
    });
    return err(wonderError('EXPORT_NOT_READY', 'Data workflow did not complete safely.', true));
  }
}

interface WorkflowRow {
  id: string;
  type: 'family_export' | 'child_deletion';
  status: DataWorkflowView['status'];
  tenant_id: string;
  subject_id: string;
  current_step: string;
  completed_steps: string[];
  failure_reason_codes: string[];
  artifact_url: string | null;
  created_at: Date;
  completed_at: Date | null;
}

function toWorkflow(row: WorkflowRow): DataWorkflowView {
  return {
    workflowId: row.id,
    type: row.type,
    status: row.status,
    tenantId: row.tenant_id,
    subjectId: row.subject_id,
    currentStep: row.current_step,
    completedSteps: row.completed_steps ?? [],
    failureReasonCodes: row.failure_reason_codes ?? [],
    ...(row.artifact_url ? { artifactUrl: row.artifact_url } : {}),
    createdAt: row.created_at.toISOString(),
    ...(row.completed_at ? { completedAt: row.completed_at.toISOString() } : {})
  };
}

function deterministicId(prefix: string, value: string): string {
  return `${prefix}_${createHash('sha256').update(value).digest('hex').slice(0, 24)}`;
}

function exportObjectKey(tenantId: string, workflowId: string): string {
  return `families/${tenantId}/exports/${workflowId}.json`;
}

function dataEvent(
  ids: IdGenerator,
  clock: Clock,
  eventName: string,
  aggregateId: string,
  context: WonderRequestContext,
  payload: Record<string, unknown>
): PendingEvent {
  const now = clock.now().toISOString();
  return {
    eventId: asEventId(ids.next('evt')),
    eventName,
    eventVersion: 1,
    aggregateType: 'DataWorkflow',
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
    privacyClass: 'family_private',
    occurredAt: now,
    recordedAt: now,
    payload
  };
}

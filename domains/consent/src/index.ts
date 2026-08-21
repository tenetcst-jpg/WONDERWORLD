import type { Clock } from '@wonder/clock';
import { hashRequest, type PostgresUnitOfWork, type TenantSession } from '@wonder/database';
import type { PendingEvent } from '@wonder/event-contracts';
import {
  asConsentId,
  asEventId,
  type ChildId,
  type ConsentId,
  type IdGenerator
} from '@wonder/identifiers';
import type { WonderRequestContext } from '@wonder/identity-context';
import { err, ok, wonderError, type Result } from '@wonder/result-types';
import { fromContext, type AuditWriter } from '@wonder/security-audit';

export const CONSENT_PURPOSES = [
  'story_external_text_ai',
  'story_cover_generation',
  'story_page_images',
  'story_narration',
  'microphone_interaction',
  'long_term_personalization',
  'aggregate_platform_learning'
] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];

export interface GrantConsentCommand {
  childId: ChildId;
  purposeCode: ConsentPurpose;
  recipientScope?: Record<string, unknown>;
  providerPermissions?: Record<string, unknown>;
  retentionConditions?: Record<string, unknown>;
  expiresAt?: string;
  expectedVersion?: number;
  idempotencyKey: string;
}

export interface RevokeConsentCommand {
  childId: ChildId;
  purposeCode: ConsentPurpose;
  expectedVersion: number;
  idempotencyKey: string;
}

export interface ConsentView {
  id: ConsentId;
  childId: ChildId;
  purposeCode: ConsentPurpose;
  status: 'active' | 'revoked';
  version: number;
  propagationStatus: 'enforced' | 'pending' | 'failed';
  expiresAt?: string;
}

export class ConsentService {
  constructor(
    private readonly uow: PostgresUnitOfWork,
    private readonly audit: AuditWriter,
    private readonly ids: IdGenerator,
    private readonly clock: Clock
  ) {}

  async grant(
    command: GrantConsentCommand,
    context: WonderRequestContext
  ): Promise<Result<ConsentView>> {
    return this.uow.execute(context, async transaction => {
      const child = await transaction.database.query(
        'SELECT id FROM family.children WHERE id=$1 AND deleted_at IS NULL',
        [command.childId]
      );
      if (!child.rowCount) return err(wonderError('CHILD_NOT_FOUND', 'Child profile was not found.'));
      const current = await transaction.database.query<{
        id: string;
        version: number;
      }>(
        'SELECT id,version FROM security.consents WHERE child_id=$1 AND purpose_code=$2 FOR UPDATE',
        [command.childId, command.purposeCode]
      );
      const row = current.rows[0];
      if (row && command.expectedVersion !== undefined && row.version !== command.expectedVersion) {
        return err(wonderError('VERSION_CONFLICT', 'Consent changed in another session.'));
      }
      const id = row ? asConsentId(row.id) : asConsentId(this.ids.next('consent'));
      const version = (row?.version ?? 0) + 1;
      const now = this.clock.now();
      const expiresAt = command.expiresAt ? new Date(command.expiresAt) : null;
      await transaction.database.query(
        `INSERT INTO security.consents(
           id,tenant_id,child_id,purpose_code,status,version,granted_by_actor_id,
           recipient_scope,provider_permissions,retention_conditions,expires_at,
           revoked_at,propagation_status,created_at,updated_at)
         VALUES($1,$2,$3,$4,'active',$5,$6,$7,$8,$9,$10,NULL,'enforced',$11,$11)
         ON CONFLICT(child_id,purpose_code) DO UPDATE SET
           status='active',version=$5,granted_by_actor_id=$6,recipient_scope=$7,
           provider_permissions=$8,retention_conditions=$9,expires_at=$10,
           revoked_at=NULL,propagation_status='enforced',updated_at=$11`,
        [
          id,
          context.tenant.tenantId,
          command.childId,
          command.purposeCode,
          version,
          context.actor.actorId,
          command.recipientScope ?? {},
          command.providerPermissions ?? {},
          command.retentionConditions ?? {},
          expiresAt,
          now
        ]
      );
      await this.insertVersion(
        transaction.database,
        id,
        version,
        command.childId,
        command.purposeCode,
        'active',
        context,
        {
          recipientScope: command.recipientScope ?? {},
          providerPermissions: command.providerPermissions ?? {},
          retentionConditions: command.retentionConditions ?? {},
          expiresAt: command.expiresAt ?? null
        }
      );
      transaction.addEvent(this.event('ConsentGranted', id, version, command, context));
      await this.audit.write(
        fromContext(context, {
          id: this.ids.next('audit'),
          eventType: 'ConsentGranted',
          action: 'consent.grant',
          resourceType: 'consent',
          resourceId: id,
          result: 'completed',
          reasonCodes: [],
          occurredAt: now.toISOString()
        }),
        transaction.database
      );
      const view: ConsentView = {
        id,
        childId: command.childId,
        purposeCode: command.purposeCode,
        status: 'active',
        version,
        propagationStatus: 'enforced',
        ...(command.expiresAt ? { expiresAt: command.expiresAt } : {})
      };
      await transaction.saveIdempotency({
        id: this.ids.next('idem'),
        operationName: 'GrantConsent',
        key: command.idempotencyKey,
        requestHash: hashRequest(command),
        status: 'completed',
        response: { ...view },
        expiresAt: new Date(now.getTime() + 86_400_000)
      });
      return ok(view);
    });
  }

  async revoke(
    command: RevokeConsentCommand,
    context: WonderRequestContext
  ): Promise<Result<ConsentView>> {
    return this.uow.execute(context, async transaction => {
      const current = await transaction.database.query<{
        id: string;
        version: number;
        status: 'active' | 'revoked';
      }>(
        'SELECT id,version,status FROM security.consents WHERE child_id=$1 AND purpose_code=$2 FOR UPDATE',
        [command.childId, command.purposeCode]
      );
      const row = current.rows[0];
      if (!row) return err(wonderError('CONSENT_NOT_FOUND', 'Consent record was not found.'));
      if (row.version !== command.expectedVersion) {
        return err(wonderError('VERSION_CONFLICT', 'Consent changed in another session.'));
      }
      const version = row.version + 1;
      const now = this.clock.now();
      await transaction.database.query(
        `UPDATE security.consents SET status='revoked',version=$3,revoked_at=$4,
                propagation_status='pending',updated_at=$4
         WHERE child_id=$1 AND purpose_code=$2`,
        [command.childId, command.purposeCode, version, now]
      );
      await transaction.database.query(
        `UPDATE security.capability_tokens SET revoked_at=$3
         WHERE tenant_id=$1 AND resource_id=$2 AND purpose_code=$4 AND revoked_at IS NULL`,
        [context.tenant.tenantId, command.childId, now, command.purposeCode]
      );
      await transaction.database.query(
        `UPDATE security.consents SET propagation_status='enforced',updated_at=$3
         WHERE child_id=$1 AND purpose_code=$2`,
        [command.childId, command.purposeCode, now]
      );
      await this.insertVersion(
        transaction.database,
        asConsentId(row.id),
        version,
        command.childId,
        command.purposeCode,
        'revoked',
        context,
        { revokedAt: now.toISOString() }
      );
      transaction.addEvent(
        this.event('ConsentRevoked', asConsentId(row.id), version, command, context)
      );
      await this.audit.write(
        fromContext(context, {
          id: this.ids.next('audit'),
          eventType: 'ConsentRevoked',
          action: 'consent.revoke',
          resourceType: 'consent',
          resourceId: row.id,
          result: 'completed',
          reasonCodes: [],
          occurredAt: now.toISOString()
        }),
        transaction.database
      );
      const view: ConsentView = {
        id: asConsentId(row.id),
        childId: command.childId,
        purposeCode: command.purposeCode,
        status: 'revoked',
        version,
        propagationStatus: 'enforced'
      };
      await transaction.saveIdempotency({
        id: this.ids.next('idem'),
        operationName: 'RevokeConsent',
        key: command.idempotencyKey,
        requestHash: hashRequest(command),
        status: 'completed',
        response: { ...view },
        expiresAt: new Date(now.getTime() + 86_400_000)
      });
      return ok(view);
    });
  }

  async list(childId: ChildId, context: WonderRequestContext): Promise<Result<ConsentView[]>> {
    return this.uow.execute(context, async transaction => {
      const result = await transaction.database.query<{
        id: string;
        child_id: string;
        purpose_code: ConsentPurpose;
        status: 'active' | 'revoked';
        version: number;
        propagation_status: 'enforced' | 'pending' | 'failed';
        expires_at: Date | null;
      }>(
        `SELECT id,child_id,purpose_code,status,version,propagation_status,expires_at
         FROM security.consents WHERE child_id=$1 ORDER BY purpose_code`,
        [childId]
      );
      return ok(
        result.rows.map(row => ({
          id: asConsentId(row.id),
          childId,
          purposeCode: row.purpose_code,
          status: row.status,
          version: row.version,
          propagationStatus: row.propagation_status,
          ...(row.expires_at ? { expiresAt: row.expires_at.toISOString() } : {})
        }))
      );
    });
  }

  async evaluate(
    childId: ChildId,
    purposeCode: ConsentPurpose,
    context: WonderRequestContext
  ): Promise<Result<{ allowed: boolean; reasonCode?: string; version?: number }>> {
    return this.uow.execute<{ allowed: boolean; reasonCode?: string; version?: number }>(context, async transaction => {
      const result = await transaction.database.query<{
        status: 'active' | 'revoked';
        version: number;
        expires_at: Date | null;
      }>(
        'SELECT status,version,expires_at FROM security.consents WHERE child_id=$1 AND purpose_code=$2',
        [childId, purposeCode]
      );
      const row = result.rows[0];
      if (!row) return ok({ allowed: false, reasonCode: 'CONSENT_REQUIRED' });
      if (row.status !== 'active') return ok({ allowed: false, reasonCode: 'CONSENT_REVOKED', version: row.version });
      if (row.expires_at && row.expires_at.getTime() <= this.clock.now().getTime()) {
        return ok({ allowed: false, reasonCode: 'CONSENT_REQUIRED', version: row.version });
      }
      return ok({ allowed: true, version: row.version });
    });
  }

  private async insertVersion(
    database: TenantSession,
    consentId: ConsentId,
    version: number,
    childId: ChildId,
    purposeCode: ConsentPurpose,
    status: string,
    context: WonderRequestContext,
    snapshot: Record<string, unknown>
  ): Promise<void> {
    await database.query(
      `INSERT INTO security.consent_versions(
         consent_id,version,tenant_id,child_id,purpose_code,status,snapshot,
         changed_by_actor_id,changed_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        consentId,
        version,
        context.tenant.tenantId,
        childId,
        purposeCode,
        status,
        snapshot,
        context.actor.actorId,
        this.clock.now()
      ]
    );
  }

  private event(
    eventName: string,
    consentId: ConsentId,
    version: number,
    command: { childId: ChildId; purposeCode: ConsentPurpose },
    context: WonderRequestContext
  ): PendingEvent {
    const now = this.clock.now().toISOString();
    return {
      eventId: asEventId(this.ids.next('evt')),
      eventName,
      eventVersion: 1,
      aggregateType: 'Consent',
      aggregateId: consentId,
      aggregateVersion: version,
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
      payload: { consentId, childId: command.childId, purposeCode: command.purposeCode, version }
    };
  }
}

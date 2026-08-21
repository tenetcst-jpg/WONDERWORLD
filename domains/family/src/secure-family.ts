import { createHash } from 'node:crypto';
import type { Clock } from '@wonder/clock';
import { hashRequest, type PostgresUnitOfWork } from '@wonder/database';
import type { PendingEvent } from '@wonder/event-contracts';
import {
  asChildId,
  asEventId,
  asFamilyId,
  asTenantId,
  type ChildId,
  type FamilyId,
  type IdGenerator,
  type TenantId,
  type UserId
} from '@wonder/identifiers';
import type { WonderRequestContext } from '@wonder/identity-context';
import { err, ok, wonderError, type Result } from '@wonder/result-types';
import { fromContext, type AuditWriter } from '@wonder/security-audit';

export type AgeBand = '2-3' | '4-5' | '6-7' | '8-10';

export interface CreateSecureFamilyCommand {
  displayName: string;
  ownerUserId: UserId;
  idempotencyKey: string;
}

export interface CreateChildCommand {
  familyId: FamilyId;
  displayName: string;
  ageBand: AgeBand;
  preferredLanguage: string;
  timezone: string;
  accessibilitySettings?: Record<string, unknown>;
  safetySettings?: Record<string, unknown>;
  idempotencyKey: string;
}

export interface UpdateChildProfileCommand {
  childId: ChildId;
  expectedVersion: number;
  displayName?: string;
  ageBand?: AgeBand;
  preferredLanguage?: string;
  timezone?: string;
  accessibilitySettings?: Record<string, unknown>;
  safetySettings?: Record<string, unknown>;
}

export class SecureFamilyService {
  constructor(
    private readonly uow: PostgresUnitOfWork,
    private readonly audit: AuditWriter,
    private readonly ids: IdGenerator,
    private readonly clock: Clock
  ) {}

  async createFamily(
    command: CreateSecureFamilyCommand,
    context: WonderRequestContext
  ): Promise<Result<{ familyId: FamilyId; tenantId: TenantId; version: number }>> {
    const familyId = asFamilyId(
      `fam_${createHash('sha256')
        .update(`${command.ownerUserId}:${command.idempotencyKey}`)
        .digest('hex')
        .slice(0, 26)}`
    );
    const tenantId = asTenantId(String(familyId));
    return this.uow.executeForTenant(context, tenantId, async transaction => {
      const userProjection = await transaction.database.query<{ active_tenant_id: string | null }>(
        'SELECT active_tenant_id FROM identity.users WHERE id=$1 FOR UPDATE',
        [command.ownerUserId]
      );
      const activeTenant = userProjection.rows[0]?.active_tenant_id;
      if (activeTenant && activeTenant !== tenantId) {
        return err(wonderError('VERSION_CONFLICT', 'This account already belongs to an active family.'));
      }
      const existingFamily = await transaction.database.query<{ id: string; version: number }>(
        'SELECT id,version FROM family.families WHERE id=$1 AND deleted_at IS NULL',
        [familyId]
      );
      if (existingFamily.rows[0]) {
        return ok({ familyId, tenantId, version: existingFamily.rows[0].version });
      }
      const name = command.displayName.trim();
      if (name.length < 2 || name.length > 100) {
        return err(wonderError('SCHEMA_INVALID', 'Family name must be between 2 and 100 characters.'));
      }
      const now = this.clock.now();
      await transaction.database.query(
        `INSERT INTO family.families(
           id,tenant_id,display_name,version,created_by_actor_id,created_at,updated_at)
         VALUES($1,$2,$3,1,$4,$5,$5)`,
        [familyId, tenantId, name, context.actor.actorId, now]
      );
      await transaction.database.query(
        `INSERT INTO family.family_members(family_id,tenant_id,user_id,role,active)
         VALUES($1,$2,$3,'family_owner',true)`,
        [familyId, tenantId, command.ownerUserId]
      );
      await transaction.database.query(
        `UPDATE identity.users SET active_tenant_id=$2,active_family_role='family_owner',updated_at=$3
         WHERE id=$1`,
        [command.ownerUserId, tenantId, now]
      );
      const event = this.event(
        'FamilyCreated',
        'Family',
        familyId,
        1,
        tenantId,
        context,
        { familyId, displayName: name, ownerUserId: command.ownerUserId }
      );
      transaction.addEvent(event);
      await this.audit.write(
        fromContext(context, {
          id: this.ids.next('audit'),
          eventType: 'FamilyCreated',
          action: 'family.create',
          resourceType: 'family',
          resourceId: familyId,
          result: 'completed',
          reasonCodes: [],
          occurredAt: now.toISOString()
        }),
        transaction.database
      );
      const response = { familyId, tenantId, version: 1 };
      await transaction.saveIdempotency({
        id: this.ids.next('idem'),
        operationName: 'CreateSecureFamily',
        key: command.idempotencyKey,
        requestHash: hashRequest(command),
        status: 'completed',
        response,
        expiresAt: new Date(now.getTime() + 86_400_000)
      });
      return ok(response);
    });
  }

  async createChild(
    command: CreateChildCommand,
    context: WonderRequestContext
  ): Promise<Result<{ childId: ChildId; profileVersion: number }>> {
    const childId = asChildId(this.ids.next('child'));
    return this.uow.execute(context, async transaction => {
      const family = await transaction.database.query(
        'SELECT id FROM family.families WHERE id=$1 AND deleted_at IS NULL',
        [command.familyId]
      );
      if (!family.rowCount) return err(wonderError('FAMILY_NOT_FOUND', 'Family was not found.'));
      const now = this.clock.now();
      const name = command.displayName.trim();
      if (name.length < 1 || name.length > 60) {
        return err(wonderError('SCHEMA_INVALID', 'Child display name is invalid.'));
      }
      await transaction.database.query(
        `INSERT INTO family.children(
           id,family_id,tenant_id,status,version,created_by_actor_id,created_at,updated_at)
         VALUES($1,$2,$3,'active',1,$4,$5,$5)`,
        [childId, command.familyId, context.tenant.tenantId, context.actor.actorId, now]
      );
      await transaction.database.query(
        `INSERT INTO family.child_profiles(
           child_id,tenant_id,display_name,age_band,preferred_language,timezone,
           accessibility_settings,safety_settings,version,updated_by_actor_id,created_at,updated_at)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8,1,$9,$10,$10)`,
        [
          childId,
          context.tenant.tenantId,
          name,
          command.ageBand,
          command.preferredLanguage,
          command.timezone,
          command.accessibilitySettings ?? {},
          command.safetySettings ?? {},
          context.actor.actorId,
          now
        ]
      );
      transaction.addEvent(
        this.event('ChildProfileCreated', 'Child', childId, 1, context.tenant.tenantId, context, {
          childId,
          familyId: command.familyId,
          ageBand: command.ageBand,
          preferredLanguage: command.preferredLanguage
        })
      );
      await this.audit.write(
        fromContext(context, {
          id: this.ids.next('audit'),
          eventType: 'ChildProfileCreated',
          action: 'child.create',
          resourceType: 'child',
          resourceId: childId,
          result: 'completed',
          reasonCodes: [],
          occurredAt: now.toISOString()
        }),
        transaction.database
      );
      const response = { childId, profileVersion: 1 };
      await transaction.saveIdempotency({
        id: this.ids.next('idem'),
        operationName: 'CreateChild',
        key: command.idempotencyKey,
        requestHash: hashRequest(command),
        status: 'completed',
        response,
        expiresAt: new Date(now.getTime() + 86_400_000)
      });
      return ok(response);
    });
  }

  async updateChildProfile(
    command: UpdateChildProfileCommand,
    context: WonderRequestContext
  ): Promise<Result<{ childId: ChildId; profileVersion: number }>> {
    return this.uow.execute(context, async transaction => {
      const current = await transaction.database.query<{
        display_name: string;
        age_band: AgeBand;
        preferred_language: string;
        timezone: string;
        accessibility_settings: Record<string, unknown>;
        safety_settings: Record<string, unknown>;
        version: number;
      }>(
        `SELECT display_name,age_band,preferred_language,timezone,
                accessibility_settings,safety_settings,version
         FROM family.child_profiles WHERE child_id=$1 FOR UPDATE`,
        [command.childId]
      );
      const row = current.rows[0];
      if (!row) return err(wonderError('CHILD_NOT_FOUND', 'Child profile was not found.'));
      if (row.version !== command.expectedVersion) {
        return err(wonderError('VERSION_CONFLICT', 'Child profile changed in another session.'));
      }
      const nextVersion = row.version + 1;
      const now = this.clock.now();
      await transaction.database.query(
        `UPDATE family.child_profiles SET
           display_name=$2,age_band=$3,preferred_language=$4,timezone=$5,
           accessibility_settings=$6,safety_settings=$7,version=$8,
           updated_by_actor_id=$9,updated_at=$10
         WHERE child_id=$1 AND version=$11`,
        [
          command.childId,
          command.displayName?.trim() ?? row.display_name,
          command.ageBand ?? row.age_band,
          command.preferredLanguage ?? row.preferred_language,
          command.timezone ?? row.timezone,
          command.accessibilitySettings ?? row.accessibility_settings,
          command.safetySettings ?? row.safety_settings,
          nextVersion,
          context.actor.actorId,
          now,
          row.version
        ]
      );
      await transaction.database.query(
        'UPDATE family.children SET version=version+1,updated_at=$2 WHERE id=$1',
        [command.childId, now]
      );
      transaction.addEvent(
        this.event(
          'ChildProfileUpdated',
          'Child',
          command.childId,
          nextVersion,
          context.tenant.tenantId,
          context,
          { childId: command.childId, profileVersion: nextVersion }
        )
      );
      return ok({ childId: command.childId, profileVersion: nextVersion });
    });
  }

  async getChild(
    childId: ChildId,
    context: WonderRequestContext
  ): Promise<Result<Record<string, unknown>>> {
    return this.uow.execute(context, async transaction => {
      const result = await transaction.database.query(
        `SELECT c.id,c.family_id,c.status,c.version,p.display_name,p.age_band,
                p.preferred_language,p.timezone,p.accessibility_settings,
                p.safety_settings,p.version profile_version
         FROM family.children c JOIN family.child_profiles p ON p.child_id=c.id
         WHERE c.id=$1 AND c.deleted_at IS NULL`,
        [childId]
      );
      const row = result.rows[0];
      return row ? ok(row) : err(wonderError('CHILD_NOT_FOUND', 'Child profile was not found.'));
    });
  }

  private event(
    eventName: string,
    aggregateType: string,
    aggregateId: string,
    aggregateVersion: number,
    tenantId: TenantId,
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
      aggregateVersion,
      tenantId,
      ownerType: 'family',
      ownerId: tenantId,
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

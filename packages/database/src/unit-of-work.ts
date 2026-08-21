import { createHash } from 'node:crypto';
import type { PendingEvent } from '@wonder/event-contracts';
import type { WonderRequestContext } from '@wonder/identity-context';
import { asTenantId, type TenantId } from '@wonder/identifiers';
import { err, wonderError, type Result } from '@wonder/result-types';
import { tenantSession, type TenantSession, type WonderDatabase } from './client.js';

export interface IdempotencyRecord {
  id: string;
  operationName: string;
  key: string;
  requestHash: string;
  status: string;
  response?: Record<string, unknown>;
  expiresAt: Date;
}

export interface UowTx {
  database: TenantSession;
  addEvent(event: PendingEvent): void;
  saveIdempotency(record: IdempotencyRecord): Promise<void>;
}

export class PostgresUnitOfWork {
  constructor(private readonly db: WonderDatabase) {}

  execute<T>(
    context: WonderRequestContext,
    operation: (transaction: UowTx) => Promise<Result<T>>
  ): Promise<Result<T>> {
    return this.executeForTenant(context, context.tenant.tenantId, operation);
  }

  async executeForTenant<T>(
    context: WonderRequestContext,
    tenantId: TenantId,
    operation: (transaction: UowTx) => Promise<Result<T>>
  ): Promise<Result<T>> {
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const session = tenantSession(client);
      for (const [key, value] of [
        ['app.tenant_id', tenantId],
        ['app.actor_id', context.actor.actorId],
        ['app.purpose_code', context.purposeCode],
        ['app.policy_decision_id', context.policyDecisionId]
      ]) {
        await session.query('SELECT set_config($1,$2,true)', [key, value]);
      }

      const events: PendingEvent[] = [];
      const transaction: UowTx = {
        database: session,
        addEvent: event => events.push(event),
        saveIdempotency: async record => {
          await session.query(
            `INSERT INTO platform.idempotency_records(
               id,tenant_id,actor_id,operation_name,idempotency_key,request_hash,
               status,response_reference,expires_at)
             VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
            [
              record.id,
              tenantId,
              context.actor.actorId,
              record.operationName,
              record.key,
              record.requestHash,
              record.status,
              record.response ?? null,
              record.expiresAt
            ]
          );
        }
      };

      const result = await operation(transaction);
      if (!result.ok) {
        await client.query('ROLLBACK');
        return result;
      }

      for (const event of events) {
        await session.query(
          `INSERT INTO platform.outbox_events(
             id,stream_name,event_name,event_version,aggregate_type,aggregate_id,aggregate_version,
             tenant_id,privacy_class,payload,headers)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [
            event.eventId,
            eventRoute(event.eventName),
            event.eventName,
            event.eventVersion,
            event.aggregateType,
            event.aggregateId,
            event.aggregateVersion,
            event.tenantId,
            event.privacyClass,
            event.payload,
            {
              actorId: event.actorId,
              actorType: event.actorType,
              requestId: event.requestId ?? null,
              correlationId: event.correlationId,
              purposeCode: event.purposeCode,
              policyDecisionId: context.policyDecisionId,
              policyVersion: context.policyVersion,
              emergencyMode: context.emergencyMode,
              ownerType: event.ownerType,
              ownerId: event.ownerId,
              occurredAt: event.occurredAt,
              recordedAt: event.recordedAt
            }
          ]
        );
      }
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      const reference = createHash('sha256').update(String(error)).digest('hex').slice(0, 12);
      return err(wonderError('DATABASE_UNAVAILABLE', 'Protected transaction failed.', true, reference));
    } finally {
      client.release();
    }
  }
}

export const hashRequest = (value: unknown): string =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

export const platformTenantId = (): TenantId => asTenantId('platform_public');

function eventRoute(eventName: string): string {
  if (eventName === 'StoryGenerationRequested') return 'story-generation';
  if (eventName === 'StoryMediaRequested') return 'story-media';
  return 'platform-events';
}

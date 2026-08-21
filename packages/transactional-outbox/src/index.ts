import type { WonderDatabase } from '@wonder/database';
import type { WonderLogger } from '@wonder/observability';

export interface OutboxEventRow {
  id: string;
  stream_name: string;
  event_name: string;
  event_version: number;
  aggregate_type: string;
  aggregate_id: string;
  aggregate_version: number;
  tenant_id: string;
  privacy_class: string;
  payload: Record<string, unknown>;
  headers: Record<string, unknown>;
}

export interface EventPublisher {
  publish(stream: string, event: OutboxEventRow): Promise<void>;
}

export class LoggingEventPublisher implements EventPublisher {
  constructor(private readonly log: WonderLogger) {}

  publish(stream: string, event: OutboxEventRow): Promise<void> {
    this.log.info(
      { stream, eventId: event.id, eventName: event.event_name, route: event.stream_name },
      'Wonder Engine event published'
    );
    return Promise.resolve();
  }
}

export class OutboxRelay {
  constructor(
    private readonly db: WonderDatabase,
    private readonly publisher: EventPublisher,
    private readonly routeName: string,
    private readonly stream: string,
    private readonly owner: string,
    private readonly log: WonderLogger
  ) {}

  async batch(limit = 50): Promise<number> {
    const client = await this.db.pool.connect();
    try {
      await client.query('BEGIN');
      const claimed = await client.query<OutboxEventRow>(
        `WITH candidates AS (
           SELECT id FROM platform.outbox_events
           WHERE stream_name=$1 AND published_at IS NULL AND available_at<=now()
             AND (lease_expires_at IS NULL OR lease_expires_at<now())
           ORDER BY created_at
           FOR UPDATE SKIP LOCKED
           LIMIT $2
         )
         UPDATE platform.outbox_events event
         SET lease_owner=$3,
             lease_expires_at=now()+interval '5 minutes',
             publish_attempts=publish_attempts+1
         FROM candidates
         WHERE event.id=candidates.id
         RETURNING event.*`,
        [this.routeName, limit, this.owner]
      );
      await client.query('COMMIT');

      for (const row of claimed.rows) {
        try {
          await this.publisher.publish(this.stream, row);
          await this.db.pool.query(
            `UPDATE platform.outbox_events
             SET published_at=now(),lease_owner=NULL,lease_expires_at=NULL,last_error_code=NULL
             WHERE id=$1 AND lease_owner=$2`,
            [row.id, this.owner]
          );
        } catch (error) {
          this.log.error({ err: error, eventId: row.id, route: this.routeName }, 'Outbox publish failed');
          await this.db.pool.query(
            `UPDATE platform.outbox_events
             SET last_error_code='OUTBOX_PUBLICATION_FAILED',lease_owner=NULL,lease_expires_at=NULL,
                 available_at=now()+least(interval '5 minutes', interval '5 seconds' * GREATEST(1,publish_attempts))
             WHERE id=$1 AND lease_owner=$2`,
            [row.id, this.owner]
          );
        }
      }
      return claimed.rowCount ?? 0;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }
}

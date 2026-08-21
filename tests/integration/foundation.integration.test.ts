import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { SystemClock } from '@wonder/clock';
import { migrate, PostgresUnitOfWork, WonderDatabase } from '@wonder/database';
import { CreateFamilyHandler, FamilyRepository } from '@wonder/domain-family';
import { UlidGenerator } from '@wonder/identifiers';
import { AuditWriter } from '@wonder/security-audit';
import { testContext } from '@wonder/testing';

const url = process.env.TEST_DATABASE_URL;
const suite = url ? describe : describe.skip;

suite('foundation', () => {
  let database: WonderDatabase;

  beforeAll(async () => {
    await migrate(url!);
    database = new WonderDatabase({ url: url!, maxConnections: 2, statementTimeoutMs: 5000 });
  });

  it('commits family, audit, idempotency and outbox', async () => {
    const tenantId = `tenant_${randomUUID().replaceAll('-', '')}`;
    const handler = new CreateFamilyHandler(
      new PostgresUnitOfWork(database),
      new FamilyRepository(),
      new AuditWriter(),
      new UlidGenerator(),
      new SystemClock()
    );
    const result = await handler.handle(
      {
        commandName: 'CreateFamily',
        displayName: 'Test Family',
        idempotencyKey: `integration-${randomUUID()}`
      },
      testContext(tenantId)
    );
    expect(result.ok).toBe(true);
    const client = await database.pool.connect();
    await client.query('BEGIN');
    await client.query('SELECT set_config($1,$2,true)', ['app.tenant_id', tenantId]);
    const counts = await client.query<{ families: string; audits: string; outbox: string }>(
      'SELECT(SELECT count(*) FROM family.families) families,(SELECT count(*) FROM security.audit_records) audits,(SELECT count(*) FROM platform.outbox_events) outbox'
    );
    await client.query('ROLLBACK');
    client.release();
    expect(Number(counts.rows[0]?.families)).toBeGreaterThan(0);
    expect(Number(counts.rows[0]?.audits)).toBeGreaterThan(0);
    expect(Number(counts.rows[0]?.outbox)).toBeGreaterThan(0);
  });
});

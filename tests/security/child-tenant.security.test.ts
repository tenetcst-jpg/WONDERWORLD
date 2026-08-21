import { beforeAll, describe, expect, it } from 'vitest';
import { migrate, WonderDatabase } from '@wonder/database';

const databaseUrl = process.env.TEST_DATABASE_URL;
const suite = databaseUrl ? describe : describe.skip;

suite('child tenant isolation', () => {
  let database: WonderDatabase;

  beforeAll(async () => {
    await migrate(databaseUrl!);
    database = new WonderDatabase({
      url: databaseUrl!,
      maxConnections: 2,
      statementTimeoutMs: 5000
    });
    const client = await database.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT set_config('app.tenant_id','tenant_child_a',true)");
      await client.query(
        `INSERT INTO identity.users(id,email_normalized,status,email_verified_at)
         VALUES('user_child_a','child-a@example.test','active',now()) ON CONFLICT DO NOTHING`
      );
      await client.query(
        `INSERT INTO family.families(id,tenant_id,display_name,created_by_actor_id)
         VALUES('tenant_child_a','tenant_child_a','A','user_child_a') ON CONFLICT DO NOTHING`
      );
      await client.query(
        `INSERT INTO family.children(id,family_id,tenant_id,created_by_actor_id)
         VALUES('child_a','tenant_child_a','tenant_child_a','user_child_a') ON CONFLICT DO NOTHING`
      );
      await client.query(
        `INSERT INTO family.child_profiles(
           child_id,tenant_id,display_name,age_band,preferred_language,updated_by_actor_id)
         VALUES('child_a','tenant_child_a','Child A','6-7','en','user_child_a')
         ON CONFLICT(child_id) DO NOTHING`
      );
      await client.query('COMMIT');
    } finally {
      client.release();
    }
  });

  it('does not expose a child profile to another tenant', async () => {
    const client = await database.pool.connect();
    try {
      await client.query('BEGIN READ ONLY');
      await client.query("SELECT set_config('app.tenant_id','tenant_child_b',true)");
      const result = await client.query("SELECT child_id FROM family.child_profiles WHERE child_id='child_a'");
      expect(result.rowCount).toBe(0);
      await client.query('COMMIT');
    } finally {
      client.release();
    }
  });
});

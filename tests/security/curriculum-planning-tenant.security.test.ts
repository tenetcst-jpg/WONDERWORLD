import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('Sprint 13 learning-plan privacy and integrity', () => {
  it('forces tenant isolation on plans and their revision history', async () => {
    const sql = await readFile(new URL('../../packages/database/src/migrations/0038_parent_learning_plans_rls.sql', import.meta.url), 'utf8');
    for (const table of ['learning_plans', 'learning_plan_revisions']) {
      expect(sql).toContain(`ALTER TABLE family.${table} FORCE ROW LEVEL SECURITY`);
    }
    expect(sql.match(/current_setting\('app\.tenant_id',true\)/g)).toHaveLength(4);
  });

  it('binds every plan record to a child in the same family tenant', async () => {
    const sql = await readFile(new URL('../../packages/database/src/migrations/0037_parent_learning_plans.sql', import.meta.url), 'utf8');
    expect(sql.match(/FOREIGN KEY\(child_id,tenant_id\)/g)?.length).toBeGreaterThanOrEqual(2);
    expect(sql).toContain("WHERE status='draft'");
    expect(sql).toContain("WHERE status='active'");
    expect(sql).toContain('UNIQUE(tenant_id,actor_id,idempotency_key)');
  });

  it('preserves append-only review evidence and freezes approved content', async () => {
    const sql = await readFile(new URL('../../packages/database/src/migrations/0039_parent_learning_plans_integrity.sql', import.meta.url), 'utf8');
    expect(sql).toContain('Learning plan revisions are append-only.');
    expect(sql).toContain("NEW.status='active'");
    expect(sql).toContain('requires explicit parent approval evidence');
    expect(sql).toContain('Approved learning plan content is immutable');
  });
});

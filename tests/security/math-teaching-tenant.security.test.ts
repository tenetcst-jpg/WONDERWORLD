import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('Sprint 11 visual mathematics privacy and tenant security', () => {
  it('forces RLS on lesson and event records', async () => {
    const sql = await readFile(new URL('../../packages/database/src/migrations/0034_math_teaching_rls.sql', import.meta.url), 'utf8');
    for (const table of ['teaching_lessons','teaching_events']) {
      expect(sql).toContain(`ALTER TABLE math.${table} FORCE ROW LEVEL SECURITY`);
    }
    expect(sql).toContain("current_setting('app.tenant_id',true)");
  });

  it('binds visual lessons to the child, problem set, and problem inside the same tenant', async () => {
    const sql = await readFile(new URL('../../packages/database/src/migrations/0033_math_teaching.sql', import.meta.url), 'utf8');
    expect(sql).toContain('FOREIGN KEY(child_id,tenant_id)');
    expect(sql).toContain('FOREIGN KEY(problem_set_id,tenant_id)');
    expect(sql).toContain('FOREIGN KEY(problem_id,tenant_id)');
    expect(sql).toContain('UNIQUE(tenant_id,actor_id,idempotency_key)');
  });

  it('keeps events append-only and visual rendering free of model execution', async () => {
    const integrity = await readFile(new URL('../../packages/database/src/migrations/0035_math_teaching_integrity.sql', import.meta.url), 'utf8');
    const packageJson = JSON.parse(await readFile(new URL('../../domains/math-teaching/package.json', import.meta.url), 'utf8')) as {dependencies: Record<string,string>};
    const compiler = await readFile(new URL('../../domains/math-teaching/src/compiler.ts', import.meta.url), 'utf8');
    expect(integrity).toContain('Math teaching events are append-only');
    expect(packageJson.dependencies['@wonder/model-gateway']).toBeUndefined();
    expect(compiler).not.toContain('eval(');
    expect(compiler).not.toContain('new Function');
  });
});

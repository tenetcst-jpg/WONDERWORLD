import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('Sprint 9 mathematics tenant and evidence security', () => {
  it('forces tenant RLS on every family-private mathematics table', async () => {
    const sql=await readFile(new URL('../../packages/database/src/migrations/0028_math_kernel_rls.sql',import.meta.url),'utf8');
    for(const table of ['problem_sets','problem_items','answer_checks']){
      expect(sql).toContain(`ALTER TABLE math.${table} FORCE ROW LEVEL SECURITY`);
      expect(sql).toContain(`CREATE POLICY math_${table}_tenant_policy`);
    }
    expect(sql).toContain("current_setting('app.tenant_id',true)");
  });

  it('binds child, problem set, and problem rows to the same tenant', async () => {
    const sql=await readFile(new URL('../../packages/database/src/migrations/0027_math_kernel.sql',import.meta.url),'utf8');
    expect(sql).toContain('FOREIGN KEY(child_id,tenant_id) REFERENCES family.children(id,tenant_id)');
    expect(sql).toContain('FOREIGN KEY(problem_set_id,tenant_id) REFERENCES math.problem_sets(id,tenant_id)');
    expect(sql).toContain('FOREIGN KEY(problem_id,tenant_id) REFERENCES math.problem_items(id,tenant_id)');
  });

  it('keeps answer evidence append-only and the pure kernel free from external AI', async () => {
    const integrity=await readFile(new URL('../../packages/database/src/migrations/0029_math_kernel_integrity.sql',import.meta.url),'utf8');
    expect(integrity).toContain('Math answer checks are append-only evidence.');
    const packageJson=JSON.parse(await readFile(new URL('../../domains/math-kernel/package.json',import.meta.url),'utf8')) as {dependencies:Record<string,string>};
    expect(packageJson.dependencies['@wonder/model-gateway']).toBeUndefined();
  });
});

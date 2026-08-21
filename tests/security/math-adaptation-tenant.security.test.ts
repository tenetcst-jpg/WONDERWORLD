import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('Sprint 10 adaptive mathematics privacy and tenant security',()=>{
  it('forces RLS on every adaptive evidence table',async()=>{
    const sql=await readFile(new URL('../../packages/database/src/migrations/0031_math_adaptation_rls.sql',import.meta.url),'utf8');
    for(const table of ['adaptation_evidence','adaptation_snapshots','misconception_hypotheses','adaptation_decisions','adaptation_resets']){
      expect(sql).toContain(table);
      expect(sql).toContain('FORCE ROW LEVEL SECURITY');
    }
    expect(sql).toContain("current_setting('app.tenant_id',true)");
  });

  it('binds private adaptive records to a child inside the same tenant',async()=>{
    const sql=await readFile(new URL('../../packages/database/src/migrations/0030_math_adaptation.sql',import.meta.url),'utf8');
    expect(sql.match(/FOREIGN KEY\(child_id,tenant_id\) REFERENCES family\.children\(id,tenant_id\)/g)?.length).toBeGreaterThanOrEqual(5);
    expect(sql).toContain('UNIQUE(tenant_id,answer_check_id)');
  });

  it('keeps evidence and snapshots append-only and provides reset events instead of silent rewriting',async()=>{
    const integrity=await readFile(new URL('../../packages/database/src/migrations/0032_math_adaptation_integrity.sql',import.meta.url),'utf8');
    expect(integrity).toContain('adaptation evidence is append-only');
    expect(integrity).toContain('snapshots are immutable');
    const packageJson=JSON.parse(await readFile(new URL('../../domains/math-adaptation/package.json',import.meta.url),'utf8')) as {dependencies:Record<string,string>};
    expect(packageJson.dependencies['@wonder/model-gateway']).toBeUndefined();
  });
});

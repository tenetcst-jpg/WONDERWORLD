import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

const migrations = [
  '0020_reading_experience_rls.sql',
  '0022_story_media_rls.sql',
  '0024_founder_operations_rls.sql'
];

describe('Sprint 5–8 tenant isolation', () => {
  for (const migration of migrations) {
    it(`${migration} forces RLS and uses transaction tenant context`, async () => {
      const sql = await readFile(new URL(`../../packages/database/src/migrations/${migration}`, import.meta.url), 'utf8');
      expect(sql).toContain('FORCE ROW LEVEL SECURITY');
      expect(sql).toContain("current_setting('app.tenant_id',true)");
    });
  }

  it('does not route private media or family exports through globally public paths', async () => {
    const api = await readFile(new URL('../../apps/wondernest-api/src/app.ts', import.meta.url), 'utf8');
    expect(api).toContain("'media.read','read_family_content'");
    expect(api).toContain("'family.export','export_data'");
    expect(api).toContain("cache-control','private,no-store");
  });
});

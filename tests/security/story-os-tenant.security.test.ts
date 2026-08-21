import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

const migrationUrl = new URL('../../packages/database/src/migrations/0017_story_os_rls.sql', import.meta.url);

describe('Story OS tenant and publication security gate', () => {
  it('forces RLS on every tenant-scoped Story OS table', async () => {
    const sql = await readFile(migrationUrl, 'utf8');
    const tables = [
      "('story','requests')", "('story','profile_snapshots')", "('story','plans')",
      "('story','candidates')", "('story','quality_reviews')", "('story','repair_attempts')",
      "('story','published_stories')", "('story','story_pages')", "('story','story_characters')",
      "('story','story_fingerprints')", "('operations','model_executions')"
    ];
    for (const table of tables) expect(sql).toContain(table);
    expect(sql).toContain('FORCE ROW LEVEL SECURITY');
    expect(sql).toContain("current_setting(''app.tenant_id'', true)");
  });

  it('stores candidate and published states separately', async () => {
    const sql = await readFile(new URL('../../packages/database/src/migrations/0016_story_os.sql', import.meta.url), 'utf8');
    expect(sql).toContain('CREATE TABLE story.candidates');
    expect(sql).toContain('CREATE TABLE story.published_stories');
    expect(sql).toContain("publication_status text NOT NULL");
    expect(sql).toContain("status text NOT NULL CHECK(status IN ('published','deleted','superseded'))");
  });
});

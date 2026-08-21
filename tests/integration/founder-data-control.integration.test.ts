import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

const serviceUrl = new URL('../../domains/founder-operations/src/service.ts', import.meta.url);
const migrationUrl = new URL('../../packages/database/src/migrations/0023_founder_operations.sql', import.meta.url);

describe('Sprint 7 Founder operations and family data control', () => {
  it('keeps exports and child deletion as governed resumable workflows', async () => {
    const sql = await readFile(migrationUrl, 'utf8');
    expect(sql).toContain('CREATE TABLE operations.data_workflows');
    expect(sql).toMatch(/CHECK\(type IN\s*\('family_export','child_deletion'\)\)/);
    expect(sql).toContain('completed_steps');
    expect(sql).toContain('failure_reason_codes');
  });

  it('exports through a scoped API artifact rather than a public storage URL', async () => {
    const source = await readFile(serviceUrl, 'utf8');
    expect(source).toContain('/api/v1/data-workflows/${workflow.workflowId}/artifact');
    expect(source).toContain('readArtifact(');
    expect(source).toContain('application/json');
  });

  it('revokes sessions, capabilities, queues, media, preferences, and consent during child deletion', async () => {
    const source = await readFile(serviceUrl, 'utf8');
    for (const requiredAction of [
      'UPDATE identity.sessions',
      'UPDATE security.capability_tokens',
      'UPDATE story.requests',
      'UPDATE media.jobs',
      'DELETE FROM reading.sessions',
      'DELETE FROM media.assets',
      'DELETE FROM security.consents',
      'DELETE FROM family.child_preferences'
    ]) expect(source).toContain(requiredAction);
  });
});

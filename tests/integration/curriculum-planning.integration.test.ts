import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { compileLearningPlan } from '@wonder/domain-curriculum-planning';

describe('Sprint 13 parent learning-plan integration', () => {
  it('compiles one governed four-week path that connects stories and mathematics', () => {
    const plan = compileLearningPlan({
      goals: ['storytelling', 'number_sense', 'measurement'],
      interests: ['space', 'gardens'],
      weeklyRhythm: 'focused',
      supports: ['short_sessions', 'visual_math'],
      avoidTopics: ['storms']
    }, '8-10');

    expect(plan.weeks).toHaveLength(4);
    expect(plan.weeks.every(week => week.activities.some(activity => activity.kind === 'story'))).toBe(true);
    expect(plan.weeks.every(week => week.activities.some(activity => activity.kind === 'mathematics'))).toBe(true);
    expect(plan.storyLearningIntentIds.length).toBeGreaterThan(0);
    expect(plan.mathConceptIds.length).toBeGreaterThan(0);
    expect(plan.avoidTopics).toEqual(['storms']);
  });

  it('requires an adult policy decision and explicit approval before a plan becomes active', async () => {
    const api = await readFile(new URL('../../apps/wondernest-api/src/app.ts', import.meta.url), 'utf8');
    const service = await readFile(new URL('../../domains/curriculum-planning/src/service.ts', import.meta.url), 'utf8');
    expect(api).toContain("'learning-plan.approve', 'modify_permissions'");
    expect(api).toContain('requireTenantHuman(request, response)');
    expect(service).toContain("SET status='active',parent_approved_at");
    expect(service).toContain("source_type,\n           confidence,status");
    expect(service).toContain("'parent_explicit',1,'active'");
    expect(service).toContain("status='superseded'");
  });
});

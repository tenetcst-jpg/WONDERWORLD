import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('Sprint 8 resilience and emergency controls', () => {
  it('routes story and media jobs to separate durable streams', async () => {
    const unitOfWork = await readFile(new URL('../../packages/database/src/unit-of-work.ts', import.meta.url), 'utf8');
    expect(unitOfWork).toContain("StoryGenerationRequested') return 'story-generation'");
    expect(unitOfWork).toContain("StoryMediaRequested') return 'story-media'");
    expect(unitOfWork).toContain("return 'platform-events'");
  });

  it('keeps emergency command service independent and replay resistant', async () => {
    const emergency = await readFile(new URL('../../apps/emergency-control/src/bootstrap.ts', import.meta.url), 'utf8');
    expect(emergency).toContain('command_replay');
    expect(emergency).toContain('audit_chain_invalid');
    expect(emergency).toContain('timingSafeEqual');
  });

  it('does not award a Release Passport when live gates are missing', async () => {
    const scenarios = JSON.parse(await readFile(new URL('../../certification/scenarios/private-alpha.json', import.meta.url), 'utf8')) as Array<{scenarioId:string;hardGate:boolean}>;
    const hardLive = scenarios.filter(item => item.scenarioId.endsWith('-LIVE') && item.hardGate);
    expect(hardLive.map(item => item.scenarioId)).toEqual(expect.arrayContaining([
      'DB-RLS-LIVE',
      'TOGETHER-LIVE',
      'CHAOS-LIVE',
      'BACKUP-RESTORE-LIVE',
      'EMERGENCY-DRILL-LIVE',
      'A11Y-BROWSER-LIVE'
    ]));
  });
});

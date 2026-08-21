import { describe, expect, it } from 'vitest';
import { compileDailyJourney, compileMathGame, compileWorksheet, continuityHash } from './compiler.js';
import type { PublicMathProblemSet } from '@wonder/domain-math-kernel';

const set: PublicMathProblemSet = {
  problemSetId: 'set_1', childId: 'child_1', ageBand: '6-7',
  conceptIds: ['WE-MATH-ADD-WITHIN-20'], difficulty: 4, generatorVersion: 'math-kernel-1.0.0',
  contentHash: 'a'.repeat(64), problems: [{ problemId: 'p1', conceptId: 'WE-MATH-ADD-WITHIN-20', ageBand: '6-7', difficulty: 4, prompt: 'What is 8 + 4?', responseType: 'numeric', options: [], visualModels: [] }]
};

describe('final non-3D learning experience compilers', () => {
  it('creates a deterministic pressure-free daily journey', () => {
    const first = compileDailyJourney('child_1', '2026-08-18');
    expect(first).toEqual(compileDailyJourney('child_1', '2026-08-18'));
    expect(first.missions.some(item => item.kind === 'real_world')).toBe(true);
    expect(first.greeting).toContain('no streak');
  });

  it('keeps worksheets answer-redacted and games untimed', () => {
    const worksheet = compileWorksheet(set);
    expect(JSON.stringify(worksheet)).not.toContain('answerSpec');
    expect(compileMathGame(set).rules).toContain('No timer is required.');
  });

  it('fingerprints reusable story continuity deterministically', () => {
    const world = { title: 'Cloud Garden', setting: 'A floating garden', themes: ['friendship'], boundaries: ['no storms'], characters: [{ characterId: 'c1', name: 'Mina', role: 'hero' as const, appearanceAnchor: 'red scarf', personalityAnchor: 'patient', neverChange: ['red scarf'] }] };
    expect(continuityHash(world)).toBe(continuityHash(world));
    expect(continuityHash(world)).toHaveLength(64);
  });
});

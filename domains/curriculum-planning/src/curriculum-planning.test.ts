import { describe, expect, it } from 'vitest';
import { compileLearningPlan } from './compiler.js';
import type { LearningPlanSpecification } from './types.js';

describe('parent learning-plan compiler', () => {
  it('uses only age-suitable governed mathematics concepts', () => {
    const plan = compileLearningPlan({
      goals: ['fractions', 'measurement', 'reading_confidence'],
      interests: ['oceans'],
      weeklyRhythm: 'steady',
      supports: ['visual_math'],
      avoidTopics: []
    }, '6-7');
    expect(plan.mathConceptIds.length).toBeGreaterThan(0);
    expect(plan.mathConceptIds).not.toContain('WE-MATH-FRACTION-EQUIVALENT');
    expect(plan.weeks).toHaveLength(4);
    expect(plan.weeks.every(week => week.approximateMinutesPerSession === 15)).toBe(true);
  });

  it('is deterministic and preserves parent boundaries', () => {
    const input: LearningPlanSpecification = {
      goals: ['vocabulary', 'geometry'],
      interests: ['space'],
      weeklyRhythm: 'gentle' as const,
      supports: ['read_aloud'],
      avoidTopics: ['storms']
    };
    const first = compileLearningPlan(input, '4-5');
    const second = compileLearningPlan(input, '4-5');
    expect(first).toEqual(second);
    expect(first.avoidTopics).toEqual(['storms']);
    expect(first.guardrails.join(' ')).toContain('parent must approve');
  });
});

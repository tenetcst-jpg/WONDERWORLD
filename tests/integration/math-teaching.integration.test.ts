import { describe, expect, it } from 'vitest';
import { generateMathProblem, type MathConceptId } from '@wonder/domain-math-kernel';
import {
  compileMathTeachingLesson,
  projectMathTeachingLesson,
  transitionProfessorCog,
  validateMathTeachingLesson
} from '@wonder/domain-math-teaching';

const scenarios: Array<{ conceptId: MathConceptId; ageBand: '2-3'|'4-5'|'6-7'|'8-10'; difficulty: 2|4|6 }> = [
  { conceptId: 'WE-MATH-COUNT-TO-10', ageBand: '2-3', difficulty: 2 },
  { conceptId: 'WE-MATH-ADD-WITHIN-20', ageBand: '6-7', difficulty: 4 },
  { conceptId: 'WE-MATH-PLACE-VALUE-HUNDREDS', ageBand: '8-10', difficulty: 6 },
  { conceptId: 'WE-MATH-MULTIPLY-EQUAL-GROUPS', ageBand: '6-7', difficulty: 4 },
  { conceptId: 'WE-MATH-FRACTION-IDENTIFY', ageBand: '6-7', difficulty: 4 },
  { conceptId: 'WE-MATH-TIME-HOUR-HALF-QUARTER', ageBand: '6-7', difficulty: 4 },
  { conceptId: 'WE-MATH-MONEY-COIN-TOTALS', ageBand: '6-7', difficulty: 4 },
  { conceptId: 'WE-MATH-GEOMETRY-RECTANGLE-AREA', ageBand: '8-10', difficulty: 6 },
  { conceptId: 'WE-MATH-DATA-READ-BAR-CHART', ageBand: '6-7', difficulty: 4 }
];

describe('Sprint 11 visual mathematics integration', () => {
  it('compiles accessible deterministic lessons across the visual model catalog', () => {
    for (const scenario of scenarios) {
      const generated = generateMathProblem(scenario.conceptId, scenario.ageBand, scenario.difficulty, `s11:${scenario.conceptId}`);
      expect(generated.ok).toBe(true);
      if (!generated.ok) continue;
      const lesson = compileMathTeachingLesson({
        lessonId: `lesson_${scenario.conceptId}`,
        childId: 'child_visual',
        problemSetId: 'set_visual',
        problem: generated.value
      });
      const second = compileMathTeachingLesson({
        lessonId: `lesson_${scenario.conceptId}`,
        childId: 'child_visual',
        problemSetId: 'set_visual',
        problem: generated.value
      });
      expect(lesson.contentHash).toBe(second.contentHash);
      expect(validateMathTeachingLesson(lesson).valid).toBe(true);
      expect(projectMathTeachingLesson(lesson).scenes.every(scene => scene.access === 'initial')).toBe(true);
    }
  });

  it('unlocks hints one level at a time and keeps solution scenes gated', () => {
    const generated = generateMathProblem('WE-MATH-ADD-WITHIN-20', '6-7', 4, 's11-gating');
    expect(generated.ok).toBe(true);
    if (!generated.ok) return;
    let lesson = compileMathTeachingLesson({ lessonId: 'lesson_gate', childId: 'child_visual', problemSetId: 'set_visual', problem: generated.value });
    expect(projectMathTeachingLesson(lesson).scenes.some(scene => scene.access === 'worked_solution')).toBe(false);
    for (let level = 1; level <= 3; level += 1) {
      const transition = transitionProfessorCog(lesson, 'hint_requested');
      lesson = { ...lesson, professor: transition.professor, unlockLevel: transition.unlockLevel, activeRepresentation: transition.activeRepresentation };
      expect(lesson.unlockLevel).toBe(level);
    }
    expect(projectMathTeachingLesson(lesson).scenes.some(scene => scene.access === 'worked_solution')).toBe(true);
  });
});

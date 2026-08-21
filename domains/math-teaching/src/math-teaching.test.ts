import { describe, expect, it } from 'vitest';
import { generateMathProblem } from '@wonder/domain-math-kernel';
import { compileMathTeachingLesson, projectMathTeachingLesson, transitionProfessorCog, validateMathTeachingLesson } from './index.js';

describe('visual mathematics teaching', () => {
  it('compiles deterministic, accessible tracks without leaking the worked solution initially', () => {
    const problem = generateMathProblem('WE-MATH-FRACTION-IDENTIFY', '6-7', 4, 'sprint11-fraction');
    expect(problem.ok).toBe(true);
    if (!problem.ok) return;
    const first = compileMathTeachingLesson({ lessonId: 'lesson_1', childId: 'child_1', problemSetId: 'set_1', problem: problem.value });
    const second = compileMathTeachingLesson({ lessonId: 'lesson_1', childId: 'child_1', problemSetId: 'set_1', problem: problem.value });
    expect(first.contentHash).toBe(second.contentHash);
    const report = validateMathTeachingLesson(first);
    expect(report.valid).toBe(true);
    expect(report.representations).toContain('fraction_bar');
    expect(projectMathTeachingLesson(first).scenes.every(scene => scene.access === 'initial')).toBe(true);
  });

  it('unlocks bounded hints and changes representation deterministically', () => {
    const problem = generateMathProblem('WE-MATH-ADD-WITHIN-20', '6-7', 5, 'sprint11-addition');
    expect(problem.ok).toBe(true);
    if (!problem.ok) return;
    const lesson = compileMathTeachingLesson({ lessonId: 'lesson_2', childId: 'child_1', problemSetId: 'set_1', problem: problem.value });
    const hinted = transitionProfessorCog(lesson, 'hint_requested');
    expect(hinted.unlockLevel).toBe(1);
    const changed = transitionProfessorCog({ ...lesson, ...hinted }, 'another_way_requested');
    expect(changed.activeRepresentation).not.toBe(lesson.activeRepresentation);
  });
});

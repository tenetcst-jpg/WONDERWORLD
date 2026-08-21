import type { MathTeachingLesson, PublicMathTeachingLesson, SceneAccess } from './types.js';

const ACCESS_LEVEL: Record<SceneAccess, number> = { initial: 0, hint_1: 1, hint_2: 2, worked_solution: 3 };

export function projectMathTeachingLesson(lesson: MathTeachingLesson): PublicMathTeachingLesson {
  const active = lesson.tracks.find(track => track.representation === lesson.activeRepresentation) ?? lesson.tracks[0];
  const visibleScenes = (active?.scenes ?? []).filter(scene => ACCESS_LEVEL[scene.access] <= lesson.unlockLevel);
  return {
    lessonId: lesson.lessonId,
    childId: lesson.childId,
    problemId: lesson.problemId,
    problemSetId: lesson.problemSetId,
    conceptId: lesson.conceptId,
    ageBand: lesson.ageBand,
    difficulty: lesson.difficulty,
    title: lesson.title,
    learningGoal: lesson.learningGoal,
    activeRepresentation: lesson.activeRepresentation,
    availableRepresentations: lesson.tracks.map(track => ({ representation: track.representation, label: track.label, whyUseful: track.whyUseful })),
    scenes: visibleScenes,
    professor: lesson.professor,
    unlockLevel: lesson.unlockLevel,
    compilerVersion: lesson.compilerVersion,
    contentHash: lesson.contentHash,
    ...(lesson.createdAt ? { createdAt: lesson.createdAt } : {})
  };
}

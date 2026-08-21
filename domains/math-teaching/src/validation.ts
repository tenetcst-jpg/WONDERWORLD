import type { MathTeachingLesson, TeachingValidationReport } from './types.js';

export function validateMathTeachingLesson(lesson: MathTeachingLesson): TeachingValidationReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const sceneIds = new Set<string>();
  let sceneCount = 0;
  let nodeCount = 0;

  if (lesson.tracks.length < 1 || lesson.tracks.length > 3) errors.push('A lesson must contain one to three representations.');
  if (!lesson.tracks.some(track => track.representation === lesson.activeRepresentation)) errors.push('The active representation is missing.');

  for (const track of lesson.tracks) {
    if (track.scenes.length < 2 || track.scenes.length > 8) errors.push(`${track.representation} must contain two to eight scenes.`);
    sceneCount += track.scenes.length;
    for (const scene of track.scenes) {
      if (sceneIds.has(scene.sceneId)) errors.push(`Duplicate scene ID: ${scene.sceneId}`);
      sceneIds.add(scene.sceneId);
      if (!scene.altSummary.trim()) errors.push(`Scene ${scene.sceneId} has no accessible summary.`);
      if (!scene.reducedMotionSafe) errors.push(`Scene ${scene.sceneId} has no reduced-motion path.`);
      if (scene.nodes.length > 160) errors.push(`Scene ${scene.sceneId} exceeds the primitive budget.`);
      nodeCount += scene.nodes.length;
      for (const node of scene.nodes) {
        if (!node.altText.trim()) errors.push(`Node ${node.id} has no alternative text.`);
        if ([node.box.x, node.box.y, node.box.width, node.box.height].some(value => !Number.isFinite(value))) errors.push(`Node ${node.id} has invalid geometry.`);
        if (node.box.x < 0 || node.box.y < 0 || node.box.x + node.box.width > 100 || node.box.y + node.box.height > 100) warnings.push(`Node ${node.id} reaches outside the normalized whiteboard.`);
      }
    }
  }

  if (nodeCount > 900) errors.push('Lesson exceeds the total node budget.');
  if (lesson.contentHash.length !== 64) errors.push('Lesson content hash is malformed.');

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    sceneCount,
    nodeCount,
    representations: lesson.tracks.map(track => track.representation)
  };
}

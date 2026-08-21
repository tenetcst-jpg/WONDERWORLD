import type { ConceptEvidenceSnapshot } from './types.js';
export const REVIEW_SCHEDULER_VERSION = 'math-review-1.0.0';
export function nextReviewAt(snapshot: ConceptEvidenceSnapshot, now: Date): string | undefined {
  if (snapshot.validEvidenceCount === 0) return undefined;
  const days = snapshot.confidence === 'strong' ? 14 : snapshot.confidence === 'supported' ? 7 : snapshot.confidence === 'disputed' ? 1 : 2;
  return new Date(now.getTime()+days*86_400_000).toISOString();
}
export function isReviewDue(snapshot: ConceptEvidenceSnapshot, now: Date): boolean {
  return Boolean(snapshot.nextReviewAt && new Date(snapshot.nextReviewAt).getTime() <= now.getTime());
}

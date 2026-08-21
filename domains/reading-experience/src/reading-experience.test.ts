import { describe, expect, it } from 'vitest';
import { UlidGenerator } from '@wonder/identifiers';
import { FeedbackNormalizer } from './feedback.js';

describe('FeedbackNormalizer', () => {
  it('treats a correction as supported evidence without making a permanent identity claim', () => {
    const result = new FeedbackNormalizer(new UlidGenerator()).normalize({ childId: 'child_1', storyId: 'story_1', source: 'child', childChoice: 'not_true_about_me', idempotencyKey: 'feedback-0001' }, new Date('2026-01-01T00:00:00Z'));
    expect(result[0]?.status).toBe('supported');
    expect(result[0]?.candidateEffects).toContain('dispute_personalization_evidence');
  });
});

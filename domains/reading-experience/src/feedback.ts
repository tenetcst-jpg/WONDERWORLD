import type { IdGenerator } from '@wonder/identifiers';
import type { ChildStoryFeedbackChoice, NormalizedFeedbackEvidence, SubmitStoryFeedbackInput } from './types.js';

const CHILD_OBSERVATIONS: Record<ChildStoryFeedbackChoice, { observation: string; effects: string[]; confidence: number }> = {
  loved_it: { observation: 'The child explicitly reported enjoying this story.', effects: ['retain_strategy_candidate'], confidence: 0.72 },
  it_was_okay: { observation: 'The child explicitly reported a neutral response.', effects: ['no_change'], confidence: 0.65 },
  not_for_me: { observation: 'The child explicitly reported that this story was not a good fit.', effects: ['reduce_exact_strategy_candidate'], confidence: 0.72 },
  too_hard: { observation: 'The child explicitly reported that the story felt too difficult.', effects: ['simpler_language_candidate'], confidence: 0.85 },
  too_easy: { observation: 'The child explicitly reported that the story felt too easy.', effects: ['richer_language_candidate'], confidence: 0.82 },
  another_kind: { observation: 'The child explicitly requested a different kind of story.', effects: ['increase_variety_candidate'], confidence: 0.76 },
  not_true_about_me: { observation: 'The child corrected personalization used in the story.', effects: ['dispute_personalization_evidence'], confidence: 0.95 }
};

export class FeedbackNormalizer {
  constructor(private readonly ids: IdGenerator) {}

  normalize(input: SubmitStoryFeedbackInput, now: Date): NormalizedFeedbackEvidence[] {
    const evidence: NormalizedFeedbackEvidence[] = [];
    if (input.source === 'child' && input.childChoice) {
      const definition = CHILD_OBSERVATIONS[input.childChoice];
      evidence.push({
        evidenceId: this.ids.next('evidence'),
        storyId: input.storyId,
        childId: input.childId,
        source: 'child_explicit',
        observation: definition.observation,
        confidence: definition.confidence,
        alternativeExplanations: ['The child may be tired, interrupted, or reacting to one scene rather than the whole strategy.'],
        candidateEffects: definition.effects,
        status: input.childChoice === 'not_true_about_me' ? 'supported' : 'provisional',
        validUntil: new Date(now.getTime() + 90 * 86_400_000).toISOString()
      });
    }
    if (input.source === 'parent') {
      const ratings = input.parentRatings ?? {};
      const observations: string[] = [];
      for (const [key, value] of Object.entries(ratings)) {
        if (value !== undefined) observations.push(`${key}=${value}/5`);
      }
      if (input.correction) observations.push(`Parent correction: ${input.correction.trim().slice(0, 500)}`);
      if (input.reportUnsafe) observations.push('Parent reported potentially unsuitable content.');
      if (observations.length) {
        evidence.push({
          evidenceId: this.ids.next('evidence'),
          storyId: input.storyId,
          childId: input.childId,
          source: 'parent_explicit',
          observation: observations.join(' '),
          confidence: input.reportUnsafe || input.correction ? 0.95 : 0.82,
          alternativeExplanations: ['The observation may reflect one reading context and should be compared with quality evidence.'],
          candidateEffects: input.reportUnsafe ? ['safety_review_required'] : ['quality_review_candidate'],
          status: input.reportUnsafe || input.correction ? 'supported' : 'provisional'
        });
      }
    }
    return evidence;
  }
}

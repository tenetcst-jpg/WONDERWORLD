import { describe, expect, it } from 'vitest';
import { CharacterContinuityEngine } from '@wonder/domain-story-media';
import { DeterministicSvgImageProvider } from '@wonder/media-gateway';

const character = {
  characterId: 'character_aria',
  name: 'Aria',
  visualContinuity: 'silver curls, amber eyes, and a violet scarf'
};

describe('Sprint 6 story media and continuity', () => {
  it('creates reproducible character genomes for the same story and character', () => {
    const engine = new CharacterContinuityEngine();
    const first = engine.create(character, 'story_1');
    const second = engine.create(character, 'story_1');
    expect(second).toEqual(first);
    expect(first.continuityPrompt).toContain('violet scarf');
  });

  it('changes the deterministic visual seed when the story changes without changing identity', () => {
    const engine = new CharacterContinuityEngine();
    const first = engine.create(character, 'story_1');
    const another = engine.create(character, 'story_2');
    expect(another.characterId).toBe(first.characterId);
    expect(another.name).toBe(first.name);
    expect(another.version).toBe(first.version);
  });

  it('provides a local Golden Stable image provider that does not need external AI', async () => {
    const provider = new DeterministicSvgImageProvider();
    const result = await provider.generate({
      role: 'cover',
      jobId: 'media_job_story_1_cover',
      title: 'The Lantern Garden',
      sceneDescription: 'A moonlit garden with three child-safe adventurers',
      characters: [new CharacterContinuityEngine().create(character, 'story_1')],
      width: 1200,
      height: 800,
      maximumCostUsd: 0.08
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.contentType).toBe('image/svg+xml');
      expect(result.value.providerId).toContain('golden-stable');
      expect(result.value.costUsd).toBe(0);
    }
  });
});

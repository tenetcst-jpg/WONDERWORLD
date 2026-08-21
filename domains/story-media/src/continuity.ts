import { createHash } from 'node:crypto';
import type { CharacterVisualGenome } from '@wonder/media-gateway';

const SILHOUETTES = ['small and rounded', 'tall and gently angular', 'compact with a wide stance', 'soft triangular silhouette'];
const FACES = ['bright oval face with expressive brows', 'round face with curious eyes', 'gentle face with a tiny freckle pattern', 'soft square face with warm eyes'];
const CLOTHING = ['layered explorer coat', 'simple tunic with stitched symbols', 'practical overalls with a star pocket', 'flowing capelet over comfortable clothes'];
const ITEMS = ['glowing compass', 'tiny satchel', 'silver leaf pin', 'spiral notebook'];

export class CharacterContinuityEngine {
  create(character: { characterId: string; name: string; visualContinuity: string }, storyId: string): CharacterVisualGenome {
    const hash = createHash('sha256').update(`${storyId}:${character.characterId}:${character.visualContinuity}`).digest();
    const pick = <T>(values: readonly T[], index: number): T => values[hash[index]! % values.length]!;
    const silhouette = pick(SILHOUETTES, 0);
    const face = pick(FACES, 1);
    const clothing = pick(CLOTHING, 2);
    const signatureItem = pick(ITEMS, 3);
    const hairOrHead = character.visualContinuity || 'distinctive head shape preserved from the approved story plan';
    const scale = `${90 + (hash[4]! % 21)} percent of the principal character scale`;
    return {
      characterId: character.characterId,
      name: character.name,
      silhouette,
      face,
      hairOrHead,
      clothing,
      signatureItem,
      scale,
      continuityPrompt: `${character.name}: ${silhouette}; ${face}; ${hairOrHead}; ${clothing}; always carries ${signatureItem}; ${scale}. Preserve all traits in every scene.`,
      version: 'character-visual-genome-1.0'
    };
  }
}

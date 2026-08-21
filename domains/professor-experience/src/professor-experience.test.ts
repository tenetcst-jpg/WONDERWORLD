import { describe, expect, it } from 'vitest';
import {
  buildProfessorExperienceFrame,
  OBSIDIAN_HOLOSLATE_SPECIFICATION,
  PROFESSOR_COG_GENOME
} from './index.js';

describe('Professor Experience Foundation', () => {
  it('selects a deterministic object and accessible experience frame', () => {
    const frame = buildProfessorExperienceFrame({
      state: 'hinting',
      representation: 'fraction_bar',
      dialogue: 'Let us split the whole into equal parts.'
    });
    expect(frame.object.key).toBe('fraction_splitter');
    expect(frame.gesture).toBe('point');
    expect(frame.visemeTimeline.at(-1)?.viseme).toBe('rest');
    expect(frame.bubbleMode).toBe('expanded_in_fullscreen');
  });

  it('locks the restrained Obsidian HoloSlate direction', () => {
    expect(OBSIDIAN_HOLOSLATE_SPECIFICATION.boardMaterial).toBe('dark_obsidian_glass');
    expect(OBSIDIAN_HOLOSLATE_SPECIFICATION.emitters).toEqual(['left', 'right']);
    expect(OBSIDIAN_HOLOSLATE_SPECIFICATION.particlePolicy).toBe('bounded_and_optional');
    expect(PROFESSOR_COG_GENOME.personality.prohibitedPatterns).toContain('fixed ability labels');
  });
});

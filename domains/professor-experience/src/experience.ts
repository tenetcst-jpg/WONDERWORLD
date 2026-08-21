import type { ProfessorCogState, TeachingRepresentation } from '@wonder/domain-math-teaching';

export type ProfessorGesture =
  | 'greet'
  | 'point'
  | 'present'
  | 'group'
  | 'split'
  | 'measure'
  | 'predict'
  | 'pause'
  | 'celebrate';

export type ProfessorObjectKey =
  | 'numerium_compass'
  | 'number_gears'
  | 'measure_beam'
  | 'equation_rings'
  | 'graph_loom'
  | 'place_value_forge'
  | 'fraction_splitter'
  | 'time_dial'
  | 'value_lens'
  | 'shape_prism';

export type DialoguePresentationState =
  | 'neutral'
  | 'curious'
  | 'hint'
  | 'gentle_correction'
  | 'celebration'
  | 'quiet';

export type Viseme = 'rest' | 'open' | 'wide' | 'round' | 'teeth' | 'closed';

export interface ProfessorObjectSelection {
  key: ProfessorObjectKey;
  displayName: string;
  symbol: string;
  purpose: string;
}

export interface VisemeCue {
  atMs: number;
  durationMs: number;
  viseme: Viseme;
}

export interface ProfessorExperienceFrame {
  professorId: 'professor_cog';
  state: ProfessorCogState;
  gesture: ProfessorGesture;
  object: ProfessorObjectSelection;
  dialogueState: DialoguePresentationState;
  visemeTimeline: VisemeCue[];
  bubbleMode: 'available' | 'expanded_in_fullscreen';
  renderTier: 'A' | 'B' | 'C';
  reducedMotionSafe: true;
  reasonCodes: string[];
}

export interface ObsidianHoloSlateSpecification {
  boardMaterial: 'dark_obsidian_glass';
  emitters: readonly ['left', 'right'];
  convergenceZone: 'centre';
  projectionPolicy: 'purposeful_only';
  particlePolicy: 'bounded_and_optional';
  correctnessPolicy: 'verified_blueprint_only';
  fullscreenSupported: true;
  professorBubbleInFullscreen: true;
  renderingTiers: readonly ['A', 'B', 'C'];
}

export const OBSIDIAN_HOLOSLATE_SPECIFICATION: ObsidianHoloSlateSpecification = Object.freeze({
  boardMaterial: 'dark_obsidian_glass',
  emitters: ['left', 'right'] as const,
  convergenceZone: 'centre',
  projectionPolicy: 'purposeful_only',
  particlePolicy: 'bounded_and_optional',
  correctnessPolicy: 'verified_blueprint_only',
  fullscreenSupported: true,
  professorBubbleInFullscreen: true,
  renderingTiers: ['A', 'B', 'C'] as const
});

const OBJECTS: Record<TeachingRepresentation, ProfessorObjectSelection> = {
  counters: { key: 'number_gears', displayName: 'Number Gears', symbol: '⚙', purpose: 'Combine and regroup visible quantities.' },
  number_line: { key: 'measure_beam', displayName: 'Measure Beam', symbol: '↗', purpose: 'Trace distance and direction.' },
  ten_frame: { key: 'numerium_compass', displayName: 'Numerium Core Compass', symbol: '✦', purpose: 'Reveal friendly-ten structure.' },
  equal_groups: { key: 'equation_rings', displayName: 'Equation Rings', symbol: '◎', purpose: 'Hold equal groups in a stable pattern.' },
  array: { key: 'graph_loom', displayName: 'Graph Loom', symbol: '▦', purpose: 'Weave rows and columns into an array.' },
  place_value_blocks: { key: 'place_value_forge', displayName: 'Place-Value Forge', symbol: '▥', purpose: 'Build hundreds, tens and ones.' },
  fraction_bar: { key: 'fraction_splitter', displayName: 'Fraction Splitter', symbol: '½', purpose: 'Partition a whole into verified equal parts.' },
  clock: { key: 'time_dial', displayName: 'Chrono Time Dial', symbol: '◷', purpose: 'Coordinate clock hands and intervals.' },
  coins: { key: 'value_lens', displayName: 'Value Lens', symbol: '¤', purpose: 'Compare and combine monetary values.' },
  measurement: { key: 'measure_beam', displayName: 'Precision Measure Beam', symbol: '↔', purpose: 'Compare lengths and verified units.' },
  shape_lab: { key: 'shape_prism', displayName: 'Shape Prism', symbol: '⬡', purpose: 'Inspect geometric properties.' },
  bar_chart: { key: 'graph_loom', displayName: 'Graph Loom', symbol: '▥', purpose: 'Build data values into visible columns.' },
  symbolic: { key: 'equation_rings', displayName: 'Equation Rings', symbol: '∑', purpose: 'Connect visual structure to symbolic mathematics.' }
};

export function buildProfessorExperienceFrame(input: {
  state: ProfessorCogState;
  representation: TeachingRepresentation;
  dialogue: string;
  renderTier?: 'A' | 'B' | 'C';
}): ProfessorExperienceFrame {
  const object = OBJECTS[input.representation];
  const gesture = gestureFor(input.state, input.representation);
  return {
    professorId: 'professor_cog',
    state: input.state,
    gesture,
    object,
    dialogueState: dialogueStateFor(input.state),
    visemeTimeline: buildEstimatedVisemeTimeline(input.dialogue),
    bubbleMode: 'expanded_in_fullscreen',
    renderTier: input.renderTier ?? 'A',
    reducedMotionSafe: true,
    reasonCodes: [
      `PROFESSOR_STATE_${input.state.toUpperCase()}`,
      `OBJECT_SELECTED_FOR_${input.representation.toUpperCase()}`,
      `GESTURE_${gesture.toUpperCase()}`,
      'LIP_SYNC_ESTIMATED_WORD_TIMING_FALLBACK'
    ]
  };
}

export function buildEstimatedVisemeTimeline(dialogue: string): VisemeCue[] {
  const words = dialogue.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [{ atMs: 0, durationMs: 350, viseme: 'rest' }];
  const cues: VisemeCue[] = [];
  let cursor = 0;
  words.forEach((word, wordIndex) => {
    const normalized = word.toLowerCase();
    const duration = Math.max(150, Math.min(420, normalized.length * 42));
    const viseme = chooseViseme(normalized);
    cues.push({ atMs: cursor, durationMs: duration, viseme });
    cursor += duration;
    if (wordIndex < words.length - 1) {
      cues.push({ atMs: cursor, durationMs: 65, viseme: 'rest' });
      cursor += 65;
    }
  });
  cues.push({ atMs: cursor, durationMs: 180, viseme: 'rest' });
  return cues;
}

function chooseViseme(word: string): Viseme {
  if (/[bmp]$/.test(word) || /^[bmp]/.test(word)) return 'closed';
  if (/[fv]/.test(word)) return 'teeth';
  if (/[ou]/.test(word)) return 'round';
  if (/[iey]/.test(word)) return 'wide';
  return 'open';
}

function gestureFor(state: ProfessorCogState, representation: TeachingRepresentation): ProfessorGesture {
  if (state === 'welcome') return 'greet';
  if (state === 'predict') return 'predict';
  if (state === 'paused') return 'pause';
  if (state === 'celebrate' || state === 'complete') return 'celebrate';
  if (state === 'hinting' || state === 'check') return 'point';
  if (representation === 'fraction_bar') return 'split';
  if (representation === 'number_line' || representation === 'measurement' || representation === 'clock' || representation === 'bar_chart') return 'measure';
  if (representation === 'counters' || representation === 'ten_frame' || representation === 'equal_groups' || representation === 'array') return 'group';
  return 'present';
}

function dialogueStateFor(state: ProfessorCogState): DialoguePresentationState {
  if (state === 'notice' || state === 'predict' || state === 'explore') return 'curious';
  if (state === 'hinting') return 'hint';
  if (state === 'check') return 'gentle_correction';
  if (state === 'celebrate' || state === 'complete') return 'celebration';
  if (state === 'paused') return 'quiet';
  return 'neutral';
}

import type { ProfessorGesture, ProfessorObjectKey } from './experience.js';

export interface ProfessorGenome {
  professorId: string;
  displayName: string;
  domainIds: string[];
  silhouetteLaw: string;
  personality: {
    coreTraits: string[];
    humourStyle: string;
    correctionStyle: string;
    prohibitedPatterns: string[];
  };
  signatureRituals: Array<{ id: string; name: string; purpose: string }>;
  gestures: ProfessorGesture[];
  objectCollection: ProfessorObjectKey[];
  signatureObject: ProfessorObjectKey;
  voiceIdentity: {
    rhythm: string;
    vocabularyBoundary: string;
    soundMotif: string;
  };
  memoryBoundary: {
    mayRemember: string[];
    mustNotInfer: string[];
  };
}

export const PROFESSOR_COG_GENOME: ProfessorGenome = {
  professorId: 'professor_cog',
  displayName: 'Professor Cog',
  domainIds: ['mathematics', 'logic', 'patterns', 'measurement'],
  silhouetteLaw: 'Recognizable by luminous monocle, central gear-core, compact mechanical torso and orbiting precision tool.',
  personality: {
    coreTraits: ['brilliantly organized', 'warmly theatrical', 'pattern delighted', 'patient with uncertainty'],
    humourStyle: 'Playfully over-engineers simple demonstrations without mocking the learner.',
    correctionStyle: 'Treats mistakes as useful workshop evidence and examines only the smallest uncertain step.',
    prohibitedPatterns: ['shame', 'fixed ability labels', 'dependency language', 'false certainty', 'speed worship']
  },
  signatureRituals: [
    { id: 'curious_pause', name: 'The Curious Pause', purpose: 'Invite observation before explanation.' },
    { id: 'pattern_spark', name: 'The Pattern Spark', purpose: 'Acknowledge discovered structure without overstimulation.' },
    { id: 'click_of_understanding', name: 'The Click of Understanding', purpose: 'Mark verified comprehension with a quiet core alignment.' },
    { id: 'another_way_portal', name: 'Another Way Portal', purpose: 'Move to an equivalent representation.' },
    { id: 'mistake_workshop', name: 'Mistake Workshop', purpose: 'Safely inspect a wrong turn without judging the child.' }
  ],
  gestures: ['greet', 'point', 'present', 'group', 'split', 'measure', 'predict', 'pause', 'celebrate'],
  objectCollection: ['numerium_compass', 'number_gears', 'measure_beam', 'equation_rings', 'graph_loom', 'place_value_forge', 'fraction_splitter', 'time_dial', 'value_lens', 'shape_prism'],
  signatureObject: 'numerium_compass',
  voiceIdentity: {
    rhythm: 'Calm, precise, lightly theatrical, with deliberate prediction pauses.',
    vocabularyBoundary: 'Warm child-friendly language; technical terms are introduced only with visible meaning.',
    soundMotif: 'Soft mechanical clicks, glass mathematics tones and a restrained core-alignment chord.'
  },
  memoryBoundary: {
    mayRemember: ['preferred representation', 'previously explored concepts', 'help level that was useful', 'moments of explicit curiosity'],
    mustNotInfer: ['fixed intelligence', 'permanent weakness', 'diagnosis', 'emotional dependence', 'global rule from one child']
  }
};

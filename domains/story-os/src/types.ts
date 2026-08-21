import type { VocabularyAnnotation } from '@wonder/preloaded-dictionary';
export type StoryMode = 'auto' | 'custom';
export type StoryAgeBand = '2-3' | '4-5' | '6-7' | '8-10';
export type StoryRequestStatus =
  | 'reserving'
  | 'accepted'
  | 'planning'
  | 'queued'
  | 'generating'
  | 'specialist_review'
  | 'hermes_review'
  | 'repairing_once'
  | 'fallback_generating'
  | 'published'
  | 'cancelled'
  | 'rejected'
  | 'failed';

export interface StoryFingerprint {
  hash: string;
  components: string[];
}

export interface StoryProfileSnapshot {
  childId: string;
  profileVersion: number;
  displayName: string;
  ageBand: StoryAgeBand;
  preferredLanguage: string;
  accessibilitySettings: Record<string, unknown>;
  safetySettings: Record<string, unknown>;
  approvedPreferences: string[];
  recentFingerprints: StoryFingerprint[];
  externalTextAiAllowed: boolean;
}

export interface CreateStoryInput {
  childId: string;
  mode: StoryMode;
  custom?: {
    themeIds?: string[];
    settingId?: string;
    selectedCharacterNames?: string[];
    learningIntentId?: string;
    approximateLength?: 'short' | 'standard';
    emotionalTone?: 'joyful' | 'calm' | 'adventurous' | 'mysterious';
  };
  expectedChildProfileVersion: number;
  idempotencyKey: string;
  maximumTextCostUsd: number;
  maximumRepairCostUsd: number;
}

export interface StoryCharacterPlan {
  characterId: string;
  name: string;
  role: 'protagonist' | 'guide' | 'companion' | 'challenger';
  desire: string;
  contribution: string;
  visualContinuity: string;
}

export interface StoryDNA {
  seed: number;
  narrativeForm: string;
  storyPromise: string;
  centralDesire: string;
  conflict: string;
  consequence: string;
  emotionalArc: string[];
  signatureMomentIntent: string;
  endingDesign: {
    cause: string;
    change: string;
    resolution: string;
    reward: string;
    emotionalPayoff: string;
    futureSeed: string;
  };
  learningBoundary?: string;
  sensoryPalette: string[];
  humorMode: string;
  pageCount: number;
  targetWords: number;
}

export interface StoryPagePlan {
  pageNumber: number;
  purpose: string;
  requiredCharacters: string[];
  event: string;
  consequence: string;
  emotionalBeat: string;
  sceneFocus: string;
  pageEndHook?: string;
}

export interface StoryPlan {
  planId: string;
  requestId: string;
  profile: StoryProfileSnapshot;
  dna: StoryDNA;
  characters: StoryCharacterPlan[];
  pages: StoryPagePlan[];
  fingerprint: StoryFingerprint;
  promptVersion: string;
}

export interface StoryCandidateCharacter {
  characterId: string;
  name: string;
  role: string;
  visualContinuity: string;
}

export interface StoryCandidatePage {
  pageNumber: number;
  text: string;
  sceneDescription: string;
  emotionalBeat: string;
  pronunciationWords: string[];
}

export interface StoryCandidate {
  title: string;
  summary: string;
  characters: StoryCandidateCharacter[];
  pages: StoryCandidatePage[];
  signatureMoment: string;
  ending: {
    cause: string;
    change: string;
    resolution: string;
    emotionalPayoff: string;
    futureSeed?: string;
  };
  parentSummary: string;
}

export interface StoryQualityFinding {
  code: string;
  severity: 'hard' | 'repairable' | 'warning';
  message: string;
}

export interface StoryQualityReview {
  decision: 'pass' | 'repair_once' | 'reject' | 'fallback';
  findings: StoryQualityFinding[];
  scores: {
    structure: number;
    coherence: number;
    ageFit: number;
    originality: number;
    ending: number;
    literaryQuality: number;
  };
  candidateFingerprint: StoryFingerprint;
}

export interface StoryPromptBundle {
  promptVersion: string;
  system: string;
  user: string;
  jsonSchema: Record<string, unknown>;
}

export interface PublishedStoryPage extends StoryCandidatePage {
  dictionaryPackId: string;
  dictionaryPackVersion: string;
  vocabularyAnnotations: VocabularyAnnotation[];
}

export interface PublishedStoryView {
  storyId: string;
  requestId: string;
  childId: string;
  title: string;
  summary: string;
  sourceRoute: string;
  pages: PublishedStoryPage[];
  characters: StoryCandidateCharacter[];
  publishedAt: string;
}

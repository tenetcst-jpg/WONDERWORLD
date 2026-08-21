export type ReadingMode = 'paged' | 'continuous';
export type ReadingEventType =
  | 'started'
  | 'page_viewed'
  | 'word_opened'
  | 'pronunciation_played'
  | 'completed'
  | 'closed';

export interface ReadingAccessibilitySettings {
  mode: ReadingMode;
  fontScale: number;
  reducedMotion: boolean;
  highContrast: boolean;
  narrationEnabled: boolean;
  difficultWordHighlights: 'off' | 'minimal' | 'standard';
}

export interface StartReadingInput {
  childId: string;
  storyId: string;
  settings: ReadingAccessibilitySettings;
  idempotencyKey: string;
}

export interface ReadingSessionView {
  sessionId: string;
  childId: string;
  storyId: string;
  status: 'active' | 'completed' | 'closed';
  currentPage: number;
  startedAt: string;
  completedAt?: string;
  settings: ReadingAccessibilitySettings;
}

export type ChildStoryFeedbackChoice =
  | 'loved_it'
  | 'it_was_okay'
  | 'not_for_me'
  | 'too_hard'
  | 'too_easy'
  | 'another_kind'
  | 'not_true_about_me';

export interface SubmitStoryFeedbackInput {
  childId: string;
  storyId: string;
  sessionId?: string;
  source: 'child' | 'parent';
  childChoice?: ChildStoryFeedbackChoice;
  parentRatings?: {
    quality?: 1 | 2 | 3 | 4 | 5;
    ageSuitability?: 1 | 2 | 3 | 4 | 5;
    learningBalance?: 1 | 2 | 3 | 4 | 5;
    repetition?: 1 | 2 | 3 | 4 | 5;
  };
  correction?: string;
  reportUnsafe?: boolean;
  idempotencyKey: string;
}

export interface NormalizedFeedbackEvidence {
  evidenceId: string;
  storyId: string;
  childId: string;
  source: 'child_explicit' | 'parent_explicit';
  observation: string;
  confidence: number;
  alternativeExplanations: string[];
  candidateEffects: string[];
  status: 'provisional' | 'supported' | 'disputed';
  validUntil?: string;
}

export interface DictionaryCardView {
  annotationId: string;
  surface: string;
  lemma: string;
  partOfSpeech: string;
  pronunciation: string;
  meaning: string;
  example?: string;
  pageNumber: number;
  storyId: string;
  dictionaryPackVersion: string;
}

export interface OfflineStoryManifest {
  manifestVersion: 1;
  storyId: string;
  childId: string;
  title: string;
  storyVersion: number;
  cacheKey: string;
  generatedAt: string;
  expiresAt?: string;
  pages: Array<{
    pageNumber: number;
    text: string;
    vocabularyAnnotations: unknown[];
  }>;
  media: Array<{
    role: string;
    assetId: string;
    status: string;
    url?: string;
    checksum?: string;
  }>;
}

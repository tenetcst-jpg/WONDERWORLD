export type DictionaryAgeBand = '2-3' | '4-5' | '6-7' | '8-10';

export interface ChildSafeDefinition {
  senseId: string;
  meaning: string;
  example?: string;
}

export interface DictionaryEntry {
  entryId: string;
  lemma: string;
  variants: string[];
  language: string;
  partOfSpeech: 'noun' | 'verb' | 'adjective' | 'adverb' | 'other';
  pronunciation: string;
  syllables?: string[];
  minimumAgeBand: DictionaryAgeBand;
  difficulty: 1 | 2 | 3 | 4 | 5;
  definitions: ChildSafeDefinition[];
}

export interface DictionaryPack {
  packId: string;
  version: string;
  language: string;
  coverage: 'starter' | 'core' | 'extended';
  entries: DictionaryEntry[];
}

export interface DictionaryLookupResult {
  packId: string;
  packVersion: string;
  entry: DictionaryEntry;
  matchedForm: string;
}

export interface VocabularyAnnotation {
  annotationId: string;
  surface: string;
  lemma: string;
  startOffset: number;
  endOffset: number;
  dictionaryEntryId: string;
  dictionaryPackVersion: string;
  partOfSpeech: DictionaryEntry['partOfSpeech'];
  pronunciation: string;
  meaning: string;
  example?: string;
  difficulty: DictionaryEntry['difficulty'];
  reasonCodes: Array<'ABOVE_AGE_BAND' | 'EXPLICIT_PRONUNCIATION_TARGET' | 'HIGH_DIFFICULTY'>;
}

export interface HighlightOptions {
  ageBand: DictionaryAgeBand;
  language: string;
  explicitWords?: string[];
  knownWords?: string[];
  maximumUniqueWords?: number;
}

export interface AnnotatedVocabularyPage {
  dictionaryPackId: string;
  dictionaryPackVersion: string;
  annotations: VocabularyAnnotation[];
  highlightedUniqueWords: string[];
}

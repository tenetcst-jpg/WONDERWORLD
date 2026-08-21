import { describe, expect, it } from 'vitest';
import {
  ENGLISH_CORE_PACK,
  VocabularyHighlighter,
  createEnglishPreloadedDictionary
} from '@wonder/preloaded-dictionary';

/**
 * The database-backed reading lifecycle is exercised in the release CI where
 * WONDER_TEST_DATABASE_URL is available. These deterministic checks run in
 * every environment and protect the offline vocabulary contract.
 */
describe('Sprint 5 reading experience', () => {
  it('ships a useful original English core dictionary rather than an empty shell', () => {
    expect(ENGLISH_CORE_PACK.coverage).toBe('core');
    expect(ENGLISH_CORE_PACK.entries.length).toBeGreaterThanOrEqual(140);
    expect(new Set(ENGLISH_CORE_PACK.entries.map(entry => entry.entryId)).size)
      .toBe(ENGLISH_CORE_PACK.entries.length);
  });

  it('highlights difficult words with exact offsets and a bounded density', () => {
    const text = 'The curious explorer discovered a magnificent constellation beside the ancient observatory.';
    const result = new VocabularyHighlighter(createEnglishPreloadedDictionary()).annotate(text, {
      ageBand: '4-5',
      language: 'en',
      maximumUniqueWords: 4,
      explicitWords: ['constellation']
    });

    expect(result.highlightedUniqueWords.length).toBeLessThanOrEqual(4);
    expect(result.annotations.length).toBeGreaterThan(0);
    for (const annotation of result.annotations) {
      expect(text.slice(annotation.startOffset, annotation.endOffset)).toBe(annotation.surface);
      expect(annotation.dictionaryPackVersion).toBe('0.8.0-core');
      expect(annotation.meaning.length).toBeGreaterThan(4);
    }
  });

  it('does not leak an English definition into an unsupported language', () => {
    const dictionary = createEnglishPreloadedDictionary();
    expect(dictionary.lookup('curious', 'fr')).toBeUndefined();
  });
});

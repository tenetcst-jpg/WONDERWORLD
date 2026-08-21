import { describe, expect, it } from 'vitest';
import { createEnglishPreloadedDictionary, ENGLISH_CORE_PACK, VocabularyHighlighter } from './index.js';

describe('preloaded dictionary', () => {
  it('ships a meaningful offline core vocabulary pack', () => {
    expect(ENGLISH_CORE_PACK.coverage).toBe('core');
    expect(ENGLISH_CORE_PACK.entries.length).toBeGreaterThanOrEqual(140);
  });
  it('looks up configured variants without a network call', () => {
    const dictionary = createEnglishPreloadedDictionary();
    expect(dictionary.lookup('restored')?.entry.lemma).toBe('restore');
    expect(dictionary.lookup('Luminous')?.entry.definitions[0]?.meaning).toContain('glowing');
  });

  it('highlights difficult words with deterministic offsets and a bounded unique-word budget', () => {
    const highlighter = new VocabularyHighlighter(createEnglishPreloadedDictionary());
    const result = highlighter.annotate('The luminous flowers transformed the peculiar pathway. The luminous river shimmered.', {
      ageBand: '4-5',
      language: 'en',
      maximumUniqueWords: 3
    });
    expect(result.highlightedUniqueWords).toHaveLength(3);
    expect(result.annotations.filter(item => item.lemma === 'luminous')).toHaveLength(2);
    expect(result.annotations.every(item => item.startOffset < item.endOffset)).toBe(true);
  });

  it('does not annotate an unsupported language using an English definition', () => {
    const highlighter = new VocabularyHighlighter(createEnglishPreloadedDictionary());
    expect(highlighter.annotate('luminous', { ageBand: '4-5', language: 'fr' }).annotations).toEqual([]);
  });
});

import { ENGLISH_CORE_PACK } from './data/en-core.js';
import type {
  AnnotatedVocabularyPage,
  DictionaryAgeBand,
  DictionaryEntry,
  DictionaryLookupResult,
  DictionaryPack,
  HighlightOptions,
  VocabularyAnnotation
} from './types.js';

export * from './types.js';
export { ENGLISH_CORE_PACK, ENGLISH_STARTER_PACK } from './data/en-core.js';

const AGE_RANK: Record<DictionaryAgeBand, number> = { '2-3': 0, '4-5': 1, '6-7': 2, '8-10': 3 };
const DEFAULT_MAXIMUMS: Record<DictionaryAgeBand, number> = { '2-3': 2, '4-5': 4, '6-7': 5, '8-10': 6 };

interface WordOccurrence {
  surface: string;
  normalized: string;
  startOffset: number;
  endOffset: number;
}

export class PreloadedDictionary {
  readonly packId: string;
  readonly version: string;
  readonly language: string;
  readonly coverage: DictionaryPack['coverage'];
  private readonly byForm = new Map<string, DictionaryEntry>();

  constructor(pack: DictionaryPack) {
    this.packId = pack.packId;
    this.version = pack.version;
    this.language = normalizeLanguage(pack.language);
    this.coverage = pack.coverage;
    for (const entry of pack.entries) {
      this.byForm.set(normalizeWord(entry.lemma), entry);
      for (const variant of entry.variants) this.byForm.set(normalizeWord(variant), entry);
    }
  }

  supports(language: string): boolean {
    return normalizeLanguage(language) === this.language;
  }

  lookup(word: string, language = this.language): DictionaryLookupResult | undefined {
    if (!this.supports(language)) return undefined;
    const normalized = normalizeWord(word);
    const entry = this.byForm.get(normalized) ?? this.byForm.get(simpleLemma(normalized));
    if (!entry) return undefined;
    return { packId: this.packId, packVersion: this.version, entry, matchedForm: normalized };
  }
}

export class VocabularyHighlighter {
  constructor(private readonly dictionary: PreloadedDictionary) {}

  annotate(text: string, options: HighlightOptions): AnnotatedVocabularyPage {
    if (!this.dictionary.supports(options.language)) {
      return { dictionaryPackId: this.dictionary.packId, dictionaryPackVersion: this.dictionary.version, annotations: [], highlightedUniqueWords: [] };
    }
    const explicit = new Set((options.explicitWords ?? []).map(normalizeWord));
    const known = new Set((options.knownWords ?? []).map(normalizeWord));
    const occurrences = tokenize(text);
    const unique = new Map<string, { lookup: DictionaryLookupResult; firstOffset: number; score: number; reasons: VocabularyAnnotation['reasonCodes'] }>();

    for (const occurrence of occurrences) {
      const lookup = this.dictionary.lookup(occurrence.normalized, options.language);
      if (!lookup || known.has(lookup.entry.lemma)) continue;
      const reasons: VocabularyAnnotation['reasonCodes'] = [];
      if (AGE_RANK[lookup.entry.minimumAgeBand] > AGE_RANK[options.ageBand]) reasons.push('ABOVE_AGE_BAND');
      if (explicit.has(occurrence.normalized) || explicit.has(lookup.entry.lemma)) reasons.push('EXPLICIT_PRONUNCIATION_TARGET');
      if (lookup.entry.difficulty >= 4) reasons.push('HIGH_DIFFICULTY');
      if (reasons.length === 0) continue;
      const score = (reasons.includes('EXPLICIT_PRONUNCIATION_TARGET') ? 100 : 0)
        + (AGE_RANK[lookup.entry.minimumAgeBand] - AGE_RANK[options.ageBand]) * 10
        + lookup.entry.difficulty;
      const current = unique.get(lookup.entry.lemma);
      if (!current || score > current.score) unique.set(lookup.entry.lemma, { lookup, firstOffset: occurrence.startOffset, score, reasons });
    }

    const maximum = Math.max(0, options.maximumUniqueWords ?? DEFAULT_MAXIMUMS[options.ageBand]);
    const selected = [...unique.values()]
      .sort((a, b) => b.score - a.score || a.firstOffset - b.firstOffset || a.lookup.entry.lemma.localeCompare(b.lookup.entry.lemma))
      .slice(0, maximum);
    const selectedByLemma = new Map(selected.map(item => [item.lookup.entry.lemma, item]));
    const annotations: VocabularyAnnotation[] = [];

    for (const occurrence of occurrences) {
      const lookup = this.dictionary.lookup(occurrence.normalized, options.language);
      if (!lookup) continue;
      const selectedItem = selectedByLemma.get(lookup.entry.lemma);
      if (!selectedItem) continue;
      const definition = lookup.entry.definitions[0];
      if (!definition) continue;
      annotations.push({
        annotationId: annotationId(this.dictionary.version, occurrence, lookup.entry.entryId),
        surface: occurrence.surface,
        lemma: lookup.entry.lemma,
        startOffset: occurrence.startOffset,
        endOffset: occurrence.endOffset,
        dictionaryEntryId: lookup.entry.entryId,
        dictionaryPackVersion: this.dictionary.version,
        partOfSpeech: lookup.entry.partOfSpeech,
        pronunciation: lookup.entry.pronunciation,
        meaning: definition.meaning,
        ...(definition.example ? { example: definition.example } : {}),
        difficulty: lookup.entry.difficulty,
        reasonCodes: [...selectedItem.reasons]
      });
    }

    return {
      dictionaryPackId: this.dictionary.packId,
      dictionaryPackVersion: this.dictionary.version,
      annotations,
      highlightedUniqueWords: selected.map(item => item.lookup.entry.lemma)
    };
  }
}

export function createEnglishPreloadedDictionary(): PreloadedDictionary {
  return new PreloadedDictionary(ENGLISH_CORE_PACK);
}

function tokenize(text: string): WordOccurrence[] {
  const tokens: WordOccurrence[] = [];
  const expression = /[\p{L}\p{M}]+(?:['’-][\p{L}\p{M}]+)*/gu;
  for (const match of text.matchAll(expression)) {
    const startOffset = match.index ?? 0;
    const surface = match[0];
    tokens.push({ surface, normalized: normalizeWord(surface), startOffset, endOffset: startOffset + surface.length });
  }
  return tokens;
}

function annotationId(packVersion: string, occurrence: WordOccurrence, entryId: string): string {
  return `vocab_${stableHash(`${packVersion}:${entryId}:${occurrence.startOffset}:${occurrence.endOffset}`)}`;
}

function normalizeLanguage(language: string): string {
  return language.trim().toLowerCase().split(/[-_]/)[0] ?? language.toLowerCase();
}

function normalizeWord(word: string): string {
  return word.toLocaleLowerCase('en').replace(/[’]/g, "'").replace(/^[-']+|[-']+$/g, '');
}

function simpleLemma(word: string): string {
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3);
  if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('es') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('s') && word.length > 3) return word.slice(0, -1);
  return word;
}

function stableHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

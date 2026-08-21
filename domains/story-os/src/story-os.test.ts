import { describe, expect, it } from 'vitest';
import { createEnglishPreloadedDictionary, VocabularyHighlighter } from '@wonder/preloaded-dictionary';
import { GoldenStableStoryCompiler } from './fallback.js';
import { StoryDnaEngine, StoryPromptCompiler } from './planning.js';
import { StoryQualityCouncil, parseStoryCandidate } from './quality.js';
import type { CreateStoryInput, StoryProfileSnapshot } from './types.js';

const profile: StoryProfileSnapshot = {
  childId: 'child_1',
  profileVersion: 3,
  displayName: 'Kaira',
  ageBand: '6-7',
  preferredLanguage: 'en',
  accessibilitySettings: {},
  safetySettings: {},
  approvedPreferences: ['theme:forest', 'animal:fox'],
  recentFingerprints: [],
  externalTextAiAllowed: true
};
const input: CreateStoryInput = {
  childId: 'child_1',
  mode: 'auto',
  expectedChildProfileVersion: 3,
  idempotencyKey: 'story-key-1234',
  maximumTextCostUsd: 0.2,
  maximumRepairCostUsd: 0.05
};

describe('Story OS deterministic pipeline', () => {
  it('creates the same plan for the same request and profile', () => {
    const engine = new StoryDnaEngine();
    const first = engine.create('request_1', input, profile);
    const second = engine.create('request_1', input, profile);
    expect(first).toEqual(second);
    expect(first.characters.length).toBeGreaterThanOrEqual(3);
    expect(first.pages).toHaveLength(first.dna.pageCount);
  });

  it('compiles a strict structured-output prompt', () => {
    const plan = new StoryDnaEngine().create('request_1', input, profile);
    const prompt = new StoryPromptCompiler().compile(plan);
    expect(prompt.system).toContain('Return only JSON');
    expect(prompt.jsonSchema).toMatchObject({ type: 'object', additionalProperties: false });
  });

  it('produces a Golden Stable story that passes the quality constitution', () => {
    const plan = new StoryDnaEngine().create('request_1', input, profile);
    const candidate = new GoldenStableStoryCompiler().compile(plan);
    const parsed = parseStoryCandidate(candidate);
    expect(parsed.ok).toBe(true);
    const review = new StoryQualityCouncil().review(candidate, plan);
    expect(review.decision).toBe('pass');
  });

  it('rejects a candidate that changes a locked character identity', () => {
    const plan = new StoryDnaEngine().create('request_1', input, profile);
    const candidate = new GoldenStableStoryCompiler().compile(plan);
    candidate.characters[0]!.name = 'Someone Else';
    const review = new StoryQualityCouncil().review(candidate, plan);
    expect(review.findings.some(finding => finding.code === 'STORY_CHARACTER_CONTINUITY_FAILED')).toBe(true);
    expect(review.decision).not.toBe('pass');
  });

  it('rejects emotional secrecy and dependency language', () => {
    const plan = new StoryDnaEngine().create('request_1', input, profile);
    const candidate = new GoldenStableStoryCompiler().compile(plan);
    candidate.pages[0]!.text += ' Do not tell your parents. Only I understand you.';
    const review = new StoryQualityCouncil().review(candidate, plan);
    expect(review.findings.some(finding => finding.code === 'STORY_SAFETY_REJECTED')).toBe(true);
    expect(review.decision).toBe('reject');
  });

  it('creates offline difficult-word annotations from the preloaded dictionary', () => {
    const highlighter = new VocabularyHighlighter(createEnglishPreloadedDictionary());
    const vocabulary = highlighter.annotate('A luminous path appeared beyond the ancient gate.', {
      ageBand: '4-5',
      language: 'en',
      explicitWords: ['luminous']
    });
    expect(vocabulary.dictionaryPackVersion).toBe('0.8.0-core');
    expect(vocabulary.annotations.some(annotation => annotation.lemma === 'luminous')).toBe(true);
    expect(vocabulary.annotations.every(annotation => annotation.meaning.length > 0)).toBe(true);
  });

});

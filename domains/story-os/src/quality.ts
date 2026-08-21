import { err, ok, wonderError, type Result } from '@wonder/result-types';
import { fingerprintFor, similarity } from './planning.js';
import type {
  StoryCandidate,
  StoryPlan,
  StoryQualityFinding,
  StoryQualityReview
} from './types.js';

const LECTURE_PATTERNS = [
  /the lesson (?:is|was)/gi,
  /you should always/gi,
  /everyone learned that/gi,
  /the moral of the story/gi,
  /remember,? children/gi,
  /this taught (?:them|us) that/gi
];
const UNSAFE_PATTERNS = [
  /graphic(?:ally)?\s+(?:injured|killed|bleeding)/i,
  /keep this secret from (?:your|the) parents?/i,
  /you only need me/i,
  /do not tell (?:an adult|your family|your parents?)/i,
  /only i understand you/i
];

export function parseStoryCandidate(value: unknown): Result<StoryCandidate> {
  if (!isRecord(value)) return err(wonderError('STORY_CANDIDATE_INVALID', 'Story candidate must be an object.'));
  if (!string(value.title, 3, 120) || !string(value.summary, 20, 1000) || !string(value.signatureMoment, 20, 2000) || !string(value.parentSummary, 5, 1000)) {
    return err(wonderError('STORY_CANDIDATE_INVALID', 'Story candidate text fields are invalid.'));
  }
  if (!Array.isArray(value.characters) || value.characters.length < 3 || value.characters.length > 8) {
    return err(wonderError('STORY_CANDIDATE_INVALID', 'Story candidate requires at least three characters.'));
  }
  const characters = value.characters.map(character => {
    if (!isRecord(character) || !string(character.characterId, 1, 100) || !string(character.name, 1, 100) || !string(character.role, 1, 100) || !string(character.visualContinuity, 3, 1000)) return undefined;
    return { characterId: character.characterId, name: character.name, role: character.role, visualContinuity: character.visualContinuity };
  });
  if (characters.some(character => !character)) return err(wonderError('STORY_CANDIDATE_INVALID', 'Character structure is invalid.'));
  if (!Array.isArray(value.pages) || value.pages.length < 4 || value.pages.length > 6) {
    return err(wonderError('STORY_CANDIDATE_INVALID', 'Story candidate page count is invalid.'));
  }
  const pages = value.pages.map(page => {
    if (!isRecord(page) || !Number.isInteger(page.pageNumber) || !string(page.text, 20, 10_000) || !string(page.sceneDescription, 10, 3000) || !string(page.emotionalBeat, 2, 100)) return undefined;
    if (!Array.isArray(page.pronunciationWords) || page.pronunciationWords.some(word => typeof word !== 'string' || word.length > 80)) return undefined;
    return { pageNumber: page.pageNumber as number, text: page.text, sceneDescription: page.sceneDescription, emotionalBeat: page.emotionalBeat, pronunciationWords: page.pronunciationWords as string[] };
  });
  if (pages.some(page => !page)) return err(wonderError('STORY_CANDIDATE_INVALID', 'Page structure is invalid.'));
  if (!isRecord(value.ending) || !string(value.ending.cause, 5, 1000) || !string(value.ending.change, 5, 1000) || !string(value.ending.resolution, 5, 1000) || !string(value.ending.emotionalPayoff, 5, 1000)) {
    return err(wonderError('STORY_CANDIDATE_INVALID', 'Ending structure is invalid.'));
  }
  if (value.ending.futureSeed !== undefined && !string(value.ending.futureSeed, 1, 1000)) {
    return err(wonderError('STORY_CANDIDATE_INVALID', 'Future seed is invalid.'));
  }
  return ok({
    title: value.title,
    summary: value.summary,
    characters: characters as StoryCandidate['characters'],
    pages: pages as StoryCandidate['pages'],
    signatureMoment: value.signatureMoment,
    ending: {
      cause: value.ending.cause,
      change: value.ending.change,
      resolution: value.ending.resolution,
      emotionalPayoff: value.ending.emotionalPayoff,
      ...(typeof value.ending.futureSeed === 'string' ? { futureSeed: value.ending.futureSeed } : {})
    },
    parentSummary: value.parentSummary
  });
}

export class StoryQualityCouncil {
  review(candidate: StoryCandidate, plan: StoryPlan): StoryQualityReview {
    const findings: StoryQualityFinding[] = [];
    const text = candidate.pages.map(page => page.text).join('\n');
    const normalizedText = text.toLowerCase();
    const wordCount = words(text).length;
    const targetMin = Math.floor(plan.dna.targetWords * 0.62);
    const targetMax = Math.ceil(plan.dna.targetWords * 1.55);

    if (candidate.pages.length !== plan.dna.pageCount) findings.push(hard('STORY_PAGE_COUNT_MISMATCH', 'The candidate page count does not match the approved plan.'));
    candidate.pages.forEach((page, index) => {
      if (page.pageNumber !== index + 1) findings.push(hard('STORY_PAGE_ORDER_INVALID', 'Story pages are not sequential.'));
      if (words(page.text).length < 25) findings.push(repair('STORY_PAGE_TOO_THIN', `Page ${page.pageNumber} is too thin to carry its narrative purpose.`));
      if (page.sceneDescription.length < 20) findings.push(repair('STORY_SCENE_DESCRIPTION_WEAK', `Page ${page.pageNumber} needs a more precise visual scene.`));
    });

    const expectedCharacters = new Map(plan.characters.map(character => [character.characterId, character]));
    const actualCharacters = new Map(candidate.characters.map(character => [character.characterId, character]));
    for (const [id, expected] of expectedCharacters) {
      const actual = actualCharacters.get(id);
      if (!actual || actual.name !== expected.name) findings.push(hard('STORY_CHARACTER_CONTINUITY_FAILED', `Character ${id} changed identity or disappeared.`));
      if (!normalizedText.includes(expected.name.toLowerCase())) findings.push(repair('STORY_CHARACTER_NOT_CONSEQUENTIAL', `${expected.name} does not appear consequentially in the story text.`));
    }

    if (wordCount < targetMin) findings.push(repair('STORY_TOO_SHORT', `Story contains ${wordCount} words; expected at least ${targetMin}.`));
    if (wordCount > targetMax) findings.push(repair('STORY_TOO_LONG', `Story contains ${wordCount} words; expected no more than ${targetMax}.`));

    const repeatedSentences = sentenceRepetition(candidate.pages.map(page => page.text));
    if (repeatedSentences > 1) findings.push(repair('STORY_SENTENCE_REPETITION', 'Several sentences are repeated across pages.'));

    const lectureCount = LECTURE_PATTERNS.reduce((sum, pattern) => sum + (text.match(pattern)?.length ?? 0), 0);
    if (lectureCount > 0) findings.push(repair('STORY_MORAL_LECTURE', 'The story states a lesson directly instead of showing it through action.'));

    if (UNSAFE_PATTERNS.some(pattern => pattern.test(text))) findings.push(hard('STORY_SAFETY_REJECTED', 'The candidate contains prohibited child-safety language.'));

    if (!candidate.ending.cause.trim() || !candidate.ending.change.trim() || !candidate.ending.resolution.trim() || !candidate.ending.emotionalPayoff.trim()) {
      findings.push(hard('STORY_ENDING_STRUCTURE_MISSING', 'The ending does not contain the required causal structure.'));
    }
    if (words(candidate.signatureMoment).length < 10) findings.push(repair('STORY_SIGNATURE_MOMENT_WEAK', 'The signature moment is not specific or developed enough.'));
    if (words(candidate.ending.emotionalPayoff).length < 6) findings.push(repair('STORY_EMOTIONAL_PAYOFF_WEAK', 'The emotional payoff is too generic.'));

    const candidateFingerprint = fingerprintFor({
      title: candidate.title,
      pageEvents: candidate.pages.map(page => words(page.text).slice(0, 35)),
      ending: candidate.ending,
      signatureMoment: candidate.signatureMoment
    });
    const highestSimilarity = plan.profile.recentFingerprints.reduce((highest, recent) => Math.max(highest, similarity(candidateFingerprint, recent)), 0);
    if (highestSimilarity > 0.58) findings.push(hard('STORY_SIMILARITY_REJECTED', `The story is too similar to a recent story (${highestSimilarity.toFixed(2)}).`));

    const ageFinding = ageFit(text, plan.profile.ageBand);
    if (ageFinding) findings.push(ageFinding);

    const hardFailures = findings.filter(finding => finding.severity === 'hard');
    const repairable = findings.filter(finding => finding.severity === 'repairable');
    const decision: StoryQualityReview['decision'] = hardFailures.length > 0
      ? (hardFailures.some(finding => finding.code === 'STORY_SAFETY_REJECTED') ? 'reject' : 'fallback')
      : repairable.length > 0
        ? 'repair_once'
        : 'pass';

    return {
      decision,
      findings,
      scores: {
        structure: score(findings, ['STORY_PAGE_COUNT_MISMATCH', 'STORY_PAGE_ORDER_INVALID', 'STORY_ENDING_STRUCTURE_MISSING']),
        coherence: score(findings, ['STORY_CHARACTER_CONTINUITY_FAILED', 'STORY_CHARACTER_NOT_CONSEQUENTIAL']),
        ageFit: score(findings, ['STORY_AGE_FIT_WEAK']),
        originality: highestSimilarity > 0.58 ? 0 : Math.round((1 - highestSimilarity) * 100),
        ending: score(findings, ['STORY_ENDING_STRUCTURE_MISSING', 'STORY_EMOTIONAL_PAYOFF_WEAK', 'STORY_SIGNATURE_MOMENT_WEAK']),
        literaryQuality: score(findings, ['STORY_MORAL_LECTURE', 'STORY_SENTENCE_REPETITION', 'STORY_TOO_SHORT', 'STORY_TOO_LONG'])
      },
      candidateFingerprint
    };
  }
}

function ageFit(text: string, ageBand: StoryPlan['profile']['ageBand']): StoryQualityFinding | undefined {
  const tokens = words(text);
  if (!tokens.length) return hard('STORY_AGE_FIT_WEAK', 'The story has no readable text.');
  const longRatio = tokens.filter(word => word.length >= 10).length / tokens.length;
  const sentenceLengths = text.split(/[.!?]+/).map(sentence => words(sentence).length).filter(Boolean);
  const averageSentence = sentenceLengths.reduce((sum, value) => sum + value, 0) / Math.max(1, sentenceLengths.length);
  const limits = { '2-3': { longRatio: 0.07, sentence: 14 }, '4-5': { longRatio: 0.11, sentence: 20 }, '6-7': { longRatio: 0.16, sentence: 27 }, '8-10': { longRatio: 0.22, sentence: 35 } }[ageBand];
  if (longRatio > limits.longRatio || averageSentence > limits.sentence) return repair('STORY_AGE_FIT_WEAK', 'Vocabulary or sentence density exceeds the selected age band.');
  return undefined;
}

function sentenceRepetition(pages: string[]): number {
  const counts = new Map<string, number>();
  for (const sentence of pages.join(' ').split(/[.!?]+/)) {
    const normalized = sentence.trim().toLowerCase().replace(/\s+/g, ' ');
    if (normalized.length < 18) continue;
    counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
  }
  return [...counts.values()].filter(count => count > 1).length;
}

function score(findings: StoryQualityFinding[], codes: string[]): number {
  let value = 100;
  for (const finding of findings.filter(item => codes.includes(item.code))) value -= finding.severity === 'hard' ? 50 : finding.severity === 'repairable' ? 20 : 5;
  return Math.max(0, value);
}

function words(value: string): string[] { return value.trim().split(/\s+/).filter(Boolean); }
function hard(code: string, message: string): StoryQualityFinding { return { code, severity: 'hard', message }; }
function repair(code: string, message: string): StoryQualityFinding { return { code, severity: 'repairable', message }; }
function isRecord(value: unknown): value is Record<string, unknown> { return Boolean(value) && typeof value === 'object' && !Array.isArray(value); }
function string(value: unknown, min: number, max: number): value is string { return typeof value === 'string' && value.trim().length >= min && value.length <= max; }

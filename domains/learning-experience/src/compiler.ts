import { createHash } from 'node:crypto';
import type { PublicMathProblemSet } from '@wonder/domain-math-kernel';
import type { DailyJourney, DailyMission, JourneySource, MathGame, StoryWorldSpecification, WorksheetPack } from './types.js';

const REAL_WORLD = [
  { title: 'Shape detective walk', purpose: 'Find three safe everyday shapes and describe one attribute.', safetyNote: 'Stay with an adult and remain in familiar spaces.' },
  { title: 'Measure something useful', purpose: 'Choose one safe household object and compare its length with another.', safetyNote: 'An adult chooses the objects and measuring tool.' },
  { title: 'Story sound map', purpose: 'Listen for three ordinary sounds, then imagine where each could belong in a story.', safetyNote: 'Listen from a safe familiar place; never approach an unknown sound.' },
  { title: 'Family question', purpose: 'Ask a trusted adult what they wondered about when they were young.', safetyNote: 'The child may stop or choose a different trusted adult at any time.' }
] as const;

export function compileDailyJourney(childId: string, date: string, source?: JourneySource): DailyJourney {
  const weekIndex = dayNumber(date) % 4;
  const planned = source?.plan.weeks[weekIndex]?.activities ?? [];
  const missions: DailyMission[] = planned.slice(0, 2).map(activity => ({
    missionId: stableId('mission', `${childId}:${date}:${activity.activityId}`),
    kind: activity.kind,
    title: activity.title,
    purpose: activity.purpose,
    approximateMinutes: source?.plan.weeks[weekIndex]?.approximateMinutesPerSession ?? 10,
    launchTarget: activity.kind === 'story' ? 'story-studio' as const : activity.kind === 'mathematics' ? 'math-lab' as const : 'family-conversation' as const,
    referenceIds: activity.storyLearningIntentId ? [activity.storyLearningIntentId] : activity.mathConceptIds ?? [],
    state: 'ready' as const
  }));
  const realWorld = REAL_WORLD[dayNumber(date) % REAL_WORLD.length]!;
  missions.push({
    missionId: stableId('mission', `${childId}:${date}:real-world`),
    kind: 'real_world', title: realWorld.title, purpose: realWorld.purpose,
    approximateMinutes: 10, launchTarget: 'offline-activity', referenceIds: [],
    safetyNote: realWorld.safetyNote, state: 'ready'
  });
  const base = {
    journeyDate: date, childId, sourcePlanId: source?.planId ?? null,
    greeting: 'Choose one small adventure. There is no streak to protect and stopping is always okay.',
    missions,
    completionMessage: 'That was enough for today. Curiosity counts even when an activity is skipped.',
    selectionReasons: source ? ['PARENT_APPROVED_PLAN', 'AGE_SUITABLE_GOVERNED_CONTENT', 'DAILY_VARIETY'] : ['GOLDEN_STABLE_GENERAL_JOURNEY', 'NO_ACTIVE_PLAN'],
  };
  return { ...base, contentHash: hash(base) };
}

export function continuityHash(specification: StoryWorldSpecification): string {
  return hash({ ...specification, themes: [...specification.themes].sort(), boundaries: [...specification.boundaries].sort() });
}

export function compileWorksheet(problemSet: PublicMathProblemSet): WorksheetPack {
  const base = {
    worksheetId: stableId('worksheet', problemSet.contentHash), childId: problemSet.childId,
    problemSetId: problemSet.problemSetId, title: 'Wonder Math Practice',
    directions: 'Try each problem. Draw or use objects when helpful. An adult answer key is kept separate.',
    problems: problemSet.problems, conceptIds: problemSet.conceptIds,
    printCssVersion: 'worksheet-print-1.0' as const
  };
  return { ...base, contentHash: hash(base) };
}

export function compileMathGame(problemSet: PublicMathProblemSet): MathGame {
  const rounds = problemSet.problems.slice(0, 8).map((problem, index) => ({
    roundNumber: index + 1, problem,
    encouragement: index === 0 ? 'Take your time and make the idea visible.' : 'A new problem is new evidence—not a judgment.'
  }));
  const base = {
    gameId: stableId('game', `${problemSet.problemSetId}:${problemSet.contentHash}`),
    problemSetId: problemSet.problemSetId,
    childId: problemSet.childId, title: 'Curiosity Quest', rounds,
    rules: ['No timer is required.', 'Hints are welcome.', 'The game ends whenever the child chooses.', 'Scores are not shared or ranked.']
  };
  return { ...base, contentHash: hash(base) };
}

function dayNumber(date: string): number { return Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000); }
function stableId(prefix: string, value: string): string { return `${prefix}_${createHash('sha256').update(value).digest('hex').slice(0, 26)}`; }
function hash(value: unknown): string { return createHash('sha256').update(JSON.stringify(value)).digest('hex'); }

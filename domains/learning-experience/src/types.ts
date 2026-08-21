import type { CompiledLearningPlan } from '@wonder/domain-curriculum-planning';
import type { MathConceptId, PublicMathProblemSet } from '@wonder/domain-math-kernel';

export type MissionKind = 'story' | 'mathematics' | 'conversation' | 'real_world';
export type MissionState = 'ready' | 'completed' | 'skipped';

export interface DailyMission {
  missionId: string;
  kind: MissionKind;
  title: string;
  purpose: string;
  approximateMinutes: number;
  launchTarget: 'story-studio' | 'math-lab' | 'family-conversation' | 'offline-activity';
  referenceIds: string[];
  safetyNote?: string;
  state: MissionState;
}

export interface DailyJourney {
  journeyDate: string;
  childId: string;
  sourcePlanId: string | null;
  greeting: string;
  missions: DailyMission[];
  completionMessage: string;
  selectionReasons: string[];
  contentHash: string;
}

export interface StoryWorldCharacter {
  characterId: string;
  name: string;
  role: 'hero' | 'guide' | 'friend' | 'challenger';
  appearanceAnchor: string;
  personalityAnchor: string;
  neverChange: string[];
}

export interface StoryWorldSpecification {
  title: string;
  setting: string;
  themes: string[];
  boundaries: string[];
  characters: StoryWorldCharacter[];
}

export interface StoryWorld extends StoryWorldSpecification {
  worldId: string;
  childId: string;
  version: number;
  status: 'active' | 'archived';
  continuityHash: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorksheetPack {
  worksheetId: string;
  childId: string;
  problemSetId: string;
  title: string;
  directions: string;
  problems: PublicMathProblemSet['problems'];
  conceptIds: MathConceptId[];
  printCssVersion: 'worksheet-print-1.0';
  contentHash: string;
}

export interface MathGameRound {
  roundNumber: number;
  problem: PublicMathProblemSet['problems'][number];
  encouragement: string;
}

export interface MathGame {
  gameId: string;
  problemSetId: string;
  childId: string;
  title: string;
  rounds: MathGameRound[];
  rules: string[];
  contentHash: string;
}

export interface ParentInsightSummary {
  childId: string;
  generatedAt: string;
  completedStories: number;
  completedMissions: number;
  mathAttempts: number;
  independentCorrectMathAttempts: number;
  knownWords: number;
  recentActivityAt: string | null;
  observations: string[];
  nextChoices: string[];
  boundaryNotice: string;
}

export interface JourneySource {
  planId: string;
  plan: CompiledLearningPlan;
}

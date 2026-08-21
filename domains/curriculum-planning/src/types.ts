import type { MathAgeBand, MathConceptId } from '@wonder/domain-math-kernel';

export type LearningGoal =
  | 'reading_confidence'
  | 'vocabulary'
  | 'storytelling'
  | 'number_sense'
  | 'operations'
  | 'fractions'
  | 'measurement'
  | 'geometry'
  | 'patterns_and_data';

export type WeeklyRhythm = 'gentle' | 'steady' | 'focused';
export type LearningSupport =
  | 'read_aloud'
  | 'short_sessions'
  | 'visual_math'
  | 'extra_thinking_time'
  | 'reduced_motion';
export type LearningPlanStatus = 'draft' | 'active' | 'superseded' | 'withdrawn';

export interface LearningPlanSpecification {
  goals: LearningGoal[];
  interests: string[];
  weeklyRhythm: WeeklyRhythm;
  supports: LearningSupport[];
  avoidTopics: string[];
}

export interface PlanActivity {
  activityId: string;
  kind: 'story' | 'mathematics' | 'conversation';
  title: string;
  purpose: string;
  parentPrompt: string;
  storyLearningIntentId?: string;
  mathConceptIds?: MathConceptId[];
}

export interface LearningPlanWeek {
  weekNumber: number;
  title: string;
  sessions: number;
  approximateMinutesPerSession: number;
  activities: PlanActivity[];
}

export interface CompiledLearningPlan {
  compilerVersion: 'parent-plan-1.0.0';
  ageBand: MathAgeBand;
  summary: string;
  storyLearningIntentIds: string[];
  mathConceptIds: MathConceptId[];
  interests: string[];
  supports: LearningSupport[];
  avoidTopics: string[];
  weeks: LearningPlanWeek[];
  guardrails: string[];
  contentHash: string;
}

export interface LearningPlanView {
  planId: string;
  childId: string;
  status: LearningPlanStatus;
  version: number;
  specification: LearningPlanSpecification;
  plan: CompiledLearningPlan;
  parentApprovedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateLearningPlanInput extends LearningPlanSpecification {
  childId: string;
  expectedChildProfileVersion: number;
  idempotencyKey: string;
}

export interface ReviseLearningPlanInput extends LearningPlanSpecification {
  planId: string;
  childId: string;
  expectedVersion: number;
  revisionNote: string;
  idempotencyKey: string;
}

export interface ApproveLearningPlanInput {
  planId: string;
  childId: string;
  expectedVersion: number;
  idempotencyKey: string;
}

export interface LearningPlanOverview {
  active: LearningPlanView | null;
  draft: LearningPlanView | null;
  goalCatalog: Array<{ id: LearningGoal; title: string; description: string }>;
}

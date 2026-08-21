import { createHash } from 'node:crypto';
import {
  MATH_CONCEPTS,
  type MathAgeBand,
  type MathConceptDefinition,
  type MathConceptId
} from '@wonder/domain-math-kernel';
import type {
  CompiledLearningPlan,
  LearningGoal,
  LearningPlanSpecification,
  LearningPlanWeek,
  PlanActivity
} from './types.js';

export const PARENT_PLAN_COMPILER_VERSION = 'parent-plan-1.0.0' as const;

export const LEARNING_GOAL_CATALOG: Array<{
  id: LearningGoal;
  title: string;
  description: string;
}> = [
  { id: 'reading_confidence', title: 'Reading confidence', description: 'Enjoy manageable stories and notice progress without pressure.' },
  { id: 'vocabulary', title: 'New words', description: 'Meet useful words through stories, context and conversation.' },
  { id: 'storytelling', title: 'Storytelling', description: 'Explore characters, causes, consequences and satisfying endings.' },
  { id: 'number_sense', title: 'Number sense', description: 'Build a clear feel for counting, quantity and place value.' },
  { id: 'operations', title: 'Operations', description: 'Practise age-suitable addition, subtraction, multiplication or division.' },
  { id: 'fractions', title: 'Fractions', description: 'See parts and equivalence through verified visual models.' },
  { id: 'measurement', title: 'Measurement and time', description: 'Compare, measure and interpret useful units and clocks.' },
  { id: 'geometry', title: 'Shapes and space', description: 'Notice shape attributes, area and perimeter where age-suitable.' },
  { id: 'patterns_and_data', title: 'Patterns and data', description: 'Continue patterns and read simple visual data.' }
];

const STORY_INTENTS: Partial<Record<LearningGoal, string>> = {
  reading_confidence: 'reading-confidence-through-joy',
  vocabulary: 'vocabulary-through-context',
  storytelling: 'cause-character-and-consequence'
};

const MATH_DOMAINS: Partial<Record<LearningGoal, MathConceptDefinition['domain'][]>> = {
  number_sense: ['counting', 'number-sense', 'place-value'],
  operations: ['addition', 'subtraction', 'multiplication', 'division'],
  fractions: ['fractions'],
  measurement: ['measurement', 'time', 'money'],
  geometry: ['geometry'],
  patterns_and_data: ['patterns', 'data']
};

export function compileLearningPlan(
  specification: LearningPlanSpecification,
  ageBand: MathAgeBand
): CompiledLearningPlan {
  const storyLearningIntentIds = specification.goals
    .map(goal => STORY_INTENTS[goal])
    .filter((value): value is string => Boolean(value));
  const mathConceptIds = selectMathConcepts(specification.goals, ageBand);
  const rhythm = rhythmSettings(specification.weeklyRhythm, ageBand);
  const normalized = {
    ...specification,
    interests: specification.interests.map(value => value.trim()).filter(Boolean).slice(0, 5),
    avoidTopics: specification.avoidTopics.map(value => value.trim()).filter(Boolean).slice(0, 5)
  };
  const weeks = [1, 2, 3, 4].map(weekNumber => compileWeek(
    weekNumber,
    normalized,
    storyLearningIntentIds,
    mathConceptIds,
    rhythm.sessions,
    rhythm.minutes
  ));
  const base = {
    compilerVersion: PARENT_PLAN_COMPILER_VERSION,
    ageBand,
    summary: summaryFor(normalized, storyLearningIntentIds.length, mathConceptIds.length),
    storyLearningIntentIds,
    mathConceptIds,
    interests: normalized.interests,
    supports: normalized.supports,
    avoidTopics: normalized.avoidTopics,
    weeks,
    guardrails: [
      'A parent must approve this plan before it guides activities.',
      'The plan describes content choices, never a permanent trait or diagnosis.',
      'A wrong answer changes the next explanation, not the child’s worth.',
      'No new external processing permission is created by approving a plan.',
      'The parent may replace or withdraw the plan without losing completed work.'
    ]
  } satisfies Omit<CompiledLearningPlan, 'contentHash'>;
  return { ...base, contentHash: hash(base) };
}

function selectMathConcepts(goals: LearningGoal[], ageBand: MathAgeBand): MathConceptId[] {
  const requestedDomains = new Set(goals.flatMap(goal => MATH_DOMAINS[goal] ?? []));
  if (!requestedDomains.size) return [];
  const selected = MATH_CONCEPTS.filter(concept =>
    concept.ageBands.includes(ageBand) && requestedDomains.has(concept.domain)
  );
  const byDomain = new Map<string, MathConceptDefinition[]>();
  for (const concept of selected) byDomain.set(concept.domain, [...(byDomain.get(concept.domain) ?? []), concept]);
  const balanced: MathConceptId[] = [];
  for (const domain of requestedDomains) {
    for (const concept of (byDomain.get(domain) ?? []).slice(0, 2)) balanced.push(concept.id);
  }
  return [...new Set(balanced)].slice(0, 8);
}

function compileWeek(
  weekNumber: number,
  specification: LearningPlanSpecification,
  storyIntents: string[],
  mathConcepts: MathConceptId[],
  sessions: number,
  minutes: number
): LearningPlanWeek {
  const activities: PlanActivity[] = [];
  const interest = specification.interests[(weekNumber - 1) % Math.max(1, specification.interests.length)] ?? 'curiosity';
  const storyIntent = storyIntents[(weekNumber - 1) % Math.max(1, storyIntents.length)];
  if (storyIntent) activities.push({
    activityId: `week-${weekNumber}-story`,
    kind: 'story',
    title: `A ${interest} story adventure`,
    purpose: friendlyIntent(storyIntent),
    parentPrompt: 'After reading, ask what changed because of the main character’s choice.',
    storyLearningIntentId: storyIntent
  });
  const concept = mathConcepts[(weekNumber - 1) % Math.max(1, mathConcepts.length)];
  if (concept) {
    const definition = MATH_CONCEPTS.find(item => item.id === concept)!;
    activities.push({
      activityId: `week-${weekNumber}-math`,
      kind: 'mathematics',
      title: definition.title,
      purpose: definition.description,
      parentPrompt: 'Ask what the picture makes easier to notice before calculating.',
      mathConceptIds: [concept]
    });
  }
  activities.push({
    activityId: `week-${weekNumber}-conversation`,
    kind: 'conversation',
    title: 'Wonder conversation',
    purpose: 'Let the child explain, imagine or ask a question in their own words.',
    parentPrompt: `Invite one question about ${interest}; “I don’t know yet” is a welcome answer.`
  });
  return { weekNumber, title: `Week ${weekNumber}: Notice and wonder`, sessions, approximateMinutesPerSession: minutes, activities };
}

function rhythmSettings(rhythm: LearningPlanSpecification['weeklyRhythm'], ageBand: MathAgeBand): { sessions: number; minutes: number } {
  const baseMinutes = ageBand === '2-3' ? 8 : ageBand === '4-5' ? 10 : ageBand === '6-7' ? 15 : 20;
  if (rhythm === 'gentle') return { sessions: 2, minutes: baseMinutes };
  if (rhythm === 'focused') return { sessions: 4, minutes: Math.min(25, baseMinutes + 5) };
  return { sessions: 3, minutes: baseMinutes };
}

function summaryFor(specification: LearningPlanSpecification, storyCount: number, mathCount: number): string {
  const areas = [storyCount ? 'stories and reading' : '', mathCount ? 'visual mathematics' : ''].filter(Boolean).join(' with ');
  const interest = specification.interests.length ? ` around ${specification.interests.slice(0, 2).join(' and ')}` : '';
  return `A four-week ${specification.weeklyRhythm} plan for ${areas || 'curiosity conversations'}${interest}.`;
}

function friendlyIntent(value: string): string {
  if (value === 'reading-confidence-through-joy') return 'Build reading confidence through an enjoyable, manageable story.';
  if (value === 'vocabulary-through-context') return 'Meet new words naturally through action and context.';
  return 'Notice how character choices cause meaningful story consequences.';
}

function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

import type { GeneratedMathProblem, MathMistakeClassification } from '@wonder/domain-math-kernel';
import type { TeachingRepresentation } from './types.js';

export interface LocalExplanationStrategy {
  strategyId: string;
  representation: TeachingRepresentation;
  headline: string;
  prompt: string;
  protectsAgainst: MathMistakeClassification['code'][];
}

const STRATEGIES: LocalExplanationStrategy[] = [
  {
    strategyId: 'count-each-once',
    representation: 'counters',
    headline: 'Touch each object once',
    prompt: 'Move from left to right and give every object exactly one counting word.',
    protectsAgainst: ['off_by_one']
  },
  {
    strategyId: 'operation-as-movement',
    representation: 'number_line',
    headline: 'See the operation as movement',
    prompt: 'Addition moves forward. Subtraction moves backward. Mark every jump.',
    protectsAgainst: ['operation_confusion', 'reversed_operation']
  },
  {
    strategyId: 'place-value-build',
    representation: 'place_value_blocks',
    headline: 'Build the number by place',
    prompt: 'Keep hundreds, tens, and ones in separate homes before reading their values.',
    protectsAgainst: ['place_value_position_confusion', 'ignored_regrouping']
  },
  {
    strategyId: 'fraction-equal-parts',
    representation: 'fraction_bar',
    headline: 'Count equal parts first',
    prompt: 'The denominator counts all equal parts. The numerator counts the selected parts.',
    protectsAgainst: ['fraction_numerator_only', 'fraction_denominator_only', 'fraction_scale_factor_missed']
  },
  {
    strategyId: 'same-unit-first',
    representation: 'measurement',
    headline: 'Make the units match',
    prompt: 'Convert both quantities to the same unit before comparing or combining them.',
    protectsAgainst: ['unit_conversion_omitted', 'unit_dimension_mismatch']
  },
  {
    strategyId: 'area-versus-edge',
    representation: 'shape_lab',
    headline: 'Inside or around?',
    prompt: 'Perimeter follows the outside edge. Area counts the space covered inside.',
    protectsAgainst: ['perimeter_area_confusion']
  },
  {
    strategyId: 'groups-and-items',
    representation: 'equal_groups',
    headline: 'Separate groups from items',
    prompt: 'First count the groups. Then count how many items belong in each group.',
    protectsAgainst: ['partial_fact', 'operation_confusion']
  }
];

export function explanationStrategies(problem: GeneratedMathProblem): LocalExplanationStrategy[] {
  const targets = new Set(problem.misconceptionTargets);
  const matched = STRATEGIES.filter(strategy => strategy.protectsAgainst.some(code => targets.has(code)));
  return matched.length > 0 ? matched : [
    {
      strategyId: 'notice-structure',
      representation: 'symbolic',
      headline: 'Notice the structure',
      prompt: 'Name what is known, what is changing, and what the question asks you to find.',
      protectsAgainst: ['unclassified']
    }
  ];
}

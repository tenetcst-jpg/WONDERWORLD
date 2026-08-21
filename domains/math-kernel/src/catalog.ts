import type { MathConceptDefinition, MathConceptId } from './types.js';

const CONCEPTS: MathConceptDefinition[] = [
  concept('WE-MATH-COUNT-TO-10', 'counting', 'Count to 10', 'Count a visible collection of up to ten objects.', ['2-3', '4-5', '6-7', '8-10'], [], 'count-objects', ['counting', 'cardinality']),
  concept('WE-MATH-COUNT-TO-20', 'counting', 'Count to 20', 'Count a visible collection of up to twenty objects.', ['4-5', '6-7', '8-10'], ['WE-MATH-COUNT-TO-10'], 'count-objects', ['counting', 'cardinality']),
  concept('WE-MATH-COMPARE-QUANTITIES', 'number-sense', 'Compare quantities', 'Decide which quantity is greater, smaller, or equal.', ['2-3', '4-5', '6-7', '8-10'], ['WE-MATH-COUNT-TO-10'], 'compare-quantities', ['comparison', 'greater-than', 'less-than']),
  concept('WE-MATH-NUMBER-BEFORE-AFTER', 'number-sense', 'Before and after', 'Identify the whole number immediately before or after another number.', ['4-5', '6-7', '8-10'], ['WE-MATH-COUNT-TO-20'], 'before-after', ['number-sequence']),
  concept('WE-MATH-ADD-WITHIN-10', 'addition', 'Add within 10', 'Combine two quantities with a total no greater than ten.', ['4-5', '6-7', '8-10'], ['WE-MATH-COUNT-TO-10'], 'addition', ['addition', 'part-whole']),
  concept('WE-MATH-ADD-WITHIN-20', 'addition', 'Add within 20', 'Add whole numbers with a total no greater than twenty.', ['6-7', '8-10'], ['WE-MATH-ADD-WITHIN-10'], 'addition', ['addition', 'regrouping-foundation']),
  concept('WE-MATH-SUBTRACT-WITHIN-10', 'subtraction', 'Subtract within 10', 'Find how many remain after removing part of a quantity.', ['4-5', '6-7', '8-10'], ['WE-MATH-COUNT-TO-10'], 'subtraction', ['subtraction', 'part-whole']),
  concept('WE-MATH-SUBTRACT-WITHIN-20', 'subtraction', 'Subtract within 20', 'Subtract whole numbers without producing a negative result.', ['6-7', '8-10'], ['WE-MATH-SUBTRACT-WITHIN-10'], 'subtraction', ['subtraction', 'regrouping-foundation']),
  concept('WE-MATH-PLACE-VALUE-TENS-ONES', 'place-value', 'Tens and ones', 'Interpret two-digit numbers as tens and ones.', ['6-7', '8-10'], ['WE-MATH-COUNT-TO-20'], 'place-value', ['base-ten', 'place-value']),
  concept('WE-MATH-PLACE-VALUE-HUNDREDS', 'place-value', 'Hundreds, tens, and ones', 'Interpret three-digit numbers by place.', ['8-10'], ['WE-MATH-PLACE-VALUE-TENS-ONES'], 'place-value', ['base-ten', 'place-value']),
  concept('WE-MATH-MULTIPLY-EQUAL-GROUPS', 'multiplication', 'Equal groups', 'Represent multiplication as equal groups.', ['6-7', '8-10'], ['WE-MATH-ADD-WITHIN-20'], 'multiplication', ['equal-groups', 'repeated-addition']),
  concept('WE-MATH-MULTIPLICATION-FACTS', 'multiplication', 'Multiplication facts', 'Use multiplication facts with age-appropriate factors.', ['8-10'], ['WE-MATH-MULTIPLY-EQUAL-GROUPS'], 'multiplication', ['multiplication', 'fact-family']),
  concept('WE-MATH-DIVIDE-EQUAL-SHARES', 'division', 'Equal shares', 'Share a quantity equally with no remainder.', ['6-7', '8-10'], ['WE-MATH-MULTIPLY-EQUAL-GROUPS'], 'division', ['equal-sharing', 'fact-family']),
  concept('WE-MATH-FRACTION-IDENTIFY', 'fractions', 'Identify a fraction', 'Name the fraction represented by equal parts.', ['6-7', '8-10'], ['WE-MATH-DIVIDE-EQUAL-SHARES'], 'fraction-identify', ['fractions', 'part-whole']),
  concept('WE-MATH-FRACTION-COMPARE-COMMON-DENOMINATOR', 'fractions', 'Compare fractions', 'Compare fractions that have the same denominator.', ['8-10'], ['WE-MATH-FRACTION-IDENTIFY'], 'fraction-compare', ['fractions', 'comparison']),
  concept('WE-MATH-FRACTION-EQUIVALENT', 'fractions', 'Equivalent fractions', 'Recognize two fractions with the same value.', ['8-10'], ['WE-MATH-FRACTION-IDENTIFY'], 'fraction-equivalent', ['fractions', 'equivalence']),
  concept('WE-MATH-MEASURE-LENGTH-COMPARE', 'measurement', 'Compare lengths', 'Compare lengths expressed in compatible metric units.', ['6-7', '8-10'], ['WE-MATH-COMPARE-QUANTITIES'], 'measurement-compare', ['measurement', 'length']),
  concept('WE-MATH-METRIC-LENGTH-CONVERT', 'measurement', 'Convert metric length', 'Convert whole-number lengths between millimetres, centimetres, and metres.', ['8-10'], ['WE-MATH-MEASURE-LENGTH-COMPARE'], 'measurement-convert', ['measurement', 'unit-conversion']),
  concept('WE-MATH-TIME-HOUR-HALF-QUARTER', 'time', 'Read a clock', 'Read time to the hour, half hour, and quarter hour.', ['6-7', '8-10'], ['WE-MATH-NUMBER-BEFORE-AFTER'], 'clock-read', ['time', 'analogue-clock']),
  concept('WE-MATH-MONEY-COIN-TOTALS', 'money', 'Count coin values', 'Add generic coin values and express the total in cents.', ['6-7', '8-10'], ['WE-MATH-ADD-WITHIN-20'], 'money-total', ['money', 'addition']),
  concept('WE-MATH-GEOMETRY-SHAPE-ATTRIBUTES', 'geometry', 'Shape attributes', 'Identify a two-dimensional shape from its attributes.', ['2-3', '4-5', '6-7', '8-10'], [], 'shape-attributes', ['geometry', 'shape-properties']),
  concept('WE-MATH-GEOMETRY-RECTANGLE-PERIMETER', 'geometry', 'Rectangle perimeter', 'Find the distance around a rectangle.', ['8-10'], ['WE-MATH-ADD-WITHIN-20', 'WE-MATH-GEOMETRY-SHAPE-ATTRIBUTES'], 'rectangle-perimeter', ['geometry', 'perimeter']),
  concept('WE-MATH-GEOMETRY-RECTANGLE-AREA', 'geometry', 'Rectangle area', 'Find the number of square units covering a rectangle.', ['8-10'], ['WE-MATH-MULTIPLY-EQUAL-GROUPS', 'WE-MATH-GEOMETRY-SHAPE-ATTRIBUTES'], 'rectangle-area', ['geometry', 'area']),
  concept('WE-MATH-PATTERN-NEXT-NUMBER', 'patterns', 'Continue a number pattern', 'Apply a visible arithmetic rule to find the next term.', ['6-7', '8-10'], ['WE-MATH-ADD-WITHIN-10'], 'number-pattern', ['patterns', 'algebraic-thinking']),
  concept('WE-MATH-DATA-READ-BAR-CHART', 'data', 'Read a bar chart', 'Read a value shown in a simple bar chart.', ['6-7', '8-10'], ['WE-MATH-COUNT-TO-20'], 'bar-chart', ['data', 'representation'])
];

const CONCEPT_BY_ID = new Map(CONCEPTS.map(item => [item.id, Object.freeze(item)] as const));

export const MATH_CONCEPTS: readonly MathConceptDefinition[] = Object.freeze([...CONCEPTS]);

export function getMathConcept(id: MathConceptId): MathConceptDefinition {
  return CONCEPT_BY_ID.get(id)!;
}

export function hasMathConcept(id: string): id is MathConceptId {
  return CONCEPT_BY_ID.has(id as MathConceptId);
}

export function conceptsForAgeBand(ageBand: MathConceptDefinition['ageBands'][number]): MathConceptDefinition[] {
  return MATH_CONCEPTS.filter(item => item.ageBands.includes(ageBand));
}

function concept(
  id: MathConceptId,
  domain: MathConceptDefinition['domain'],
  title: string,
  description: string,
  ageBands: MathConceptDefinition['ageBands'],
  prerequisiteIds: MathConceptId[],
  generatorId: string,
  curriculumTags: string[]
): MathConceptDefinition {
  return {
    id,
    domain,
    title,
    description,
    ageBands,
    prerequisiteIds,
    generatorId,
    evidenceBoundary: 'This concept describes curriculum content, not a permanent trait of a child.',
    curriculumTags
  };
}

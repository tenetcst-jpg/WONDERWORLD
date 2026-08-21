export type MathAgeBand = '2-3' | '4-5' | '6-7' | '8-10';
export type MathDifficulty = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export type MathDomain =
  | 'counting'
  | 'number-sense'
  | 'addition'
  | 'subtraction'
  | 'place-value'
  | 'multiplication'
  | 'division'
  | 'fractions'
  | 'measurement'
  | 'time'
  | 'money'
  | 'geometry'
  | 'patterns'
  | 'data';

export type MathConceptId =
  | 'WE-MATH-COUNT-TO-10'
  | 'WE-MATH-COUNT-TO-20'
  | 'WE-MATH-COMPARE-QUANTITIES'
  | 'WE-MATH-NUMBER-BEFORE-AFTER'
  | 'WE-MATH-ADD-WITHIN-10'
  | 'WE-MATH-ADD-WITHIN-20'
  | 'WE-MATH-SUBTRACT-WITHIN-10'
  | 'WE-MATH-SUBTRACT-WITHIN-20'
  | 'WE-MATH-PLACE-VALUE-TENS-ONES'
  | 'WE-MATH-PLACE-VALUE-HUNDREDS'
  | 'WE-MATH-MULTIPLY-EQUAL-GROUPS'
  | 'WE-MATH-MULTIPLICATION-FACTS'
  | 'WE-MATH-DIVIDE-EQUAL-SHARES'
  | 'WE-MATH-FRACTION-IDENTIFY'
  | 'WE-MATH-FRACTION-COMPARE-COMMON-DENOMINATOR'
  | 'WE-MATH-FRACTION-EQUIVALENT'
  | 'WE-MATH-MEASURE-LENGTH-COMPARE'
  | 'WE-MATH-METRIC-LENGTH-CONVERT'
  | 'WE-MATH-TIME-HOUR-HALF-QUARTER'
  | 'WE-MATH-MONEY-COIN-TOTALS'
  | 'WE-MATH-GEOMETRY-SHAPE-ATTRIBUTES'
  | 'WE-MATH-GEOMETRY-RECTANGLE-PERIMETER'
  | 'WE-MATH-GEOMETRY-RECTANGLE-AREA'
  | 'WE-MATH-PATTERN-NEXT-NUMBER'
  | 'WE-MATH-DATA-READ-BAR-CHART';

export interface MathConceptDefinition {
  id: MathConceptId;
  domain: MathDomain;
  title: string;
  description: string;
  ageBands: MathAgeBand[];
  prerequisiteIds: MathConceptId[];
  generatorId: string;
  evidenceBoundary: string;
  curriculumTags: string[];
}

export interface RationalValue {
  numerator: string;
  denominator: string;
}

export type MathExpression =
  | { type: 'literal'; value: RationalValue }
  | {
      type: 'operation';
      operator: 'add' | 'subtract' | 'multiply' | 'divide';
      left: MathExpression;
      right: MathExpression;
    };

export interface MathQuantity {
  value: RationalValue;
  unitId: MathUnitId;
}

export type MathUnitDimension = 'length' | 'mass' | 'volume' | 'time' | 'money' | 'area';
export type MathUnitId =
  | 'millimetre'
  | 'centimetre'
  | 'metre'
  | 'kilometre'
  | 'gram'
  | 'kilogram'
  | 'millilitre'
  | 'litre'
  | 'minute'
  | 'hour'
  | 'day'
  | 'money-cent'
  | 'money-unit'
  | 'square-centimetre'
  | 'square-metre';

export interface MathUnitDefinition {
  id: MathUnitId;
  dimension: MathUnitDimension;
  symbol: string;
  singular: string;
  plural: string;
  toBaseMultiplier: RationalValue;
}

export type MathVisualModel =
  | { type: 'object-group'; objectName: string; count: number; groups?: number[] }
  | { type: 'number-line'; start: number; end: number; step: number; highlightedValues: number[]; missingValue?: number }
  | { type: 'fraction-bar'; numerator: number; denominator: number; labelled: boolean }
  | { type: 'equal-groups'; groups: number; itemsPerGroup: number; objectName: string }
  | { type: 'place-value'; hundreds: number; tens: number; ones: number; highlightedPlace?: 'hundreds' | 'tens' | 'ones' }
  | { type: 'clock-face'; hour: number; minute: 0 | 15 | 30 | 45 }
  | { type: 'coins'; currency: 'generic'; coinValues: number[] }
  | { type: 'shape'; shapeId: MathShapeId; measurements?: Record<string, number> }
  | { type: 'bar-chart'; title: string; categories: Array<{ label: string; value: number }>; unitLabel: string };

export type MathShapeId = 'circle' | 'triangle' | 'square' | 'rectangle' | 'pentagon' | 'hexagon';

export interface MathShapeDefinition {
  id: MathShapeId;
  sides: number;
  vertices: number;
  curvedEdges: number;
  allSidesEqual: boolean;
  rightAngles: number | 'variable';
}

export type MathAnswerSpec =
  | {
      kind: 'rational';
      value: RationalValue;
      unitId?: MathUnitId;
      tolerance?: RationalValue;
      acceptedEquivalentForms: boolean;
    }
  | {
      kind: 'choice';
      optionId: string;
    }
  | {
      kind: 'boolean';
      value: boolean;
    };

export type SubmittedMathAnswer =
  | { kind: 'numeric'; value: string; unitId?: MathUnitId }
  | { kind: 'choice'; optionId: string }
  | { kind: 'boolean'; value: boolean };

export interface MathChoiceOption {
  id: string;
  label: string;
}

export interface WorkedSolutionStep {
  stepNumber: number;
  explanationKey: string;
  explanation: string;
  expression?: MathExpression;
  result?: RationalValue;
  visualHint?: MathVisualModel;
}

export interface MathProblemMetadata {
  generatorId: string;
  generatorVersion: string;
  templateId: string;
  operands?: RationalValue[];
  operator?: 'add' | 'subtract' | 'multiply' | 'divide';
  expectedUnitId?: MathUnitId;
  sourceUnitId?: MathUnitId;
  shapeId?: MathShapeId;
  dimensions?: Record<string, RationalValue>;
  sequenceRule?: { type: 'add' | 'subtract' | 'multiply'; amount: RationalValue };
  tags: string[];
}

export interface GeneratedMathProblem {
  problemId: string;
  conceptId: MathConceptId;
  ageBand: MathAgeBand;
  difficulty: MathDifficulty;
  seed: number;
  prompt: string;
  responseType: 'numeric' | 'choice' | 'boolean';
  options: MathChoiceOption[];
  visualModels: MathVisualModel[];
  answerSpec: MathAnswerSpec;
  workedSolution: WorkedSolutionStep[];
  misconceptionTargets: string[];
  metadata: MathProblemMetadata;
  signature: string;
}

export interface PublicMathProblem {
  problemId: string;
  conceptId: MathConceptId;
  ageBand: MathAgeBand;
  difficulty: MathDifficulty;
  prompt: string;
  responseType: 'numeric' | 'choice' | 'boolean';
  options: MathChoiceOption[];
  visualModels: MathVisualModel[];
  unitHint?: MathUnitId;
}

export interface GenerateMathProblemSetInput {
  childId: string;
  expectedChildProfileVersion: number;
  ageBand: MathAgeBand;
  conceptIds: MathConceptId[];
  problemCount: number;
  difficulty: MathDifficulty;
  seed: string;
  locale: string;
  idempotencyKey: string;
}

export interface GeneratedMathProblemSet {
  problemSetId: string;
  childId: string;
  ageBand: MathAgeBand;
  conceptIds: MathConceptId[];
  difficulty: MathDifficulty;
  seed: string;
  generatorVersion: string;
  createdAt?: string;
  problems: GeneratedMathProblem[];
  contentHash: string;
}

export interface PublicMathProblemSet {
  problemSetId: string;
  childId: string;
  ageBand: MathAgeBand;
  conceptIds: MathConceptId[];
  difficulty: MathDifficulty;
  generatorVersion: string;
  createdAt?: string;
  problems: PublicMathProblem[];
  contentHash: string;
}

export interface MathMistakeClassification {
  code:
    | 'off_by_one'
    | 'operation_confusion'
    | 'ignored_regrouping'
    | 'reversed_operation'
    | 'partial_fact'
    | 'fraction_numerator_only'
    | 'fraction_denominator_only'
    | 'fraction_scale_factor_missed'
    | 'unit_conversion_omitted'
    | 'unit_dimension_mismatch'
    | 'perimeter_area_confusion'
    | 'place_value_position_confusion'
    | 'pattern_rule_misapplied'
    | 'unclassified';
  confidence: number;
  evidence: string[];
  alternativeExplanations: string[];
}

export interface MathAnswerCheck {
  correct: boolean;
  normalizedSubmittedAnswer?: MathAnswerSpec;
  feedbackCode: 'correct' | 'try_again' | 'invalid_format' | 'wrong_unit' | 'unsupported_answer_type';
  mistake?: MathMistakeClassification;
  workedSolution?: WorkedSolutionStep[];
  verificationVersion: string;
}

export interface VerifyMathAnswerInput {
  problemSetId: string;
  problemId: string;
  childId: string;
  submittedAnswer: SubmittedMathAnswer;
  revealSolution: boolean;
  idempotencyKey: string;
}

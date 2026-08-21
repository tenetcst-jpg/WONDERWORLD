import type {
  GeneratedMathProblem,
  MathAgeBand,
  MathConceptId,
  MathDifficulty,
  MathVisualModel
} from '@wonder/domain-math-kernel';

export type TeachingRepresentation =
  | 'counters'
  | 'number_line'
  | 'ten_frame'
  | 'equal_groups'
  | 'array'
  | 'place_value_blocks'
  | 'fraction_bar'
  | 'clock'
  | 'coins'
  | 'measurement'
  | 'shape_lab'
  | 'bar_chart'
  | 'symbolic';

export type ProfessorCogState =
  | 'welcome'
  | 'notice'
  | 'predict'
  | 'explore'
  | 'hinting'
  | 'check'
  | 'celebrate'
  | 'paused'
  | 'complete';

export type TeachingEventType =
  | 'lesson_started'
  | 'scene_viewed'
  | 'hint_requested'
  | 'another_way_requested'
  | 'answer_correct'
  | 'answer_incorrect'
  | 'lesson_paused'
  | 'lesson_resumed'
  | 'lesson_completed';

export type SceneAccess = 'initial' | 'hint_1' | 'hint_2' | 'worked_solution';
export type SemanticTone = 'ink' | 'primary' | 'secondary' | 'accent' | 'success' | 'warning' | 'muted';

export interface SceneBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type WhiteboardNode =
  | {
      type: 'text';
      id: string;
      box: SceneBox;
      text: string;
      role: 'title' | 'instruction' | 'label' | 'equation' | 'caption';
      tone: SemanticTone;
      altText: string;
    }
  | {
      type: 'counter-cloud';
      id: string;
      box: SceneBox;
      count: number;
      groups: number[];
      objectName: string;
      tone: SemanticTone;
      altText: string;
    }
  | {
      type: 'number-line';
      id: string;
      box: SceneBox;
      start: number;
      end: number;
      step: number;
      highlightedValues: number[];
      missingValue?: number;
      tone: SemanticTone;
      altText: string;
    }
  | {
      type: 'ten-frame';
      id: string;
      box: SceneBox;
      count: number;
      frameCapacity: 10;
      frameCount: 1 | 2;
      groupedAt?: number;
      tone: SemanticTone;
      altText: string;
    }
  | {
      type: 'measurement-beam';
      id: string;
      box: SceneBox;
      mode: 'compare' | 'convert';
      quantities: Array<{
        label: string;
        displayValue: number;
        unitLabel: string;
        normalizedLength: number;
      }>;
      targetUnitLabel?: string;
      unitScale?: number;
      tone: SemanticTone;
      altText: string;
    }
  | {
      type: 'fraction-strip';
      id: string;
      box: SceneBox;
      numerator: number;
      denominator: number;
      labelled: boolean;
      tone: SemanticTone;
      altText: string;
    }
  | {
      type: 'equal-groups';
      id: string;
      box: SceneBox;
      groups: number;
      itemsPerGroup: number;
      objectName: string;
      layout: 'circles' | 'array';
      tone: SemanticTone;
      altText: string;
    }
  | {
      type: 'place-value-blocks';
      id: string;
      box: SceneBox;
      hundreds: number;
      tens: number;
      ones: number;
      highlightedPlace?: 'hundreds' | 'tens' | 'ones';
      tone: SemanticTone;
      altText: string;
    }
  | {
      type: 'clock';
      id: string;
      box: SceneBox;
      hour: number;
      minute: 0 | 15 | 30 | 45;
      tone: SemanticTone;
      altText: string;
    }
  | {
      type: 'coins';
      id: string;
      box: SceneBox;
      values: number[];
      tone: SemanticTone;
      altText: string;
    }
  | {
      type: 'shape';
      id: string;
      box: SceneBox;
      shapeId: 'circle' | 'triangle' | 'square' | 'rectangle' | 'pentagon' | 'hexagon';
      measurements?: Record<string, number>;
      tone: SemanticTone;
      altText: string;
    }
  | {
      type: 'bar-chart';
      id: string;
      box: SceneBox;
      title: string;
      categories: Array<{ label: string; value: number }>;
      unitLabel: string;
      tone: SemanticTone;
      altText: string;
    }
  | {
      type: 'equation';
      id: string;
      box: SceneBox;
      expression: string;
      reveal: 'always' | 'after_attempt' | 'on_request';
      tone: SemanticTone;
      altText: string;
    }
  | {
      type: 'callout';
      id: string;
      box: SceneBox;
      text: string;
      icon: 'notice' | 'question' | 'idea' | 'celebrate';
      tone: SemanticTone;
      altText: string;
    };

export interface WhiteboardScene {
  sceneId: string;
  sequence: number;
  title: string;
  narration: string;
  professorCue: string;
  access: SceneAccess;
  nodes: WhiteboardNode[];
  interaction:
    | { type: 'none' }
    | { type: 'count-along'; target: number }
    | { type: 'tap-groups'; groups: number }
    | { type: 'predict'; prompt: string }
    | { type: 'inspect'; prompt: string };
  altSummary: string;
  reducedMotionSafe: boolean;
}

export interface TeachingTrack {
  representation: TeachingRepresentation;
  label: string;
  whyUseful: string;
  scenes: WhiteboardScene[];
}

export interface MathTeachingLesson {
  lessonId: string;
  childId: string;
  problemId: string;
  problemSetId: string;
  conceptId: MathConceptId;
  ageBand: MathAgeBand;
  difficulty: MathDifficulty;
  title: string;
  learningGoal: string;
  activeRepresentation: TeachingRepresentation;
  tracks: TeachingTrack[];
  professor: ProfessorCogSession;
  unlockLevel: 0 | 1 | 2 | 3;
  compilerVersion: string;
  contentHash: string;
  createdAt?: string;
}

export interface PublicMathTeachingLesson {
  lessonId: string;
  childId: string;
  problemId: string;
  problemSetId: string;
  conceptId: MathConceptId;
  ageBand: MathAgeBand;
  difficulty: MathDifficulty;
  title: string;
  learningGoal: string;
  activeRepresentation: TeachingRepresentation;
  availableRepresentations: Array<{ representation: TeachingRepresentation; label: string; whyUseful: string }>;
  scenes: WhiteboardScene[];
  professor: ProfessorCogSession;
  unlockLevel: 0 | 1 | 2 | 3;
  compilerVersion: string;
  contentHash: string;
  createdAt?: string;
}

export interface ProfessorCogSession {
  state: ProfessorCogState;
  hintLevel: 0 | 1 | 2 | 3;
  attemptsObserved: number;
  lastMessage: string;
  suggestedAction: 'observe' | 'predict' | 'try' | 'ask_for_hint' | 'try_another_way' | 'pause' | 'finish';
  messageVersion: string;
}

export interface CompileLessonInput {
  lessonId: string;
  childId: string;
  problemSetId: string;
  problem: GeneratedMathProblem;
  requestedRepresentation?: TeachingRepresentation;
  adaptationPreference?: 'default' | 'visual' | 'symbolic' | 'real_world';
  adaptationReasonCodes?: string[];
}

export interface CreateMathTeachingLessonInput {
  childId: string;
  problemSetId: string;
  problemId: string;
  requestedRepresentation?: TeachingRepresentation;
  adaptationDecisionId?: string;
  idempotencyKey: string;
}

export interface RecordMathTeachingEventInput {
  childId: string;
  lessonId: string;
  eventType: TeachingEventType;
  sceneId?: string;
  answerCheckId?: string;
  idempotencyKey: string;
}

export interface TeachingTransition {
  professor: ProfessorCogSession;
  unlockLevel: 0 | 1 | 2 | 3;
  activeRepresentation: TeachingRepresentation;
  reasonCodes: string[];
}

export interface TeachingValidationReport {
  valid: boolean;
  errors: string[];
  warnings: string[];
  sceneCount: number;
  nodeCount: number;
  representations: TeachingRepresentation[];
}

export interface VisualModelChoice {
  representation: TeachingRepresentation;
  source?: MathVisualModel;
  reason: string;
}

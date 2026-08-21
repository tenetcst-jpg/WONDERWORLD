import type {
  MathTeachingLesson,
  ProfessorCogSession,
  TeachingEventType,
  TeachingRepresentation,
  TeachingTransition
} from './types.js';

export const PROFESSOR_COG_MESSAGE_VERSION = 'professor-cog-1.0.0';

export function createProfessorCogSession(): ProfessorCogSession {
  return {
    state: 'welcome',
    hintLevel: 0,
    attemptsObserved: 0,
    lastMessage: 'Hello, explorer. Let’s look closely and make the idea visible.',
    suggestedAction: 'observe',
    messageVersion: PROFESSOR_COG_MESSAGE_VERSION
  };
}

export function transitionProfessorCog(
  lesson: MathTeachingLesson,
  eventType: TeachingEventType
): TeachingTransition {
  const current = lesson.professor;
  let state = current.state;
  let hintLevel = current.hintLevel;
  let attemptsObserved = current.attemptsObserved;
  let activeRepresentation = lesson.activeRepresentation;
  const reasonCodes: string[] = [];

  switch (eventType) {
    case 'lesson_started':
      state = 'notice';
      reasonCodes.push('LESSON_STARTED');
      break;
    case 'scene_viewed':
      state = state === 'welcome' ? 'notice' : state === 'notice' ? 'predict' : 'explore';
      reasonCodes.push('SCENE_VIEWED');
      break;
    case 'hint_requested':
      hintLevel = Math.min(3, hintLevel + 1) as 0 | 1 | 2 | 3;
      state = 'hinting';
      reasonCodes.push(`HINT_LEVEL_${hintLevel}`);
      break;
    case 'another_way_requested':
      activeRepresentation = nextRepresentation(lesson, activeRepresentation);
      state = 'explore';
      reasonCodes.push('REPRESENTATION_CHANGED');
      break;
    case 'answer_correct':
      attemptsObserved += 1;
      state = 'celebrate';
      reasonCodes.push('VERIFIED_SUCCESS');
      break;
    case 'answer_incorrect':
      attemptsObserved += 1;
      state = 'check';
      reasonCodes.push('TRY_AGAIN_WITHOUT_SHAME');
      break;
    case 'lesson_paused':
      state = 'paused';
      reasonCodes.push('CHILD_CHOSE_PAUSE');
      break;
    case 'lesson_resumed':
      state = 'notice';
      reasonCodes.push('LESSON_RESUMED');
      break;
    case 'lesson_completed':
      state = 'complete';
      reasonCodes.push('LESSON_COMPLETED');
      break;
  }

  const professor: ProfessorCogSession = {
    state,
    hintLevel,
    attemptsObserved,
    lastMessage: messageFor(state, hintLevel),
    suggestedAction: actionFor(state),
    messageVersion: PROFESSOR_COG_MESSAGE_VERSION
  };

  return {
    professor,
    unlockLevel: Math.max(lesson.unlockLevel, hintLevel) as 0 | 1 | 2 | 3,
    activeRepresentation,
    reasonCodes
  };
}

function nextRepresentation(
  lesson: MathTeachingLesson,
  current: TeachingRepresentation
): TeachingRepresentation {
  const available = lesson.tracks.map(track => track.representation);
  const index = available.indexOf(current);
  return available[(index + 1) % available.length] ?? current;
}

function messageFor(state: ProfessorCogSession['state'], hintLevel: number): string {
  const messages: Record<ProfessorCogSession['state'], string> = {
    welcome: 'Hello, explorer. Let’s make this idea visible.',
    notice: 'What do you notice first? There is no rush.',
    predict: 'Make a prediction before we move anything.',
    explore: 'Try the next tiny step. You can change the picture whenever you need.',
    hinting:
      hintLevel === 1
        ? 'Tiny clue: look for what stays the same.'
        : hintLevel === 2
          ? 'Bigger clue: group the information into parts you can see.'
          : 'Let’s walk through the structure together, one step at a time.',
    check: 'That answer gives us useful information. Let’s inspect one part, not judge the whole attempt.',
    celebrate: 'Your reasoning connected. Tell the picture what you discovered.',
    paused: 'The lesson is safely paused. Wonder waits without taking anything away.',
    complete: 'You made the idea visible. That understanding belongs to you.'
  };
  return messages[state];
}

function actionFor(state: ProfessorCogSession['state']): ProfessorCogSession['suggestedAction'] {
  const actions: Record<ProfessorCogSession['state'], ProfessorCogSession['suggestedAction']> = {
    welcome: 'observe',
    notice: 'predict',
    predict: 'try',
    explore: 'try',
    hinting: 'try',
    check: 'try_another_way',
    celebrate: 'finish',
    paused: 'pause',
    complete: 'finish'
  };
  return actions[state];
}

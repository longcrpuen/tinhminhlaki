import { studyUndoModule } from './study/study-undo.js';
import { studySessionModule } from './study/study-session.js';
import { studyQuizModule } from './study/study-quiz.js';
import { studyFlashcardModule } from './study/study-flashcard.js';
import { studyTopicPickerModule } from './study/study-topic-picker.js';
import { studyModalsModule } from './study/study-modals.js';

export const studyModule = {
  ...studyUndoModule,
  ...studySessionModule,
  ...studyQuizModule,
  ...studyFlashcardModule,
  ...studyTopicPickerModule,
  ...studyModalsModule
};

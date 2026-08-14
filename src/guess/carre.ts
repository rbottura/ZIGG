import type { Stage } from '../core/types.ts';
import type { GuessMode } from './types.ts';
import { shuffle } from './types.ts';

/** Answer + 3 distractors. 2 points. */
export const carre: GuessMode = {
  id: 'carre',
  label: 'Carré',
  basePoints: 2,

  buildPrompt(stage: Stage) {
    const options = [stage.answer, ...shuffle(stage.distractors).slice(0, 3)];
    return { kind: 'options', options: shuffle(options) };
  },

  evaluate(input: string, stage: Stage) {
    return input === stage.answer;
  },

  supports(stage: Stage) {
    return stage.distractors.length >= 3;
  },
};

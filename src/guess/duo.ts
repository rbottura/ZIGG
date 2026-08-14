import type { Stage } from '../core/types.ts';
import type { GuessMode } from './types.ts';
import { shuffle } from './types.ts';

/** Answer + 1 random distractor. 1 point. */
export const duo: GuessMode = {
  id: 'duo',
  label: 'Duo',
  basePoints: 1,

  buildPrompt(stage: Stage) {
    const distractor = shuffle(stage.distractors)[0];
    const options = distractor ? [stage.answer, distractor] : [stage.answer];
    return { kind: 'options', options: shuffle(options) };
  },

  evaluate(input: string, stage: Stage) {
    return input === stage.answer;
  },

  supports(stage: Stage) {
    return stage.distractors.length >= 1;
  },
};

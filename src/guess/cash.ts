import type { Stage } from '../core/types.ts';
import type { GuessMode } from './types.ts';
import { matches } from './matcher.ts';

/**
 * Free text. 5 points.
 *
 * In local multiplayer this is the only mode — the player answers out loud and
 * `evaluate()` is bypassed in favour of host adjudication (§10). Duo and carré
 * don't work with a shared buzzer: buzzing then reading two on-screen options
 * is a free coin flip.
 */
export const cash: GuessMode = {
  id: 'cash',
  label: 'Cash',
  basePoints: 5,

  buildPrompt() {
    return { kind: 'text', placeholder: 'Name it…' };
  },

  evaluate(input: string, stage: Stage) {
    return matches(input, stage);
  },

  supports() {
    return true;
  },
};

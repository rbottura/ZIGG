import type { GuessRegistry } from './types.ts';
import { duo } from './duo.ts';
import { carre } from './carre.ts';
import { cash } from './cash.ts';

/**
 * The registry stays complete — `session.ts` resolves whatever `modeId` it
 * holds through this, and old logs reference duo and carré by their base
 * points.
 */
export const guessModes: GuessRegistry = { duo, carre, cash };

/**
 * What the player is actually offered, which is currently cash alone.
 *
 * Duo and carré are built, tested and still registered above; they are simply
 * not on the menu. Putting them back is this array — the controls hide the
 * ladder on their own when there is only one entry, so nothing else changes.
 */
export const guessModeList = [cash];

/** Every implemented mode, for the editor's capability hints. */
export const allGuessModes = [duo, carre, cash];

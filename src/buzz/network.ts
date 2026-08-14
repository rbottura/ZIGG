import type { BuzzSource } from './types.ts';

/**
 * Stub, for phones later.
 *
 * The shape of the eventual implementation is already fixed by `BuzzSource`:
 * open a transport, and on each incoming press call `onBuzz` with a
 * `playerId` already attached. Because the id is present, `session.ts` skips
 * the attribution picker on its own — no branch in core, no new phase.
 *
 * Nothing in this repo may open a socket or an HTTP listener (§2).
 */
export const networkBuzz: BuzzSource = {
  start() {
    throw new Error('network buzz source: not implemented');
  },
  stop() {},
};

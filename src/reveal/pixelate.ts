import type { RevealStrategy } from './types.ts';

/**
 * Stub. A second reveal strategy would resolve pixel blocks instead of pulling
 * the frame back — same interface, so `main.ts` swaps one line and nothing in
 * `core/` changes.
 */
export const pixelateReveal: RevealStrategy = {
  id: 'pixelate',
  frameAt() {
    throw new Error('pixelate reveal: not implemented');
  },
};

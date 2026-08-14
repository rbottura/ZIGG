import type { RevealFrame } from '../reveal/types.ts';

/**
 * Deferred (§13). Interface only — this file holds this and nothing else.
 *
 * A filter hint is a castable ability that degrades the picture in exchange
 * for something: blur, pixelate, desaturate. It composes a CSS filter onto the
 * frame the reveal strategy produced, which is the entire reason
 * `RevealFrame.filter` exists in v1 despite being unused.
 *
 * Do not build the ability system, casting UI, cooldowns, or costs here.
 */
export interface FilterHint {
  id: string;
  label: string;
  cost: number;
  apply(frame: RevealFrame): RevealFrame;
}

/** Ships empty. `ui/stage.ts` already renders `frame.filter` if one appears. */
export const filterHints: FilterHint[] = [];

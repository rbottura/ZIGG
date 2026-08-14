import type { HintMode, RulesConfig, Stage } from '../core/types.ts';
import type { Hint, HintStrategy } from './types.ts';

/**
 * Word hints on a timer: the first at `firstHintAtMs` from stage start, then
 * one every `hintIntervalMs`, capped at `maxHints` and at what the stage
 * actually carries. `stage.hints` is ordered easiest-last, so the vague ones
 * land first and the giveaway arrives only if you're still stuck.
 */
export function wordHints(mode: () => HintMode = () => 'auto'): HintStrategy {
  return {
    id: 'word',
    get mode(): HintMode {
      return mode();
    },

    unlockedAt(t: number, stage: Stage, rules: RulesConfig): number {
      if (t < rules.firstHintAtMs) return 0;
      const elapsedSinceFirst = t - rules.firstHintAtMs;
      const unlocked = 1 + Math.floor(elapsedSinceFirst / Math.max(rules.hintIntervalMs, 1));
      return Math.min(unlocked, this.total(stage, rules));
    },

    total(stage: Stage, rules: RulesConfig): number {
      return Math.min(stage.hints.length, rules.maxHints);
    },

    hintAt(stage: Stage, index: number): Hint | null {
      const text = stage.hints[index];
      return text ? { kind: 'word', text } : null;
    },
  };
}

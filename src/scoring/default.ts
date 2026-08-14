import type { RulesConfig } from '../core/types.ts';
import type { ScoringRule } from './types.ts';

/**
 * §9. `correct ? round(base * (1 - progress) * (1 - hints * hintPenalty) * 100) : 0`
 *
 * So an instant cash answer is 500 and a last-second one is near zero.
 *
 * The brief's ScoreContext deliberately carries no session mode, so whether a
 * wrong answer costs anything is bound when the rule is constructed:
 * `penaliseWrong: false` in solo, `true` in local multiplayer, where a free
 * wrong guess on a shared buzzer would be a dominant strategy.
 */
export function defaultScoring(
  rules: RulesConfig,
  opts: { penaliseWrong: boolean },
): ScoringRule {
  return {
    id: 'default',
    score({ basePoints, progress, hintsUsed, correct }) {
      if (!correct) return opts.penaliseWrong ? -Math.round(rules.wrongBuzzPenalty) : 0;
      const speed = clamp01(1 - progress);
      const hintFactor = clamp01(1 - hintsUsed * rules.hintPenalty);
      return Math.round(basePoints * speed * hintFactor * 100);
    },
  };
}

function clamp01(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

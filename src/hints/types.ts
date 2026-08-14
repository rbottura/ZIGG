import type { HintMode, RulesConfig, Stage } from '../core/types.ts';

export type Hint = { kind: 'word'; text: string };

export interface HintStrategy {
  readonly id: string;
  /**
   * `auto`  — the timer reveals hints; `hintsUsed` tracks whatever is on screen.
   * `spend` — the timer *unlocks* hints; the player pays by revealing one.
   *
   * §14's open question. The default is `auto`, and multiplayer forces it:
   * a shared hint the whole room sees, with everyone's ceiling dropping
   * together. The session honours both without knowing which is in play.
   */
  readonly mode: HintMode;
  /** Pure: how many hints the clock has made available at elapsed time `t`. */
  unlockedAt(t: number, stage: Stage, rules: RulesConfig): number;
  /** How many this stage has at all. */
  total(stage: Stage, rules: RulesConfig): number;
  hintAt(stage: Stage, index: number): Hint | null;
}

export type ScoreContext = {
  basePoints: number;
  /** Reveal progress at answer time, 0–1. 0 = instant. */
  progress: number;
  hintsUsed: number;
  correct: boolean;
};

export interface ScoringRule {
  readonly id: string;
  /** Pure. Called on every append and on every amend. */
  score(ctx: ScoreContext): number;
}

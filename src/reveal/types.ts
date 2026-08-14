import type { Rect, Stage } from '../core/types.ts';

/**
 * What to draw at a given point in the reveal.
 *
 * `filter` is a raw CSS filter value. Nothing in v1 sets it — it exists so a
 * `FilterHint` (§13) can compose onto a frame without touching this interface.
 */
export type RevealFrame = { crop: Rect; filter?: string };

export interface RevealStrategy {
  readonly id: string;
  /** Pure. `p ∈ [0,1]`. */
  frameAt(p: number, stage: Stage): RevealFrame;
}

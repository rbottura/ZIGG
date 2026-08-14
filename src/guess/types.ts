import type { Face, GuessModeId, Stage } from '../core/types.ts';

export type GuessPrompt =
  | { kind: 'options'; options: string[] }
  | { kind: 'text'; placeholder: string };

/**
 * The outcome of naming someone on a sticker stage. `repeat` exists because a
 * right-but-already-revealed name must not read as a rejection.
 */
export type FaceGuess =
  | { kind: 'hit'; face: Face }
  | { kind: 'repeat'; face: Face }
  | { kind: 'miss' };

/**
 * How a typed name is resolved to one of the masked faces. A strategy like any
 * other: `session.ts` is handed this and never learns how forgiving it is.
 * `guess/faces.ts` is the implementation, injected at the composition root.
 */
export type FaceMatcher = (
  input: string,
  faces: readonly Face[],
  /** Already unmasked. Omit to match against a fresh photograph. */
  named?: ReadonlySet<string>,
) => FaceGuess;

export interface GuessMode {
  readonly id: GuessModeId;
  readonly label: string;
  /** 1 | 2 | 5 */
  readonly basePoints: number;
  /**
   * Options arrive shuffled. Build once per stage and cache the result —
   * rebuilding mid-stage would reshuffle the buttons under the player's cursor.
   */
  buildPrompt(stage: Stage): GuessPrompt;
  evaluate(input: string, stage: Stage): boolean;
  /**
   * §5: a stage with fewer than 3 distractors is playable in duo but not
   * carré. Surfaced in the editor and used to disable the mode button rather
   * than crashing at runtime.
   */
  supports(stage: Stage): boolean;
}

export type GuessRegistry = Record<GuessModeId, GuessMode>;

/** Fisher–Yates. Shared by duo and carré. */
export function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

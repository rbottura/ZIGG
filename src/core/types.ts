/**
 * Single source of truth for the shared data model.
 *
 * Nothing in `core/` imports from `ui/`, `editor/`, `layers/`, or any concrete
 * strategy. Strategy *interfaces* live beside their implementations
 * (`reveal/types.ts`, `guess/types.ts`, ...) and are injected at the
 * composition root. The one exception is `GuessLayer`, which lives here
 * because `session.ts` must reference it and `layers/` is off-limits to core;
 * `layers/types.ts` re-exports it.
 */

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

/**
 * A rectangle normalised to the source image: 0–1 on both axes.
 *
 * Invariant for `Stage.startCrop`: `w === h`. The stage container is sized to
 * the image's own aspect ratio, so a crop that keeps the image's pixel aspect
 * is square in normalised space. That is what makes the render a single
 * `scale(1 / crop.w)` — see `ui/stage.ts`. The editor enforces it.
 */
export type Rect = { x: number; y: number; w: number; h: number };

// ---------------------------------------------------------------------------
// Content
// ---------------------------------------------------------------------------

/**
 * One masked face on a `kind: 'stickers'` stage.
 *
 * `rect` is normalised to the source image like every other rectangle here,
 * but — unlike `Stage.startCrop` — it is deliberately *not* constrained to
 * `w === h`. A crop has to stay square in normalised space because the frame
 * is sized to the image's aspect and the render is a single `scale(1/w)`; a
 * sticker is just an absolutely-positioned box in the same coordinate space,
 * with no transform riding on it, and faces are taller than they are wide.
 * `normaliseFaceRect` in `content/pack.ts` clamps it without squaring it.
 */
export type Face = {
  id: string;
  rect: Rect;
  name: string;
  /** Extra accepted spellings: nicknames, maiden names, a surname on its own. */
  aliases: string[];
};

/**
 * `zoom` is the original game: one answer, revealed by pulling back from a
 * tiny crop. `stickers` is the special round — the photo is shown whole with
 * every face masked, and each name typed peels one sticker off.
 *
 * Absent on packs authored before the sticker round existed, which is why
 * every consumer treats `undefined` as `'zoom'`.
 */
export type StageKind = 'zoom' | 'stickers';

export type Stage = {
  id: string;
  /** Key into the blob store (`content/store.ts`). */
  imageId: string;
  /** Defaults to `'zoom'` when a pack predates the sticker round. */
  kind: StageKind;
  /** The max-zoom framing. Unread on a `stickers` stage. */
  startCrop: Rect;
  /** How long the zoom reveal takes. Unread on a `stickers` stage. */
  revealDurationMs: number;
  /**
   * A `stickers` stage's clock, in milliseconds. **Absent means untimed**, and
   * absent is the default.
   *
   * It is its own field rather than a reuse of `revealDurationMs` because the
   * two mean different things: a reveal *must* have a duration — pulling back
   * from a crop over no time is not a game — whereas naming eight faces off a
   * group photograph is a puzzle with or without a clock, and usually a better
   * one without. Optionality is the whole point, and `revealDurationMs` cannot
   * be optional.
   */
  timeLimitMs?: number;
  /**
   * On a `zoom` stage, the thing to name. On a `stickers` stage, the caption
   * for the photograph as a whole ("Class of '09") — the names live on
   * `faces`.
   */
  answer: string;
  /**
   * An optional caption, shown in its own band above the photograph for the
   * whole round and again on the result screen. It is the author's job to
   * keep a zoom stage's title from naming its own answer.
   */
  title?: string;
  /** Extra accepted spellings for cash mode. */
  aliases: string[];
  /** Need 3 to support carré; duo picks 1 at random. */
  distractors: string[];
  /** Up to `RulesConfig.maxHints`, ordered easiest-last. */
  hints: string[];
  /** The masked faces. Empty on a `zoom` stage. */
  faces: Face[];
  /**
   * Blob-store key for the graphic that fills every sticker on this stage — a
   * cartoon head, a logo, whatever the pack is about. Absent falls back to a
   * plain numbered tile, which is why it stays optional.
   */
  stickerImageId?: string;
  /** Attribution / credit line shown on the result screen. */
  credit?: string;
  // Reserved: written by the editor, unread by v1. See §13.
  coords?: { lat: number; lng: number };
  year?: number;
};

/** `undefined` predates the sticker round and means the original game. */
export function stageKind(stage: Stage): StageKind {
  return stage.kind === 'stickers' ? 'stickers' : 'zoom';
}

export function isStickerStage(stage: Stage | null): boolean {
  return !!stage && stageKind(stage) === 'stickers' && stage.faces.length > 0;
}

/**
 * How long this stage's clock runs, or `null` when the stage never ends on its
 * own and only the player can finish it.
 *
 * Keyed off `isStickerStage` rather than `stageKind` so timing agrees with
 * behaviour: a `stickers` stage with no faces on it yet is played as a zoom
 * stage everywhere else, so it is timed like one here too.
 */
export function stageDurationMs(stage: Stage): number | null {
  if (!isStickerStage(stage)) return stage.revealDurationMs;
  return stage.timeLimitMs ?? null;
}

/** Array order IS play order. */
export type Pack = {
  id: string;
  name: string;
  version: 1;
  stages: Stage[];
};

// ---------------------------------------------------------------------------
// Players
// ---------------------------------------------------------------------------

export type Player = {
  id: string;
  name: string;
  /** CSS custom-property name from the theme palette, e.g. `--player-3`. */
  colorToken: string;
  /** Reserved, unread. */
  teamId?: string;
};

/** The synthetic player every solo session logs against. */
export const SOLO_PLAYER: Player = {
  id: 'solo',
  name: 'You',
  colorToken: '--player-1',
};

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

export type Easing = 'linear' | 'log';

/**
 * `hintMode` is not in the brief's RulesConfig; §14 asks for an interface that
 * supports both automatic and spend-a-hint behaviour, and this is the switch.
 * Default is `auto`.
 */
export type HintMode = 'auto' | 'spend';

export type RulesConfig = {
  holdMs: number;
  /** From stage start, i.e. inclusive of the hold. */
  firstHintAtMs: number;
  hintIntervalMs: number;
  maxHints: number;
  /** Solo only. Unread on a sticker stage, where wrong names are free. */
  attemptsPerStage: number;
  /** Fraction of stage score forfeited per hint used. */
  hintPenalty: number;
  easing: Easing;
  hintMode: HintMode;
  /**
   * Base multiplier for one named face, the way `GuessMode.basePoints` is the
   * multiplier for one named photograph. Lower than cash's 5 because a sticker
   * stage pays out several times: at 2, a five-face photo cleared instantly is
   * 1000, twice a perfect cash stage, which is what a special round should be
   * worth.
   */
  facePoints: number;
  // multiplayer
  /** Flat, subtracted on a wrong buzz. */
  wrongBuzzPenalty: number;
  attributionTiming: 'before' | 'after';
  /**
   * How long the buzzing player has to say something. Running out counts as a
   * wrong answer — otherwise buzzing to freeze the reveal and then stalling is
   * a dominant strategy.
   */
  answerWindowMs: number;
  /**
   * How long a wrong answer keeps that player off the buzzer. A cooldown, not
   * a lockout: being out for the rest of a thirty-second reveal after one
   * guess is most of the round spent watching.
   */
  buzzCooldownMs: number;
};

export const DEFAULT_RULES: RulesConfig = {
  holdMs: 5000,
  firstHintAtMs: 5000,
  hintIntervalMs: 10000,
  maxHints: 5,
  attemptsPerStage: 1,
  hintPenalty: 0.1,
  easing: 'linear',
  hintMode: 'auto',
  facePoints: 2,
  wrongBuzzPenalty: 100,
  attributionTiming: 'before',
  answerWindowMs: 4000,
  buzzCooldownMs: 10_000,
};

// ---------------------------------------------------------------------------
// Session
// ---------------------------------------------------------------------------

export type SessionMode = 'solo' | 'local';

export type GuessModeId = 'duo' | 'carre' | 'cash';

export type Phase =
  | 'IDLE'
  | 'HOLD'
  | 'REVEALING'
  | 'ATTRIBUTING'
  | 'ANSWERING'
  | 'ADJUDICATING'
  | 'RESOLVING'
  | 'RESULT'
  | 'SESSION_END';

/**
 * Why a stage stopped. Drives the copy on the result screen.
 *
 * `exhausted` is no longer produced: it meant "every player is locked out for
 * this stage", and a wrong answer now costs a ten-second cooldown instead, so
 * that state always resolves itself. Kept because saved logs and the result
 * screen still name it.
 */
export type StageOutcome = 'correct' | 'incorrect' | 'timeout' | 'exhausted' | 'skipped';

// ---------------------------------------------------------------------------
// Event log (§11)
// ---------------------------------------------------------------------------

/**
 * Additions to the brief's shape, both forced by §11's "recompute `points`
 * from the ScoringRule on amend":
 *   - `basePoints`  — the rule needs it, and the log must not depend on the
 *                     guess-mode registry to look it up.
 *   - `'adjustment'`— §12's free-form correction row. Its points are authored,
 *                     not derived, so the fold must know not to recompute them.
 */
export type Verdict = 'correct' | 'incorrect' | 'adjustment';

export type ScoreEvent = {
  id: string;
  /** `''` for session-level adjustments that belong to no stage. */
  stageId: string;
  /** In solo, `SOLO_PLAYER.id`. */
  playerId: string;
  verdict: Verdict;
  /** Reveal progress at buzz/answer time, 0–1. */
  progress: number;
  hintsUsed: number;
  basePoints: number;
  /** Derived at append time, recomputed on amend. */
  points: number;
  /** Set by manual corrections. */
  note?: string;
};

/**
 * Everything but `id`, which the log owns. `points` is optional and only read
 * for `verdict: 'adjustment'`; on every other verdict the log derives it and
 * ignores whatever was passed.
 */
export type ScoreEventInput = Omit<ScoreEvent, 'id' | 'points'> & { points?: number };

// ---------------------------------------------------------------------------
// Deferred: guess layers (§13). The registry ships empty.
// ---------------------------------------------------------------------------

export type LayerResult = {
  layerId: string;
  points: number;
  detail?: string;
};

export interface GuessLayer {
  readonly id: string;
  /** e.g. `stage.coords != null` */
  appliesTo(stage: Stage): boolean;
  mount(el: HTMLElement, stage: Stage): Promise<LayerResult>;
}

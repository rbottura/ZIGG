/**
 * Stage progression and the phase state machine (§6).
 *
 *   Solo:  IDLE → HOLD → REVEALING → RESOLVING → RESULT → (next | SESSION_END)
 *   Local: HOLD → REVEALING ─buzz→ ATTRIBUTING → ANSWERING → ADJUDICATING
 *              ↑                                     ├ correct   → RESOLVING → RESULT
 *              └───── incorrect (or the 4s window shutting): ─────┘
 *                     penalty + a 10s cooldown on that buzzer
 *
 * The cooldown is why a stage now ends only on a correct answer or the reveal
 * running out: everybody being on cooldown is a temporary state that resolves
 * itself, so there is no longer an 'exhausted' exit.
 *
 * Pause is a flag, not a state: it stops the clock from any phase, so it can
 * never leak time and never has to be unwound from a particular node.
 *
 * Every strategy is injected. This file imports interfaces and nothing else —
 * no concrete reveal, guess mode, buzz source, scoring rule, or DOM.
 */

import { Bus } from './bus.ts';
import { Clock } from './clock.ts';
import { EventLog } from './log.ts';
import type {
  Face,
  GuessLayer,
  GuessModeId,
  Phase,
  Pack,
  Player,
  RulesConfig,
  ScoreEvent,
  SessionMode,
  Stage,
  StageOutcome,
} from './types.ts';
import { isStickerStage, stageDurationMs } from './types.ts';
import type { FaceMatcher, GuessPrompt, GuessRegistry } from '../guess/types.ts';
import type { HintStrategy } from '../hints/types.ts';
import type { BuzzEvent, BuzzSource } from '../buzz/types.ts';

export type StageResult = {
  outcome: StageOutcome;
  event: ScoreEvent | null;
  playerId: string | null;
  stage: Stage;
  /**
   * Sticker round only. A stage that produced several score events can't be
   * summarised by the single `event` above, so the tally travels with the
   * result rather than being recomputed by the view.
   */
  faces?: { named: Face[]; missed: Face[]; points: number };
};

export type SessionEvents = {
  start: { mode: SessionMode };
  stageEnter: { index: number; total: number; stage: Stage };
  phase: { phase: Phase; previous: Phase };
  tick: { t: number; progress: number };
  paused: { paused: boolean };
  hints: { unlocked: number; used: number };
  buzz: { event: BuzzEvent };
  attributed: { playerId: string };
  lockout: { playerId: string };
  /** A wrong solo guess that did not end the stage. */
  rejected: { attemptsLeft: number };
  /** Counts the buzzing player down; `remainingMs` hits 0 as the window shuts. */
  answering: { remainingMs: number };
  /** Sticker round: a face was named and its sticker should come off. */
  faceNamed: { face: Face; event: ScoreEvent; remaining: number };
  /** Sticker round: the right name, but that sticker is already off. */
  faceRepeat: { face: Face };
  resolved: StageResult;
  end: Record<string, never>;
  guessMode: { modeId: GuessModeId };
};

export type SessionDeps = {
  mode: SessionMode;
  pack: Pack;
  players: Player[];
  rules: RulesConfig;
  clock: Clock;
  /**
   * Times the answer window. A second clock because the reveal clock is
   * deliberately frozen while someone answers — that freeze is what buzzing
   * buys you — so it cannot also be what counts them down.
   */
  answerClock?: Clock;
  log: EventLog;
  guessModes: GuessRegistry;
  hints: HintStrategy;
  /**
   * Resolves a typed name to a masked face. Only consulted on `stickers`
   * stages; without it they are unplayable, so a pack containing one needs
   * this injected.
   */
  faceMatcher?: FaceMatcher;
  /** Local multiplayer only; ignored in solo. */
  buzzSource?: BuzzSource;
  /** §13. Ships empty, so the await below is a no-op today. */
  layers?: GuessLayer[];
  /** Where a layer mounts its sub-round. Only called if `layers` is non-empty. */
  layerHost?: () => HTMLElement | null;
};

const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n);

export class Session {
  readonly bus = new Bus<SessionEvents>();
  readonly mode: SessionMode;
  readonly pack: Pack;
  readonly rules: RulesConfig;
  readonly log: EventLog;

  private players: Player[];
  private clock: Clock;
  private answerClock: Clock;
  private offAnswerTick: () => void;
  private registry: GuessRegistry;
  private hintStrategy: HintStrategy;
  private faceMatcher: FaceMatcher | undefined;
  private buzzSource: BuzzSource | undefined;
  private layers: GuessLayer[];
  private layerHost: (() => HTMLElement | null) | undefined;
  private offTick: () => void;

  private index = -1;
  private currentPhase: Phase = 'IDLE';
  private isPaused = false;
  private buzzerArmed = false;
  private advancing = false;

  // Per-stage state, all reset by `enterStage`.
  private modeId: GuessModeId;
  private cachedPrompt: GuessPrompt | null = null;
  private attemptsUsed = 0;
  private spentHints = 0;
  private lastUnlocked = 0;
  /**
   * playerId → the reveal-clock reading at which they may buzz again.
   *
   * Measured against the *reveal* clock, so a cooldown doesn't tick down while
   * the game is paused or while somebody else is mid-answer. You serve it
   * during play, which is when it costs you something.
   */
  private lockedUntil = new Map<string, number>();
  private buzzingPlayerId: string | null = null;
  private buzzProgress = 0;
  private buzzHints = 0;
  /**
   * Whether the player now answering is on the clock.
   *
   * A buzz is timed: it freezes the reveal, so without a window, buzzing and
   * then stalling stops the clock for free. A host *claim* is not, because it
   * happens after the answer was already said out loud — there is nothing left
   * to wait for, and a bar counting down on the host's own decision would be
   * pressure with no rule behind it.
   */
  private answerTimed = true;
  private pendingVerdict: boolean | null = null;
  private result: StageResult | null = null;
  /** Sticker round: ids of the faces already unmasked, in the order named. */
  private namedFaces: string[] = [];

  constructor(deps: SessionDeps) {
    this.mode = deps.mode;
    this.pack = deps.pack;
    this.rules = deps.rules;
    this.log = deps.log;
    this.players = deps.players;
    this.clock = deps.clock;
    this.registry = deps.guessModes;
    this.hintStrategy = deps.hints;
    this.faceMatcher = deps.faceMatcher;
    this.buzzSource = deps.buzzSource;
    this.layers = deps.layers ?? [];
    this.layerHost = deps.layerHost;
    // Multiplayer is cash-only: the player answers out loud (§8). Solo starts
    // there too and the player can trade down during the hold.
    this.modeId = 'cash';
    this.offTick = this.clock.onTick((t) => this.update(t));

    this.answerClock = deps.answerClock ?? new Clock();
    this.offAnswerTick = this.answerClock.onTick((t) => this.tickAnswerWindow(t));
  }

  /**
   * The answer window shutting is a wrong answer, not a nothing. Buzzing
   * freezes the reveal, so letting a player buzz and then say nothing would
   * stop the clock for free.
   */
  private tickAnswerWindow(t: number): void {
    if (this.currentPhase !== 'ANSWERING') return;
    const remaining = Math.max(0, this.rules.answerWindowMs - t);
    this.bus.emit('answering', { remainingMs: remaining });
    if (remaining <= 0) this.adjudicate(false);
  }

  // --- Reads ---------------------------------------------------------------

  get phase(): Phase {
    return this.currentPhase;
  }
  get paused(): boolean {
    return this.isPaused;
  }
  get stageIndex(): number {
    return this.index;
  }
  get stageCount(): number {
    return this.pack.stages.length;
  }
  get stage(): Stage | null {
    return this.pack.stages[this.index] ?? null;
  }
  get elapsed(): number {
    return this.clock.elapsed;
  }
  get roster(): readonly Player[] {
    return this.players;
  }
  get lastResult(): StageResult | null {
    return this.result;
  }
  get currentPlayerId(): string | null {
    return this.buzzingPlayerId;
  }
  get guessModeId(): GuessModeId {
    return this.modeId;
  }
  get guessMode() {
    return this.registry[this.modeId];
  }
  get prompt(): GuessPrompt | null {
    return this.cachedPrompt;
  }

  // --- Sticker round -------------------------------------------------------

  get isStickers(): boolean {
    return isStickerStage(this.stage);
  }

  get faces(): readonly Face[] {
    return this.isStickers ? this.stage!.faces : [];
  }

  /** Face ids already unmasked, in the order they were named. */
  get namedFaceIds(): readonly string[] {
    return this.namedFaces;
  }

  get facesRemaining(): number {
    return this.faces.length - this.namedFaces.length;
  }

  isFaceNamed(faceId: string): boolean {
    return this.namedFaces.includes(faceId);
  }

  /**
   * Locked in once the hold ends — that is what makes the ladder a decision.
   * A sticker round has no ladder: its prompt is always free text against the
   * face list, so there is nothing to choose.
   */
  get canChooseMode(): boolean {
    return this.mode === 'solo' && this.currentPhase === 'HOLD' && !this.isStickers;
  }
  get canBuzz(): boolean {
    return (
      this.mode === 'local' &&
      !this.isPaused &&
      (this.currentPhase === 'HOLD' || this.currentPhase === 'REVEALING') &&
      this.players.some((p) => !this.isLockedOut(p.id))
    );
  }

  /**
   * `p = clamp01((t - holdMs) / duration)`.
   *
   * Pinned at 0 on an untimed stage, which is not a special case so much as the
   * only coherent reading: progress is "how far through the clock", and there
   * is no clock. Everything downstream then does the right thing for free —
   * the score never decays, so every face is worth full marks, which is what an
   * untimed round should pay: it rewards naming everyone, not naming fast.
   */
  get progress(): number {
    const stage = this.stage;
    if (!stage) return 0;
    const duration = stageDurationMs(stage);
    if (duration === null) return 0;
    return clamp01((this.clock.elapsed - this.rules.holdMs) / Math.max(duration, 1));
  }

  get hintsUnlocked(): number {
    const stage = this.stage;
    if (!stage) return 0;
    return this.hintStrategy.unlockedAt(this.clock.elapsed, stage, this.rules);
  }

  get hintsUsed(): number {
    return this.hintStrategy.mode === 'auto' ? this.hintsUnlocked : this.spentHints;
  }

  get revealedHints(): string[] {
    const stage = this.stage;
    if (!stage) return [];
    const out: string[] = [];
    for (let i = 0; i < this.hintsUsed; i++) {
      const hint = this.hintStrategy.hintAt(stage, i);
      if (hint) out.push(hint.text);
    }
    return out;
  }

  /** On cooldown from a wrong answer, and not yet free to buzz again. */
  isLockedOut(playerId: string): boolean {
    return this.cooldownRemaining(playerId) > 0;
  }

  /** Milliseconds until this player may buzz again; 0 when they already can. */
  cooldownRemaining(playerId: string): number {
    const until = this.lockedUntil.get(playerId);
    if (until === undefined) return 0;
    return Math.max(0, until - this.clock.elapsed);
  }

  /** Milliseconds left on the buzzing player's answer window. */
  get answerRemaining(): number {
    if (this.currentPhase !== 'ANSWERING' || !this.answerTimed) return 0;
    return Math.max(0, this.rules.answerWindowMs - this.answerClock.elapsed);
  }

  /** Whether the current answer has a window at all. A host claim does not. */
  get answerIsTimed(): boolean {
    return this.answerTimed;
  }

  scoreboard() {
    return this.log.fold(this.players.map((p) => p.id));
  }

  // --- Lifecycle -----------------------------------------------------------

  start(): void {
    this.bus.emit('start', { mode: this.mode });
    this.index = -1;
    this.enterStage(0);
  }

  private enterStage(index: number): void {
    const stage = this.pack.stages[index];
    if (!stage) {
      this.endSession();
      return;
    }

    this.index = index;
    this.attemptsUsed = 0;
    this.spentHints = 0;
    this.lastUnlocked = 0;
    this.lockedUntil.clear();
    this.buzzingPlayerId = null;
    this.pendingVerdict = null;
    this.buzzProgress = 0;
    this.buzzHints = 0;
    this.answerTimed = true;
    this.result = null;
    this.isPaused = false;
    this.namedFaces = [];

    if (this.mode === 'local') this.modeId = 'cash';
    else if (!this.registry[this.modeId].supports(stage)) this.modeId = 'cash';

    // A sticker round bypasses the guess-mode registry entirely: the prompt is
    // free text matched against the faces, not against `stage.answer`. `modeId`
    // is still pinned to cash so everything that reads it — the worth readout,
    // the mode label — keeps working.
    if (isStickerStage(stage)) {
      this.modeId = 'cash';
      this.cachedPrompt = { kind: 'text', placeholder: 'Name someone…' };
    } else {
      this.cachedPrompt = this.registry[this.modeId].buildPrompt(stage);
    }

    // Force the transition so re-entering the same stage still arms the buzzer.
    this.currentPhase = 'IDLE';
    this.setPhase('HOLD');
    this.bus.emit('stageEnter', { index, total: this.stageCount, stage });
    this.bus.emit('guessMode', { modeId: this.modeId });
    this.bus.emit('hints', { unlocked: 0, used: 0 });
    this.bus.emit('paused', { paused: false });
    this.clock.start();
    this.bus.emit('tick', { t: 0, progress: this.progress });

    // A sticker round is answered by typing, which a room sharing one buzzer
    // cannot do. Rather than let a table stare at a masked photo until the
    // timer runs out, say so and move on — an explicit skip beats a silent one.
    if (this.mode === 'local' && isStickerStage(stage)) this.resolve('skipped', null, null);
  }

  /**
   * From RESULT. Runs any applicable guess layers first (§13), which is why
   * this is async — and why it guards against re-entry: a double-fired Next
   * (button activation plus a key handler, say) would otherwise resolve both
   * awaits and skip a stage.
   */
  async next(): Promise<void> {
    if (this.currentPhase === 'SESSION_END' || this.advancing) return;
    this.advancing = true;
    try {
      await this.runLayers();
      this.enterStage(this.index + 1);
    } finally {
      this.advancing = false;
    }
  }

  private async runLayers(): Promise<void> {
    const stage = this.stage;
    if (!stage || this.layers.length === 0) return;
    const host = this.layerHost?.();
    if (!host) return;
    for (const layer of this.layers) {
      if (!layer.appliesTo(stage)) continue;
      const outcome = await layer.mount(host, stage);
      this.log.append({
        stageId: stage.id,
        playerId: this.result?.playerId ?? this.soloPlayerId(),
        verdict: 'adjustment',
        progress: 0,
        hintsUsed: 0,
        basePoints: 0,
        points: outcome.points,
        note: outcome.detail ?? outcome.layerId,
      });
    }
  }

  private endSession(): void {
    this.clock.pause();
    this.disarmBuzzer();
    this.setPhase('SESSION_END');
    this.bus.emit('end', {});
  }

  dispose(): void {
    this.offTick();
    this.offAnswerTick();
    this.disarmBuzzer();
    this.clock.pause();
    this.answerClock.pause();
    this.bus.clear();
  }

  // --- Clock ---------------------------------------------------------------

  private update(t: number): void {
    const stage = this.stage;
    if (!stage) return;

    if (this.currentPhase === 'HOLD' && t >= this.rules.holdMs) {
      this.setPhase('REVEALING');
    }

    const unlocked = this.hintsUnlocked;
    if (unlocked !== this.lastUnlocked) {
      this.lastUnlocked = unlocked;
      this.bus.emit('hints', { unlocked, used: this.hintsUsed });
    }

    this.bus.emit('tick', { t, progress: this.progress });

    // Timeout only fires on a running clock, so scrubbing the debug slider
    // past the end while paused doesn't kill the stage. An untimed stage is
    // checked explicitly rather than leaning on `progress` sitting at 0: the
    // rule is "this stage has no end", not "its progress happens never to
    // reach 1".
    const live = this.currentPhase === 'HOLD' || this.currentPhase === 'REVEALING';
    if (live && this.clock.isRunning && stageDurationMs(stage) !== null && this.progress >= 1) {
      this.resolve('timeout', null, null);
    }
  }

  pause(): void {
    if (this.isPaused) return;
    this.isPaused = true;
    this.clock.pause();
    // Pausing mid-answer must stop the answer window too, or the host cannot
    // pause to settle an argument without running the player out of time.
    this.answerClock.pause();
    this.disarmBuzzer();
    this.bus.emit('paused', { paused: true });
  }

  resume(): void {
    if (!this.isPaused) return;
    this.isPaused = false;
    if (this.currentPhase === 'HOLD' || this.currentPhase === 'REVEALING') {
      this.clock.resume();
      this.armBuzzer();
    }
    if (this.currentPhase === 'ANSWERING' && this.answerTimed) this.answerClock.resume();
    this.bus.emit('paused', { paused: false });
  }

  togglePause(): void {
    this.isPaused ? this.resume() : this.pause();
  }

  /** Debug scrubber. Pauses first so a seek past the end doesn't end the stage. */
  seek(t: number): void {
    if (!this.stage) return;
    const wasRunning = this.clock.isRunning;
    this.clock.pause();
    // The setter notifies, so `update()` handles HOLD → REVEALING and hints.
    this.clock.elapsed = t;
    if (t < this.rules.holdMs && this.currentPhase === 'REVEALING') this.setPhase('HOLD');
    if (wasRunning && !this.isPaused && this.progress < 1) this.clock.resume();
  }

  // --- Solo ----------------------------------------------------------------

  setGuessMode(modeId: GuessModeId): void {
    if (!this.canChooseMode) return;
    const stage = this.stage;
    if (!stage || !this.registry[modeId].supports(stage)) return;
    this.modeId = modeId;
    this.cachedPrompt = this.registry[modeId].buildPrompt(stage);
    this.bus.emit('guessMode', { modeId });
  }

  /**
   * Answering is allowed while paused, and deliberately so.
   *
   * Pause exists to stop the frame so it can be studied — that is the whole
   * reason to reach for it mid-reveal — and the natural thing to do once you
   * have studied it is say what it is. Refusing the answer meant the player
   * typed, pressed Enter, and watched nothing happen at all, which reads as a
   * broken input rather than as a rule.
   *
   * The clock is stopped, so `progress` is frozen at whatever it read when the
   * pause landed and the answer scores there. In solo that is between a player
   * and their conscience; in a room, pause is the host's.
   */
  submitGuess(input: string): void {
    const stage = this.stage;
    if (!stage) return;
    if (this.currentPhase !== 'HOLD' && this.currentPhase !== 'REVEALING') return;
    if (this.mode !== 'solo') return;

    if (isStickerStage(stage)) {
      this.submitName(input, stage);
      return;
    }

    const mode = this.registry[this.modeId];
    const correct = mode.evaluate(input, stage);
    const progress = this.progress;
    const hintsUsed = this.hintsUsed;

    if (correct) {
      const event = this.log.append({
        stageId: stage.id,
        playerId: this.soloPlayerId(),
        verdict: 'correct',
        progress,
        hintsUsed,
        basePoints: mode.basePoints,
      });
      this.resolve('correct', event, event.playerId);
      return;
    }

    this.attemptsUsed++;
    const attemptsLeft = Math.max(this.rules.attemptsPerStage - this.attemptsUsed, 0);
    const event = this.log.append({
      stageId: stage.id,
      playerId: this.soloPlayerId(),
      verdict: 'incorrect',
      progress,
      hintsUsed,
      basePoints: mode.basePoints,
    });

    if (attemptsLeft > 0) {
      this.bus.emit('rejected', { attemptsLeft });
      return;
    }
    this.resolve('incorrect', event, event.playerId);
  }

  /**
   * One name on a sticker round.
   *
   * The difference from `submitGuess` above is the whole point of the mode: a
   * correct answer does not end the stage, it peels one sticker and leaves the
   * clock running. Only the last face — or the timer — resolves.
   *
   * Wrong names cost nothing and don't consume an attempt. `attemptsPerStage`
   * is 1 by default, and ending a six-face photograph on a single misfire
   * would make the round unplayable; the falling score is already the pressure.
   */
  private submitName(input: string, stage: Stage): void {
    const guess = this.faceMatcher?.(input, stage.faces, new Set(this.namedFaces)) ?? {
      kind: 'miss' as const,
    };

    if (guess.kind === 'repeat') {
      this.bus.emit('faceRepeat', { face: guess.face });
      return;
    }

    if (guess.kind === 'miss') {
      this.bus.emit('rejected', { attemptsLeft: this.facesRemaining });
      return;
    }

    // One event per face, so the fold credits each name separately and the
    // correction screen can reassign or delete any one of them.
    const event = this.log.append({
      stageId: stage.id,
      playerId: this.soloPlayerId(),
      verdict: 'correct',
      progress: this.progress,
      hintsUsed: this.hintsUsed,
      basePoints: this.rules.facePoints,
      note: guess.face.name,
    });

    this.namedFaces.push(guess.face.id);
    this.bus.emit('faceNamed', { face: guess.face, event, remaining: this.facesRemaining });

    if (this.facesRemaining === 0) this.resolve('correct', event, event.playerId);
  }

  /** Spend-mode hints (§14). A no-op when the strategy is automatic. */
  revealHint(): void {
    if (this.hintStrategy.mode !== 'spend') return;
    if (this.spentHints >= this.hintsUnlocked) return;
    this.spentHints++;
    this.bus.emit('hints', { unlocked: this.hintsUnlocked, used: this.hintsUsed });
  }

  // --- Local multiplayer ---------------------------------------------------

  /**
   * The host gives the round to a player who has already said the answer.
   *
   * The buzzer answers "who got in first", which needs a race and a window to
   * be fair. Around one screen there is no race — the room hears who spoke —
   * so this skips straight to the verdict: the reveal freezes at the moment
   * the host clicked, that reading is what the answer scores at, and the only
   * thing left is Correct or Incorrect.
   *
   * Allowed while paused, for the same reason answering is: pause is for
   * looking at the frame, and someone shouting the answer during it is still
   * someone answering.
   */
  claim(playerId: string): void {
    if (this.mode !== 'local') return;
    if (this.currentPhase !== 'HOLD' && this.currentPhase !== 'REVEALING') return;
    if (!this.players.some((p) => p.id === playerId)) return;
    if (this.isLockedOut(playerId)) return;

    this.clock.pause();
    this.disarmBuzzer();
    this.buzzProgress = this.progress;
    this.buzzHints = this.hintsUsed;
    this.pendingVerdict = null;
    this.buzzingPlayerId = playerId;
    this.answerTimed = false;
    this.bus.emit('attributed', { playerId });
    this.setPhase('ANSWERING');
  }

  /**
   * Take back a claim. Nothing is logged, nobody is penalised, and the reveal
   * carries on from exactly where it froze.
   *
   * Only a claim can be undone, never a buzz — hence the `answerTimed` guard.
   * A claim is the host's own action on a room's behalf, and a mis-tap on a
   * pill-sized tag is a slip rather than a decision. A buzz is a *player*
   * committing, with the reveal frozen as the prize; letting that be withdrawn
   * would make buzzing free, which is the one thing the answer window exists
   * to prevent.
   */
  cancelClaim(): void {
    if (this.currentPhase !== 'ANSWERING' || this.answerTimed) return;

    this.buzzingPlayerId = null;
    this.pendingVerdict = null;
    this.answerTimed = true;

    // Back to whichever side of the hold the clock actually stopped on, rather
    // than assuming the reveal had started — `update` would not put a stage
    // back into HOLD on its own.
    this.setPhase(this.clock.elapsed >= this.rules.holdMs ? 'REVEALING' : 'HOLD');
    // A claim made during a pause leaves that pause standing, so resuming here
    // would silently un-pause the room.
    if (!this.isPaused) this.clock.resume();
  }

  /** Every buzz lands here, whatever the source. */
  buzz(event: BuzzEvent = { timestamp: performance.now(), source: 'keyboard' }): void {
    if (!this.canBuzz) return;

    this.clock.pause();
    this.disarmBuzzer();
    this.buzzProgress = this.progress;
    this.buzzHints = this.hintsUsed;
    this.pendingVerdict = null;
    this.answerTimed = true;
    this.bus.emit('buzz', { event });

    // A network buzz arrives already identified and skips attribution — the
    // whole phone-mode seam, and core never learns which source it was.
    if (event.playerId && !this.isLockedOut(event.playerId)) {
      this.buzzingPlayerId = event.playerId;
      this.bus.emit('attributed', { playerId: event.playerId });
      this.setPhase('ANSWERING');
      return;
    }

    this.buzzingPlayerId = null;
    this.setPhase(this.rules.attributionTiming === 'before' ? 'ATTRIBUTING' : 'ANSWERING');
  }

  attribute(playerId: string): void {
    if (this.currentPhase !== 'ATTRIBUTING') return;
    if (this.isLockedOut(playerId)) return;
    if (!this.players.some((p) => p.id === playerId)) return;

    this.buzzingPlayerId = playerId;
    this.bus.emit('attributed', { playerId });

    // `attributionTiming: 'after'` answers first and attributes second, so the
    // verdict is already waiting by the time we get here.
    if (this.pendingVerdict !== null) {
      const verdict = this.pendingVerdict;
      this.pendingVerdict = null;
      this.applyVerdict(verdict);
      return;
    }
    this.setPhase('ANSWERING');
  }

  /** Host presses Correct or Incorrect. No typing, no answer matching (§10). */
  adjudicate(correct: boolean): void {
    if (this.currentPhase !== 'ANSWERING') return;
    this.setPhase('ADJUDICATING');

    if (!this.buzzingPlayerId) {
      // 'after' timing: find out who it was, then apply.
      this.pendingVerdict = correct;
      this.setPhase('ATTRIBUTING');
      return;
    }
    this.applyVerdict(correct);
  }

  private applyVerdict(correct: boolean): void {
    const stage = this.stage;
    const playerId = this.buzzingPlayerId;
    if (!stage || !playerId) return;

    const event = this.log.append({
      stageId: stage.id,
      playerId,
      verdict: correct ? 'correct' : 'incorrect',
      progress: this.buzzProgress,
      hintsUsed: this.buzzHints,
      basePoints: this.registry.cash.basePoints,
    });

    if (correct) {
      this.resolve('correct', event, playerId);
      return;
    }

    // A cooldown rather than a lockout for the stage. Everyone being on
    // cooldown at once is therefore temporary and no longer ends the stage:
    // the reveal keeps running and the buzzer comes back to them. Only a
    // correct answer or the timer finishes a stage now.
    this.lockedUntil.set(playerId, this.clock.elapsed + this.rules.buzzCooldownMs);
    this.bus.emit('lockout', { playerId });
    this.buzzingPlayerId = null;

    this.setPhase(this.clock.elapsed >= this.rules.holdMs ? 'REVEALING' : 'HOLD');
    if (!this.isPaused) {
      this.clock.resume();
      this.armBuzzer();
    }
  }

  // --- Resolution ----------------------------------------------------------

  private resolve(
    outcome: StageOutcome,
    event: ScoreEvent | null,
    playerId: string | null,
  ): void {
    const stage = this.stage;
    if (!stage) return;
    this.clock.pause();

    // Answering while paused is allowed, so a stage can arrive here with the
    // flag still set. The clock is stopped for good now, so a lingering pause
    // means nothing except a transport that claims to be paused and a P key
    // that works backwards on the result's countdown — the first press would
    // resume rather than hold. Cleared before the result exists, so the card
    // is built into a settled state.
    if (this.isPaused) {
      this.isPaused = false;
      this.bus.emit('paused', { paused: false });
    }

    this.disarmBuzzer();
    this.setPhase('RESOLVING');
    this.result = {
      outcome,
      event,
      playerId,
      stage,
      ...(isStickerStage(stage) ? { faces: this.faceSummary(stage) } : {}),
    };
    this.setPhase('RESULT');
    this.bus.emit('resolved', this.result);
  }

  /** Who was named, who got away, and what the stage paid in total. */
  private faceSummary(stage: Stage): { named: Face[]; missed: Face[]; points: number } {
    const byId = new Map(stage.faces.map((face) => [face.id, face]));
    const named = this.namedFaces
      .map((id) => byId.get(id))
      .filter((face): face is Face => face !== undefined);
    const points = this.log.events
      .filter((e) => e.stageId === stage.id && e.verdict === 'correct')
      .reduce((sum, e) => sum + e.points, 0);
    return {
      named,
      missed: stage.faces.filter((face) => !this.namedFaces.includes(face.id)),
      points,
    };
  }

  // --- Debug ---------------------------------------------------------------

  /**
   * Jump to a stage and play it from the top.
   *
   * Entering a stage always restarts its clock at zero, so it is always a
   * replay — which means the destination's existing events have to go, or
   * stepping back and answering again would score it twice. That is the same
   * reasoning `resetStage` was built on, so it is now just this call.
   */
  goToStage(index: number): void {
    const target = this.pack.stages[index];
    if (!target) return;
    for (const event of [...this.log.events]) {
      if (event.stageId === target.id) this.log.remove(event.id);
    }
    this.enterStage(index);
  }

  get hasPreviousStage(): boolean {
    return this.index > 0;
  }

  get hasNextStage(): boolean {
    return this.index < this.stageCount - 1;
  }

  resetStage(): void {
    if (this.stage) this.goToStage(this.index);
  }

  resetSession(): void {
    this.log.clear();
    this.enterStage(0);
  }

  skipStage(): void {
    const stage = this.stage;
    if (!stage) return;
    this.clock.pause();
    this.disarmBuzzer();
    this.result = { outcome: 'skipped', event: null, playerId: null, stage };
    this.setPhase('RESULT');
    this.bus.emit('resolved', this.result);
  }

  // --- Internals -----------------------------------------------------------

  private soloPlayerId(): string {
    return this.players[0]?.id ?? 'solo';
  }

  private setPhase(phase: Phase): void {
    if (phase === this.currentPhase) return;
    const previous = this.currentPhase;
    this.currentPhase = phase;
    if (phase === 'HOLD' || phase === 'REVEALING') this.armBuzzer();
    else this.disarmBuzzer();

    // The answer window belongs to ANSWERING and nowhere else, so it starts
    // and stops with the phase rather than being wound down by hand at each
    // of the several exits from it.
    if (phase === 'ANSWERING' && this.answerTimed) {
      this.answerClock.start();
      this.bus.emit('answering', { remainingMs: this.rules.answerWindowMs });
    } else {
      this.answerClock.pause();
    }

    this.bus.emit('phase', { phase, previous });
  }

  /**
   * The buzzer is live only while buzzing is legal. That keeps the spacebar
   * out of the way everywhere else — a focused button on the attribution
   * picker would otherwise fire twice.
   */
  private armBuzzer(): void {
    if (this.mode !== 'local' || !this.buzzSource || this.buzzerArmed || this.isPaused) return;
    this.buzzerArmed = true;
    this.buzzSource.start((event) => this.buzz(event));
  }

  private disarmBuzzer(): void {
    if (!this.buzzerArmed || !this.buzzSource) return;
    this.buzzerArmed = false;
    this.buzzSource.stop();
  }
}

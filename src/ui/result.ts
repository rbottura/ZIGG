import type { Scoreboard } from '../core/log.ts';
import type { Face, Player, ScoreEvent, SessionMode, Stage, StageOutcome } from '../core/types.ts';
import { button, el, on } from './dom.ts';
import { colorStyle, playerNumber } from './players.ts';
import { formatPoints, scoreboardList } from './scoreboard.ts';

export type ResultData = {
  stage: Stage;
  outcome: StageOutcome;
  event: ScoreEvent | null;
  player: Player | null;
  sessionMode: SessionMode;
  isLastStage: boolean;
  /** Multiplayer shows the race between stages (§10). */
  board: Scoreboard | null;
  players: readonly Player[];
  /** Sticker round: who was named, who got away. */
  faces?: { named: Face[]; missed: Face[]; points: number };
  /**
   * Advance on its own after this long, showing a countdown. Set for a solo
   * correct answer, where the answer is already known and the only thing left
   * to do is look at the photograph — so making the player click to continue
   * is a click that buys nothing.
   */
  autoAdvanceMs?: number;
};

/**
 * The payoff: the full answer, who scored and how much, and — in multiplayer —
 * the compact standings so the room can see the race.
 *
 * It renders in the rail beside the photograph rather than over it. The stage
 * has just pulled all the way back to reveal the whole image, which is the
 * moment the round has been building to, and covering it with a modal at
 * exactly that moment threw the payoff away. Same reasoning that moved
 * attribution and adjudication out of overlays and into `play__panel`.
 */
export type ResultView = {
  readonly el: HTMLElement;
  /** Holds the auto-advance countdown, if this card has one. */
  setPaused(paused: boolean): void;
  dispose(): void;
};

export function resultCard(data: ResultData, onNext: () => void): ResultView {
  const points = data.event?.points ?? 0;
  const tone = points > 0 ? 'is-positive' : points < 0 ? 'is-negative' : 'is-zero';

  const next = button(
    el('span', { text: data.isLastStage ? 'Finish' : 'Next stage' }),
    () => advance(),
    { class: 'btn--primary btn--lg' },
  );
  next.appendChild(el('span', { class: 'kbd', text: '⏎' }));

  const stickerRound = data.faces !== undefined;
  const countdown = data.autoAdvanceMs ? el('span', { class: 'result__countdown' }) : null;

  const body = el('div', { class: 'stack result' }, [
    el('span', { class: 'eyebrow', text: stickerRound ? faceHeadline(data) : headline(data.outcome) }),
    el('h2', { class: 'result__answer', text: data.stage.answer }),
    // The title is not repeated here: this sits beside the photograph rather
    // than over it, so the band above the image is still on show.
    !stickerRound && data.stage.aliases.length
      ? el('p', { class: 'faint', text: `also accepted: ${data.stage.aliases.join(', ')}` })
      : null,
    data.faces ? faceRoll(data.faces) : scoreLine(data, points, tone),
    data.board && data.sessionMode === 'local'
      ? el('div', { class: 'stack' }, [
          el('span', { class: 'eyebrow', text: 'Standings' }),
          scoreboardList(data.board, data.players, { compact: true }),
        ])
      : null,
    data.stage.credit ? el('p', { class: 'faint', text: data.stage.credit }) : null,
    el('div', { class: 'row' }, [next, countdown]),
  ]);

  // --- Advancing -----------------------------------------------------------

  let timer = 0;
  let advanced = false;

  /** Whichever way the stage is left, it is left exactly once. */
  function advance(): void {
    if (advanced) return;
    advanced = true;
    stop();
    onNext();
  }

  function stop(): void {
    if (timer) clearInterval(timer);
    timer = 0;
  }

  let remaining = data.autoAdvanceMs ?? 0;
  let paused = false;
  let last = performance.now();

  function paint(): void {
    if (!countdown) return;
    const now = performance.now();
    const delta = now - last;
    last = now;
    if (paused) {
      countdown.textContent = 'Paused';
      return;
    }
    remaining = Math.max(0, remaining - delta);
    // Ceil, so the last whole second reads "1" rather than flashing 0 for a
    // frame before it moves on.
    countdown.textContent = `Next in ${Math.ceil(remaining / 1000)}`;
    if (remaining <= 0) advance();
  }

  if (data.autoAdvanceMs && countdown) {
    paint();
    // Faster than the second it displays, so the number changes on time rather
    // than up to a second late. Counting down a tracked remainder rather than
    // to a fixed deadline is what lets pause actually hold it.
    timer = window.setInterval(paint, 100);
  }

  /**
   * When this card came into existence, so the keypress that *created* it
   * cannot also dismiss it.
   *
   * Answering is Enter in the guess field. That handler calls `preventDefault`
   * but not `stopPropagation`, so the event carries on bubbling to `document`
   * — and by the time it gets there, this card has already been built and its
   * listener attached, because the whole resolve is synchronous. The result
   * would appear and vanish on one keystroke, and every answer looked like it
   * skipped the round. `timeStamp` shares its time origin with
   * `performance.now()`, so this comparison is exact rather than a guess.
   */
  const mountedAt = performance.now();

  const offKey = on(document, 'keydown', (event: KeyboardEvent) => {
    if (event.timeStamp <= mountedAt) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    // Both keys already activate a focused button; letting this fire too would
    // advance twice.
    if (event.target instanceof HTMLButtonElement) return;
    event.preventDefault();
    advance();
  });

  return {
    el: body,
    /**
     * Pause holds the countdown, which is the only way to say "let me look at
     * this for longer" — and it is the same key that holds everything else in
     * the game, so there is nothing new to learn.
     */
    setPaused(value: boolean) {
      if (paused === value) return;
      // Re-baseline first: the elapsed time since the last tick belongs to
      // whichever state we were in, and resuming must not bill the player for
      // the time they spent paused.
      paint();
      paused = value;
      last = performance.now();
      paint();
    },
    dispose() {
      // Stop before unmounting, or a card torn down mid-countdown advances the
      // session it no longer belongs to.
      stop();
      advanced = true;
      offKey();
    },
  };
}

function scoreLine(data: ResultData, points: number, tone: string): HTMLElement {
  if (!data.event || data.outcome === 'timeout' || data.outcome === 'skipped') {
    return el('p', { class: 'muted', text: noScoreCopy(data.outcome) });
  }

  const player = data.player;
  const who =
    data.sessionMode === 'local' && player
      ? el('span', { class: 'ptag', style: colorStyle(player) }, [
          el('span', { class: 'ptag__n', text: String(playerNumber(player)), attrs: { 'aria-hidden': 'true' } }),
          el('span', { text: player.name }),
        ])
      : null;

  return el('div', { class: 'row' }, [
    el('span', { class: `result__score ${tone}`, text: formatPoints(points) }),
    who,
    el('span', {
      class: 'faint',
      text: `${Math.round(data.event.progress * 100)}% revealed · ${data.event.hintsUsed} hint${
        data.event.hintsUsed === 1 ? '' : 's'
      }`,
    }),
  ]);
}

/**
 * The sticker round's payoff: every name, with the ones that got away called
 * out. Seeing who you missed is most of the fun, so the misses are listed as
 * loudly as the hits rather than hidden behind a count.
 */
function faceRoll(faces: { named: Face[]; missed: Face[]; points: number }): HTMLElement {
  const total = faces.named.length + faces.missed.length;

  return el('div', { class: 'stack' }, [
    el('div', { class: 'row' }, [
      el('span', {
        class: `result__score ${faces.points > 0 ? 'is-positive' : 'is-zero'}`,
        text: formatPoints(faces.points),
      }),
      el('span', { class: 'faint', text: `${faces.named.length} of ${total} named` }),
    ]),
    el('ul', { class: 'faceroll' }, [
      ...faces.named.map((face) =>
        el('li', { class: 'faceroll__item is-named' }, [
          el('span', { class: 'faceroll__tick', attrs: { 'aria-hidden': 'true' }, text: '✓' }),
          el('span', { text: face.name }),
        ]),
      ),
      ...faces.missed.map((face) =>
        el('li', { class: 'faceroll__item is-missed' }, [
          el('span', { class: 'faceroll__tick', attrs: { 'aria-hidden': 'true' }, text: '·' }),
          el('span', { text: face.name }),
        ]),
      ),
    ]),
  ]);
}

function faceHeadline(data: ResultData): string {
  if (data.outcome === 'skipped') return 'Skipped — sticker rounds are solo for now';
  if (!data.faces) return headline(data.outcome);
  if (data.faces.missed.length === 0) return 'Everyone named';
  if (data.faces.named.length === 0) return 'Nobody named';
  return 'Time';
}

function headline(outcome: StageOutcome): string {
  switch (outcome) {
    case 'correct':
      return 'Correct';
    case 'incorrect':
      return 'Not quite';
    case 'exhausted':
      return 'Everyone locked out';
    case 'skipped':
      return 'Skipped';
    default:
      return 'Time';
  }
}

function noScoreCopy(outcome: StageOutcome): string {
  switch (outcome) {
    case 'skipped':
      return 'Stage skipped from the debug bar. Nothing logged.';
    case 'exhausted':
      return 'Nobody had a guess left.';
    default:
      return 'The reveal finished with nobody in.';
  }
}

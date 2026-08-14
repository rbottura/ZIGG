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
};

/**
 * The payoff screen: the full answer, who scored and how much, and — in
 * multiplayer — the compact standings so the room can see the race.
 */
export function resultCard(data: ResultData, onNext: () => void): { el: HTMLElement; dispose(): void } {
  const points = data.event?.points ?? 0;
  const tone = points > 0 ? 'is-positive' : points < 0 ? 'is-negative' : 'is-zero';

  const next = button(
    el('span', { text: data.isLastStage ? 'Finish' : 'Next stage' }),
    onNext,
    { class: 'btn--primary btn--lg' },
  );
  next.appendChild(el('span', { class: 'kbd', text: '⏎' }));

  const stickerRound = data.faces !== undefined;

  const body = el('div', { class: 'stack' }, [
    el('span', { class: 'eyebrow', text: stickerRound ? faceHeadline(data) : headline(data.outcome) }),
    el('h2', { class: 'result__answer', text: data.stage.answer }),
    // Repeated from the band above the photo: the result card is a modal over
    // the whole screen, so that band is no longer on show.
    data.stage.title ? el('p', { class: 'result__title', text: data.stage.title }) : null,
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
    el('div', { class: 'row' }, [next]),
  ]);

  const offKey = on(document, 'keydown', (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    // Both keys already activate a focused button; letting this fire too would
    // advance twice.
    if (event.target instanceof HTMLButtonElement) return;
    event.preventDefault();
    onNext();
  });

  return { el: body, dispose: offKey };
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

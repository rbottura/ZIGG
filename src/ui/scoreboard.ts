import type { EventLog, Scoreboard } from '../core/log.ts';
import type { Pack, Player, ScoreEvent } from '../core/types.ts';
import { button, el } from './dom.ts';
import { colorStyle, findPlayer, playerNumber } from './players.ts';

/**
 * Every scoreboard in the app renders one `fold()` result. Solo folds a log
 * with a single synthetic player, so it uses exactly this code path too.
 */
export function scoreboardList(
  board: Scoreboard,
  players: readonly Player[],
  opts: { compact?: boolean } = {},
): HTMLElement {
  const root = el('div', { class: 'board', attrs: { role: 'list', 'aria-label': 'Scores' } });
  const best = Math.max(1, ...board.rows.map((row) => Math.abs(row.total)));

  board.rows.forEach((row, i) => {
    const player = findPlayer(players, row.playerId);
    const rank = board.ranks[i]!;
    const line = el(
      'div',
      {
        class: `board__row${rank === 1 && row.total > 0 ? ' is-leader' : ''}`,
        attrs: { role: 'listitem', 'aria-label': `${rank}. ${player?.name ?? 'Removed player'}, ${row.total}` },
        style: {
          ...(player ? colorStyle(player) : { '--c': 'var(--text-faint)' }),
          '--share': String(Math.max(0, row.total) / best),
        },
      },
      [
        el('span', { class: 'board__rank', text: `${rank}` }),
        player
          ? el('span', { class: 'ptag__n', text: String(playerNumber(player)), attrs: { 'aria-hidden': 'true' } })
          : el('span', { class: 'board__rank', text: '?' }),
        el('span', { class: 'board__name', text: player?.name ?? 'Removed player' }),
        el('span', { class: 'board__total', text: formatPoints(row.total) }),
      ],
    );
    root.appendChild(line);
  });

  if (board.rows.length === 0) {
    root.appendChild(el('p', { class: 'faint', text: opts.compact ? 'No score yet.' : 'Nothing scored yet.' }));
  }
  return root;
}

export function podium(board: Scoreboard, players: readonly Player[]): HTMLElement {
  const order = [1, 0, 2]; // 2nd, 1st, 3rd — the shape a podium actually has
  const root = el('div', { class: 'podium' });

  for (const index of order) {
    const row = board.rows[index];
    if (!row) {
      root.appendChild(el('div', {}));
      continue;
    }
    const player = findPlayer(players, row.playerId);
    const place = board.ranks[index]!;
    root.appendChild(
      el(
        'div',
        {
          class: `podium__slot podium__slot--${Math.min(place, 3)}`,
          style: player ? colorStyle(player) : { '--c': 'var(--text-faint)' },
        },
        [
          el('span', { class: 'eyebrow', text: ordinal(place) }),
          player
            ? el('span', { class: 'ptag__n', text: String(playerNumber(player)), attrs: { 'aria-hidden': 'true' } })
            : null,
          el('span', { class: 'board__name', text: player?.name ?? 'Removed' }),
          el('span', { class: 'podium__score', text: formatPoints(row.total) }),
        ],
      ),
    );
  }
  return root;
}

/** Per-stage breakdown: one row per player, one column per stage. */
export function breakdownTable(
  board: Scoreboard,
  players: readonly Player[],
  pack: Pack,
): HTMLElement {
  const head = el('tr', {}, [
    el('th', { text: 'Player' }),
    ...pack.stages.map((stage, i) =>
      el('th', { title: stage.answer, text: `${i + 1}` }),
    ),
    el('th', { text: 'Total' }),
  ]);

  const body = board.rows.map((row) => {
    const player = findPlayer(players, row.playerId);
    return el('tr', {}, [
      el('td', {}, [
        player
          ? el('span', { class: 'ptag', style: colorStyle(player) }, [
              el('span', { class: 'ptag__n', text: String(playerNumber(player)), attrs: { 'aria-hidden': 'true' } }),
              el('span', { text: player.name }),
            ])
          : el('span', { class: 'faint', text: 'Removed player' }),
      ]),
      ...pack.stages.map((stage) => {
        const value = row.perStage[stage.id];
        return el('td', {
          class: 'num',
          text: value === undefined ? '·' : formatPoints(value),
        });
      }),
      el('td', { class: 'num', text: formatPoints(row.total) }),
    ]);
  });

  return el('div', { class: 'table-wrap' }, [
    el('table', { class: 'grid' }, [el('thead', {}, [head]), el('tbody', {}, body)]),
  ]);
}

export function formatPoints(points: number): string {
  return points > 0 ? `+${points}` : String(points);
}

export function describeEvent(event: ScoreEvent, pack: Pack): string {
  const stage = pack.stages.find((s) => s.id === event.stageId);
  if (event.verdict === 'adjustment') return event.note || 'Adjustment';
  const at = `${Math.round(event.progress * 100)}% revealed`;
  return `${stage?.answer ?? 'Unknown stage'} — ${event.verdict} at ${at}`;
}

function ordinal(n: number): string {
  return n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`;
}

/** §12's endpoint: podium, standings, and each player's per-stage breakdown. */
export function createFinalScreen(deps: {
  log: EventLog;
  pack: Pack;
  players: readonly Player[];
  soloMode: boolean;
  onPlayAgain(): void;
  onMenu(): void;
}): { el: HTMLElement } {
  const board = deps.log.fold(deps.players.map((p) => p.id));
  const winner = board.rows[0];
  const winningPlayer = findPlayer(deps.players, winner?.playerId ?? null);

  return {
    el: el('div', { class: 'card card--full' }, [
      el('div', { class: 'stack' }, [
        el('span', { class: 'eyebrow', text: deps.pack.name }),
        el('h1', {
          text: deps.soloMode
            ? `You scored ${winner?.total ?? 0}`
            : winningPlayer
              ? `${winningPlayer.name} wins`
              : 'Final scores',
        }),
        deps.soloMode ? null : podium(board, deps.players),
        el('span', { class: 'eyebrow', text: 'Standings' }),
        scoreboardList(board, deps.players),
        el('span', { class: 'eyebrow', text: 'Stage by stage' }),
        breakdownTable(board, deps.players, deps.pack),
        el('div', { class: 'row' }, [
          button('Play again', () => deps.onPlayAgain(), { class: 'btn--primary btn--lg' }),
          button('Menu', () => deps.onMenu(), { class: 'btn--ghost' }),
        ]),
      ]),
    ]),
  };
}

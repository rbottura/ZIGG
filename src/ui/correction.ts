import type { EventLog } from '../core/log.ts';
import type { Pack, Player, ScoreEvent } from '../core/types.ts';
import { button, clear, el } from './dom.ts';
import { colorStyle, playerNumber } from './players.ts';
import { formatPoints, scoreboardList } from './scoreboard.ts';

/**
 * §12. Every event in play order, with the live scoreboard beside it updating
 * as you edit.
 *
 * This screen is short because points are derived: flipping a verdict or
 * reassigning a player re-folds the log and recomputes the right value on its
 * own, instead of asking the host to do arithmetic under social pressure.
 */
export function createCorrectionScreen(deps: {
  log: EventLog;
  pack: Pack;
  players: readonly Player[];
  onFinalise(): void;
}): { el: HTMLElement } {
  const { log, pack, players } = deps;

  const rows = el('div', { class: 'stack' });
  const board = el('div', {});
  const summary = el('p', { class: 'faint' });

  function stageLabel(event: ScoreEvent): string {
    if (event.verdict === 'adjustment') return event.note || 'Manual adjustment';
    const index = pack.stages.findIndex((s) => s.id === event.stageId);
    const stage = pack.stages[index];
    return stage ? `${index + 1}. ${stage.answer}` : 'Unknown stage';
  }

  function renderBoard(): void {
    clear(board);
    board.appendChild(scoreboardList(log.fold(players.map((p) => p.id)), players));
    const count = log.events.length;
    summary.textContent = `${count} event${count === 1 ? '' : 's'} in the log.`;
  }

  function renderRows(): void {
    clear(rows);

    if (log.events.length === 0) {
      rows.appendChild(el('p', { class: 'notice', text: 'Nothing was logged this game.' }));
    }

    for (const event of log.events) {
      const points = el('span', { class: 'evrow__points', text: formatPoints(event.points) });

      const refresh = () => {
        const current = log.events.find((e) => e.id === event.id);
        points.textContent = formatPoints(current?.points ?? 0);
        renderBoard();
      };

      const select = el('select', {
        class: 'select',
        attrs: { 'aria-label': `Player credited for ${stageLabel(event)}` },
      }) as HTMLSelectElement;
      for (const player of players) {
        select.appendChild(
          el('option', { value: player.id, text: `${playerNumber(player)} · ${player.name}` }),
        );
      }
      if (!players.some((p) => p.id === event.playerId)) {
        select.appendChild(el('option', { value: event.playerId, text: 'Removed player' }));
      }
      select.value = event.playerId;
      select.addEventListener('change', () => {
        log.amend(event.id, { playerId: select.value });
        const player = players.find((p) => p.id === select.value);
        if (player) row.setAttribute('style', `--c: var(${player.colorToken})`);
        refresh();
      });

      const controls: (HTMLElement | null)[] = [];

      if (event.verdict === 'adjustment') {
        const amount = el('input', {
          class: 'input',
          type: 'number',
          value: String(event.points),
          attrs: { step: '25', 'aria-label': 'Adjustment points' },
        }) as HTMLInputElement;
        amount.addEventListener('change', () => {
          log.amend(event.id, { points: Math.round(Number(amount.value) || 0) });
          refresh();
        });
        controls.push(amount);
      } else {
        const flip = button(
          event.verdict === 'correct' ? 'Correct' : 'Incorrect',
          () => {
            const current = log.events.find((e) => e.id === event.id);
            const next = current?.verdict === 'correct' ? 'incorrect' : 'correct';
            log.amend(event.id, { verdict: next });
            flip.textContent = next === 'correct' ? 'Correct' : 'Incorrect';
            flip.className = `btn ${next === 'correct' ? 'btn--positive' : 'btn--negative'}`;
            refresh();
          },
          { class: event.verdict === 'correct' ? 'btn--positive' : 'btn--negative' },
        );
        controls.push(flip);
      }

      const owner = players.find((p) => p.id === event.playerId);
      const row = el(
        'div',
        { class: 'evrow', style: owner ? colorStyle(owner) : { '--c': 'var(--text-faint)' } },
        [
          el('span', { class: 'ptag__n', text: owner ? String(playerNumber(owner)) : '?', attrs: { 'aria-hidden': 'true' } }),
          el('span', { class: 'evrow__stage', text: stageLabel(event), title: stageLabel(event) }),
          select,
          ...controls,
          points,
          button('✕', () => {
            log.remove(event.id);
            renderRows();
            renderBoard();
          }, { class: 'btn--quiet', attrs: { 'aria-label': `Delete ${stageLabel(event)}` } }),
        ],
      );
      rows.appendChild(row);
    }

    rows.appendChild(addAdjustmentRow());
  }

  /** For anything the log can't express: a player, a signed value, a note. */
  function addAdjustmentRow(): HTMLElement {
    const who = el('select', { class: 'select', attrs: { 'aria-label': 'Player to adjust' } }) as HTMLSelectElement;
    for (const player of players) {
      who.appendChild(el('option', { value: player.id, text: `${playerNumber(player)} · ${player.name}` }));
    }

    const amount = el('input', {
      class: 'input',
      type: 'number',
      value: '100',
      attrs: { step: '25', 'aria-label': 'Points, may be negative' },
    }) as HTMLInputElement;

    const note = el('input', {
      class: 'input',
      placeholder: 'Reason',
      attrs: { 'aria-label': 'Reason for the adjustment', maxlength: '60' },
    }) as HTMLInputElement;

    return el('div', { class: 'evrow' }, [
      el('span', { class: 'ptag__n', text: '+', attrs: { 'aria-hidden': 'true' } }),
      note,
      who,
      amount,
      button('Add adjustment', () => {
        const value = Math.round(Number(amount.value) || 0);
        if (!value || !who.value) return;
        log.append({
          stageId: '',
          playerId: who.value,
          verdict: 'adjustment',
          progress: 0,
          hintsUsed: 0,
          basePoints: 0,
          points: value,
          note: note.value.trim() || 'Manual adjustment',
        });
        note.value = '';
        renderRows();
        renderBoard();
      }, { class: 'btn--ghost' }),
    ]);
  }

  renderRows();
  renderBoard();

  return {
    el: el('div', { class: 'card card--full' }, [
      el('div', { class: 'stack' }, [
        el('span', { class: 'eyebrow', text: 'Before the final score' }),
        el('h1', { text: 'Anything to fix?' }),
        el('p', {
          class: 'muted',
          text: 'Reassign a right answer credited to the wrong person, flip a verdict, or drop an event. Every edit re-folds the log.',
        }),
        el('div', { class: 'correction' }, [
          el('div', { class: 'stack' }, [rows]),
          el('div', { class: 'correction__side' }, [
            el('span', { class: 'eyebrow', text: 'Live scores' }),
            board,
            summary,
            button('Finalise', () => deps.onFinalise(), { class: 'btn--primary btn--lg btn--block' }),
          ]),
        ]),
      ]),
    ]),
  };
}

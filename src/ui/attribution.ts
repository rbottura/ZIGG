import type { Player } from '../core/types.ts';
import { button, el, on } from './dom.ts';
import { colorStyle, playerNumber } from './players.ts';

/**
 * §10. Large player buttons in their own colour, selectable by mouse or by
 * number key 1–8. Players already locked out on this stage are greyed and
 * unselectable.
 *
 * Default timing is `before`: pick who buzzed, *then* they answer. Once an
 * answer turns out to be right, more than one person is willing to have been
 * the buzzer; committing before the outcome is known removes the argument.
 */
export function attributionCard(
  players: readonly Player[],
  lockedOut: readonly string[],
  onPick: (playerId: string) => void,
  opts: { pendingVerdict?: boolean } = {},
): { el: HTMLElement; dispose(): void } {
  const grid = el('div', { class: 'players' });

  for (const player of players) {
    const out = lockedOut.includes(player.id);
    const number = playerNumber(player);
    const btn = button(
      el('span', { text: player.name }),
      () => onPick(player.id),
      {
        class: 'playerbtn',
        style: colorStyle(player),
        disabled: out,
        attrs: { 'data-number': number, 'aria-keyshortcuts': String(number) },
      },
    );
    btn.prepend(
      el('span', { class: 'ptag__n', text: String(number), attrs: { 'aria-hidden': 'true' } }),
    );
    btn.appendChild(el('span', { class: 'playerbtn__key', text: out ? 'locked out' : `key ${number}` }));
    grid.appendChild(btn);
  }

  const dispose = on(document, 'keydown', (event: KeyboardEvent) => {
    if (event.key < '1' || event.key > '8' || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = players.find((p) => playerNumber(p) === Number(event.key));
    if (!target || lockedOut.includes(target.id)) return;
    event.preventDefault();
    onPick(target.id);
  });

  const root = el('div', { class: 'stack' }, [
    el('span', { class: 'eyebrow', text: opts.pendingVerdict ? 'Verdict recorded' : 'Buzz' }),
    el('h2', { text: 'Who buzzed?' }),
    el('p', {
      class: 'muted',
      text: opts.pendingVerdict
        ? 'Now say who it was — the verdict is already in.'
        : 'Click a player, or press their number.',
    }),
    grid,
  ]);

  return { el: root, dispose };
}

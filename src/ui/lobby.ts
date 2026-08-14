import type { Player } from '../core/types.ts';
import { uid } from '../core/id.ts';
import { button, clear, el } from './dom.ts';
import { colorStyle, colorTokenFor, MAX_PLAYERS, MIN_PLAYERS, playerNumber } from './players.ts';

/**
 * §10. Add players by name; each is auto-assigned a colour from the theme's
 * player palette. The roster is persisted so a group doesn't retype it.
 *
 * Colour tokens are reassigned contiguously on every change, which keeps each
 * player's number equal to their position — that is what makes the attribution
 * picker's 1–8 keys unambiguous.
 */
export function createLobby(deps: {
  initial: readonly Player[];
  onStart(players: Player[]): void;
  onChange(players: Player[]): void;
  onCancel(): void;
}): { el: HTMLElement } {
  let players: Player[] = renumber([...deps.initial]);

  const list = el('div', { class: 'roster' });
  const nameInput = el('input', {
    class: 'input',
    placeholder: 'Player name',
    attrs: { 'aria-label': 'New player name', autocomplete: 'off', maxlength: '24' },
  }) as HTMLInputElement;

  const addBtn = button('Add', add, { class: 'btn--ghost' });
  const startBtn = button('Start game', () => deps.onStart(players), { class: 'btn--primary btn--lg' });
  const hint = el('p', { class: 'faint' });

  nameInput.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    add();
  });

  function commit(): void {
    players = renumber(players);
    deps.onChange(players);
    render();
  }

  function add(): void {
    const name = nameInput.value.trim();
    if (!name || players.length >= MAX_PLAYERS) return;
    players.push({ id: uid('pl'), name, colorToken: colorTokenFor(players.length) });
    nameInput.value = '';
    commit();
    nameInput.focus();
  }

  function render(): void {
    clear(list);
    for (const [index, player] of players.entries()) {
      const rename = el('input', {
        class: 'input',
        value: player.name,
        attrs: { 'aria-label': `Name of player ${index + 1}`, maxlength: '24' },
      }) as HTMLInputElement;
      rename.addEventListener('change', () => {
        const next = rename.value.trim();
        if (next) player.name = next;
        else rename.value = player.name;
        deps.onChange(players);
      });

      list.appendChild(
        el('div', { class: 'roster__item', style: colorStyle(player) }, [
          el('span', { class: 'ptag__n', text: String(playerNumber(player)), attrs: { 'aria-hidden': 'true' } }),
          rename,
          button('Remove', () => {
            players.splice(index, 1);
            commit();
          }, { class: 'btn--quiet', attrs: { 'aria-label': `Remove ${player.name}` } }),
        ]),
      );
    }

    const enough = players.length >= MIN_PLAYERS;
    startBtn.disabled = !enough;
    addBtn.disabled = players.length >= MAX_PLAYERS;
    nameInput.disabled = players.length >= MAX_PLAYERS;
    hint.textContent = enough
      ? `${players.length} players. One shared spacebar — the person at the keyboard runs the game.`
      : `Add at least ${MIN_PLAYERS} players (up to ${MAX_PLAYERS}).`;
  }

  render();

  return {
    el: el('div', { class: 'card' }, [
      el('div', { class: 'stack' }, [
        el('span', { class: 'eyebrow', text: 'Local multiplayer' }),
        el('h1', { text: 'Who is playing?' }),
        list,
        el('div', { class: 'row' }, [el('span', { class: 'grow' }, [nameInput]), addBtn]),
        hint,
        el('div', { class: 'row' }, [startBtn, button('Back', () => deps.onCancel(), { class: 'btn--ghost' })]),
      ]),
    ]),
  };
}

function renumber(players: Player[]): Player[] {
  return players.map((player, index) => ({ ...player, colorToken: colorTokenFor(index) }));
}

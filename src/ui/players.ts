import type { Player } from '../core/types.ts';
import { el } from './dom.ts';

/**
 * §17: eight distinguishable player colours, each paired with its number
 * everywhere it appears rather than relying on hue alone. The number is
 * derived from the colour token, so the two can never disagree — the lobby
 * reassigns tokens on every roster change to keep them contiguous 1…N, which
 * is also what makes the attribution picker's number keys work.
 */
export const PLAYER_COLOR_TOKENS = [
  '--player-1',
  '--player-2',
  '--player-3',
  '--player-4',
  '--player-5',
  '--player-6',
  '--player-7',
  '--player-8',
];

export const MAX_PLAYERS = PLAYER_COLOR_TOKENS.length;
export const MIN_PLAYERS = 2;

export function colorTokenFor(index: number): string {
  return PLAYER_COLOR_TOKENS[index % PLAYER_COLOR_TOKENS.length]!;
}

export function playerNumber(player: Player): number {
  const parsed = Number(player.colorToken.replace('--player-', ''));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

/** `--c` is the hook every player-tinted component reads. */
export function colorStyle(player: Player): Record<string, string> {
  return { '--c': `var(${player.colorToken})` };
}

/**
 * `cooldownMs` turns the tag into a countdown. A wrong answer is a ten-second
 * cooldown rather than a lockout, so the tag has to say *when* you are back —
 * a flat "out" would read as being finished for the stage.
 */
export function playerTag(
  player: Player,
  opts: { out?: boolean; cooldownMs?: number; onClick?: () => void } = {},
): HTMLElement {
  const seconds = opts.cooldownMs ? Math.ceil(opts.cooldownMs / 1000) : 0;
  const children = [
    el('span', { class: 'ptag__n', text: String(playerNumber(player)), attrs: { 'aria-hidden': 'true' } }),
    el('span', { text: player.name }),
    seconds > 0 ? el('span', { class: 'ptag__cd mono', text: `${seconds}s` }) : null,
  ];

  // Around one screen the tag *is* the control: the host taps whoever spoke.
  // Same element and same colour either way, so a tag never changes shape
  // between the strip that scores and the strip that is pressed.
  if (opts.onClick) {
    return el(
      'button',
      {
        class: `ptag ptag--action${opts.out ? ' is-out' : ''}`,
        type: 'button',
        style: colorStyle(player),
        title: opts.out
          ? seconds
            ? `${player.name} is out for ${seconds}s`
            : `${player.name} is out`
          : `Give this round to ${player.name}`,
        on: { click: opts.onClick },
      },
      children,
    );
  }

  return el(
    'span',
    {
      class: `ptag${opts.out ? ' is-out' : ''}`,
      style: colorStyle(player),
      attrs: opts.out
        ? { title: seconds ? `${player.name} can buzz again in ${seconds}s` : `${player.name} cannot buzz` }
        : {},
    },
    children,
  );
}

export function findPlayer(players: readonly Player[], id: string | null): Player | undefined {
  return id ? players.find((p) => p.id === id) : undefined;
}

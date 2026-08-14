import type { Player, Stage } from '../core/types.ts';
import { button, el, on } from './dom.ts';
import { colorStyle, playerNumber } from './players.ts';

export const KEY_CORRECT = 'c';
export const KEY_INCORRECT = 'x';

/**
 * §10. The buzzing player says the answer out loud; the host presses Correct
 * or Incorrect. No typing, no answer matching, no arguments about synonyms — a
 * human is already in the loop and is better at this than `matcher.ts`.
 *
 * The answer is deliberately *not* on screen: everyone in the room is looking
 * at it, so printing it would just let the buzzing player read it back. The
 * host holds one button to check.
 */
export function adjudicationCard(
  player: Player | null,
  stage: Stage,
  worth: number,
  /**
   * The full answer window, so `setRemaining` has something to be a fraction
   * of — or `null` when this answer has no window, which is the case when the
   * host handed the round to a player who had already spoken. There is nothing
   * to count down to, and a draining bar would be pressure with no rule behind
   * it.
   */
  windowMs: number | null,
  onVerdict: (correct: boolean) => void,
): { el: HTMLElement; dispose(): void; setRemaining(ms: number): void } {
  // The answer window, shown as a bar that empties. A number ticking down
  // pulls the room's eyes off the player who is trying to speak.
  const timed = windowMs !== null;
  const countdownFill = el('span', { class: 'countdown__fill' });
  const countdown = timed ? el('div', { class: 'countdown' }, [countdownFill]) : null;
  const answer = el('span', { class: 'sr-only', text: stage.answer });
  const peek = el('button', {
    class: 'btn btn--ghost',
    type: 'button',
    text: 'Hold to check the answer',
    attrs: { 'aria-describedby': 'zigg-answer-peek' },
  });

  const show = () => {
    answer.className = 'mono';
    answer.textContent = [stage.answer, ...stage.aliases].join('  ·  ');
  };
  const hide = () => {
    answer.className = 'sr-only';
    answer.textContent = stage.answer;
  };

  const offs = [
    on(peek, 'pointerdown', show),
    on(peek, 'pointerup', hide),
    on(peek, 'pointerleave', hide),
    on(peek, 'keydown', (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter') show();
    }),
    on(peek, 'keyup', hide),
    on(peek, 'blur', hide),
    on(document, 'keydown', (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (key !== KEY_CORRECT && key !== KEY_INCORRECT) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      event.preventDefault();
      onVerdict(key === KEY_CORRECT);
    }),
  ];

  const correct = button(
    el('span', { text: 'Correct' }),
    () => onVerdict(true),
    { class: 'btn--positive' },
  );
  correct.appendChild(el('span', { class: 'kbd', text: KEY_CORRECT.toUpperCase() }));

  const incorrect = button(
    el('span', { text: 'Incorrect' }),
    () => onVerdict(false),
    { class: 'btn--negative' },
  );
  incorrect.appendChild(el('span', { class: 'kbd', text: KEY_INCORRECT.toUpperCase() }));

  const root = el('div', { class: 'stack' }, [
    countdown,
    el('span', { class: 'eyebrow', text: 'Answering' }),
    player
      ? el('div', { class: 'bigname', style: colorStyle(player) }, [
          el('span', { class: 'ptag__n', text: String(playerNumber(player)), attrs: { 'aria-hidden': 'true' } }),
          el('span', { text: player.name }),
        ])
      : el('h2', { text: 'Answer now' }),
    el('p', {
      class: 'muted',
      text: timed
        ? 'Say it out loud. The host decides — before the bar runs out.'
        : 'The host decides. Take as long as the room needs.',
    }),
    el('div', { class: 'row' }, [
      el('span', { class: 'eyebrow', text: 'worth' }),
      el('span', { class: 'worth__value mono', text: String(worth) }),
    ]),
    el('div', { class: 'verdicts' }, [correct, incorrect]),
    el('div', { class: 'row', id: 'zigg-answer-peek' }, [peek, answer]),
  ]);

  return {
    el: root,

    setRemaining(ms: number) {
      if (!countdown || windowMs === null) return;
      const left = Math.min(1, Math.max(0, ms) / Math.max(windowMs, 1));
      countdownFill.style.setProperty('--left', String(left));
      countdown.classList.toggle('is-urgent', left <= 0.34);
    },

    dispose() {
      for (const off of offs) off();
    },
  };
}

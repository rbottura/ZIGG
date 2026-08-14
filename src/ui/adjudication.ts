import type { Player, Stage } from '../core/types.ts';
import { button, el, on } from './dom.ts';
import { colorStyle, playerNumber } from './players.ts';

export const KEY_CORRECT = 'c';
export const KEY_INCORRECT = 'x';

/**
 * §10. The player says the answer out loud; the host presses Correct or
 * Incorrect. No typing, no answer matching, no arguments about synonyms — a
 * human is already in the loop and is better at this than `matcher.ts`.
 *
 * One row, at the same scale as the tag that opened it. It used to be a card
 * written for a 44rem modal — headline, big name, an explanatory sentence, a
 * worth readout — and inlining that under the photograph made the controls
 * taller than the thing being played. None of it was news by the time it
 * appeared: the host had just clicked that player's tag, so who is answering
 * and what it is worth are both already on screen. What is left is the
 * decision.
 *
 * The answer is still not printed. Everyone in the room is looking at the
 * screen, so showing it would let the answering player read it back; the host
 * holds one button to check.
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
  /**
   * Back out without a verdict. Given only for a host claim — a mis-tap on a
   * pill-sized tag is a slip, whereas a buzz is a player committing and must
   * not be withdrawable.
   */
  onCancel?: () => void,
): { el: HTMLElement; dispose(): void; setRemaining(ms: number): void } {
  const timed = windowMs !== null;

  // The answer window, shown as a bar that empties. A number ticking down
  // pulls the room's eyes off the player who is trying to speak.
  const countdownFill = el('span', { class: 'countdown__fill' });
  const countdown = timed ? el('div', { class: 'countdown' }, [countdownFill]) : null;

  const answer = el('span', { class: 'sr-only', text: stage.answer });
  const peek = el('button', {
    class: 'btn btn--quiet verdict',
    type: 'button',
    text: 'Check',
    title: 'Hold to show the answer',
    attrs: { 'aria-describedby': 'zigg-answer-peek' },
  });

  const show = () => {
    answer.className = 'mono verdicts__answer';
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
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      // These are document-level shortcuts on a row that stays mounted while
      // Settings can be opened over it. Without this, Escape would close the
      // dialog *and* cancel the claim behind it, and an X typed into a rules
      // field would score the round wrong from inside a modal.
      if (document.querySelector('.overlay') || isTyping(event.target)) return;

      // Escape is the undo everywhere else it appears, and this row is the one
      // place in play where a press cannot otherwise be taken back.
      if (event.key === 'Escape' && onCancel) {
        event.preventDefault();
        onCancel();
        return;
      }
      const key = event.key.toLowerCase();
      if (key !== KEY_CORRECT && key !== KEY_INCORRECT) return;
      event.preventDefault();
      onVerdict(key === KEY_CORRECT);
    }),
  ];

  const correct = button(el('span', { text: 'Correct' }), () => onVerdict(true), {
    class: 'btn--positive verdict',
  });
  correct.appendChild(el('span', { class: 'kbd', text: KEY_CORRECT.toUpperCase() }));

  const incorrect = button(el('span', { text: 'Wrong' }), () => onVerdict(false), {
    class: 'btn--negative verdict',
  });
  incorrect.appendChild(el('span', { class: 'kbd', text: KEY_INCORRECT.toUpperCase() }));

  // The player is a tag, not a headline: the same object at the same size as
  // the one just pressed, so the row reads as "this player → this verdict".
  const who = player
    ? el('span', { class: 'ptag', style: colorStyle(player) }, [
        el('span', { class: 'ptag__n', text: String(playerNumber(player)), attrs: { 'aria-hidden': 'true' } }),
        el('span', { text: player.name }),
      ])
    : el('span', { class: 'eyebrow', text: 'Answering' });

  const cancel = onCancel
    ? button(el('span', { text: 'Cancel' }), onCancel, { class: 'btn--quiet verdict' })
    : null;
  cancel?.appendChild(el('span', { class: 'kbd', text: 'Esc' }));

  const root = el('div', { class: 'stack stack--tight' }, [
    countdown,
    el('div', { class: 'verdicts', id: 'zigg-answer-peek' }, [
      who,
      correct,
      incorrect,
      peek,
      cancel,
      answer,
      el('span', { class: 'worth__value mono verdicts__worth', text: String(worth), title: 'Worth now' }),
    ]),
  ]);

  function isTyping(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return (
      target.isContentEditable ||
      target instanceof HTMLInputElement ||
      target instanceof HTMLTextAreaElement ||
      target instanceof HTMLSelectElement
    );
  }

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

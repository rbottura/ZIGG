import type { HintMode } from '../core/types.ts';
import { button, clear, el } from './dom.ts';

export type HintRail = {
  readonly el: HTMLElement;
  render(state: { revealed: string[]; unlocked: number; total: number; mode: HintMode }): void;
};

/**
 * Hints stack down the side of the stage and stay visible (§14).
 *
 * In `auto` mode the rail only ever shows what the timer has revealed. In
 * `spend` mode it also shows one "unlock" button per hint the clock has made
 * available but nobody has paid for yet, which is the only difference between
 * the two answers to §14's open question at the view layer.
 */
export function createHintRail(onReveal: () => void): HintRail {
  const root = el('aside', {
    class: 'hints',
    attrs: { 'aria-label': 'Hints', role: 'list' },
  });

  let signature = '';

  return {
    el: root,
    render({ revealed, unlocked, total, mode }) {
      const next = `${mode}|${total}|${unlocked}|${revealed.join('')}`;
      if (next === signature) return;
      signature = next;
      clear(root);

      revealed.forEach((text, i) => {
        root.appendChild(
          el('div', { class: 'hint', attrs: { role: 'listitem' } }, [
            el('span', { class: 'hint__n', text: `${i + 1}` }),
            el('span', { text }),
          ]),
        );
      });

      if (mode === 'spend' && unlocked > revealed.length) {
        const cost = unlocked - revealed.length;
        root.appendChild(
          button(
            `Spend a hint${cost > 1 ? ` (${cost} waiting)` : ''}`,
            onReveal,
            { class: 'btn--ghost' },
          ),
        );
      }

      // Anything already unlocked is accounted for by the spend button above.
      const remaining = total - Math.max(revealed.length, unlocked);
      if (remaining > 0 && revealed.length > 0) {
        root.appendChild(
          el('div', { class: 'hint hint--locked', attrs: { role: 'listitem' } }, [
            el('span', { class: 'hint__n', text: '·' }),
            el('span', { text: `${remaining} more to come` }),
          ]),
        );
      }
    },
  };
}

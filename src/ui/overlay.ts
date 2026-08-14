import { el, on } from './dom.ts';

export type Overlay = { el: HTMLElement; close(): void };

/**
 * A modal panel over the stage. Used for attribution, adjudication, results
 * and the between-stage scoreboard — all of which are game states rather than
 * dialogs, so none of them close on Escape or on a backdrop click.
 */
export function openOverlay(
  build: (close: () => void) => HTMLElement,
  opts: { wide?: boolean; label?: string; onEscape?: () => void } = {},
): Overlay {
  const previouslyFocused = document.activeElement as HTMLElement | null;
  let card!: HTMLElement;

  const close = () => {
    offKey();
    root.remove();
    previouslyFocused?.focus?.();
  };

  card = el('div', {
    class: `overlay__card${opts.wide ? ' overlay__card--wide' : ''}`,
    attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-label': opts.label ?? 'Game' },
  });
  card.appendChild(build(close));

  const root = el('div', { class: 'overlay' }, [card]);

  // Keep tabbing inside the card: it's the only interactive thing on screen.
  const offKey = on(document, 'keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape' && opts.onEscape) {
      event.preventDefault();
      opts.onEscape();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusable = [...card.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (node) => !node.hasAttribute('disabled'),
    );
    if (focusable.length === 0) return;
    const first = focusable[0]!;
    const last = focusable[focusable.length - 1]!;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });

  document.body.appendChild(root);
  card.querySelector<HTMLElement>(FOCUSABLE)?.focus();

  return { el: root, close };
}

const FOCUSABLE = 'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

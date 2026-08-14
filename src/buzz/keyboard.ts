import type { BuzzEvent, BuzzSource } from './types.ts';

/**
 * One shared spacebar. First press claims the stage.
 *
 * Ignores auto-repeat (holding space is one buzz, not forty) and ignores
 * presses aimed at a text field so the editor and the correction screen keep
 * working while a source happens to be live.
 */
export function keyboardBuzz(key = ' '): BuzzSource {
  let handler: ((event: KeyboardEvent) => void) | null = null;

  return {
    start(onBuzz: (event: BuzzEvent) => void) {
      this.stop();
      handler = (event: KeyboardEvent) => {
        if (event.key !== key || event.repeat) return;
        if (isTyping(event.target)) return;
        event.preventDefault();
        onBuzz({ timestamp: performance.now(), source: 'keyboard' });
      };
      window.addEventListener('keydown', handler);
    },

    stop() {
      if (handler) window.removeEventListener('keydown', handler);
      handler = null;
    },
  };
}

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

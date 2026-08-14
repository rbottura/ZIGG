import type { Session } from '../core/session.ts';
import { button, el, on } from './dom.ts';

/**
 * The player's controls, sitting directly under the progress bar.
 *
 * These were the useful half of the debug bar. Peek, pause, step and reset are
 * things a host reaches for in front of a room — not developer affordances —
 * so they are icons in the chrome rather than a panel behind a toggle. The
 * developer-only half (the scrubber, force-buzz) is gone, and the destructive
 * half (reset session, quit) moved into Settings where a stray click cannot
 * find it mid-round.
 *
 * Pause state lives here too: the icon flipping to ▶ is the whole indication,
 * which is why nothing is written across the photograph any more.
 */

export type Transport = {
  readonly el: HTMLElement;
  sync(): void;
  dispose(): void;
};

export function createTransport(deps: {
  session: Session;
  onPeek(peeking: boolean): void;
  onEdit(): void;
}): Transport {
  const { session } = deps;

  const playPause = button('', () => session.togglePause(), { class: 'tbtn tbtn--play' });

  const peek = button(glyph('eye'), () => {}, {
    class: 'tbtn',
    title: 'Hold to see the whole picture',
    attrs: { 'aria-label': 'Peek — hold to see the whole picture' },
  });

  // Hold-to-peek, by pointer or by keyboard.
  const offPeek = [
    on(peek, 'pointerdown', () => deps.onPeek(true)),
    on(peek, 'pointerup', () => deps.onPeek(false)),
    on(peek, 'pointerleave', () => deps.onPeek(false)),
    on(peek, 'keydown', (e: KeyboardEvent) => {
      if (e.key === ' ' || e.key === 'Enter') deps.onPeek(true);
    }),
    on(peek, 'keyup', () => deps.onPeek(false)),
    on(peek, 'blur', () => deps.onPeek(false)),
  ];

  const previous = button(glyph('prev'), () => session.goToStage(session.stageIndex - 1), {
    class: 'tbtn',
    title: 'Previous round',
    attrs: { 'aria-label': 'Previous round' },
  });

  const next = button(glyph('next'), () => session.goToStage(session.stageIndex + 1), {
    class: 'tbtn',
    title: 'Next round',
    attrs: { 'aria-label': 'Next round' },
  });

  const reset = button(glyph('reset'), () => session.resetStage(), {
    class: 'tbtn',
    title: 'Restart this round',
    attrs: { 'aria-label': 'Restart this round' },
  });

  // Authoring is a loop — play it, see what's wrong, fix it, play it again —
  // so the way back into the editor belongs next to the transport rather than
  // behind Settings. The game stays alive across the trip.
  const edit = button(glyph('edit'), () => deps.onEdit(), {
    class: 'tbtn',
    title: 'Edit this round',
    attrs: { 'aria-label': 'Edit this round' },
  });

  const root = el(
    'div',
    { class: 'transport', attrs: { role: 'toolbar', 'aria-label': 'Playback' } },
    [peek, previous, playPause, next, reset, el('span', { class: 'transport__sep' }), edit],
  );

  return {
    el: root,

    sync() {
      const paused = session.paused;
      playPause.replaceChildren(glyph(paused ? 'play' : 'pause'));
      playPause.title = paused ? 'Resume' : 'Pause';
      playPause.setAttribute('aria-label', paused ? 'Resume' : 'Pause');
      playPause.classList.toggle('is-paused', paused);

      previous.disabled = !session.hasPreviousStage;
      next.disabled = !session.hasNextStage;
    },

    dispose() {
      for (const off of offPeek) off();
      root.remove();
    },
  };
}

/**
 * Inline SVG rather than glyph characters: ▶ and ❚❚ render at wildly different
 * weights across platforms, and these sit next to each other.
 */
function glyph(name: 'play' | 'pause' | 'prev' | 'next' | 'reset' | 'eye' | 'edit'): SVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.classList.add('tbtn__icon');

  for (const d of PATHS[name]) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

const PATHS: Record<string, string[]> = {
  play: ['M8 5.5v13l11-6.5z'],
  pause: ['M8 5h3.2v14H8z', 'M12.8 5H16v14h-3.2z'],
  prev: ['M6 5h2.6v14H6z', 'M19 5.5v13l-9.5-6.5z'],
  next: ['M15.4 5H18v14h-2.6z', 'M5 5.5v13L14.5 12z'],
  reset: [
    'M12 6V3.2L7.8 6.6 12 10V7.4a4.6 4.6 0 1 1-4.6 4.6H5.9A6.1 6.1 0 1 0 12 6z',
  ],
  eye: [
    'M12 5.5C7.2 5.5 3.3 8.6 2 12c1.3 3.4 5.2 6.5 10 6.5s8.7-3.1 10-6.5c-1.3-3.4-5.2-6.5-10-6.5zm0 11a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9z',
    'M12 9.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2z',
  ],
  edit: [
    'M4 16.4V20h3.6L18.1 9.5l-3.6-3.6L4 16.4z',
    'M20.7 6.6a1 1 0 0 0 0-1.4l-1.9-1.9a1 1 0 0 0-1.4 0L15.7 4.7l3.6 3.6 1.4-1.7z',
  ],
};

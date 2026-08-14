import type { Rect, Stage } from '../core/types.ts';
import { isStickerStage } from '../core/types.ts';
import type { RevealFrame, RevealStrategy } from '../reveal/types.ts';
import { el, prefersReducedMotion } from './dom.ts';
import { createStickerLayer, type StickerLayer } from './stickers.ts';

/**
 * The entire graphics engine: a `transform` on an `<img>` inside an
 * `overflow: hidden` box.
 *
 * ## The transform
 *
 * The frame is sized to the image's own aspect ratio, so the image exactly
 * fills it and normalised image coordinates map straight onto frame
 * coordinates. To make crop rect `c` fill the frame:
 *
 *     s     = 1 / c.w
 *     origin= (cx, cy)                       // the crop's centre
 *     shift = (0.5 - cx, 0.5 - cy)           // centre-of-crop → centre-of-frame
 *     transform: translate(shift) scale(s)
 *
 * CSS applies a transform list about the origin as `O + M·(P − O)`, and here
 * `M·(P − O) = shift + s·(P − O)`. Substituting the crop's left edge
 * `P.x = (cx − c.w/2)·W` gives `final.x = 0`; the right edge gives `W`. The
 * vertical axis works out identically because the frame's aspect equals the
 * image's, which forces `c.h === c.w` — an invariant the pack validator
 * enforces and the editor's cropper maintains.
 *
 * Percentage translations resolve against the element's own border box, which
 * is the frame, so the whole thing is resolution-independent — no pixel
 * measurements, no ResizeObserver, no re-render on resize.
 */

export type StageView = {
  readonly el: HTMLElement;
  setStage(stage: Stage | null, url: string | null, stickerUrl?: string | null): Promise<void>;
  /** `p ∈ [0,1]`. The only way the picture ever changes. */
  renderAt(p: number): void;
  /** The masks on a sticker round. Inert on a zoom stage. */
  readonly stickers: StickerLayer;
  /** Hold to peek at the full image; restores the last frame on release. */
  setPeek(on: boolean): void;
  setPaused(on: boolean): void;
  setFlash(kind: 'correct' | 'incorrect' | null): void;
  /** Reveals the answer to assistive tech once the stage is over. */
  setAnswerLabel(answer: string | null): void;
  destroy(): void;
};

/** Reduced motion: discrete jumps instead of a continuous pull-back. */
const REDUCED_MOTION_STEPS = 10;

/**
 * The mapping, in one place. The editor's live preview uses it too, so the
 * frame an author composes is the frame a player sees, by construction rather
 * than by two implementations agreeing.
 */
export function cropTransform(crop: Rect): { origin: string; transform: string } {
  const cx = crop.x + crop.w / 2;
  const cy = crop.y + crop.h / 2;
  const scale = 1 / Math.max(crop.w, 0.0001);
  return {
    origin: `${cx * 100}% ${cy * 100}%`,
    transform: `translate(${(0.5 - cx) * 100}%, ${(0.5 - cy) * 100}%) scale(${scale})`,
  };
}

export function createStageView(reveal: RevealStrategy): StageView {
  const img = el('img', {
    class: 'stage__img',
    attrs: { alt: 'A photograph, shown zoomed in', draggable: false, decoding: 'async' },
  });
  const stickers = createStickerLayer();
  const frame = el('div', { class: 'stage__frame' }, [img, stickers.el]);
  const root = el('div', { class: 'stage' }, [frame]);

  let stage: Stage | null = null;
  let lastP = 0;
  let peeking = false;

  /** The whole photograph, untransformed. */
  const WHOLE: Rect = { x: 0, y: 0, w: 1, h: 1 };

  function paint(frameSpec: RevealFrame): void {
    const { origin, transform } = cropTransform(frameSpec.crop);
    img.style.transformOrigin = origin;
    img.style.transform = transform;
    img.style.filter = frameSpec.filter ?? '';
  }

  function renderAt(p: number): void {
    lastP = p;
    if (peeking || !stage) return;

    // A sticker round hides faces, not framing: the photo is shown whole for
    // the entire stage and the reveal strategy is never consulted. Time still
    // matters — it drives the falling score — it just isn't what's revealed.
    if (isStickerStage(stage)) {
      paint({ crop: WHOLE });
      return;
    }

    const stepped = prefersReducedMotion()
      ? Math.round(p * REDUCED_MOTION_STEPS) / REDUCED_MOTION_STEPS
      : p;
    paint(reveal.frameAt(stepped, stage));
  }

  return {
    el: root,

    stickers,

    async setStage(next, url, stickerUrl) {
      stage = next;
      root.classList.toggle('is-empty', !next || !url);
      peeking = false;
      root.classList.remove('is-peeking', 'is-paused', 'is-correct', 'is-incorrect', 'is-unmasked');

      const masked = isStickerStage(next);
      root.classList.toggle('stage--stickers', masked);
      stickers.setFaces(masked ? next!.faces : [], stickerUrl);
      img.setAttribute('alt', masked ? 'A photograph with every face covered' : 'A photograph, shown zoomed in');

      if (!next || !url) {
        img.removeAttribute('src');
        return;
      }

      img.src = url;
      try {
        await img.decode();
      } catch {
        // Some browsers reject decode() for SVG blobs; the load event is enough.
        await new Promise<void>((resolve) => {
          if (img.complete) return resolve();
          img.onload = () => resolve();
          img.onerror = () => resolve();
        });
      }

      const aspect = (img.naturalWidth || 4) / (img.naturalHeight || 3);
      frame.style.setProperty('--frame-aspect', String(aspect));
      renderAt(0);
    },

    renderAt,

    setPeek(on) {
      if (peeking === on) return;
      peeking = on;
      root.classList.toggle('is-peeking', on);

      // "Show me what's hidden" means the stickers on a sticker stage, since
      // the framing is already the whole photograph.
      if (isStickerStage(stage)) {
        root.classList.toggle('is-unmasked', on);
        peeking = false; // nothing to restore; renderAt stays authoritative
        return;
      }

      if (on) paint({ crop: WHOLE });
      else renderAt(lastP);
    },

    setPaused(on) {
      root.classList.toggle('is-paused', on);
    },

    setFlash(kind) {
      root.classList.toggle('is-correct', kind === 'correct');
      root.classList.toggle('is-incorrect', kind === 'incorrect');
    },

    setAnswerLabel(answer) {
      img.setAttribute(
        'alt',
        answer ? `The photograph was: ${answer}` : 'A photograph, shown zoomed in',
      );
    },

    destroy() {
      stickers.destroy();
      root.remove();
    },
  };
}

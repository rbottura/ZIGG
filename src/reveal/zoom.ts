import type { Easing, Rect, Stage } from '../core/types.ts';
import type { RevealFrame, RevealStrategy } from './types.ts';

/**
 * Interpolates `stage.startCrop` → the whole image.
 *
 * Two easings, both of which land exactly on `{0,0,1,1}` at `p = 1`:
 *
 *   linear — `w = w0 + (1 - w0) * p`
 *            The crop rectangle grows at a constant rate. This is what the
 *            brief asked for and it is the default.
 *
 *   log    — `w = w0 ** (1 - p)`, i.e. `s = s0 ** (1 - p)`
 *            The *scale* decays geometrically, which is how zoom is actually
 *            perceived. Linear rockets away in the first second and crawls for
 *            the last ten; log holds a steady apparent speed throughout. Try
 *            both from the debug bar — log is almost certainly what "pulls
 *            back steadily" was meant to describe.
 *
 * The crop centre travels toward the image centre and is clamped so the frame
 * never leaves the image, which produces a free pan when the start crop sits
 * near an edge.
 */
export function zoomReveal(easing: () => Easing = () => 'linear'): RevealStrategy {
  return {
    id: 'zoom',
    frameAt(p: number, stage: Stage): RevealFrame {
      const progress = clamp01(p);
      const start = stage.startCrop;
      const mode = easing();

      const w = grow(clampSize(start.w), progress, mode);
      const h = grow(clampSize(start.h), progress, mode);

      const cx = travel(start.x + start.w / 2, progress, w);
      const cy = travel(start.y + start.h / 2, progress, h);

      const crop: Rect = { x: cx - w / 2, y: cy - h / 2, w, h };
      return { crop };
    },
  };
}

/** A dimension from `d0` at p=0 to exactly 1 at p=1. */
function grow(d0: number, p: number, easing: Easing): number {
  return easing === 'log' ? d0 ** (1 - p) : d0 + (1 - d0) * p;
}

/** Centre coordinate: lerp toward 0.5, then keep the frame inside the image. */
function travel(c0: number, p: number, size: number): number {
  const target = c0 + (0.5 - c0) * p;
  const half = size / 2;
  return Math.min(Math.max(target, half), 1 - half);
}

function clampSize(d: number): number {
  // A zero-width crop means an infinite scale; a >1 crop means we start
  // already zoomed out. Neither should crash a session over a bad pack.
  return Math.min(Math.max(d, 0.005), 1);
}

function clamp01(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

import type { Face } from '../core/types.ts';
import { el } from './dom.ts';

/**
 * The masks on a sticker round.
 *
 * These live inside `.stage__frame`, the same box the photograph fills, so a
 * face rect in normalised image coordinates is just a percentage offset — the
 * identical coordinate space `cropTransform` works in, minus the transform.
 * That is why a sticker stage renders the identity crop and nothing else: with
 * no `scale()` on the image, image coordinates and frame coordinates are the
 * same thing, and a sticker sits exactly where the author drew it at any
 * window size.
 *
 * A peeled sticker is not removed. It stays in the DOM at zero opacity so the
 * name underneath keeps its slot for assistive tech, and so the transition has
 * something to run on.
 */

export type StickerLayer = {
  readonly el: HTMLElement;
  /** `fillUrl` is the stage's sticker graphic; without one the tiles are numbered. */
  setFaces(faces: readonly Face[], fillUrl?: string | null): void;
  /** Peel one. Idempotent, so a replayed event can't double-animate. */
  peel(faceId: string): void;
  /** The end-of-stage payoff: everything still masked comes off together. */
  peelAll(): void;
  /** Re-mask everything, for a stage reset or a fresh stage. */
  reset(): void;
  destroy(): void;
};

export function createStickerLayer(): StickerLayer {
  const root = el('div', { class: 'stickers', attrs: { 'aria-hidden': 'true' } });
  const nodes = new Map<string, HTMLElement>();

  return {
    el: root,

    setFaces(faces, fillUrl) {
      root.replaceChildren();
      nodes.clear();
      root.classList.toggle('is-active', faces.length > 0);

      faces.forEach((face, i) => {
        const sticker = el('div', {
          class: `sticker${fillUrl ? ' sticker--art' : ''}`,
          style: {
            left: `${face.rect.x * 100}%`,
            top: `${face.rect.y * 100}%`,
            width: `${face.rect.w * 100}%`,
            height: `${face.rect.h * 100}%`,
            // Staggered so `peelAll` cascades instead of blinking off at once.
            '--peel-delay': `${i * 70}ms`,
            // `cover` rather than `fill`: a sticker box takes the face's aspect,
            // not the graphic's, and a stretched cartoon head looks broken.
            ...(fillUrl ? { 'background-image': `url("${fillUrl}")` } : {}),
          },
        }, [
          // The number is the fallback tile's whole content, and redundant
          // once there is art to look at.
          fillUrl ? null : el('span', { class: 'sticker__mark', text: String(i + 1) }),
        ]);
        nodes.set(face.id, sticker);
        root.appendChild(sticker);
      });
    },

    peel(faceId) {
      nodes.get(faceId)?.classList.add('is-peeled');
    },

    peelAll() {
      for (const node of nodes.values()) node.classList.add('is-peeled');
    },

    reset() {
      for (const node of nodes.values()) node.classList.remove('is-peeled');
    },

    destroy() {
      nodes.clear();
      root.remove();
    },
  };
}

import type { Rect } from '../core/types.ts';
import { el, on } from '../ui/dom.ts';
import { cropTransform } from '../ui/stage.ts';
import { normaliseCrop } from '../content/pack.ts';

export type Cropper = {
  readonly el: HTMLElement;
  setImage(url: string | null): Promise<void>;
  setCrop(crop: Rect): void;
  getCrop(): Rect;
  destroy(): void;
};

/**
 * §15's one editor feature that must be good: drag a rectangle over the image
 * to set `startCrop`, with a live preview of what the player sees at maximum
 * zoom. Authoring is guesswork without the preview.
 *
 * The rectangle is constrained to the stage container's aspect. Because the
 * container is sized to the image's own aspect, that constraint is exactly
 * "square in normalised coordinates" — see `Rect` in `core/types.ts`. The
 * preview reuses `cropTransform`, so it cannot drift from the player's view.
 */
export function createCropper(onChange: (crop: Rect) => void): Cropper {
  let crop: Rect = { x: 0.44, y: 0.44, w: 0.12, h: 0.12 };
  let aspect = 4 / 3;

  const image = el('img', {
    class: 'cropper__img',
    attrs: { alt: 'Source image', draggable: false },
  });
  const rect = el('div', { class: 'cropper__rect' });
  const canvas = el('div', { class: 'cropper__canvas' }, [image, rect]);

  const previewImg = el('img', {
    class: 'stage__img',
    attrs: { alt: 'What the player sees first', draggable: false },
  });
  const previewFrame = el('div', { class: 'stage__frame' }, [previewImg]);
  const preview = el('div', { class: 'stage cropper__preview' }, [previewFrame]);

  const size = el('input', {
    class: 'range',
    type: 'range',
    attrs: { min: '3', max: '60', step: '1', 'aria-label': 'Starting zoom' },
  }) as HTMLInputElement;

  const readout = el('span', { class: 'mono faint' });

  function paint(): void {
    rect.style.left = `${crop.x * 100}%`;
    rect.style.top = `${crop.y * 100}%`;
    rect.style.width = `${crop.w * 100}%`;
    rect.style.height = `${crop.h * 100}%`;

    const { origin, transform } = cropTransform(crop);
    previewImg.style.transformOrigin = origin;
    previewImg.style.transform = transform;

    size.value = String(Math.round(crop.w * 100));
    readout.textContent = `${(1 / crop.w).toFixed(1)}× · ${Math.round(crop.w * 100)}% of the frame`;
  }

  function update(next: Rect, notify = true): void {
    crop = normaliseCrop(next);
    paint();
    if (notify) onChange(crop);
  }

  function pointAt(event: PointerEvent): { u: number; v: number } {
    const box = canvas.getBoundingClientRect();
    return {
      u: clamp01((event.clientX - box.left) / box.width),
      v: clamp01((event.clientY - box.top) / box.height),
    };
  }

  let mode: 'none' | 'draw' | 'move' = 'none';
  let anchor = { u: 0, v: 0 };
  let grabbed = { du: 0, dv: 0 };

  const offs = [
    on(canvas, 'pointerdown', (event: PointerEvent) => {
      if (!image.getAttribute('src')) return;
      const { u, v } = pointAt(event);
      canvas.setPointerCapture(event.pointerId);
      const inside =
        u >= crop.x && u <= crop.x + crop.w && v >= crop.y && v <= crop.y + crop.h;
      if (inside) {
        mode = 'move';
        grabbed = { du: u - crop.x, dv: v - crop.y };
      } else {
        mode = 'draw';
        anchor = { u, v };
        update({ x: u, y: v, w: 0.03, h: 0.03 });
      }
      event.preventDefault();
    }),

    on(canvas, 'pointermove', (event: PointerEvent) => {
      if (mode === 'none') return;
      const { u, v } = pointAt(event);
      if (mode === 'move') {
        update({ ...crop, x: u - grabbed.du, y: v - grabbed.dv });
        return;
      }
      // Square in normalised space keeps the crop at the image's pixel aspect.
      const side = Math.max(Math.abs(u - anchor.u), Math.abs(v - anchor.v), 0.02);
      update({
        x: u < anchor.u ? anchor.u - side : anchor.u,
        y: v < anchor.v ? anchor.v - side : anchor.v,
        w: side,
        h: side,
      });
    }),

    on(canvas, 'pointerup', () => {
      mode = 'none';
    }),
    on(canvas, 'pointercancel', () => {
      mode = 'none';
    }),

    on(size, 'input', () => {
      const side = Number(size.value) / 100;
      const cx = crop.x + crop.w / 2;
      const cy = crop.y + crop.h / 2;
      update({ x: cx - side / 2, y: cy - side / 2, w: side, h: side });
    }),

    // Keyboard-operable, like everything else.
    on(canvas, 'keydown', (event: KeyboardEvent) => {
      const step = event.shiftKey ? 0.05 : 0.01;
      const moves: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      };
      const move = moves[event.key];
      if (!move) return;
      event.preventDefault();
      update({ ...crop, x: crop.x + move[0], y: crop.y + move[1] });
    }),
  ];

  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute('aria-label', 'Drag to set the starting crop; arrow keys nudge it');

  const root = el('div', { class: 'cropper' }, [
    el('div', { class: 'cropper__main' }, [canvas]),
    el('div', { class: 'cropper__side' }, [
      el('span', { class: 'eyebrow', text: 'First frame' }),
      preview,
      el('label', { class: 'field' }, [el('span', { text: 'Starting zoom' }), size]),
      readout,
      el('p', { class: 'faint', text: 'Drag on the image to draw a crop, or drag the box to move it.' }),
    ]),
  ]);

  paint();

  return {
    el: root,

    async setImage(url) {
      if (!url) {
        image.removeAttribute('src');
        previewImg.removeAttribute('src');
        canvas.style.setProperty('--frame-aspect', String(aspect));
        return;
      }
      image.src = url;
      previewImg.src = url;
      try {
        await image.decode();
      } catch {
        await new Promise<void>((resolve) => {
          image.onload = () => resolve();
          image.onerror = () => resolve();
        });
      }
      aspect = (image.naturalWidth || 4) / (image.naturalHeight || 3);
      // Set on the preview container as well as the frame: the container's own
      // aspect-ratio reads the variable, and custom properties inherit down.
      for (const node of [canvas, preview, previewFrame]) {
        node.style.setProperty('--frame-aspect', String(aspect));
      }
      paint();
    },

    setCrop(next) {
      update(next, false);
    },

    getCrop() {
      return crop;
    },

    destroy() {
      for (const off of offs) off();
      root.remove();
    },
  };
}

function clamp01(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

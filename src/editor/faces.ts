/**
 * Placing the stickers.
 *
 * The sibling of `cropper.ts`, and deliberately not the same component: a crop
 * is one square-in-normalised-space rectangle that the renderer scales by, and
 * a face box is one of many free-aspect rectangles that nothing scales by.
 * Sharing the drag maths would mean sharing the square constraint, which is
 * exactly wrong for heads.
 *
 * The preview is the live thing here, the way the crop preview is in
 * `cropper.ts`: boxes are drawn filled, so the author sees what the player will
 * see rather than an outline over a face they can still read.
 */

import type { Face } from '../core/types.ts';
import { uid } from '../core/id.ts';
import { button, clear, el, on } from '../ui/dom.ts';
import { createFace, normaliseFaceRect } from '../content/pack.ts';
import { ambiguousTokens } from '../guess/faces.ts';

export type FacePlacer = {
  readonly el: HTMLElement;
  setImage(url: string | null): Promise<void>;
  setFaces(faces: Face[]): void;
  destroy(): void;
};

/** Below this a drag is a click, not an attempt to draw a box. */
const MIN_DRAG = 0.015;

export function createFacePlacer(onChange: (faces: Face[]) => void): FacePlacer {
  let faces: Face[] = [];
  let selectedId: string | null = null;

  const image = el('img', { class: 'placer__img', attrs: { alt: 'Source image', draggable: false } });
  const boxes = el('div', { class: 'placer__boxes' });
  const canvas = el('div', { class: 'placer__canvas' }, [image, boxes]);
  const fields = el('div', { class: 'placer__fields' });
  const warning = el('div', { class: 'stack' });

  function commit(): void {
    onChange(faces);
    paint();
  }

  // --- Painting ------------------------------------------------------------

  function paint(): void {
    clear(boxes);

    faces.forEach((face, i) => {
      const node = el(
        'div',
        {
          class: `placer__box${face.id === selectedId ? ' is-selected' : ''}${face.name ? '' : ' is-unnamed'}`,
          style: {
            left: `${face.rect.x * 100}%`,
            top: `${face.rect.y * 100}%`,
            width: `${face.rect.w * 100}%`,
            height: `${face.rect.h * 100}%`,
          },
          attrs: { 'data-face': face.id },
        },
        [
          el('span', { class: 'placer__label', text: face.name || `${i + 1}` }),
          el('span', { class: 'placer__grip', attrs: { 'data-grip': face.id } }),
        ],
      );
      boxes.appendChild(node);
    });

    renderFields();
    renderWarning();
  }

  function renderWarning(): void {
    clear(warning);

    const unnamed = faces.filter((f) => !f.name).length;
    if (unnamed > 0) {
      warning.appendChild(
        el('div', {
          class: 'notice notice--warn',
          text: `${unnamed} sticker${unnamed === 1 ? '' : 's'} still ${unnamed === 1 ? 'has' : 'have'} no name.`,
        }),
      );
    }

    // The player can name someone with one word only when that word belongs to
    // exactly one face, so the author needs to know when it doesn't.
    const clashes = ambiguousTokens(faces);
    if (clashes.length > 0) {
      warning.appendChild(
        el('div', {
          class: 'notice',
          text: `Shared between two or more people, so it won't be accepted on its own: ${clashes.join(', ')}.`,
        }),
      );
    }
  }

  function renderFields(): void {
    clear(fields);

    if (faces.length === 0) {
      fields.appendChild(
        el('p', { class: 'faint', text: 'Drag a box over each face, then type who it is.' }),
      );
      return;
    }

    faces.forEach((face, i) => {
      const name = el('input', {
        class: 'input',
        value: face.name,
        placeholder: 'Who is this?',
        attrs: { 'aria-label': `Name for sticker ${i + 1}` },
      }) as HTMLInputElement;
      name.addEventListener('change', () => {
        face.name = name.value.trim();
        commit();
      });
      name.addEventListener('focus', () => {
        selectedId = face.id;
        paint();
      });

      const aliases = el('input', {
        class: 'input',
        value: face.aliases.join(', '),
        placeholder: 'Nicknames, surname alone…',
        attrs: { 'aria-label': `Aliases for sticker ${i + 1}` },
      }) as HTMLInputElement;
      aliases.addEventListener('change', () => {
        face.aliases = aliases.value.split(',').map((s) => s.trim()).filter(Boolean);
        commit();
      });

      fields.appendChild(
        el('div', { class: `placer__row${face.id === selectedId ? ' is-selected' : ''}` }, [
          el('span', { class: 'placer__n', text: String(i + 1) }),
          el('div', { class: 'placer__inputs' }, [name, aliases]),
          button('✕', () => {
            faces = faces.filter((f) => f.id !== face.id);
            if (selectedId === face.id) selectedId = null;
            commit();
          }, { class: 'btn--quiet', attrs: { 'aria-label': `Delete sticker ${i + 1}` } }),
        ]),
      );
    });
  }

  // --- Dragging ------------------------------------------------------------

  function pointAt(event: PointerEvent): { u: number; v: number } {
    const box = canvas.getBoundingClientRect();
    return {
      u: clamp01((event.clientX - box.left) / box.width),
      v: clamp01((event.clientY - box.top) / box.height),
    };
  }

  type Mode =
    | { kind: 'none' }
    | { kind: 'draw'; anchor: { u: number; v: number } }
    | { kind: 'move'; grab: { du: number; dv: number } }
    | { kind: 'resize' };

  let mode: Mode = { kind: 'none' };

  function selected(): Face | undefined {
    return faces.find((f) => f.id === selectedId);
  }

  const offs = [
    on(canvas, 'pointerdown', (event: PointerEvent) => {
      if (!image.getAttribute('src')) return;
      const target = event.target as HTMLElement;
      const { u, v } = pointAt(event);
      canvas.setPointerCapture(event.pointerId);
      event.preventDefault();

      const gripId = target.dataset.grip;
      if (gripId) {
        selectedId = gripId;
        mode = { kind: 'resize' };
        paint();
        return;
      }

      const hitId = target.closest<HTMLElement>('.placer__box')?.dataset.face;
      if (hitId) {
        const face = faces.find((f) => f.id === hitId)!;
        selectedId = hitId;
        mode = { kind: 'move', grab: { du: u - face.rect.x, dv: v - face.rect.y } };
        paint();
        return;
      }

      // Empty canvas: start a new sticker where the drag began.
      const face = createFace({ id: uid('fc'), rect: { x: u, y: v, w: 0.02, h: 0.02 } });
      faces.push(face);
      selectedId = face.id;
      mode = { kind: 'draw', anchor: { u, v } };
      paint();
    }),

    on(canvas, 'pointermove', (event: PointerEvent) => {
      if (mode.kind === 'none') return;
      const face = selected();
      if (!face) return;
      const { u, v } = pointAt(event);

      if (mode.kind === 'move') {
        face.rect = normaliseFaceRect({
          ...face.rect,
          x: u - mode.grab.du,
          y: v - mode.grab.dv,
        });
      } else if (mode.kind === 'resize') {
        face.rect = normaliseFaceRect({
          ...face.rect,
          w: Math.max(u - face.rect.x, 0.02),
          h: Math.max(v - face.rect.y, 0.02),
        });
      } else {
        face.rect = normaliseFaceRect({
          x: Math.min(u, mode.anchor.u),
          y: Math.min(v, mode.anchor.v),
          w: Math.abs(u - mode.anchor.u),
          h: Math.abs(v - mode.anchor.v),
        });
      }
      paint();
    }),

    on(canvas, 'pointerup', () => {
      // A click on empty canvas leaves a speck behind; drop it rather than
      // making the author find and delete a 2%-wide sticker.
      if (mode.kind === 'draw') {
        const face = selected();
        if (face && (face.rect.w < MIN_DRAG || face.rect.h < MIN_DRAG)) {
          faces = faces.filter((f) => f.id !== face.id);
          selectedId = null;
        }
      }
      mode = { kind: 'none' };
      commit();
    }),

    on(canvas, 'pointercancel', () => {
      mode = { kind: 'none' };
    }),

    on(canvas, 'keydown', (event: KeyboardEvent) => {
      const face = selected();
      if (!face) return;

      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        faces = faces.filter((f) => f.id !== face.id);
        selectedId = null;
        commit();
        return;
      }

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
      // Alt turns the arrows into a resize, like most box editors.
      face.rect = event.altKey
        ? normaliseFaceRect({ ...face.rect, w: face.rect.w + move[0], h: face.rect.h + move[1] })
        : normaliseFaceRect({ ...face.rect, x: face.rect.x + move[0], y: face.rect.y + move[1] });
      commit();
    }),
  ];

  canvas.tabIndex = 0;
  canvas.setAttribute('role', 'application');
  canvas.setAttribute(
    'aria-label',
    'Drag over each face to cover it. Arrow keys nudge the selected sticker, Alt+arrows resize it, Delete removes it.',
  );

  const root = el('div', { class: 'placer' }, [
    el('div', { class: 'placer__main' }, [canvas]),
    el('div', { class: 'placer__side' }, [
      el('span', { class: 'eyebrow', text: 'Behind the stickers' }),
      fields,
      button('+ Add a sticker', () => {
        const face = createFace();
        faces.push(face);
        selectedId = face.id;
        commit();
      }, { class: 'btn--ghost btn--block' }),
      warning,
      el('p', {
        class: 'faint',
        text: 'A single word — a surname on its own — is accepted when only one person in the photo has it.',
      }),
    ]),
  ]);

  paint();

  return {
    el: root,

    async setImage(url) {
      if (!url) {
        image.removeAttribute('src');
        return;
      }
      image.src = url;
      try {
        await image.decode();
      } catch {
        await new Promise<void>((resolve) => {
          image.onload = () => resolve();
          image.onerror = () => resolve();
        });
      }
      const aspect = (image.naturalWidth || 4) / (image.naturalHeight || 3);
      canvas.style.setProperty('--frame-aspect', String(aspect));
    },

    setFaces(next) {
      faces = next;
      selectedId = null;
      paint();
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

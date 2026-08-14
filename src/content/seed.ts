/**
 * The seed pack: seven stages, installed on first load so the game is playable
 * before anyone opens the editor (§15).
 *
 * Hints are ordered easiest-last, so the first one to appear is a nudge and the
 * last is nearly a giveaway.
 */

import type { Pack, Rect, Stage } from '../core/types.ts';
import { images, kv, KEYS, packs } from './store.ts';
import { SEED_ART, SEED_ART_SIZE } from './seed-art.ts';
import { normaliseCrop } from './pack.ts';

export const SEED_PACK_ID = 'pack_seed_v1';

/** Centre + size → the square-in-normalised-space rect the renderer wants. */
function crop(cx: number, cy: number, size: number): Rect {
  return normaliseCrop({ x: cx - size / 2, y: cy - size / 2, w: size, h: size });
}

/**
 * Every seed stage is the original zoom round, so `kind` and `faces` are
 * filled in once below rather than repeated seven times.
 */
type SeedStage = Omit<Stage, 'kind' | 'faces'>;

const SEED_STAGES: SeedStage[] = [
  {
    id: 'st_seed_sunflower',
    imageId: 'img_seed_sunflower',
    startCrop: crop(0.44, 0.44, 0.15),
    revealDurationMs: 30_000,
    answer: 'Sunflower',
    aliases: ['Tournesol', 'Sun flower', 'Helianthus'],
    distractors: ['Dandelion', 'Marigold', 'Daisy', 'Chrysanthemum'],
    hints: [
      'Thousands of tiny parts, arranged in a spiral',
      'Young ones turn to follow something across the sky',
      'Van Gogh painted a whole series of them',
      'You can buy its seeds salted, in a bag',
      'A very tall flower, yellow, with a dark middle',
    ],
    credit: 'Drawn in code — src/content/seed-art.ts',
  },
  {
    id: 'st_seed_zebra',
    imageId: 'img_seed_zebra',
    startCrop: crop(0.3, 0.66, 0.16),
    revealDurationMs: 28_000,
    answer: 'Zebra',
    aliases: ['Zèbre', 'Zebre'],
    distractors: ['Okapi', 'Tiger', 'Giraffe', 'Antelope'],
    hints: [
      'No two are marked quite the same way',
      'It lives on African grassland',
      'The pattern may exist to confuse biting flies',
      'It is a striped animal, and it is not a cat',
      'Black and white, and closely related to a horse',
    ],
    credit: 'Drawn in code — src/content/seed-art.ts',
  },
  {
    id: 'st_seed_watermelon',
    imageId: 'img_seed_watermelon',
    startCrop: crop(0.42, 0.6, 0.15),
    revealDurationMs: 26_000,
    answer: 'Watermelon',
    aliases: ['Pastèque', 'Pasteque', 'Water melon'],
    distractors: ['Strawberry', 'Pomegranate', 'Papaya', 'Raspberry'],
    hints: [
      'Over ninety per cent of it is water',
      'It turns up at picnics, in slices',
      'A thick green rind, and you spit the black bits out',
      'It is a fruit, and a very large one',
      'Green stripes outside, bright red inside',
    ],
    credit: 'Drawn in code — src/content/seed-art.ts',
  },
  {
    id: 'st_seed_balloon',
    imageId: 'img_seed_balloon',
    startCrop: crop(0.56, 0.36, 0.14),
    revealDurationMs: 30_000,
    answer: 'Hot air balloon',
    aliases: ['Montgolfière', 'Montgolfiere', 'Balloon', 'Air balloon', 'Hotair balloon'],
    distractors: ['Parachute', 'Kite', 'Airship', 'Circus tent'],
    hints: [
      'It was the first way humans ever left the ground',
      'The Montgolfier brothers built one in 1783',
      'Passengers ride in a wicker basket',
      'It rises because the air inside it is hot',
      'A big striped envelope, drifting over a field at dawn',
    ],
    credit: 'Drawn in code — src/content/seed-art.ts',
  },
  {
    id: 'st_seed_lighthouse',
    imageId: 'img_seed_lighthouse',
    startCrop: crop(0.5, 0.26, 0.13),
    revealDurationMs: 32_000,
    answer: 'Lighthouse',
    aliases: ['Phare', 'Light house'],
    distractors: ['Windmill', 'Water tower', 'Church steeple', 'Grain silo'],
    hints: [
      'It does most of its work at night',
      'It stands where the land runs out',
      'Its lens is named after Augustin Fresnel',
      'It exists to warn ships away from rocks',
      'A tall red-and-white tower with a lamp on top',
    ],
    credit: 'Drawn in code — src/content/seed-art.ts',
  },
  {
    id: 'st_seed_peacock',
    imageId: 'img_seed_peacock',
    startCrop: crop(0.5, 0.38, 0.17),
    revealDurationMs: 30_000,
    answer: 'Peacock feather',
    aliases: ['Peacock', 'Paon', 'Plume de paon', 'Peacock plume', 'Peacock tail'],
    distractors: ['Butterfly wing', 'Fern frond', 'Palm leaf', 'Fish scales'],
    hints: [
      'Its colour comes from structure, not from pigment',
      'Only the male grows them',
      'Darwin said the sight of one made him feel sick',
      'It has an "eye" at the tip',
      'The bird it belongs to fans a hundred of them out at once',
    ],
    credit: 'Drawn in code — src/content/seed-art.ts',
  },
  {
    id: 'st_seed_pineapple',
    imageId: 'img_seed_pineapple',
    startCrop: crop(0.56, 0.68, 0.15),
    revealDurationMs: 28_000,
    answer: 'Pineapple',
    aliases: ['Ananas', 'Pine apple'],
    distractors: ['Artichoke', 'Dragon fruit', 'Pine cone', 'Durian'],
    hints: [
      'It takes about two years to grow a single one',
      'It is really many small fruits, fused together',
      'It was once carved into gateposts to signal hospitality',
      'It wears a spiky crown of leaves',
      'The controversial yellow one on a pizza',
    ],
    credit: 'Drawn in code — src/content/seed-art.ts',
  },
];

const STAGES: Stage[] = SEED_STAGES.map((stage) => ({ ...stage, kind: 'zoom', faces: [] }));

export const SEED_PACK: Pack = {
  id: SEED_PACK_ID,
  name: 'First Light — starter pack',
  version: 1,
  stages: STAGES,
};

/**
 * Rasterise an SVG to JPEG. A browser rasterises an SVG in an `<img>` at its
 * layout size, so a CSS-scaled SVG turns to mush at max zoom; a real raster
 * keeps sampling its decoded bitmap. If anything here fails we store the SVG
 * itself — a soft picture beats a missing one.
 */
async function rasterise(source: string, width: number, height: number): Promise<Blob> {
  const svgBlob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('no 2d context');
    ctx.drawImage(image, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.88),
    );
    if (!blob) throw new Error('toBlob returned null');
    return blob;
  } catch (err) {
    console.warn('[zigg] seed rasterisation failed, storing SVG:', err);
    return svgBlob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Draw and store any seed image that isn't already in the blob store. */
export async function ensureSeedImages(onProgress?: (done: number, total: number) => void): Promise<void> {
  const entries = Object.entries(SEED_ART);
  let done = 0;
  for (const [id, draw] of entries) {
    if (!(await images.has(id))) {
      await images.put(id, await rasterise(draw(), SEED_ART_SIZE.width, SEED_ART_SIZE.height));
    }
    onProgress?.(++done, entries.length);
  }
}

/**
 * Installs the seed pack once. If the user later deletes it, the `seeded` flag
 * keeps it deleted — but its images are re-drawn if a pack still references
 * them, so a purged blob store repairs itself.
 */
export async function ensureSeedPack(
  onProgress?: (done: number, total: number) => void,
): Promise<Pack | undefined> {
  const alreadySeeded = await kv.get<boolean>(KEYS.seeded, false);
  const existing = await packs.get(SEED_PACK_ID);

  if (alreadySeeded && !existing) return undefined;

  await ensureSeedImages(onProgress);

  if (!existing) {
    await packs.save(SEED_PACK);
    await kv.set(KEYS.seeded, true);
    return SEED_PACK;
  }
  return existing;
}

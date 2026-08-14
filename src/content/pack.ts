/**
 * Pack schema, validation, and the JSON export/import format.
 *
 * §5: "Validate packs on import. A stage with fewer than 3 distractors is
 * playable in duo but not carré — surface that in the editor rather than
 * crashing at runtime." So validation returns issues at two levels: errors
 * refuse the pack, warnings are shown next to the offending stage and let it
 * through.
 */

import type { Face, Pack, Rect, Stage, StageKind } from '../core/types.ts';
import { uid } from '../core/id.ts';
import { images } from './store.ts';

export type IssueLevel = 'error' | 'warning';

export type ValidationIssue = {
  level: IssueLevel;
  message: string;
  stageId?: string;
  stageIndex?: number;
};

export type ValidationResult = {
  ok: boolean;
  issues: ValidationIssue[];
  pack: Pack | null;
};

export type ValidateOptions = {
  /**
   * Whether an unfinished stage is fatal. Two callers, two answers.
   *
   * The editor's live panel is `strict` (the default): a stage with no answer
   * is red, because it is a thing the author must fix before anyone can play
   * the pack. That is a to-do list.
   *
   * **Import is not strict.** An unfinished stage in a file is a *draft*, and
   * refusing the whole file over it would throw away the evening's work that
   * produced it — which is exactly what a folder of `IMG_4823.JPG` bulk-added
   * and exported half-named will hand you. Structure is still enforced: what
   * relaxes is completeness, never whether the thing is a pack at all.
   */
  strict?: boolean;
};

export const MAX_HINTS = 5;
export const DEFAULT_REVEAL_MS = 30_000;
/**
 * What a sticker round's clock is set to the moment an author turns it on.
 * A minute, because these rounds are read-the-photo-and-think slow — the whole
 * reason they default to untimed.
 */
export const DEFAULT_STICKER_LIMIT_MS = 60_000;
/** Beyond this an inlined export starts to hurt. §15 asks for a warning. */
export const EXPORT_SIZE_WARN_BYTES = 10 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------

export function createStage(overrides: Partial<Stage> = {}): Stage {
  return {
    id: uid('st'),
    imageId: '',
    kind: 'zoom',
    startCrop: { x: 0.4, y: 0.4, w: 0.12, h: 0.12 },
    revealDurationMs: DEFAULT_REVEAL_MS,
    answer: '',
    aliases: [],
    distractors: [],
    hints: [],
    faces: [],
    ...overrides,
  };
}

/** A new sticker sits mid-frame at a plausible head shape until it's dragged. */
export function createFace(overrides: Partial<Face> = {}): Face {
  return {
    id: uid('fc'),
    rect: { x: 0.42, y: 0.36, w: 0.16, h: 0.22 },
    name: '',
    aliases: [],
    ...overrides,
  };
}

export function createPack(name = 'Untitled pack'): Pack {
  return { id: uid('pk'), name, version: 1, stages: [] };
}

/**
 * The startCrop invariant (`w === h`) that `ui/stage.ts` relies on. The frame
 * is sized to the image's aspect, so a crop that preserves the image's pixel
 * aspect is square in normalised space. Anything else would render with the
 * vertical framing off, so it is coerced rather than rejected.
 */
export function normaliseCrop(crop: Rect): Rect {
  const size = clamp(Math.max(crop.w || 0.1, crop.h || 0.1), 0.02, 1);
  const x = clamp(crop.x, 0, 1 - size);
  const y = clamp(crop.y, 0, 1 - size);
  return { x, y, w: size, h: size };
}

/**
 * A face box, unlike a crop, keeps its aspect: nothing is scaled by it, it is
 * just a box drawn in the same normalised space, and heads are not square.
 * Both axes are clamped independently so a sticker can never hang off the
 * edge of the photograph.
 */
export function normaliseFaceRect(rect: Rect): Rect {
  const w = clamp(rect.w || 0.1, 0.02, 1);
  const h = clamp(rect.h || 0.1, 0.02, 1);
  return { x: clamp(rect.x, 0, 1 - w), y: clamp(rect.y, 0, 1 - h), w, h };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export function validatePack(input: unknown, options: ValidateOptions = {}): ValidationResult {
  const issues: ValidationIssue[] = [];
  const fail = (message: string): ValidationResult => {
    issues.push({ level: 'error', message });
    return { ok: false, issues, pack: null };
  };

  // Everything below that reports at this level is a thing the author can fix
  // in the editor. Everything that reports at `'error'` unconditionally means
  // the file is not a pack, and no amount of editing would make it one.
  const unfinished: IssueLevel = options.strict === false ? 'warning' : 'error';

  if (!isRecord(input)) return fail('Not an object.');
  if (input.version !== 1) return fail(`Unsupported pack version: ${String(input.version)}.`);
  if (typeof input.name !== 'string' || !input.name.trim()) return fail('Pack has no name.');
  if (!Array.isArray(input.stages)) return fail('Pack has no stages array.');
  if (input.stages.length === 0) issues.push({ level: 'warning', message: 'Pack has no stages.' });

  const stages: Stage[] = [];
  input.stages.forEach((raw: unknown, index: number) => {
    const at = (level: IssueLevel, message: string) =>
      issues.push({ level, message, stageIndex: index, stageId: isRecord(raw) ? String(raw.id ?? '') : '' });

    if (!isRecord(raw)) {
      at('error', `Stage ${index + 1} is not an object.`);
      return;
    }

    const kind: StageKind = raw.kind === 'stickers' ? 'stickers' : 'zoom';
    const stickers = kind === 'stickers';

    const answer = typeof raw.answer === 'string' ? raw.answer.trim() : '';
    if (!answer) {
      at(
        unfinished,
        stickers
          ? `Stage ${index + 1} has no caption. A sticker round still needs a title for the photo.`
          : `Stage ${index + 1} has no answer.`,
      );
    }
    if (typeof raw.imageId !== 'string' || !raw.imageId) {
      at(unfinished, `Stage ${index + 1} has no image.`);
    }

    const faces = parseFaces(raw.faces);
    const label = answer || `Stage ${index + 1}`;

    if (stickers) {
      if (faces.length === 0) {
        at(unfinished, `“${label}” is a sticker round with no faces on it — place at least one.`);
      }
      const unnamed = faces.filter((f) => !f.name).length;
      if (unnamed > 0) {
        at(unfinished, `“${label}” has ${unnamed} sticker${unnamed === 1 ? '' : 's'} with no name behind ${unnamed === 1 ? 'it' : 'them'}.`);
      }
      // Two identically-named faces make the answer ambiguous: naming one and
      // having the other stay masked reads as a bug to the player.
      const seen = new Map<string, number>();
      for (const face of faces) {
        const key = face.name.toLowerCase();
        if (key) seen.set(key, (seen.get(key) ?? 0) + 1);
      }
      for (const [name, count] of seen) {
        if (count > 1) at('warning', `“${label}” has ${count} faces named “${name}” — add aliases to tell them apart.`);
      }
    } else if (faces.length > 0) {
      at('warning', `“${label}” is a zoom stage, so its ${faces.length} face box${faces.length === 1 ? '' : 'es'} will not be shown.`);
    }

    // Distractors are still stored, but nothing reads them while duo and carré
    // are off the menu (`guess/index.ts`), so warning about their count would
    // be telling the author to fix something that cannot affect play.
    const distractors = toStringArray(raw.distractors);

    const hints = toStringArray(raw.hints);
    if (hints.length > MAX_HINTS) at('warning', `“${label}” has ${hints.length} hints; only the first ${MAX_HINTS} are used.`);

    const duration = Number(raw.revealDurationMs);
    // Only a zoom stage is played to this clock, so a sticker round missing it
    // is not worth a word — its own limit is `timeLimitMs`, and that one is
    // allowed to be absent.
    if (!stickers && (!Number.isFinite(duration) || duration <= 0)) {
      at('warning', `“${label}” has no reveal duration; defaulting to ${DEFAULT_REVEAL_MS / 1000}s.`);
    }

    // Absent, zero or junk all mean the same thing: no clock. Only a positive
    // number turns one on.
    const limit = Number(raw.timeLimitMs);
    const timed = stickers && Number.isFinite(limit) && limit > 0;

    const crop = isRecord(raw.startCrop) ? raw.startCrop : {};
    const rect = normaliseCrop({
      x: Number(crop.x) || 0,
      y: Number(crop.y) || 0,
      w: Number(crop.w) || 0.12,
      h: Number(crop.h) || 0.12,
    });
    // A sticker stage never zooms, so its startCrop is dead data and squaring
    // it silently is not worth a warning.
    if (!stickers && Number(crop.w) && Number(crop.h) && Math.abs(Number(crop.w) - Number(crop.h)) > 0.001) {
      at('warning', `“${label}” had a non-square crop; squared to keep the framing exact.`);
    }

    stages.push({
      id: typeof raw.id === 'string' && raw.id ? raw.id : uid('st'),
      imageId: String(raw.imageId ?? ''),
      kind,
      startCrop: rect,
      revealDurationMs: Number.isFinite(duration) && duration > 0 ? duration : DEFAULT_REVEAL_MS,
      answer,
      aliases: toStringArray(raw.aliases),
      distractors,
      hints: hints.slice(0, MAX_HINTS),
      faces,
      ...(timed ? { timeLimitMs: Math.round(limit) } : {}),
      ...(typeof raw.title === 'string' && raw.title.trim() ? { title: raw.title.trim() } : {}),
      ...(typeof raw.stickerImageId === 'string' && raw.stickerImageId
        ? { stickerImageId: raw.stickerImageId }
        : {}),
      ...(typeof raw.credit === 'string' && raw.credit ? { credit: raw.credit } : {}),
      ...(isRecord(raw.coords) && Number.isFinite(Number(raw.coords.lat))
        ? { coords: { lat: Number(raw.coords.lat), lng: Number(raw.coords.lng) } }
        : {}),
      ...(Number.isFinite(Number(raw.year)) && raw.year !== null && raw.year !== undefined && raw.year !== ''
        ? { year: Number(raw.year) }
        : {}),
    });
  });

  const ok = !issues.some((i) => i.level === 'error');
  return {
    ok,
    issues,
    pack: ok
      ? {
          id: typeof input.id === 'string' && input.id ? input.id : uid('pk'),
          name: input.name.trim(),
          version: 1,
          stages,
        }
      : null,
  };
}

/**
 * Which guess modes a stage can actually offer. Used by the editor.
 *
 * A sticker round offers none of them: the prompt is free text against the
 * face list, so the duo/carré/cash ladder never appears.
 */
export function stageCapabilities(stage: Stage): { duo: boolean; carre: boolean; cash: boolean } {
  if (stage.kind === 'stickers') return { duo: false, carre: false, cash: false };
  return {
    duo: stage.distractors.length >= 1,
    carre: stage.distractors.length >= 3,
    cash: true,
  };
}

// ---------------------------------------------------------------------------
// Export / import
// ---------------------------------------------------------------------------

export type PackFile = {
  format: 'zigg-pack';
  version: 1;
  pack: Pack;
  /** imageId → data URL. */
  images: Record<string, string>;
};

export async function exportPack(pack: Pack): Promise<{ file: PackFile; bytes: number; oversized: boolean }> {
  const inlined: Record<string, string> = {};
  // Sticker graphics are blobs like any photograph, and a pack that travelled
  // without them would arrive with every face covered by a numbered tile.
  const ids = [
    ...new Set(
      pack.stages.flatMap((s) => [s.imageId, s.stickerImageId ?? '']).filter(Boolean),
    ),
  ];

  for (const id of ids) {
    const blob = await images.get(id);
    if (blob) inlined[id] = await blobToDataUrl(blob);
  }

  const file: PackFile = { format: 'zigg-pack', version: 1, pack, images: inlined };
  const bytes = new Blob([JSON.stringify(file)]).size;
  return { file, bytes, oversized: bytes > EXPORT_SIZE_WARN_BYTES };
}

export async function importPackFile(raw: unknown): Promise<ValidationResult> {
  if (!isRecord(raw)) return { ok: false, issues: [{ level: 'error', message: 'Not a pack file.' }], pack: null };
  if (raw.format !== 'zigg-pack') {
    return { ok: false, issues: [{ level: 'error', message: 'Missing "zigg-pack" format marker.' }], pack: null };
  }

  // Not strict: a half-authored pack must survive its own export. Refusing to
  // re-import the file the editor just wrote is the worst outcome available —
  // it destroys work to enforce a to-do list.
  const result = validatePack(raw.pack, { strict: false });
  if (!result.ok || !result.pack) return result;

  const blobs = isRecord(raw.images) ? raw.images : {};
  for (const [id, dataUrl] of Object.entries(blobs)) {
    if (typeof dataUrl !== 'string') continue;
    try {
      await images.put(id, await dataUrlToBlob(dataUrl));
    } catch {
      result.issues.push({ level: 'warning', message: `Image ${id} could not be decoded.` });
    }
  }

  // A stage whose image never arrived would render a blank frame.
  for (const stage of result.pack.stages) {
    if (!(await images.has(stage.imageId))) {
      result.issues.push({ level: 'warning', stageId: stage.id, message: `“${stage.answer}” is missing its image.` });
    }
    if (stage.stickerImageId && !(await images.has(stage.stickerImageId))) {
      result.issues.push({
        level: 'warning',
        stageId: stage.id,
        message: `“${stage.answer}” is missing its sticker graphic; plain tiles will be used.`,
      });
      delete stage.stickerImageId;
    }
  }
  return result;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  // `fetch` on a data: URL is local — no network involved.
  return (await fetch(dataUrl)).blob();
}

// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((v) => String(v ?? '').trim()).filter(Boolean);
}

/**
 * Face boxes survive a malformed import as long as they carry a rectangle;
 * a missing name is reported by the caller rather than dropped here, so the
 * author can see which sticker needs filling in instead of losing it.
 */
function parseFaces(value: unknown): Face[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord).map((raw) => {
    const box = isRecord(raw.rect) ? raw.rect : {};
    return {
      id: typeof raw.id === 'string' && raw.id ? raw.id : uid('fc'),
      rect: normaliseFaceRect({
        x: Number(box.x) || 0,
        y: Number(box.y) || 0,
        w: Number(box.w) || 0.16,
        h: Number(box.h) || 0.22,
      }),
      name: typeof raw.name === 'string' ? raw.name.trim() : '',
      aliases: toStringArray(raw.aliases),
    };
  });
}

function clamp(n: number, min: number, max: number): number {
  return Number.isFinite(n) ? Math.min(Math.max(n, min), max) : min;
}

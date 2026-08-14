/**
 * Bulk image import: a folder of photographs in, a run of draft stages out.
 *
 * A pack is authored image-first — you have the pictures before you have the
 * answers — so clicking a file picker forty times is the editor's real cost.
 * Everything here is kept free of editor state and free of the DOM at module
 * scope, so the three rules that are easy to get wrong live in one readable
 * place and are checked by `npm test`:
 *
 *   - play order, which is array order, which is filename order;
 *   - what counts as an image when a folder picker hands over everything;
 *   - when a filename is worth trusting as an answer, and when it isn't.
 */

/** Longest edge, in pixels, for a downscaled import. */
export const IMPORT_MAX_EDGE = 1600;

/** Below this an image within `maxEdge` is stored exactly as it arrived. */
const REENCODE_MIN_BYTES = 800 * 1024;

/** `type` is empty for some formats on some platforms, so this is the fallback. */
const IMAGE_EXTENSIONS = /\.(jpe?g|png|gif|webp|avif|bmp|heic|heif)$/i;

/** The shape `pickImageFiles` actually reads. A `File` satisfies it. */
export type ImportFile = {
  name: string;
  type: string;
  /** Set by a directory picker; absent for a plain multi-select. */
  webkitRelativePath?: string;
};

export type Picked<T> = { files: T[]; skipped: number };

// ---------------------------------------------------------------------------
// Selection and order
// ---------------------------------------------------------------------------

/**
 * `numeric` is the whole point: a plain string sort puts `10.jpg` before
 * `2.jpg`, and array order *is* play order, so that would silently scramble
 * the run the author just spent an evening numbering.
 */
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/**
 * Sorted by path, so a directory picker's subfolders group together and stay
 * in the order they appear on disk rather than interleaving by filename.
 */
export function pickImageFiles<T extends ImportFile>(
  list: Iterable<T> | null | undefined,
): Picked<T> {
  const all = [...(list ?? [])];
  const files = all.filter(isImage);
  files.sort((a, b) => collator.compare(pathOf(a), pathOf(b)));
  return { files, skipped: all.length - files.length };
}

function pathOf(file: ImportFile): string {
  return file.webkitRelativePath || file.name;
}

/** A directory picker hands over everything: `.DS_Store`, `Thumbs.db`, sidecars. */
function isImage(file: ImportFile): boolean {
  if (file.type.startsWith('image/')) return true;
  return !file.type && IMAGE_EXTENSIONS.test(file.name);
}

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

/**
 * Filenames a camera, phone or screenshot key wrote. Matched only when what
 * follows is digits and punctuation, so `paris.jpg` survives `p` and
 * `pic-of-the-cathedral.jpg` survives `pic`.
 */
const CAMERA_PREFIX =
  /^(img|dsc|dscn|dscf|dji|pxl|mvimg|gopr|hpim|sam|sdc|p|photo|image|picture|pic|foto|scan|untitled|capture|screenshot|screen[ _-]?shot|whatsapp[ _-]?image|signal)(?=[\d\W_]|$)/i;

/** Filler that carries no answer: `Screenshot 2024-08-17 at 14.12.33`. */
const DATE_FILLER = /\b(at|on|am|pm|copy|edited|final|\d+)\b/gi;

/**
 * An answer guessed from a filename, or `''` when the filename is camera
 * output.
 *
 * Leaving it blank is the deliberate half. A stage whose answer is `Img 4823`
 * validates cleanly and ships broken; a stage with no answer at all is an
 * error the validation panel puts in front of the author. Guessing wrong is
 * worse than not guessing, so the bar for guessing is that the filename
 * contains a word somebody typed.
 */
export function answerFromFilename(filename: string): string {
  const base = filename
    .replace(/^.*[\\/]/, '') // a directory picker gives a relative path
    .replace(/\.[a-z0-9]+$/i, '');

  // An ordering prefix — `01-`, `007 ` — is scaffolding for the sort, not part
  // of the answer. Capped at three digits so `2001-a-space-odyssey` keeps its
  // year: a counter that reached four digits is not a pack anyone is authoring.
  const stripped = base.replace(/^\d{1,3}\s*[-_.)\]]\s*/, '').trim();
  const candidate = stripped || base.trim();

  if (looksLikeCameraOutput(candidate)) return '';

  const words = candidate.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!words) return '';
  return titleCase(words);
}

function looksLikeCameraOutput(value: string): boolean {
  const rest = value.replace(CAMERA_PREFIX, '').replace(DATE_FILLER, '');
  // Nothing left but separators and stray letters — no word to read.
  return !/[a-z]{2}/i.test(rest);
}

/** Words already carrying a capital are left alone: `McDonald`, `IBM`, `iPhone`. */
function titleCase(value: string): string {
  return value
    .split(' ')
    .map((word) => (/[A-Z]/.test(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)))
    .join(' ');
}

// ---------------------------------------------------------------------------
// Bytes
// ---------------------------------------------------------------------------

/**
 * Normalise one imported photograph.
 *
 * Bulk import is the moment a pack's weight is decided. Forty untouched phone
 * photographs are a couple of hundred megabytes in the blob store, and
 * `exportPack` inlines them as base64, which adds another third on top — so
 * the difference between downscaling here and not is the difference between a
 * pack that can be carried to another machine and one that can't.
 *
 * A file that is already small and already within `maxEdge` is returned
 * untouched; re-encoding it would cost quality and save nothing.
 */
export async function prepareImage(file: File, maxEdge: number | null): Promise<Blob> {
  if (!maxEdge) return file;

  let bitmap: ImageBitmap;
  try {
    // `from-image` bakes in the EXIF rotation phone photographs carry. Without
    // it, resizing through a canvas lands every portrait shot on its side —
    // the tag survives on the original file but not through `drawImage`.
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return file; // The decoder refused it (HEIC, usually). Keep the original.
  }

  try {
    const longest = Math.max(bitmap.width, bitmap.height);
    if (longest <= maxEdge && file.size < REENCODE_MIN_BYTES) return file;

    const scale = Math.min(1, maxEdge / longest);
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, width, height);

    // A stage photograph is drawn onto an opaque frame, so flattening any
    // alpha channel into JPEG costs nothing on screen and saves a great deal
    // on disk. If the encode somehow came out bigger, the original wins.
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.85),
    );
    return blob && blob.size < file.size ? blob : file;
  } catch {
    return file;
  } finally {
    bitmap.close();
  }
}

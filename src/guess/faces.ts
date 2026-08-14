/**
 * Naming the people behind the stickers.
 *
 * The zoom round matches one guess against one answer, so `matcher.ts` returns
 * a boolean. A sticker round matches one guess against a *set* of faces and
 * has to say which one was hit, so this returns the face — and distinguishes
 * "you already got that one" from "no", because silently ignoring a repeat
 * reads as a broken input box.
 *
 * Matching deliberately runs over every face, revealed or not. Uniqueness that
 * shifted as stickers came off would mean "Dupont" was ambiguous at the start
 * of the round and unambiguous later, which is impossible to explain to a room.
 */

import type { Face } from '../core/types.ts';
import type { FaceGuess, FaceMatcher } from './types.ts';
import { accepted, levenshtein, normalise } from './matcher.ts';

export type { FaceGuess } from './types.ts';

/**
 * Below this a token is noise — the particles in "van der Berg", and initials.
 * Short *whole* names ("Ada") still match exactly; this only gates the
 * one-word-of-a-longer-name shortcut.
 */
const MIN_TOKEN_LENGTH = 3;

/** Same threshold as the cash matcher: forgive a typo, don't merge two names. */
const FUZZY_MIN_LENGTH = 5;

export const matchFace: FaceMatcher = (
  input: string,
  faces: readonly Face[],
  named: ReadonlySet<string> = new Set(),
): FaceGuess => {
  const guess = normalise(input);
  if (!guess) return { kind: 'miss' };

  const settle = (face: Face | undefined): FaceGuess =>
    !face ? { kind: 'miss' } : named.has(face.id) ? { kind: 'repeat', face } : { kind: 'hit', face };

  // 1. The whole name, or one of its aliases, exactly.
  const exact = faces.find((face) => accepted(face.name, face.aliases).includes(guess));
  if (exact) return settle(exact);

  // 2. One word of a longer name — "Dupont" for "Marie Dupont" — but only when
  //    that word belongs to exactly one person in the photograph. This is the
  //    rule that makes the round playable: nobody recalls full names.
  if (!guess.includes(' ')) {
    const owners = faces.filter((face) => nameTokens(face).includes(guess));
    if (owners.length === 1) return settle(owners[0]);
    // Ambiguous on purpose: two Maries means "Marie" names neither.
    if (owners.length > 1) return { kind: 'miss' };
  }

  // 3. A typo in the full name, last so it can never beat an exact hit on
  //    somebody else.
  if (guess.length <= FUZZY_MIN_LENGTH) return { kind: 'miss' };
  const near = faces.find((face) =>
    accepted(face.name, face.aliases).some(
      (candidate) => candidate.length > FUZZY_MIN_LENGTH && levenshtein(guess, candidate) <= 1,
    ),
  );
  return settle(near);
};

/** Normalised words of the name itself; aliases are matched whole, in step 1. */
function nameTokens(face: Face): string[] {
  return normalise(face.name)
    .split(' ')
    .filter((token) => token.length >= MIN_TOKEN_LENGTH);
}

/** Author-facing: which single words are too ambiguous to be accepted. */
export function ambiguousTokens(faces: readonly Face[]): string[] {
  const counts = new Map<string, number>();
  for (const face of faces) {
    // A token repeated inside one name ("John John") is still one owner.
    for (const token of new Set(nameTokens(face))) {
      counts.set(token, (counts.get(token) ?? 0) + 1);
    }
  }
  return [...counts.entries()].filter(([, n]) => n > 1).map(([token]) => token);
}

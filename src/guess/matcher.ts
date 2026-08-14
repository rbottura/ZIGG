import type { Stage } from '../core/types.ts';

/**
 * Free-text answer normalisation for cash mode.
 *
 * lowercase → strip accents → strip punctuation → collapse whitespace → drop a
 * leading article, then compare against `answer` and every alias. Inputs over
 * five characters also match at a Levenshtein distance of 1, which forgives a
 * typo without letting "cat" match "bat".
 */

const LEADING_ARTICLES = new Set([
  // English
  'the', 'a', 'an',
  // French — the format this game comes from
  'le', 'la', 'les', 'l', 'un', 'une', 'des', 'du', 'de', 'd',
]);

const FUZZY_MIN_LENGTH = 5;

export function normalise(input: string): string {
  const flattened = input
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // combining marks
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = flattened.split(' ');
  if (words.length > 1 && LEADING_ARTICLES.has(words[0]!)) words.shift();
  return words.join(' ');
}

export function acceptedAnswers(stage: Stage): string[] {
  return accepted(stage.answer, stage.aliases);
}

/** The accepted set for any answer + aliases pair, normalised and de-blanked. */
export function accepted(answer: string, aliases: readonly string[] = []): string[] {
  return [answer, ...aliases].map(normalise).filter((s) => s.length > 0);
}

/**
 * The comparison itself, free of `Stage` so the sticker round can reuse it
 * against a face's name and aliases (`guess/faces.ts`).
 */
export function matchesAnswer(input: string, answer: string, aliases: readonly string[] = []): boolean {
  const guess = normalise(input);
  if (!guess) return false;

  const candidates = accepted(answer, aliases);
  if (candidates.includes(guess)) return true;

  if (guess.length <= FUZZY_MIN_LENGTH) return false;
  return candidates.some(
    (candidate) => candidate.length > FUZZY_MIN_LENGTH && levenshtein(guess, candidate) <= 1,
  );
}

export function matches(input: string, stage: Stage): boolean {
  return matchesAnswer(input, stage.answer, stage.aliases);
}

/** Standard DP with a rolling row, plus an early bail on hopeless lengths. */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > 1) return 2; // only ever compared to 1
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(
        current[j - 1]! + 1,
        previous[j]! + 1,
        previous[j - 1]! + cost,
      );
    }
    previous = current;
  }
  return previous[b.length]!;
}

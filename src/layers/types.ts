/**
 * Deferred (§13). Geo and timeline are the same shape: an extra sub-round
 * after the image is named, scored independently.
 *
 * `session.ts` consults the injected registry after a stage resolves and
 * awaits each applicable layer before advancing. The registry ships empty, so
 * that await is a no-op today. The only v1 obligation is that the editor
 * writes `coords` and `year`, so packs authored now aren't worthless when the
 * layers arrive.
 *
 * The interface itself lives in `core/types.ts` — `core/` may not import from
 * `layers/`, and `session.ts` needs the type. This file is where you add the
 * implementations.
 */
export type { GuessLayer, LayerResult } from '../core/types.ts';

import type { GuessLayer } from '../core/types.ts';

/** Ships empty. */
export const layerRegistry: GuessLayer[] = [];

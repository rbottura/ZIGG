export type BuzzEvent = {
  timestamp: number;
  source: 'keyboard' | 'network';
  /** Absent = ask who it was; present = skip attribution. */
  playerId?: string;
};

export interface BuzzSource {
  start(onBuzz: (event: BuzzEvent) => void): void;
  stop(): void;
}

/**
 * That optional `playerId` is the entire phone-mode seam. Keyboard buzzes
 * arrive anonymous and go through the attribution picker; a network source
 * would arrive already identified and skip straight to answering.
 * `session.ts` never learns which it is.
 */

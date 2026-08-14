/**
 * Pausable elapsed time on a rAF loop.
 *
 * Elapsed time is accumulated from frame deltas rather than read from a start
 * timestamp. That is what makes pause exact — a paused clock simply stops
 * accumulating, so it can never leak time — and it also means a backgrounded
 * tab (where rAF stops firing) freezes instead of jumping forward on return.
 */

type TickListener = (elapsedMs: number) => void;

export class Clock {
  private elapsedMs = 0;
  private running = false;
  private lastFrame = 0;
  private raf = 0;
  private listeners = new Set<TickListener>();
  private now: () => number;

  constructor(now: () => number = () => performance.now()) {
    this.now = now;
  }

  get elapsed(): number {
    return this.elapsedMs;
  }

  /** Seek. Used by the debug scrubber; safe while running or paused. */
  set elapsed(ms: number) {
    this.elapsedMs = Math.max(0, ms);
    this.notify();
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** Reset to zero and run. */
  start(): void {
    this.elapsedMs = 0;
    this.resume();
  }

  resume(): void {
    if (this.running) return;
    this.running = true;
    this.lastFrame = this.now();
    this.loop();
  }

  pause(): void {
    if (!this.running) return;
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /** Stop and rewind. */
  reset(): void {
    this.pause();
    this.elapsedMs = 0;
    this.notify();
  }

  onTick(fn: TickListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  dispose(): void {
    this.pause();
    this.listeners.clear();
  }

  private loop = (): void => {
    this.raf = requestAnimationFrame(() => {
      if (!this.running) return;
      const t = this.now();
      // Clamp the delta so a dropped frame or an alt-tab can't skip the reveal.
      this.elapsedMs += Math.min(t - this.lastFrame, 100);
      this.lastFrame = t;
      this.notify();
      this.loop();
    });
  };

  private notify(): void {
    for (const fn of [...this.listeners]) fn(this.elapsedMs);
  }
}

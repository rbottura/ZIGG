/** Tiny typed pub/sub. No dependencies, no wildcards, no async. */

type Listener<T> = (payload: T) => void;

export class Bus<M extends Record<string, unknown>> {
  private listeners = new Map<keyof M, Set<Listener<never>>>();

  on<K extends keyof M>(key: K, fn: Listener<M[K]>): () => void {
    let set = this.listeners.get(key);
    if (!set) {
      set = new Set();
      this.listeners.set(key, set);
    }
    set.add(fn as Listener<never>);
    return () => this.off(key, fn);
  }

  /** Fires once, then unsubscribes. */
  once<K extends keyof M>(key: K, fn: Listener<M[K]>): () => void {
    const off = this.on(key, (payload) => {
      off();
      fn(payload);
    });
    return off;
  }

  off<K extends keyof M>(key: K, fn: Listener<M[K]>): void {
    this.listeners.get(key)?.delete(fn as Listener<never>);
  }

  emit<K extends keyof M>(key: K, payload: M[K]): void {
    const set = this.listeners.get(key);
    if (!set) return;
    // Copy: a listener may unsubscribe itself (or others) mid-emit.
    for (const fn of [...set]) (fn as Listener<M[K]>)(payload);
  }

  clear(): void {
    this.listeners.clear();
  }
}

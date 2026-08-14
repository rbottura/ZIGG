/** Ids that are unique enough for a browser session and a JSON export. */

export function uid(prefix = ''): string {
  const c = globalThis.crypto;
  const raw =
    typeof c?.randomUUID === 'function'
      ? c.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return prefix ? `${prefix}_${raw}` : raw;
}

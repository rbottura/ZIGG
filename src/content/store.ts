/**
 * IndexedDB, hand-rolled. localStorage is too small for images.
 *
 * Three stores: `images` (Blob by id), `packs` (Pack by id), `kv` (roster,
 * settings, last-played pack). If IndexedDB is unavailable — private mode,
 * `file://`, a locked-down browser — everything falls back to memory so the
 * seed pack still plays; it just doesn't survive a reload.
 */

import type { Pack, Player, RulesConfig } from '../core/types.ts';

const DB_NAME = 'zigg';
const DB_VERSION = 1;
const STORES = ['images', 'packs', 'kv'] as const;
type StoreName = (typeof STORES)[number];

interface Backend {
  get<T>(store: StoreName, key: string): Promise<T | undefined>;
  put(store: StoreName, key: string, value: unknown): Promise<void>;
  delete(store: StoreName, key: string): Promise<void>;
  all<T>(store: StoreName): Promise<T[]>;
  keys(store: StoreName): Promise<string[]>;
}

// --- IndexedDB backend -----------------------------------------------------

function promisify<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      for (const name of STORES) {
        if (!request.result.objectStoreNames.contains(name)) {
          request.result.createObjectStore(name);
        }
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('indexeddb blocked'));
  });
}

function idbBackend(db: IDBDatabase): Backend {
  const run = <T>(
    store: StoreName,
    mode: IDBTransactionMode,
    fn: (s: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> => promisify(fn(db.transaction(store, mode).objectStore(store)));

  return {
    get: (store, key) => run(store, 'readonly', (s) => s.get(key)) as Promise<never>,
    put: async (store, key, value) => {
      await run(store, 'readwrite', (s) => s.put(value, key));
    },
    delete: async (store, key) => {
      await run(store, 'readwrite', (s) => s.delete(key));
    },
    all: (store) => run(store, 'readonly', (s) => s.getAll()) as Promise<never>,
    keys: async (store) =>
      (await run(store, 'readonly', (s) => s.getAllKeys())).map(String),
  };
}

// --- Memory backend --------------------------------------------------------

function memoryBackend(): Backend {
  const data = new Map<StoreName, Map<string, unknown>>(
    STORES.map((name) => [name, new Map()]),
  );
  const of = (store: StoreName) => data.get(store)!;
  return {
    get: async (store, key) => of(store).get(key) as never,
    put: async (store, key, value) => void of(store).set(key, value),
    delete: async (store, key) => void of(store).delete(key),
    all: async (store) => [...of(store).values()] as never,
    keys: async (store) => [...of(store).keys()],
  };
}

// --- Connection ------------------------------------------------------------

let backendPromise: Promise<Backend> | null = null;
export let usingMemoryFallback = false;

function backend(): Promise<Backend> {
  backendPromise ??= openDb()
    .then(idbBackend)
    .catch((err) => {
      console.warn('[zigg] IndexedDB unavailable, falling back to memory:', err);
      usingMemoryFallback = true;
      return memoryBackend();
    });
  return backendPromise;
}

// --- Images ----------------------------------------------------------------

const urlCache = new Map<string, string>();

export const images = {
  async put(id: string, blob: Blob): Promise<void> {
    const previous = urlCache.get(id);
    if (previous) {
      URL.revokeObjectURL(previous);
      urlCache.delete(id);
    }
    await (await backend()).put('images', id, blob);
  },

  async get(id: string): Promise<Blob | undefined> {
    return (await backend()).get<Blob>('images', id);
  },

  async has(id: string): Promise<boolean> {
    return (await images.get(id)) !== undefined;
  },

  /** Cached object URL. Stable across calls so `<img src>` doesn't thrash. */
  async url(id: string): Promise<string | undefined> {
    const cached = urlCache.get(id);
    if (cached) return cached;
    const blob = await images.get(id);
    if (!blob) return undefined;
    const url = URL.createObjectURL(blob);
    urlCache.set(id, url);
    return url;
  },

  async delete(id: string): Promise<void> {
    const url = urlCache.get(id);
    if (url) {
      URL.revokeObjectURL(url);
      urlCache.delete(id);
    }
    await (await backend()).delete('images', id);
  },

  async keys(): Promise<string[]> {
    return (await backend()).keys('images');
  },

  releaseUrls(): void {
    for (const url of urlCache.values()) URL.revokeObjectURL(url);
    urlCache.clear();
  },
};

// --- Packs -----------------------------------------------------------------

export const packs = {
  async list(): Promise<Pack[]> {
    return (await backend()).all<Pack>('packs');
  },
  async get(id: string): Promise<Pack | undefined> {
    return (await backend()).get<Pack>('packs', id);
  },
  async save(pack: Pack): Promise<void> {
    await (await backend()).put('packs', pack.id, pack);
  },
  async delete(id: string): Promise<void> {
    await (await backend()).delete('packs', id);
  },
};

// --- Key/value -------------------------------------------------------------

export const kv = {
  async get<T>(key: string, fallback: T): Promise<T> {
    const value = await (await backend()).get<T>('kv', key);
    return value === undefined ? fallback : value;
  },
  async set(key: string, value: unknown): Promise<void> {
    await (await backend()).put('kv', key, value);
  },
};

/** Named keys, so the strings live in one place. */
export const KEYS = {
  roster: 'roster',
  rules: 'rules',
  lastPackId: 'lastPackId',
  seeded: 'seeded:v1',
  theme: 'theme',
} as const;

export const roster = {
  load: () => kv.get<Player[]>(KEYS.roster, []),
  save: (players: Player[]) => kv.set(KEYS.roster, players),
};

export const settings = {
  loadRules: (fallback: RulesConfig) => kv.get<RulesConfig>(KEYS.rules, fallback),
  saveRules: (rules: RulesConfig) => kv.set(KEYS.rules, rules),
};

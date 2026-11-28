import { browserStorage as probeStorage, type StorageLike } from '../shared/storage.js';
export type { StorageLike };
/** The browser's localStorage, or null when it is blocked. */
export const browserStorage = (): StorageLike | null => probeStorage('dogejs.links.probe');
export interface SavedLink {
  id: string;
  /** "p" payment link, "t" tip page. */
  kind: 'p' | 't';
  /** Short label for the list. */
  title: string;
  /** The fragment, version prefix included, no "#". */
  fragment: string;
  created: number;
}

export const MAX_SAVED = 100;

function isSaved(v: unknown): v is SavedLink {
  if (!v || typeof v !== 'object') return false;
  const s = v as Record<string, unknown>;
  return (
    typeof s.id === 'string' && s.id.length <= 40 &&
    (s.kind === 'p' || s.kind === 't') &&
    typeof s.title === 'string' && s.title.length <= 200 &&
    typeof s.fragment === 'string' && /^\d{1,3}\.[A-Za-z0-9_-]{1,1800}$/.test(s.fragment) &&
    typeof s.created === 'number' && Number.isFinite(s.created)
  );
}

/**
 * "My links": kept in this browser only. Every storage call is guarded: when storage is missing, full or blocked,
 * the list keeps working from memory for this visit and `ok` turns false so the page can say it will not be kept.
 */
export class LinkStore {
  ok = true;
  private mem = new Map<string, string>();
  constructor(private readonly storage: StorageLike | null, private readonly key: string) {
    if (!storage) this.ok = false;
  }
  private read(): string | null {
    // What this visit wrote last is the truth, even when storage refused it.
    const m = this.mem.get(this.key);
    if (m !== undefined) return m;
    if (this.storage) {
      try {
        return this.storage.getItem(this.key);
      } catch {
        this.ok = false;
      }
    }
    return this.mem.get(this.key) ?? null;
  }
  list(): SavedLink[] {
    const t = this.read();
    if (t === null) return [];
    try {
      const v: unknown = JSON.parse(t);
      return Array.isArray(v) ? v.filter(isSaved) : [];
    } catch {
      return [];
    }
  }
  private save(items: SavedLink[]): boolean {
    const text = JSON.stringify(items.slice(0, MAX_SAVED));
    this.mem.set(this.key, text);
    if (!this.storage) return false;
    try {
      this.storage.setItem(this.key, text);
      return true;
    } catch {
      this.ok = false;
      return false;
    }
  }
  /** Adds a link at the top (a link with the same fragment replaces the old entry). Returns whether it was kept in storage. */
  add(item: SavedLink): boolean {
    const rest = this.list().filter((x) => x.id !== item.id && x.fragment !== item.fragment);
    return this.save([item, ...rest]);
  }
  remove(id: string): boolean {
    return this.save(this.list().filter((x) => x.id !== id));
  }
}

/** A short random id. */
export function newId(): string {
  const a = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(a);
  else for (let i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The visitor's choice about the free public service on payment and tip pages (on unless turned off). */
export const FREE_KEY = 'dogejs.links.free-service';
let freeMemory: boolean | undefined;
export function freeAllowed(storage: StorageLike | null = browserStorage()): boolean {
  if (freeMemory !== undefined) return freeMemory;
  try {
    return storage?.getItem(FREE_KEY) !== 'off';
  } catch {
    return true;
  }
}
export function setFreeAllowed(on: boolean, storage: StorageLike | null = browserStorage()): void {
  freeMemory = on;
  try {
    if (on) storage?.removeItem(FREE_KEY);
    else storage?.setItem(FREE_KEY, 'off');
  } catch {
    /* kept in memory for this visit */
  }
}

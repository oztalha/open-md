import { useStore } from "./store";
import { keyForDoc } from "./annotations";
import type { Doc } from "./types";

/**
 * The page a file was imported from (File → Import from Link…), kept whether
 * or not Publish updates that page, so Update from Page can pull it again.
 * `base` is the page's text as last brought into the file, for merging.
 */
export interface ImportSource {
  target: string;
  id: string;
  url: string;
  at: number;
  base?: string;
}

const STORAGE_KEY = "importSources";
// The text kept for merging; bigger pages merge as "replace" only.
const MAX_BASE = 400_000;

type Sources = Record<string, ImportSource>;

function load(): Sources {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Sources;
  } catch {
    return {};
  }
}

function save(sources: Sources): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sources));
  } catch {
    // Storage full: keep the links, drop the merge bases.
    const slim = Object.fromEntries(Object.entries(sources).map(([k, { base: _base, ...s }]) => [k, s]));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(slim));
  }
  useStore.getState().bumpPublished();
}

/** The page `doc` was imported from, if any. */
export function importSourceFor(doc: Doc | undefined): ImportSource | null {
  const key = keyForDoc(doc);
  return key ? (load()[key] ?? null) : null;
}

/** Remember that the file at `key` came from this page (with its text as `base`). */
export function setImportSource(key: string, source: Omit<ImportSource, "at">): void {
  const sources = load();
  const base = source.base && source.base.length <= MAX_BASE ? source.base : undefined;
  sources[key] = { ...source, base, at: Date.now() };
  save(sources);
}

/** A file was renamed (document keys): its import source follows it. */
export function moveImportSource(from: string, to: string): void {
  const sources = load();
  if (!sources[from]) return;
  sources[to] = sources[from];
  delete sources[from];
  save(sources);
}

// Imported documents not saved yet: a source is kept by file.
const pending = new Map<string, Omit<ImportSource, "at">>();
let watching = false;

/** Record `doc`'s import source as soon as it's saved somewhere (now, if it is). */
export function importSourceWhenSaved(docId: string, source: Omit<ImportSource, "at">): void {
  pending.set(docId, source);
  apply();
  if (!watching) {
    watching = true;
    useStore.subscribe((s, prev) => {
      if (pending.size && s.docs !== prev.docs) apply();
    });
  }
}

function apply(): void {
  const docs = useStore.getState().docs;
  for (const [docId, source] of pending) {
    const doc = docs[docId];
    const key = keyForDoc(doc);
    if (!doc) pending.delete(docId);
    else if (key) {
      pending.delete(docId);
      setImportSource(key, source);
    }
  }
}

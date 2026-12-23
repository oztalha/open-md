import { keyForDoc } from "./annotations";
import type { Doc } from "./types";

/**
 * Where each document was being read (its top source line), so going back to
 * a tab, or opening the file again later, lands where you left it. Saved
 * files are kept by path across launches; unsaved ones for the session.
 */
const STORAGE_KEY = "readingPlaces";
const MAX = 500;

type Places = Record<string, { line: number; at: number }>;

let places: Places = (() => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Places;
  } catch {
    return {};
  }
})();
const session = new Map<string, number>();
let pending: ReturnType<typeof setTimeout> | undefined;

function persist(): void {
  clearTimeout(pending);
  pending = setTimeout(() => {
    const entries = Object.entries(places).sort((a, b) => b[1].at - a[1].at).slice(0, MAX);
    places = Object.fromEntries(entries);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(places));
    } catch {
      // storage full: the place is kept for this session only
    }
  }, 500);
}

export function rememberPlace(doc: Doc | undefined, line: number): void {
  if (!doc) return;
  session.set(doc.id, line);
  const key = keyForDoc(doc);
  if (!key) return;
  if (line <= 1) delete places[key];
  else places[key] = { line, at: Date.now() };
  persist();
}

/** The line to go back to in `doc`, or 1 (the top). */
export function placeFor(doc: Doc | undefined): number {
  if (!doc) return 1;
  const key = keyForDoc(doc);
  return session.get(doc.id) ?? (key ? places[key]?.line : undefined) ?? 1;
}

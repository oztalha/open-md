import type { PublishTarget } from "./ipc";
import type { Doc } from "./types";
import { importSourceFor, type ImportSource } from "./importSource";
import { publishedFor } from "./publish";

/**
 * The page to update `doc` from: where it was imported from, else a page it
 * was published to on a target that can import (`targets`).
 */
export function updateSourceFor(doc: Doc | undefined, targets: PublishTarget[], version = 0): ImportSource | null {
  const own = importSourceFor(doc);
  if (own && targets.some((t) => t.id === own.target)) return own;
  const published = publishedFor(doc, version);
  for (const t of targets) {
    const r = published[t.id];
    if (t.import?.length && r) return { target: t.id, id: r.id, url: r.url, at: r.at };
  }
  return null;
}

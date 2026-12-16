import { structuredPatch } from "diff";
import { merge } from "node-diff3";

export interface DiffLine {
  kind: "add" | "del" | "same" | "gap";
  text: string;
  /** Line numbers in the local file / the page (none on a gap). */
  old?: number;
  new?: number;
}

/** A git-style diff from `local` to `page`, unchanged runs cut to 3 lines of context. */
export function diffLines(local: string, page: string): { lines: DiffLine[]; added: number; removed: number } {
  const patch = structuredPatch("local", "page", local, page, undefined, undefined, { context: 3 });
  const lines: DiffLine[] = [];
  let added = 0;
  let removed = 0;
  for (const h of patch.hunks) {
    lines.push({ kind: "gap", text: `@@ −${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@` });
    let o = h.oldStart;
    let n = h.newStart;
    for (const l of h.lines) {
      const text = l.slice(1);
      if (l[0] === "+") {
        lines.push({ kind: "add", text, new: n++ });
        added++;
      } else if (l[0] === "-") {
        lines.push({ kind: "del", text, old: o++ });
        removed++;
      } else if (l[0] === " ") lines.push({ kind: "same", text, old: o++, new: n++ });
    }
  }
  return { lines, added, removed };
}

/**
 * Three-way merge: the page's changes since `base` (what was last brought
 * in) applied to `local`. Both sides changing the same lines is a conflict,
 * written with git's markers.
 */
export function mergeWithPage(local: string, base: string, page: string): { text: string; conflicts: boolean } {
  const split = (s: string) => s.split("\n");
  const r = merge(split(local), split(base), split(page), {
    label: { a: "this file", b: "the page" },
  });
  return { text: r.result.join("\n"), conflicts: r.conflict };
}

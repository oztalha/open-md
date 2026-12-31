/**
 * Making a published page's markdown comparable with the file it belongs to:
 * the site's table ids, its table spacing and its line ending are not changes
 * anyone made.
 */
import { diffArrays } from "diff";

const TABLE_ID = /^\s*<!--\s*table:([\w-]+)\s*-->\s*$/;
const SEPARATOR = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

interface Table {
  /** Line number of the header row. */
  line: number;
  header: string;
  rows: string[];
  id?: string;
}

/** For each line, whether it's in (or marks) a fenced code block. */
function fencedLines(lines: string[]): boolean[] {
  let fence: string | null = null;
  return lines.map((line) => {
    const f = FENCE.exec(line);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !line.slice(f[0].length).trim()) fence = null;
      return true;
    }
    if (f) fence = f[1];
    return !!f;
  });
}

/** A table row's meaning, without its padding. */
function rowKey(line: string): string {
  const cells = line
    .trim()
    .replace(/^\|/, "")
    .replace(/(?<!\\)\|$/, "")
    .split(/(?<!\\)\|/)
    .map((c) => c.trim());
  return `|${(SEPARATOR.test(line) ? cells.map((c) => c.replace(/-+/, "-")) : cells).join("|")}|`;
}

function isSeparator(line: string | undefined): boolean {
  return !!line && line.includes("|") && SEPARATOR.test(line);
}

function tables(lines: string[]): Table[] {
  const fenced = fencedLines(lines);
  const found: Table[] = [];
  for (let i = 0; i + 1 < lines.length; i++) {
    if (fenced[i] || fenced[i + 1] || !lines[i].includes("|") || !isSeparator(lines[i + 1])) continue;
    const table: Table = { line: i, header: rowKey(lines[i]), rows: [], id: TABLE_ID.exec(lines[i - 1] ?? "")?.[1] };
    let end = i + 2;
    while (end < lines.length && !fenced[end] && lines[end].includes("|")) table.rows.push(rowKey(lines[end++]));
    found.push(table);
    i = end - 1;
  }
  return found;
}

/** The page's markdown without the `<!-- table:ID -->` line above each table. */
export function stripTableIds(markdown: string): string {
  const lines = markdown.split("\n");
  const drop = new Set(tables(lines).filter((t) => t.id).map((t) => t.line - 1));
  return drop.size ? lines.filter((_, i) => !drop.has(i)).join("\n") : markdown;
}

/** Share of rows two tables have in common (0 to 1). */
function overlap(a: Table, b: Table): number {
  const left = [...b.rows];
  let shared = 0;
  for (const row of a.rows) {
    const at = left.indexOf(row);
    if (at < 0) continue;
    left.splice(at, 1);
    shared++;
  }
  return shared / Math.max(a.rows.length, b.rows.length, 1);
}

/**
 * Put the page's table ids back above the same tables in `markdown`, so the
 * site edits those tables instead of guessing (a new table could otherwise
 * take over an old one's widths and colors). Tables match by header row, else
 * by sharing at least half their rows; a new table gets no id.
 */
export function withTableIds(markdown: string, page: string): string {
  const lines = markdown.split("\n");
  const mine = tables(lines);
  const used = new Set(mine.map((t) => t.id).filter(Boolean));
  const theirs = tables(page.split("\n")).filter((t) => t.id && !used.has(t.id));
  const pairs = mine
    .flatMap((a, i) =>
      a.id
        ? []
        : theirs.map((b, j) => {
            const same = a.header === b.header;
            const rows = overlap(a, b);
            return { a, b, fits: same || rows >= 0.5, score: (same ? 2 : 0) + rows, apart: Math.abs(i - j) };
          }),
    )
    .filter((p) => p.fits)
    .sort((x, y) => y.score - x.score || x.apart - y.apart);
  const ids = new Map<number, string>();
  const taken = new Set<Table>();
  for (const { a, b } of pairs) {
    if (ids.has(a.line) || taken.has(b)) continue;
    ids.set(a.line, b.id!);
    taken.add(b);
  }
  return lines.flatMap((l, i) => (ids.has(i) ? [`<!-- table:${ids.get(i)} -->`, l] : [l])).join("\n");
}

/**
 * `page` with the file's own way of writing what means the same: table rows
 * that differ only in spacing or dashes, and the newline at the end.
 */
export function keepLocalStyle(local: string, page: string): string {
  const mine = local.split("\n");
  const theirs = page.split("\n");
  const out = [...theirs];
  const keys = (lines: string[]) => {
    const fenced = fencedLines(lines);
    const rows = new Set(tables(lines).flatMap((t) => [t.line, t.line + 1, ...t.rows.map((_, i) => t.line + 2 + i)]));
    return lines.map((l, i) => (rows.has(i) && !fenced[i] ? `row ${rowKey(l)}` : `text ${l}`));
  };
  let a = 0;
  let b = 0;
  for (const part of diffArrays(keys(mine), keys(theirs))) {
    const n = part.value.length;
    if (part.removed) a += n;
    else if (part.added) b += n;
    else for (let i = 0; i < n; i++) out[b++] = mine[a++];
  }
  const text = out.join("\n");
  return local.endsWith("\n") && text && !text.endsWith("\n") ? `${text}\n` : text;
}

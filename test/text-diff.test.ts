import { expect, test } from "bun:test";
import { diffLines, mergeWithPage } from "../src/textDiff";

test("diff marks added and removed lines with context", () => {
  const local = ["a", "b", "c", "d", "e", "f", "g", "h"].join("\n") + "\n";
  const page = ["a", "b", "c", "D", "e", "f", "g", "h", "i"].join("\n") + "\n";
  const d = diffLines(local, page);
  expect(d.added).toBe(2);
  expect(d.removed).toBe(1);
  expect(d.lines.find((l) => l.kind === "del")?.text).toBe("d");
  expect(d.lines.filter((l) => l.kind === "add").map((l) => l.text)).toEqual(["D", "i"]);
  expect(diffLines("same\n", "same\n").lines).toEqual([]);
});

test("merge keeps local edits and brings in the page's", () => {
  const base = "title\n\none\ntwo\nthree\n";
  const local = "title\n\none\ntwo (mine)\nthree\n";
  const page = "title\n\none\ntwo\nthree\nfour\n";
  const m = mergeWithPage(local, base, page);
  expect(m.conflicts).toBe(false);
  expect(m.text).toBe("title\n\none\ntwo (mine)\nthree\nfour\n");
});

test("merge marks lines both sides changed as a conflict", () => {
  const m = mergeWithPage("x\nmine\ny\n", "x\nold\ny\n", "x\ntheirs\ny\n");
  expect(m.conflicts).toBe(true);
  expect(m.text).toContain("<<<<<<<");
  expect(m.text).toContain("mine");
  expect(m.text).toContain("theirs");
});

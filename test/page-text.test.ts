import { expect, test } from "bun:test";
import { keepLocalStyle, stripTableIds, withTableIds } from "../src/pageText";
import { diffLines } from "../src/textDiff";

const local = "# T\n\n| Task | Owner |\n|---|:--|\n| Alpha | one |\n| Beta | two |\n\nMid\n\n|Name|Count|\n|---|---|\n|X|1|\n";
const page =
  "# T\n\n<!-- table:aa-0 -->\n| Task | Owner |\n| --- | :--- |\n| Alpha | one |\n| Beta | two |\n\nMid\n\n<!-- table:bb-1 -->\n| Name | Count |\n| --- | --- |\n| X | 1 |";

test("ids, table spacing and the last newline aren't changes", () => {
  const text = keepLocalStyle(local, stripTableIds(page));
  expect(text).toBe(local);
  expect(diffLines(local, text).lines).toEqual([]);
});

test("a real cell change still shows, alone", () => {
  const text = keepLocalStyle(local, stripTableIds(page.replace("two", "three")));
  const d = diffLines(local, text);
  expect([d.added, d.removed]).toEqual([1, 1]);
  expect(text).toContain("|---|:--|");
});

test("alignment is a real change; code blocks are left alone", () => {
  expect(keepLocalStyle("|a|b|\n|---|---|\n", "| a | b |\n| :-- | --- |")).toContain(":--");
  const code = "```\n<!-- table:aa-0 -->\n| a | b |\n| --- | --- |\n```";
  expect(stripTableIds(code)).toBe(code);
  expect(keepLocalStyle("```\n|a|b|\n|---|---|\n```", code.replace("<!-- table:aa-0 -->\n", ""))).toContain("| a | b |");
  expect(withTableIds(code.replace("<!-- table:aa-0 -->\n", ""), page)).not.toContain("table:");
});

test("ids go back on their tables, not on a new one before them", () => {
  expect(stripTableIds(withTableIds(local, page))).toBe(local);
  const edited = local.replace("| Task |", "| New | T |\n|---|---|\n| p | q |\n\n| Task |").replace("Owner", "Lead");
  const out = withTableIds(edited, page);
  expect(out).toContain("<!-- table:aa-0 -->\n| Task | Lead |");
  expect(out).toContain("<!-- table:bb-1 -->\n|Name|Count|");
  expect(out.match(/table:/g)?.length).toBe(2);
});

test("tables with the same header match by their rows", () => {
  const t = (rows: string) => `| A | B |\n| --- | --- |\n${rows}\n`;
  const old = `<!-- table:one -->\n${t("| 1 | 1 |")}\n<!-- table:two -->\n${t("| 2 | 2 |")}`;
  const out = withTableIds(`${t("| 2 | 2 |")}\n${t("| 1 | 1 |")}`, old);
  expect(out.indexOf("table:two")).toBeLessThan(out.indexOf("table:one"));
});

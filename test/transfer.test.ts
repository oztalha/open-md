import { expect, test } from "bun:test";
import { resolveRef } from "../src/transfer";

test("relative image refs resolve against the document's folder", () => {
  expect(resolveRef("/home/me/notes", "images/a.png")).toBe("/home/me/notes/images/a.png");
  expect(resolveRef("/home/me/notes", "./img/b%20c.png")).toBe("/home/me/notes/img/b c.png");
  expect(resolveRef("/home/me/notes", "../shared/x.png?raw=1")).toBe("/home/me/shared/x.png");
  expect(resolveRef("/home/me/notes", "/abs/x.png")).toBeNull();
  expect(resolveRef("/home/me/notes", "~/x.png")).toBeNull();
});

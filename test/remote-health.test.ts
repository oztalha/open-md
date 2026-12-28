import { expect, test } from "bun:test";
import { cleanError, RemoteHealth } from "../src/remoteHealth";

test("the bar waits out a blip and clears on success", () => {
  const h = new RemoteHealth();
  h.ok(1000);
  expect(h.failed(5000, 5100, "timed out")).toBeNull();
  expect(h.failed(9000, 9100, "timed out")).toBeNull();
  expect(h.failed(17000, 17100, "timed out")).toEqual({ gone: false, since: 1000, error: "timed out" });
  h.ok(21000);
  expect(h.failed(25000, 25100, "timed out")).toBeNull();
});

test("one check that takes long to fail is enough", () => {
  expect(new RemoteHealth().failed(0, 60_000, "timed out")?.since).toBeNull();
});

test("a deleted file is told apart from ssh errors with the same words", () => {
  const gnu = "stat: cannot read file system information for '%m %z': No such file or directory\nstat: cannot read file system information for '/a/b.md': No such file or directory";
  expect(new RemoteHealth().failed(0, 60_000, gnu)?.gone).toBe(true);
  const mux = "unix_listener: cannot bind to path /tmp/x/abc: No such file or directory";
  expect(new RemoteHealth().failed(0, 60_000, mux)?.gone).toBe(false);
  expect(cleanError("stat: cannot stat '%m %z': x")).toBe("The file couldn't be read.");
});

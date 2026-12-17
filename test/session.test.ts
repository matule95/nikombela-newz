import { expect, test } from "vitest";
import { importState, parseLoginArgs, type SessionPage, type StorageState } from "../src/session.js";

test("no options means a normal sign-in", () => {
  expect(parseLoginArgs([])).toEqual({ action: "signin" });
});

test("--export and --import take a file", () => {
  expect(parseLoginArgs(["--export", ".auth/session.json"])).toEqual({ action: "export", file: ".auth/session.json" });
  expect(parseLoginArgs(["--import", "s.json"])).toEqual({ action: "import", file: "s.json" });
});

test("--export and --import can't be used together, and need a file", () => {
  expect(() => parseLoginArgs(["--export", "a", "--import", "b"])).toThrow(/one of/);
  expect(() => parseLoginArgs(["--export"])).toThrow();
});

test("importState adds the cookies and puts back local storage for each site", async () => {
  const events: string[] = [];
  const page: SessionPage = {
    context: () => ({ addCookies: async (cookies) => void events.push(`cookies ${cookies.length}`) }),
    goto: async (url) => void events.push(`goto ${url}`),
    evaluate: async (_fn, items) => void events.push(`storage ${items.map((i) => i.name).join(",")}`),
  };
  const state: StorageState = {
    cookies: [
      { name: "_session", value: "v", domain: "www.stvplay.co.mz", path: "/", expires: -1, httpOnly: true, secure: true, sameSite: "Lax" },
    ],
    origins: [
      { origin: "https://www.stvplay.co.mz", localStorage: [{ name: "a", value: "1" }, { name: "b", value: "2" }] },
      { origin: "https://empty.example", localStorage: [] },
    ],
  };
  await importState(page, state);
  expect(events).toEqual(["cookies 1", "goto https://www.stvplay.co.mz", "storage a,b"]);
});

test("npm run login reads BROWSER from .env", async () => {
  const { execFile } = await import("node:child_process");
  const { mkdtemp, writeFile } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const dir = await mkdtemp(join(tmpdir(), "login-"));
  await writeFile(join(dir, ".env"), "BROWSER=nope\n");
  const script = fileURLToPath(new URL("../src/login.ts", import.meta.url));
  const tsx = fileURLToPath(new URL("../node_modules/tsx/dist/loader.mjs", import.meta.url));
  const stderr = await new Promise<string>((resolve) => {
    execFile(process.execPath, ["--import", `file://${tsx.replaceAll("\\", "/")}`, script, "--export", "s.json"], { cwd: dir, timeout: 30_000 }, (_error, _out, err) => resolve(err));
  });
  expect(stderr).toMatch(/BROWSER must be "edge" or "chrome", not "nope"/);
}, 40_000);

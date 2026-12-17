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

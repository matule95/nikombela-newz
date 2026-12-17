import { beforeEach, expect, test } from "vitest";
import type { DailyResult } from "../src/daily.js";
import { createService, runLoop, type ServiceDeps } from "../src/service.js";

const result = (over: Partial<DailyResult> = {}): DailyResult => ({
  ok: true,
  retried: [],
  added: [],
  caughtUp: [],
  rebuilt: false,
  notes: [],
  errors: [],
  idle: false,
  failed: [],
  ...over,
});

let appended: string[];
let logged: string[];
let today: string;
// What blocked() said during each check, for the dates 2026-11-01 and 2026-11-02.
let blockedSeen: Array<[boolean, boolean]>;
let deps: ServiceDeps;

// Each check records the next scripted result, as runDaily does with a record callback.
const script = (...results: DailyResult[]) => {
  let n = 0;
  deps.check = async ({ blocked, record }) => {
    blockedSeen.push([blocked("2026-11-01"), blocked("2026-11-02")]);
    const r = results[Math.min(n++, results.length - 1)]!;
    await record(`line ${r.ok ? "ok" : "failed"} ${r.errors.join(" ")}`, r);
    return r.ok;
  };
};

beforeEach(() => {
  appended = [];
  logged = [];
  today = "2026-11-02";
  blockedSeen = [];
  deps = {
    check: async () => true,
    today: () => today,
    appendLog: async (line) => void appended.push(line),
    log: (line) => void logged.push(line),
  };
});

test("an idle check writes nothing to daily.log", async () => {
  script(result({ idle: true }));
  await createService(deps).tick();
  expect(appended).toEqual([]);
  expect(logged.join("\n")).toMatch(/no new episode/i);
});

test("a check that ran an episode is recorded", async () => {
  script(result({ added: ["2026-11-01"] }));
  await createService(deps).tick();
  expect(appended).toEqual(["line ok "]);
});

test("the same failure is recorded one time", async () => {
  script(result({ ok: false, errors: ["search: Not signed in"] }));
  const service = createService(deps);
  for (let i = 0; i < 3; i++) await service.tick();
  expect(appended).toHaveLength(1);
});

test("a different failure is recorded again", async () => {
  script(result({ ok: false, errors: ["a"] }), result({ ok: false, errors: ["b"] }));
  const service = createService(deps);
  await service.tick();
  await service.tick();
  expect(appended).toHaveLength(2);
});

test("the same failure after a success is recorded again", async () => {
  script(result({ ok: false, errors: ["a"] }), result({ added: ["2026-11-01"] }), result({ ok: false, errors: ["a"] }));
  const service = createService(deps);
  for (let i = 0; i < 3; i++) await service.tick();
  expect(appended).toHaveLength(3);
});

test("a date blocks after 3 failures on one day", async () => {
  script(result({ ok: false, failed: ["2026-11-01"], errors: ["2026-11-01: x"] }));
  const service = createService(deps);
  for (let i = 0; i < 4; i++) await service.tick();
  expect(blockedSeen.map(([first]) => first)).toEqual([false, false, false, true]);
  expect(blockedSeen[3]![1]).toBe(false);
  today = "2026-11-03";
  await service.tick();
  expect(blockedSeen[4]![0]).toBe(false);
});

test("a check that throws does not stop the service", async () => {
  deps.check = async () => {
    throw new Error("disk full");
  };
  await expect(createService(deps).tick()).resolves.toBeUndefined();
  expect(logged.join("\n")).toMatch(/disk full/);
  expect(appended).toHaveLength(1);
  expect(appended[0]).toMatch(/failed.*disk full/);
});

test("runLoop waits after each check and never overlaps", async () => {
  const events: string[] = [];
  let sleeps = 0;
  const tick = async () => {
    events.push("start");
    await new Promise((resolve) => setTimeout(resolve, 5));
    events.push("end");
  };
  const sleep = async (ms: number) => {
    events.push(`sleep ${ms}`);
    sleeps++;
  };
  await runLoop(tick, 1_800_000, sleep, () => sleeps >= 2);
  expect(events).toEqual(["start", "end", "sleep 1800000", "start", "end", "sleep 1800000"]);
});

test("the same failure after idle checks is recorded again", async () => {
  script(result({ ok: false, errors: ["a"] }), result({ idle: true }), result({ ok: false, errors: ["a"] }));
  const service = createService(deps);
  for (let i = 0; i < 3; i++) await service.tick();
  expect(appended).toHaveLength(2);
});

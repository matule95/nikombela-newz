import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { SignedOutError } from "../src/browser.js";
import { describeFailure, parseArgs, type RunDeps, run, runDaily } from "../src/cli.js";
import type { DailyResult } from "../src/daily.js";
import { loadConfig } from "../src/config.js";
import type { Selection } from "../src/dates.js";
import { AccountLimitError, type CostLedger } from "../src/openrouter.js";

const URL_OK = "https://www.stvplay.co.mz/jornal-da-noite/season:3/videos/31-out-2026-3";

test("rejects --date 2026-13-40", () => {
  expect(() => parseArgs(["--date", "2026-13-40"])).toThrow(/date/i);
});

test("rejects --date 2026-02-30", () => {
  expect(() => parseArgs(["--date", "2026-02-30"])).toThrow(/date/i);
});

test("rejects a date in another format", () => {
  expect(() => parseArgs(["--date", "31/10/2026"])).toThrow(/YYYY-MM-DD/);
});

test("rejects --date with --url", () => {
  expect(() => parseArgs(["--date", "2026-10-31", "--url", URL_OK])).toThrow(/either/i);
});

test("rejects a --url on another site", () => {
  expect(() => parseArgs(["--url", "https://evil.example/videos/x"])).toThrow(/stvplay/i);
});

test("rejects an unknown flag", () => {
  expect(() => parseArgs(["--nope"])).toThrow();
});

test("accepts valid arguments", () => {
  expect(parseArgs(["--date", "2026-10-31", "--force"])).toEqual({ date: "2026-10-31", force: true });
  expect(parseArgs([])).toEqual({ force: false });
});

const selection: Selection = {
  listing: { title: "31 Out 2026", slug: "31-out-2026-3", url: URL_OK, durationS: 2505 },
  date: "2026-10-31",
  dateConfidence: "high",
  alternatives: [],
};
const seg = { start_s: 0, end_s: 5, speaker: "A", language: "pt", text: "x", uncertain: false };
const built = {
  order: 1, headline: "H", type: "news" as const, start_s: 0, end_s: 10,
  speakers: [], on_screen_text: [], transcript: [seg],
};

const digestResult = {
  episode: { date: "2026-10-31", title: "31 Out 2026", url: URL_OK },
  stories: [],
  run: {
    model: "m",
    cost_usd: 0,
    context_cost_usd: 0,
    failed_stories: [],
    context_applied: false,
    steps: {},
    generated_at: "2026-11-02T08:00:00Z",
  },
};

let root: string;
let calls: string[];
let deps: RunDeps;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "cli-"));
  calls = [];
  const track = <T>(name: string, value: T) =>
    vi.fn(async () => {
      calls.push(name);
      return value;
    });
  deps = {
    loadConfig: () => loadConfig({ OPENROUTER_API_KEY: "x" }),
    checkTools: track("checkTools", undefined),
    find: track("find", selection),
    download: track("download", { videoPath: join(root, "v.mp4"), durationS: 2505 }),
    hear: track("hear", { segments: [seg], gaps: [] }),
    see: track("see", { events: [], gaps: [] }),
    storify: track("storify", [built]),
    research: track("research", new Map([[1, { text: "w", sources: [] }]])),
    summarise: track("summarise", [
      {
        ...built,
        research: { sources: [], new_facts: [], conflicts: [] },
        summary: "S",
        summary_basis: "broadcast_only" as const,
      },
    ]),
    digest: track("digest", digestResult),
    context: vi.fn(async (_d, _id, input) => input),
    cleanupMedia: track("cleanup", undefined),
    log: () => {},
  };
});

test("--daily can't be combined with --date", () => {
  expect(() => parseArgs(["--daily", "--date", "2026-10-31"])).toThrow(/daily/);
});

test("--daily works with --root", () => {
  expect(parseArgs(["--daily", "--root", "x"])).toEqual({ daily: true, root: "x", force: false });
});

test("runDaily appends a log line and reports failure", async () => {
  const findMissing = async () => {
    throw new Error("Not signed in");
  };
  expect(await runDaily(root, { ...deps, findMissing })).toBe(false);
  const log = readFileSync(join(root, "data", "daily.log"), "utf8").trim().split("\n");
  expect(log).toHaveLength(1);
  expect(log[0]).toMatch(/ failed new=- retried=- context=- rebuilt=no cost=\$0\.00 .*Not signed in/);
});

test("runDaily counts an episode with nothing to link as done", async () => {
  await mkdir(join(root, "output"));
  await writeFile(join(root, "output", "2026-10-30-digest.json"), JSON.stringify(digestResult));
  expect(await runDaily(root, { ...deps, findMissing: async () => [] })).toBe(true);
});

test("runDaily runs a new episode and logs its cost", async () => {
  expect(await runDaily(root, { ...deps, findMissing: async () => ["2026-10-31"] })).toBe(true);
  expect(calls).toContain("digest");
  expect(readFileSync(join(root, "data", "daily.log"), "utf8")).toMatch(/ ok new=2026-10-31 /);
});

test("runDaily logs what was spent, even when the run fails", async () => {
  deps.hear = vi.fn(async (shared) => {
    await (shared.or as unknown as { ledger: CostLedger }).ledger.add(0.5);
    return { segments: [seg], gaps: [] };
  });
  deps.summarise = vi.fn(async () => {
    throw new Error("nope");
  });
  expect(await runDaily(root, { ...deps, findMissing: async () => ["2026-10-31"] })).toBe(false);
  expect(readFileSync(join(root, "data", "daily.log"), "utf8")).toMatch(/cost=\$0\.50/);
});

test("runDaily with record writes no daily.log", async () => {
  const recorded: Array<[string, DailyResult]> = [];
  const record = async (line: string, result: DailyResult) => void recorded.push([line, result]);
  expect(await runDaily(root, { ...deps, findMissing: async () => [] }, { record })).toBe(true);
  expect(recorded).toHaveLength(1);
  expect(recorded[0]![0]).toMatch(/ ok new=- /);
  expect(existsSync(join(root, "data", "daily.log"))).toBe(false);
});

test("runDaily passes service mode through", async () => {
  await mkdir(join(root, "output"));
  await writeFile(join(root, "output", "2026-10-31-digest.json"), JSON.stringify(digestResult));
  const recorded: DailyResult[] = [];
  const record = async (_line: string, result: DailyResult) => void recorded.push(result);
  const service = { blocked: () => false };
  await runDaily(root, { ...deps, findMissing: async () => ["2026-10-31"] }, { service, record });
  expect(recorded[0]?.idle).toBe(true);
  expect(calls).not.toContain("find");
});

const savedDigest = (stories: object[]) => JSON.stringify({ ...digestResult, stories });
const newsStory = {
  order: 1, category: "news", headline: "h", in_brief: "b", key_points: ["p"], who: [], where: [], numbers: [],
  quote: null, why_it_matters: null, what_next: null, extra_from_web: [], disputed: [], sources: [],
  based_on: null, start_s: 0, end_s: 1,
};

test("runDaily logs why context failed", async () => {
  await mkdir(join(root, "output"));
  await writeFile(join(root, "output", "2026-10-30-digest.json"), savedDigest([newsStory]));
  deps.context = vi.fn(async () => {
    throw new Error("OpenRouter limit reached");
  });
  expect(await runDaily(root, { ...deps, findMissing: async () => [] })).toBe(false);
  expect(readFileSync(join(root, "data", "daily.log"), "utf8")).toMatch(/OpenRouter limit reached/);
});

test("runDaily still writes its line when a digest can't be read", async () => {
  await mkdir(join(root, "output"));
  await writeFile(join(root, "output", "2026-10-30-digest.json"), "not json");
  expect(await runDaily(root, { ...deps, findMissing: async () => [] })).toBe(false);
  expect(readFileSync(join(root, "data", "daily.log"), "utf8")).toMatch(/ failed /);
});

test("runDaily stops when the account is out of credit", async () => {
  deps.hear = vi.fn(async () => {
    throw new AccountLimitError("limit");
  });
  const findMissing = async () => ["2026-10-30", "2026-10-31"];
  await runDaily(root, { ...deps, findMissing });
  expect(deps.hear).toHaveBeenCalledTimes(1);
});

test("steps run in spec order", async () => {
  await run({ force: false, root }, deps);
  expect(calls).toEqual([
    "checkTools", "find", "download", "hear", "see", "storify", "research", "summarise", "digest", "cleanup",
  ]);
  expect(existsSync(join(root, "output", "2026-10-31.json"))).toBe(true);
});

test("step costs reach the output when a step spends", async () => {
  deps.hear = vi.fn(async (shared) => {
    await (shared.or as unknown as { ledger: CostLedger }).ledger.add(0.5);
    return { segments: [seg], gaps: [] };
  });
  await run({ force: false, root }, deps);
  const output = JSON.parse(readFileSync(join(root, "output", "2026-10-31.json"), "utf8"));
  expect(output.run.steps.hear).toMatchObject({ usd: 0.5, calls: 1 });
});

test("step costs reach the digest when the digest step spends", async () => {
  deps.digest = vi.fn(async ({ or }) => {
    await (or as unknown as { ledger: CostLedger }).ledger.add(0.25);
    return digestResult;
  });
  await run({ force: false, root }, deps);
  const digest = JSON.parse(readFileSync(join(root, "output", "2026-10-31-digest.json"), "utf8"));
  expect(digest.run.steps.digest).toMatchObject({ usd: 0.25, calls: 1 });
});

test("a failed run keeps media", async () => {
  deps.summarise = vi.fn(async () => {
    throw new Error("nope");
  });
  await expect(run({ force: false, root }, deps)).rejects.toThrow("nope");
  expect(deps.cleanupMedia).not.toHaveBeenCalled();
  expect(existsSync(join(root, "output", "2026-10-31.json"))).toBe(false);
});

test("a failed schema check writes no output file", async () => {
  deps.summarise = vi.fn(async () => [{ ...built }]) as unknown as RunDeps["summarise"];
  await expect(run({ force: false, root }, deps)).rejects.toThrow();
  expect(existsSync(join(root, "output", "2026-10-31.json"))).toBe(false);
});

test("completed steps are skipped on rerun", async () => {
  deps.summarise = vi.fn(async () => {
    throw new Error("nope");
  });
  await run({ force: false, root }, deps).catch(() => {});
  calls.length = 0;
  await run({ force: false, root }, deps).catch(() => {});
  expect(calls).not.toContain("storify");
});

test("--force clears saved progress for that episode only", async () => {
  const other = join(root, "work", "2026-10-30");
  await mkdir(other, { recursive: true });
  await writeFile(join(other, "storify.json"), "[]");
  const mine = join(root, "work", "2026-10-31");
  await mkdir(mine, { recursive: true });
  await writeFile(join(mine, "storify.json"), "[]");
  await writeFile(join(mine, "video.mp4"), "v");

  await run({ force: true, root }, deps);

  expect(calls).toContain("storify");
  expect(existsSync(join(other, "storify.json"))).toBe(true);
  expect(existsSync(join(mine, "video.mp4"))).toBe(true);
});

test("an existing output without --force is reported and nothing is spent", async () => {
  await run({ force: false, root, date: "2026-10-31" }, deps);
  calls.length = 0;
  const path = await run({ force: false, root, date: "2026-10-31" }, deps);
  expect(path).toContain("2026-10-31.json");
  expect(calls).toEqual(["checkTools"]);
});

test("missing key or ffmpeg fails before the browser opens", async () => {
  deps.loadConfig = () => loadConfig({});
  await expect(run({ force: false, root }, deps)).rejects.toThrow(/OPENROUTER_API_KEY/);
  expect(deps.find).not.toHaveBeenCalled();

  deps.loadConfig = () => loadConfig({ OPENROUTER_API_KEY: "x" });
  deps.checkTools = vi.fn(async () => {
    throw new Error("ffmpeg was not found on PATH.");
  });
  await expect(run({ force: false, root }, deps)).rejects.toThrow(/ffmpeg/);
  expect(deps.find).not.toHaveBeenCalled();
});

test("the failing step is named", async () => {
  deps.see = vi.fn(async () => {
    throw new Error("nope");
  });
  const error = await run({ force: false, root }, deps).catch((e: unknown) => e);
  expect(describeFailure(error)).toMatch(/see/);
});

test("AccountLimitError says the OpenRouter limit was reached and a rerun continues", () => {
  const text = describeFailure(new AccountLimitError("limit reached (402)"));
  expect(text).toMatch(/OpenRouter/);
  expect(text).toMatch(/run the same command again/i);
});

test("SignedOutError tells the user to run npm run login", () => {
  expect(describeFailure(new SignedOutError())).toMatch(/npm run login/);
});

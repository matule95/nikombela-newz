import { readFileSync, existsSync } from "node:fs";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { parseArgs, type RunDeps, run } from "../src/cli.js";
import { loadConfig } from "../src/config.js";
import type { Selection } from "../src/dates.js";
import type { EpisodeDigest } from "../src/schema.js";

const URL_OK = "https://www.stvplay.co.mz/jornal-da-noite/season:3/videos/31-out-2026-3";
const selection: Selection = {
  listing: { title: "31 Out 2026", slug: "31-out-2026-3", url: URL_OK, durationS: 2505 },
  date: "2026-10-31",
  dateConfidence: "high",
  alternatives: [],
};
const digest = (date: string): EpisodeDigest => ({
  episode: { date, title: date, url: URL_OK },
  stories: [],
  run: { model: "m", cost_usd: 0, context_cost_usd: 0, failed_stories: [], context_applied: false, steps: {}, generated_at: "x" },
});

let root: string;
let lines: string[];
let calls: string[];
let deps: RunDeps;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "cli-ctx-"));
  await mkdir(join(root, "output"));
  lines = [];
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
    download: track("download", { videoPath: "v.mp4", durationS: 2505 }),
    hear: track("hear", { segments: [], gaps: [] }),
    see: track("see", { events: [], gaps: [] }),
    storify: track("storify", []),
    research: track("research", new Map()),
    summarise: track("summarise", []),
    digest: track("digest", digest("2026-10-31")),
    context: vi.fn(async (_deps, _id, input: EpisodeDigest) => {
      calls.push("context");
      return { ...input, run: { ...input.run, context_cost_usd: 0.04 } };
    }),
    cleanupMedia: track("cleanup", undefined),
    log: (line) => void lines.push(line),
  };
});

const digestFile = (date: string) => join(root, "output", `${date}-digest.json`);
const saveDigest = (date: string) => writeFile(digestFile(date), JSON.stringify(digest(date)));
const fails = () =>
  vi.fn(async () => {
    throw new Error("sem ligação");
  });

test("--context-only needs --date or --rebuild", () => {
  expect(() => parseArgs(["--context-only"])).toThrow(/--date or --rebuild/);
});

test("--rebuild with --date is rejected", () => {
  expect(() => parseArgs(["--context-only", "--rebuild", "--date", "2026-10-31"])).toThrow(/either/i);
});

test("parseArgs accepts the context commands", () => {
  expect(parseArgs(["--context-only", "--date", "2026-10-31"])).toEqual({
    date: "2026-10-31", contextOnly: true, force: false,
  });
  expect(parseArgs(["--context-only", "--rebuild"])).toEqual({ contextOnly: true, rebuild: true, force: false });
});

test("a full run applies context after the digest and before cleanup", async () => {
  await run({ force: false, root }, deps);
  expect(calls.slice(-3)).toEqual(["digest", "context", "cleanup"]);
  expect(JSON.parse(readFileSync(digestFile("2026-10-31"), "utf8")).run.context_cost_usd).toBe(0.04);
});

test("a context failure logs Context skipped and the run still succeeds", async () => {
  deps.context = fails();
  await expect(run({ force: false, root }, deps)).resolves.toContain("2026-10-31.json");
  expect(lines.join("\n")).toContain("Context skipped: sem ligação");
});

test("after a context failure the digest file is unchanged", async () => {
  deps.context = fails();
  await run({ force: false, root }, deps);
  expect(JSON.parse(readFileSync(digestFile("2026-10-31"), "utf8"))).toEqual(digest("2026-10-31"));
});

test("after a context failure media cleanup still runs", async () => {
  deps.context = fails();
  await run({ force: false, root }, deps);
  expect(deps.cleanupMedia).toHaveBeenCalled();
});

test("--context-only updates a saved digest with no browser or media", async () => {
  await saveDigest("2026-10-31");
  const path = await run({ force: false, root, contextOnly: true, date: "2026-10-31" }, deps);
  expect(path).toBe(digestFile("2026-10-31"));
  expect(JSON.parse(readFileSync(path, "utf8")).run.context_cost_usd).toBe(0.04);
  expect(deps.find).not.toHaveBeenCalled();
  expect(deps.checkTools).not.toHaveBeenCalled();
});

test("--context-only failing leaves the digest and says so", async () => {
  await saveDigest("2026-10-31");
  deps.context = fails();
  await run({ force: false, root, contextOnly: true, date: "2026-10-31" }, deps);
  expect(lines.join("\n")).toContain("Context skipped");
  expect(JSON.parse(readFileSync(digestFile("2026-10-31"), "utf8")).run.context_cost_usd).toBe(0);
});

test("--context-only reports a missing digest clearly", async () => {
  await expect(run({ force: false, root, contextOnly: true, date: "2026-10-31" }, deps)).rejects.toThrow(/npm run news/);
});

test("--rebuild deletes the database and replays digests in date order", async () => {
  await mkdir(join(root, "data"));
  await writeFile(join(root, "data", "news.db"), "old");
  await saveDigest("2026-11-01");
  await saveDigest("2026-10-31");
  const seen: string[] = [];
  deps.context = vi.fn(async (d, id, input) => {
    seen.push(id);
    expect(existsSync(d.dbPath)).toBe(false);
    return input;
  });
  await run({ force: false, root, contextOnly: true, rebuild: true }, deps);
  expect(seen).toEqual(["2026-10-31", "2026-11-01"]);
});

test("--rebuild stops and names the date when one fails", async () => {
  await saveDigest("2026-10-31");
  await saveDigest("2026-11-01");
  deps.context = vi.fn(async (_d, id, input) => {
    if (id === "2026-10-31") throw new Error("sem ligação");
    return input;
  });
  await expect(run({ force: false, root, contextOnly: true, rebuild: true }, deps)).rejects.toThrow(/2026-10-31/);
  expect(deps.context).toHaveBeenCalledTimes(1);
});

test("context cost starts from zero on each run", async () => {
  await saveDigest("2026-10-31");
  const costs: number[] = [];
  deps.context = vi.fn(async (d, _id, input) => {
    costs.push(d.costUsd());
    d.or.embed; // the ledger starts empty, so nothing is carried over
    return input;
  });
  const saved = join(root, "work", "2026-10-31", "context");
  await mkdir(saved, { recursive: true });
  await writeFile(join(saved, "cost.json"), JSON.stringify({ total: 9 }));
  await run({ force: false, root, contextOnly: true, date: "2026-10-31" }, deps);
  expect(costs).toEqual([0]);
});

const siteData = (name: string) => join(root, "output", "site", "data", name);
const indexIds = () =>
  (JSON.parse(readFileSync(siteData("editions.json"), "utf8")).editions as { id: string }[]).map((e) => e.id);

test("context writes the edition and the index", async () => {
  await saveDigest("2026-10-31");
  await run({ date: "2026-10-31", contextOnly: true, force: false, root }, deps);
  expect(existsSync(siteData("2026-10-31.json"))).toBe(true);
  expect(indexIds()).toEqual(["2026-10-31"]);
});

test("the edition is written when context is skipped", async () => {
  deps.context = fails();
  await saveDigest("2026-10-31");
  await run({ date: "2026-10-31", contextOnly: true, force: false, root }, deps);
  expect(existsSync(siteData("2026-10-31.json"))).toBe(true);
});

test("a rebuild writes every edition", async () => {
  await saveDigest("2026-10-30");
  await saveDigest("2026-10-31");
  await run({ contextOnly: true, rebuild: true, force: false, root }, deps);
  expect(existsSync(siteData("2026-10-30.json"))).toBe(true);
  expect(existsSync(siteData("2026-10-31.json"))).toBe(true);
  expect(indexIds()).toEqual(["2026-10-30", "2026-10-31"]);
});

test("the index keeps earlier days", async () => {
  await saveDigest("2026-10-30");
  await saveDigest("2026-10-31");
  await run({ date: "2026-10-31", contextOnly: true, force: false, root }, deps);
  expect(indexIds()).toEqual(["2026-10-30", "2026-10-31"]);
});

test("a full run writes the edition", async () => {
  await run({ force: false, root }, deps);
  expect(existsSync(siteData("2026-10-31.json"))).toBe(true);
});

test("a successful context step is recorded in the digest", async () => {
  await saveDigest("2026-10-31");
  await run({ date: "2026-10-31", contextOnly: true, force: false, root }, deps);
  expect(JSON.parse(readFileSync(digestFile("2026-10-31"), "utf8")).run.context_applied).toBe(true);
});

test("a skipped context step leaves that unrecorded", async () => {
  deps.context = fails();
  await saveDigest("2026-10-31");
  await run({ date: "2026-10-31", contextOnly: true, force: false, root }, deps);
  expect(JSON.parse(readFileSync(digestFile("2026-10-31"), "utf8")).run.context_applied).toBe(false);
});

test("a site that can't be built does not fail the run", async () => {
  deps.pages = async () => {
    throw new Error("web folder missing");
  };
  await saveDigest("2026-10-31");
  await expect(run({ date: "2026-10-31", contextOnly: true, force: false, root }, deps)).resolves.toBeTruthy();
  expect(lines.some((line) => line.startsWith("Pages: the site was not built: web folder missing"))).toBe(true);
});

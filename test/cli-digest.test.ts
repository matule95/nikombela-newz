import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { parseArgs, type RunDeps, run } from "../src/cli.js";
import { loadConfig } from "../src/config.js";
import type { EpisodeOutput } from "../src/schema.js";

const digestResult = {
  episode: { date: "2026-10-31", title: "31 Out 2026", url: "https://x/ep" },
  stories: [],
  run: { model: "m", cost_usd: 0, context_cost_usd: 0, failed_stories: [], context_applied: false, steps: {}, generated_at: "2026-11-02T08:00:00Z" },
};
const saved: EpisodeOutput = {
  episode: { date: "2026-10-31", date_confidence: "high", title: "31 Out 2026", url: "https://x/ep", duration_s: 2506, alternatives: [] },
  stories: [],
  quality: { audio_gaps: [], visual_gaps: [], uncertain_segments: 0, failed_stories: [] },
  run: { models: {}, cost_usd: 1, steps: {}, generated_at: "2026-11-02T08:00:00Z" },
};
const notCalled = () =>
  vi.fn(async () => {
    throw new Error("should not be called");
  });

let root: string;
let deps: RunDeps;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "digest-cli-"));
  await mkdir(join(root, "output"));
  deps = {
    loadConfig: () => loadConfig({ OPENROUTER_API_KEY: "x" }),
    checkTools: notCalled(),
    find: notCalled(),
    download: notCalled(),
    hear: notCalled(),
    see: notCalled(),
    storify: notCalled(),
    research: notCalled(),
    summarise: notCalled(),
    digest: vi.fn(async () => digestResult),
    context: vi.fn(async (_d, _id, input) => input),
    cleanupMedia: notCalled(),
    log: () => {},
  };
});

const digestOnly = { force: false, digestOnly: true };

test("parseArgs accepts --digest-only with a date", () => {
  expect(parseArgs(["--digest-only", "--date", "2026-10-31"])).toEqual({
    date: "2026-10-31",
    digestOnly: true,
    force: false,
  });
});

test("--digest-only needs --date", () => {
  expect(() => parseArgs(["--digest-only"])).toThrow(/--date/);
});

test("--digest-only builds a digest from the saved output, with no browser or media", async () => {
  await writeFile(join(root, "output", "2026-10-31.json"), JSON.stringify(saved));
  const path = await run({ ...digestOnly, root, date: "2026-10-31" }, deps);
  expect(path).toContain("2026-10-31-digest.json");
  expect(JSON.parse(await readFile(path, "utf8")).episode.date).toBe("2026-10-31");
  expect(deps.find).not.toHaveBeenCalled();
  expect(deps.checkTools).not.toHaveBeenCalled();
});

test("--digest-only reports a missing output clearly", async () => {
  await expect(run({ ...digestOnly, root, date: "2026-10-31" }, deps)).rejects.toThrow(/npm run news/);
});

test("a digest failure leaves the saved output alone", async () => {
  const path = join(root, "output", "2026-10-31.json");
  await writeFile(path, JSON.stringify(saved));
  deps.digest = vi.fn(async () => {
    throw new Error("nope");
  });
  await run({ ...digestOnly, root, date: "2026-10-31" }, deps).catch(() => {});
  expect(existsSync(path)).toBe(true);
  expect(existsSync(join(root, "output", "2026-10-31-digest.json"))).toBe(false);
});

test("npm run digest writes the edition", async () => {
  await writeFile(join(root, "output", "2026-10-31.json"), JSON.stringify(saved));
  await run({ ...digestOnly, date: "2026-10-31", root }, deps);
  expect(existsSync(join(root, "output", "site", "data", "2026-10-31.json"))).toBe(true);
});

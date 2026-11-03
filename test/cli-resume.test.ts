import { existsSync } from "node:fs";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { type RunDeps, run } from "../src/cli.js";
import { loadConfig } from "../src/config.js";
import type { Selection } from "../src/dates.js";

const URL_OK = "https://www.stvplay.co.mz/jornal-da-noite/season:3/videos/31-out-2026-3";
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
const fails = () =>
  vi.fn(async () => {
    throw new Error("nope");
  });

let root: string;
let calls: string[];
let deps: RunDeps;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "resume-"));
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
    digest: track("digest", {
      episode: { date: "2026-10-31", title: "31 Out 2026", url: URL_OK },
      stories: [],
      run: { model: "m", cost_usd: 0, context_cost_usd: 0, failed_stories: [], context_applied: false, steps: {}, generated_at: "2026-11-02T08:00:00Z" },
    }),
    context: vi.fn(async (_d, _id, input) => input),
    cleanupMedia: track("cleanup", undefined),
    log: () => {},
  };
});

test("a resumed run re-splits stories when the transcript changed", async () => {
  deps.research = fails();
  await run({ force: false, root }, deps).catch(() => {});

  const recovered = { ...seg, start_s: 6, end_s: 8, text: "recuperado" };
  deps.hear = vi.fn(async () => ({ segments: [seg, recovered], gaps: [] }));
  deps.research = vi.fn(async () => new Map());
  calls.length = 0;
  await run({ force: false, root }, deps);
  expect(calls).toContain("storify");
});

test("a resumed run re-splits stories when the screen text changed", async () => {
  deps.research = fails();
  await run({ force: false, root }, deps).catch(() => {});

  deps.see = vi.fn(async () => ({ events: [{ t: 4, kind: "headline" as const, text: "novo" }], gaps: [] }));
  deps.research = vi.fn(async () => new Map());
  calls.length = 0;
  await run({ force: false, root }, deps);
  expect(calls).toContain("storify");
});

test("a resumed run clears research and summaries from the old stories", async () => {
  const stale = join(root, "work", "2026-10-31", "research");
  deps.research = vi.fn(async () => {
    await mkdir(stale, { recursive: true });
    await writeFile(join(stale, "0001.json"), "{}");
    throw new Error("nope");
  });
  await run({ force: false, root }, deps).catch(() => {});

  deps.hear = vi.fn(async () => ({ segments: [{ ...seg, text: "novo" }], gaps: [] }));
  deps.research = vi.fn(async () => new Map());
  await run({ force: false, root }, deps);
  expect(existsSync(join(stale, "0001.json"))).toBe(false);
});

test("a digest failure keeps the main output and the media for a rerun", async () => {
  deps.digest = fails();
  await run({ force: false, root }, deps).catch(() => {});
  expect(existsSync(join(root, "output", "2026-10-31.json"))).toBe(true);
  expect(deps.cleanupMedia).not.toHaveBeenCalled();
});

test("a resumed run clears digests of the old stories", async () => {
  const stale = join(root, "work", "2026-10-31", "digest");
  deps.research = vi.fn(async () => {
    await mkdir(stale, { recursive: true });
    await writeFile(join(stale, "0001.json"), "{}");
    throw new Error("nope");
  });
  await run({ force: false, root }, deps).catch(() => {});

  deps.hear = vi.fn(async () => ({ segments: [{ ...seg, text: "novo" }], gaps: [] }));
  deps.research = vi.fn(async () => new Map());
  await run({ force: false, root }, deps);
  expect(existsSync(join(stale, "0001.json"))).toBe(false);
});

test("an unchanged transcript reuses the saved stories", async () => {
  deps.research = fails();
  await run({ force: false, root }, deps).catch(() => {});
  calls.length = 0;
  await run({ force: false, root }, deps).catch(() => {});
  expect(calls).not.toContain("storify");
});

test("a finished run with gaps keeps media and warns", async () => {
  const lines: string[] = [];
  deps.log = (line) => void lines.push(line);
  deps.hear = vi.fn(async () => ({ segments: [seg], gaps: [{ start_s: 0, end_s: 120, reason: "bad" }] }));
  await run({ force: false, root }, deps);
  expect(deps.cleanupMedia).not.toHaveBeenCalled();
  expect(lines.join("\n")).toMatch(/1 audio gap/i);
});

test("a rerun retries an episode that finished with gaps", async () => {
  const dir = join(root, "work", "2026-10-31");
  deps.hear = vi.fn(async () => ({ segments: [seg], gaps: [{ start_s: 0, end_s: 120, reason: "bad" }] }));
  await run({ force: false, root, date: "2026-10-31" }, deps);
  await writeFile(join(dir, "video.mp4"), "v");

  deps.hear = vi.fn(async () => ({ segments: [seg], gaps: [] }));
  await run({ force: false, root, date: "2026-10-31" }, deps);
  expect(deps.hear).toHaveBeenCalled();
  expect(deps.cleanupMedia).toHaveBeenCalled();
});

test("a secondary episode on a shared date gets its own work folder and output", async () => {
  deps.find = vi.fn(async () => ({ ...selection, secondary: true }));
  const path = await run({ force: false, root, url: URL_OK }, deps);
  expect(path).toContain("2026-10-31-31-out-2026-3.json");
  expect(existsSync(join(root, "work", "2026-10-31-31-out-2026-3"))).toBe(true);
  expect(existsSync(join(root, "output", "2026-10-31.json"))).toBe(false);
});

test("a run with a failed story keeps the video and reports it", async () => {
  const lines: string[] = [];
  deps.log = (line) => void lines.push(line);
  const digest = await deps.digest(undefined as never, undefined as never);
  deps.digest = vi.fn(async () => ({ ...digest, run: { ...digest.run, failed_stories: [2] } }));
  await run({ force: false, root }, deps);
  expect(deps.cleanupMedia).not.toHaveBeenCalled();
  expect(lines.join("\n")).toMatch(/1 failed stor/);
});

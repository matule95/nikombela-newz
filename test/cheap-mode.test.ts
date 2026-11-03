import { spawnSync } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, test, vi } from "vitest";
import { Checkpoint } from "../src/checkpoint.js";
import { parseArgs, type RunDeps, run } from "../src/cli.js";
import { loadConfig } from "../src/config.js";
import type { Selection } from "../src/dates.js";
import { extractFrames, selectCaptionChanges } from "../src/ffmpeg.js";
import type { OpenRouter } from "../src/openrouter.js";
import { see } from "../src/steps/see.js";

test("the caption band filter is the default", () => {
  expect(loadConfig({ OPENROUTER_API_KEY: "x" }).frameFilter).toBe("caption-band");
});

test("FRAME_FILTER can keep all frames", () => {
  expect(loadConfig({ OPENROUTER_API_KEY: "x", FRAME_FILTER: "all" }).frameFilter).toBe("all");
});

test("batches saved by the other filter are not reused for different frames", async () => {
  const checkpoint = new Checkpoint(await mkdtemp(join(tmpdir(), "filter-")));
  await checkpoint.write("see/0000", { events: [{ t: 8000, kind: "headline", text: "antigo" }] });
  const chatJson = vi.fn(async () => ({ events: [{ t: 0, kind: "headline", text: "novo" }] }));
  const or = { chatJson } as unknown as OpenRouter;
  const config = loadConfig({ OPENROUTER_API_KEY: "x" });
  const loadFrames = async () => [{ t: 0, path: join(dir, "band.mp4") }];
  const { events } = await see({ or, config, checkpoint, loadFrames }, "v.mp4");
  expect(events.map((e) => e.text)).toEqual(["novo"]);
});

test("an unknown FRAME_FILTER is rejected", () => {
  expect(() => loadConfig({ OPENROUTER_API_KEY: "x", FRAME_FILTER: "nope" })).toThrow(/FRAME_FILTER/);
});

test("parseArgs accepts --root", () => {
  expect(parseArgs(["--root", "experiments/cheap"])).toEqual({ force: false, root: "experiments/cheap" });
});

let dir: string;
const ffmpeg = (...args: string[]) =>
  expect(spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args]).status).toBe(0);

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "band-"));
  // The top of the picture keeps moving while the lower band stays still, then changes at 8s.
  ffmpeg(
    "-f", "lavfi", "-i", "testsrc=s=640x360:d=19:r=10",
    "-vf", "drawbox=y=ih*0.7:w=iw:h=ih*0.3:color=black:t=fill,drawbox=y=ih*0.78:w=iw:h=ih*0.17:color=white:t=fill:enable='gte(t,8)'",
    "-pix_fmt", "yuv420p", join(dir, "band.mp4"),
  );
});

test("without the filter, moving footage keeps every frame", async () => {
  const frames = await extractFrames(join(dir, "band.mp4"), join(dir, "all"));
  expect(frames.map((f) => f.t)).toEqual([0, 4, 8, 12, 16]);
});

test("the caption band filter keeps only frames where the band changed", async () => {
  const frames = await extractFrames(join(dir, "band.mp4"), join(dir, "filtered"), { captionBand: true });
  expect(frames.map((f) => f.t)).toEqual([0, 8]);
});

const sig = (value: number) => new Uint8Array(512).fill(value);

test("an unchanged band keeps only the first frame and the regular check", () => {
  const frames = Array.from({ length: 11 }, () => sig(200));
  expect(selectCaptionChanges(frames)).toEqual([0, 5, 10]);
});

test("a changed band keeps that frame and restarts the regular check", () => {
  const frames = [sig(200), sig(200), sig(120), sig(120), sig(120), sig(120), sig(120), sig(120)];
  expect(selectCaptionChanges(frames)).toEqual([0, 2, 7]);
});

test("small noise in the band does not count as a change", () => {
  expect(selectCaptionChanges([sig(200), sig(203), sig(198)])).toEqual([0]);
});

test("a gradual change is caught against the last kept frame", () => {
  expect(selectCaptionChanges([sig(100), sig(106), sig(112), sig(118)])).toEqual([0, 2]);
});

const URL_OK = "https://www.stvplay.co.mz/jornal-da-noite/season:3/videos/31-out-2026-3";
const selection: Selection = {
  listing: { title: "31 Out 2026", slug: "31-out-2026-3", url: URL_OK, durationS: 2505 },
  date: "2026-10-31",
  dateConfidence: "high",
  alternatives: [],
};

test("each paid step reports the running cost", async () => {
  const lines: string[] = [];
  const empty = { segments: [], gaps: [] };
  const deps: RunDeps = {
    loadConfig: () => loadConfig({ OPENROUTER_API_KEY: "x" }),
    checkTools: async () => {},
    find: async () => selection,
    download: async () => ({ videoPath: "v.mp4", durationS: 2505 }),
    hear: async () => empty,
    see: async () => ({ events: [], gaps: [] }),
    storify: async () => [],
    research: async () => new Map(),
    summarise: async () => [],
    digest: vi.fn(async () => ({
      episode: { date: "2026-10-31", title: "t", url: URL_OK },
      stories: [],
      run: { model: "m", cost_usd: 0, context_cost_usd: 0, failed_stories: [], context_applied: false, steps: {}, generated_at: "2026-11-02T08:00:00Z" },
    })),
    context: async (_d, _id, input) => input,
    cleanupMedia: async () => {},
    log: (line) => void lines.push(line),
  };
  await run({ force: false, root: await mkdtemp(join(tmpdir(), "cost-")) }, deps);
  expect(lines.filter((l) => l.includes("so far"))).toHaveLength(5);
});

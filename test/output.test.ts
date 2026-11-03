import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import type { Selection } from "../src/dates.js";
import type { Story } from "../src/schema.js";
import { buildOutput, cleanupMedia, writeOutput } from "../src/steps/output.js";

const selection: Selection = {
  listing: { title: "31 Out 2026", slug: "31-out-2026-3", url: "https://x/31-out-2026-3", durationS: 2505 },
  date: "2026-10-31",
  dateConfidence: "high",
  alternatives: [],
};
const story: Story = {
  order: 1,
  headline: "H",
  type: "news",
  start_s: 0,
  end_s: 10,
  speakers: [],
  on_screen_text: [],
  transcript: [
    { start_s: 0, end_s: 5, speaker: "A", language: "pt", text: "x", uncertain: true },
    { start_s: 5, end_s: 9, speaker: "A", language: "pt", text: "y", uncertain: false },
  ],
  research: { sources: [], new_facts: [], conflicts: [] },
  summary: "S",
  summary_basis: "broadcast_only",
};
const input = {
  selection,
  durationS: 2505.536,
  stories: [story],
  audioGaps: [{ start_s: 300, end_s: 600, reason: "bad" }],
  visualGaps: [],
  models: { hear: "m" },
  costUsd: 0.5,
  steps: {},
  generatedAt: "2026-11-02T08:00:00.000Z",
};

test("buildOutput validates against the schema", () => {
  const bad = { ...story, type: "gossip" } as unknown as Story;
  expect(() => buildOutput({ ...input, stories: [bad] })).toThrow();
});

test("quality reports gaps and the uncertain count", () => {
  const { quality } = buildOutput(input);
  expect(quality.audio_gaps).toHaveLength(1);
  expect(quality.uncertain_segments).toBe(1);
});

test("stories that should have a summary but don't are listed", () => {
  const failed = { ...story, order: 5, summary: null, summary_basis: null };
  const ad = { ...story, order: 6, type: "ad" as const, summary: null, summary_basis: null };
  expect(buildOutput({ ...input, stories: [story, failed, ad] }).quality.failed_stories).toEqual([5]);
});

test("run.cost_usd comes from the input", () => {
  expect(buildOutput(input).run.cost_usd).toBe(0.5);
});

test("episode details come from the selection", () => {
  expect(buildOutput(input).episode).toEqual({
    date: "2026-10-31",
    date_confidence: "high",
    title: "31 Out 2026",
    url: "https://x/31-out-2026-3",
    duration_s: 2506,
    alternatives: [],
  });
});

test("writeOutput leaves one complete file and no temp file", async () => {
  const dir = await mkdtemp(join(tmpdir(), "out-"));
  const path = join(dir, "output", "2026-10-31.json");
  await writeOutput(path, buildOutput(input));
  expect(await readdir(join(dir, "output"))).toEqual(["2026-10-31.json"]);
  expect(JSON.parse(await readFile(path, "utf8")).episode.date).toBe("2026-10-31");
});

test("cleanupMedia removes video, chunks and frames but keeps step JSON", async () => {
  const dir = await mkdtemp(join(tmpdir(), "clean-"));
  await mkdir(join(dir, "frames"));
  await mkdir(join(dir, "chunks"));
  await mkdir(join(dir, "hear"));
  await writeFile(join(dir, "video.mp4"), "v");
  await writeFile(join(dir, "video.part.mp4"), "v");
  await writeFile(join(dir, "frames", "000001.jpg"), "f");
  await writeFile(join(dir, "hear", "0000.json"), "{}");
  await writeFile(join(dir, "storify.json"), "[]");
  await cleanupMedia(dir);
  expect((await readdir(dir)).sort()).toEqual(["hear", "storify.json"]);
  expect(existsSync(join(dir, "hear", "0000.json"))).toBe(true);
});

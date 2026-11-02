import { spawnSync } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, test } from "vitest";
import {
  checkTools,
  cutAudioChunk,
  extractFrames,
  frameTime,
  planChunks,
  probeDurationS,
  selectRenditions,
} from "../src/ffmpeg.js";

test("planChunks covers the episode with 30s overlaps", () => {
  expect(planChunks(1250)).toEqual([
    { index: 0, startS: 0, endS: 600 },
    { index: 1, startS: 570, endS: 1170 },
    { index: 2, startS: 1140, endS: 1250 },
  ]);
});

test("planChunks handles a short episode", () => {
  expect(planChunks(100)).toEqual([{ index: 0, startS: 0, endS: 100 }]);
});

test("planChunks does not add a chunk that would be only overlap", () => {
  expect(planChunks(600)).toEqual([{ index: 0, startS: 0, endS: 600 }]);
});

const MASTER_URL = "https://cdn.example/exp=1/abc/v2/playlist/av/primary/prot/x/playlist.m3u8?omit=1";
const master = (...videos: [number, number, string][]) =>
  [
    "#EXTM3U",
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a1",URI="../../../../audio/low/media.m3u8",BANDWIDTH=64000',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a2",URI="../../../../audio/hi/media.m3u8",BANDWIDTH=192000',
    ...videos.flatMap(([h, bw, uri]) => [
      `#EXT-X-STREAM-INF:BANDWIDTH=${bw},RESOLUTION=${Math.round((h * 16) / 9)}x${h},AUDIO="a1"`,
      uri,
    ]),
  ].join("\n");

test("selectRenditions picks 720p over 1080p and 360p", () => {
  const r = selectRenditions(
    master([360, 500000, "360/media.m3u8"], [1080, 5000000, "1080/media.m3u8"], [720, 2000000, "720/media.m3u8"]),
    MASTER_URL,
  );
  expect(r.videoUrl).toContain("/720/media.m3u8");
});

test("selectRenditions picks the highest under 720p when none is 720p", () => {
  const r = selectRenditions(master([360, 500000, "360/m.m3u8"], [540, 900000, "540/m.m3u8"]), MASTER_URL);
  expect(r.videoUrl).toContain("/540/m.m3u8");
});

test("selectRenditions picks the highest bitrate audio", () => {
  const r = selectRenditions(master([720, 2000000, "720/m.m3u8"]), MASTER_URL);
  expect(r.audioUrl).toContain("/audio/hi/media.m3u8");
});

test("selectRenditions resolves relative URIs against the master URL", () => {
  const r = selectRenditions(master([720, 2000000, "720/m.m3u8"]), MASTER_URL);
  expect(r.videoUrl).toBe("https://cdn.example/exp=1/abc/v2/playlist/av/primary/prot/x/720/m.m3u8");
  expect(r.audioUrl).toBe("https://cdn.example/exp=1/abc/v2/playlist/audio/hi/media.m3u8");
});

test("selectRenditions reports a master with no video", () => {
  expect(() => selectRenditions("#EXTM3U", MASTER_URL)).toThrow(/video/i);
});

test("frameTime converts pts index to seconds at 4s spacing", () => {
  expect(frameTime("000012.jpg")).toBe(48);
});

test("checkTools names the missing binary", async () => {
  await expect(checkTools(["ffmpeg-does-not-exist"])).rejects.toThrow(/ffmpeg-does-not-exist/);
});

describe("on a real clip", () => {
  let dir: string;
  let clip: string;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "with space-"));
    clip = join(dir, "clip.mp4");
    const made = spawnSync("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=blue:s=640x360:d=24",
      "-f", "lavfi", "-i", "sine=frequency=440:duration=24", "-shortest", "-pix_fmt", "yuv420p", clip,
    ]);
    expect(made.status).toBe(0);
  });

  test("probeDurationS reads the duration", async () => {
    expect(await probeDurationS(clip)).toBeCloseTo(24, 0);
  });

  test("cutAudioChunk writes a chunk of the requested length", async () => {
    const out = join(dir, "chunk.mp3");
    await cutAudioChunk(clip, { index: 0, startS: 5, endS: 15 }, out);
    expect(await probeDurationS(out)).toBeCloseTo(10, 0);
  });

  test("extractFrames drops duplicates in a static clip", async () => {
    const frames = await extractFrames(clip, join(dir, "frames"));
    expect(frames.length).toBeGreaterThan(0);
    expect(frames.length).toBeLessThan(3);
    expect(frames[0]!.t).toBe(0);
  });

  test("extractFrames labels changing frames with their real time", async () => {
    const moving = join(dir, "moving.mp4");
    const made = spawnSync("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc=s=640x360:d=15:r=10",
      "-pix_fmt", "yuv420p", moving,
    ]);
    expect(made.status).toBe(0);
    const frames = await extractFrames(moving, join(dir, "moving-frames"));
    expect(frames.map((f) => f.t)).toEqual([0, 4, 8, 12]);
  });
});

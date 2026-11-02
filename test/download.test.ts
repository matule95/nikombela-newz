import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { SignedOutError } from "../src/browser.js";
import { assertNotDrm, checkDuration, DrmError, ensureVideo } from "../src/steps/download.js";

test.each([[false], ["false"]])("assertNotDrm accepts %s", (value) => {
  expect(() => assertNotDrm(value)).not.toThrow();
});

test.each([["true"], [true], [undefined], [null]])("assertNotDrm rejects %s", (value) => {
  expect(() => assertNotDrm(value)).toThrow(DrmError);
});

test("checkDuration tolerates 5 seconds", () => {
  expect(checkDuration(2505.48, 2505)).toBe(true);
  expect(checkDuration(2400, 2505)).toBe(false);
});

let dir: string;
let video: string;
let part: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "dl-"));
  video = join(dir, "video.mp4");
  part = join(dir, "video.part.mp4");
});

const writes = (text: string) => async (path: string) => writeFile(path, text);

test("an existing .part file is removed and never used", async () => {
  await writeFile(part, "partial");
  const fetchTo = vi.fn(async (path: string) => {
    expect(existsSync(path)).toBe(false);
    await writeFile(path, "complete");
  });
  await ensureVideo(dir, 100, fetchTo, async () => 100);
  expect(await readFile(video, "utf8")).toBe("complete");
  expect(existsSync(part)).toBe(false);
});

test("a complete file with the right duration is reused", async () => {
  await writeFile(video, "complete");
  const fetchTo = vi.fn(writes("new"));
  const result = await ensureVideo(dir, 100, fetchTo, async () => 100);
  expect(fetchTo).not.toHaveBeenCalled();
  expect(result).toEqual({ videoPath: video, durationS: 100 });
});

test("a final file with the wrong duration is replaced", async () => {
  await writeFile(video, "stale");
  const probe = vi.fn(async (path: string) => (path === video && (await readFile(path, "utf8")) === "stale" ? 10 : 100));
  await ensureVideo(dir, 100, writes("fresh"), probe);
  expect(await readFile(video, "utf8")).toBe("fresh");
});

test("a short download is retried once, then fails and leaves no video", async () => {
  const fetchTo = vi.fn(writes("short"));
  await expect(ensureVideo(dir, 100, fetchTo, async () => 50)).rejects.toThrow(/duration/i);
  expect(fetchTo).toHaveBeenCalledTimes(2);
  expect(existsSync(video)).toBe(false);
});

test("expired session during download raises SignedOutError without a retry", async () => {
  const fetchTo = vi.fn(async () => {
    throw new SignedOutError();
  });
  await expect(ensureVideo(dir, 100, fetchTo, async () => 100)).rejects.toThrow(SignedOutError);
  expect(fetchTo).toHaveBeenCalledTimes(1);
});

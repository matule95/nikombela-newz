import { rename, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { assertSignedIn, SignedOutError } from "../browser.js";
import type { Selection } from "../dates.js";
import { downloadHls, probeShortestStreamS, selectRenditions } from "../ffmpeg.js";

const PLAYER_TIMEOUT_MS = 60_000;

export class DrmError extends Error {
  constructor() {
    super("This episode is DRM-protected or its status is unknown, so the run stopped.");
  }
}

export function assertNotDrm(value: unknown): void {
  if (value !== false && value !== "false") throw new DrmError();
}

export function checkDuration(actualS: number, expectedS: number, toleranceS = 5): boolean {
  return Math.abs(actualS - expectedS) <= toleranceS;
}

export async function ensureVideo(
  workDir: string,
  expectedS: number,
  fetchTo: (partPath: string) => Promise<void>,
  probe: (path: string) => Promise<number> = probeShortestStreamS,
): Promise<{ videoPath: string; durationS: number }> {
  const videoPath = join(workDir, "video.mp4");
  const partPath = join(workDir, "video.part.mp4");

  if (existsSync(videoPath)) {
    const durationS = await probe(videoPath);
    if (checkDuration(durationS, expectedS)) return { videoPath, durationS };
    await rm(videoPath);
  }

  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    await rm(partPath, { force: true });
    try {
      await fetchTo(partPath);
      const durationS = await probe(partPath);
      if (checkDuration(durationS, expectedS)) {
        await rename(partPath, videoPath);
        return { videoPath, durationS };
      }
      lastError = new Error(`Downloaded duration ${durationS}s does not match the expected ${expectedS}s.`);
    } catch (error) {
      if (error instanceof SignedOutError || error instanceof DrmError) throw error;
      lastError = error;
    }
  }
  await rm(partPath, { force: true });
  throw lastError;
}

async function streamTo(page: Page, sel: Selection, partPath: string): Promise<void> {
  const playlist = page.waitForResponse((r) => r.url().includes("playlist.m3u8"), {
    timeout: PLAYER_TIMEOUT_MS,
  });
  playlist.catch(() => {});
  await page.goto(sel.listing.url, { waitUntil: "domcontentloaded" });
  await assertSignedIn(page);
  assertNotDrm(await page.evaluate(() => (window as unknown as { VHX?: { video?: { isDRM?: unknown } } }).VHX?.video?.isDRM));

  const response = await playlist;
  const masterUrl = response.url();
  const master = await response.text();
  await page.goto("about:blank");
  await downloadHls(selectRenditions(master, masterUrl), partPath);
}

export function downloadEpisode(
  page: Page,
  sel: Selection,
  workDir: string,
): Promise<{ videoPath: string; durationS: number }> {
  return ensureVideo(workDir, sel.listing.durationS, (partPath) => streamTo(page, sel, partPath));
}

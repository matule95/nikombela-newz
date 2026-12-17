import { spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";

const FRAME_SPACING_S = 4;
const MAX_VIDEO_HEIGHT = 720;
const SEGMENT_RETRIES = 3;
// A connection that dies silently would otherwise leave ffmpeg waiting forever.
const READ_TIMEOUT_S = 30;
// The read timeout does not cover every way a connection can hang, so the output file is
// watched too. Retries of a segment take up to 4 × 30 s, so this waits longer than that.
const STALL_S = 180;
// The white caption area, leaving out the on-screen clock at the right.
const CAPTION_BAND = "crop=iw*0.86:ih*0.1:0:ih*0.845";
const SIGNATURE_WIDTH = 64;
const SIGNATURE_HEIGHT = 8;
const BAND_CHANGE_THRESHOLD = 8;
const REGULAR_CHECK_FRAMES = 5;
const REFERER = "Referer: https://embed.vhx.tv/\r\n";

export interface Chunk {
  index: number;
  startS: number;
  endS: number;
}

export interface Frame {
  t: number;
  path: string;
}

// Errors never carry stream URLs, because they are signed.
const withoutUrls = (text: string) => text.replace(/https?:\/\/\S+/g, "[url]");

interface Watch {
  file: string;
  stallMs: number;
  message: string;
}

const sizeOf = (file: string) => (existsSync(file) ? statSync(file).size : -1);

function run(
  command: string,
  args: string[],
  failOn?: { pattern: RegExp; message: string },
  watch?: Watch,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let stdout = "";
    let stderr = "";
    let matched = false;
    let stalled = false;
    let lastSize = -1;
    let lastGrowth = Date.now();
    const timer = watch
      ? setInterval(() => {
          const size = sizeOf(watch.file);
          if (size !== lastSize) {
            lastSize = size;
            lastGrowth = Date.now();
          } else if (Date.now() - lastGrowth >= watch.stallMs) {
            stalled = true;
            child.kill();
          }
        }, Math.min(1000, watch.stallMs / 3))
      : undefined;
    child.on("close", () => clearInterval(timer));
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => {
      stderr = (stderr + d).slice(-2000);
      matched ||= failOn?.pattern.test(stderr) ?? false;
    });
    child.on("error", (error: NodeJS.ErrnoException) =>
      reject(
        new Error(
          error.code === "ENOENT" ? `${command} was not found on PATH.` : `${command} could not start.`,
        ),
      ),
    );
    child.on("close", (code) => {
      if (stalled) return reject(new Error(watch!.message));
      if (matched) return reject(new Error(failOn!.message));
      if (code === 0) return resolve(stdout);
      const last = stderr.trim().split(/\r?\n/).pop() ?? "";
      reject(new Error(`${command} exited with code ${code}: ${withoutUrls(last)}`));
    });
  });
}

export async function checkTools(tools = ["ffmpeg", "ffprobe"]): Promise<void> {
  for (const tool of tools) await run(tool, ["-version"]);
}

export async function probeDurationS(path: string): Promise<number> {
  const out = await run("ffprobe", [
    "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", path,
  ]);
  return Number(out.trim());
}

// The container's duration hides a stream that stops early, so check each stream.
export async function probeShortestStreamS(path: string): Promise<number> {
  const out = await run("ffprobe", [
    "-v", "error", "-show_entries", "stream=duration", "-of", "default=nw=1:nk=1", path,
  ]);
  const durations = out.split(/\s+/).map(Number).filter((d) => d > 0);
  return durations.length ? Math.min(...durations) : 0;
}

export function planChunks(durationS: number, chunkS = 600, overlapS = 30): Chunk[] {
  const chunks: Chunk[] = [];
  for (let startS = 0; ; startS += chunkS - overlapS) {
    const endS = Math.min(startS + chunkS, durationS);
    chunks.push({ index: chunks.length, startS, endS });
    if (endS >= durationS) return chunks;
  }
}

export async function cutAudioChunk(videoPath: string, chunk: Chunk, outPath: string): Promise<void> {
  await run("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y",
    "-ss", String(chunk.startS), "-t", String(chunk.endS - chunk.startS),
    "-i", videoPath, "-vn", "-ac", "1", "-ar", "16000", "-b:a", "32k", outPath,
  ]);
}

export function frameTime(filename: string): number {
  return Number.parseInt(filename, 10) * FRAME_SPACING_S;
}

function writeFrames(videoPath: string, dir: string, filter: string): Promise<string> {
  return run("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y", "-i", videoPath,
    "-vf", `fps=1/${FRAME_SPACING_S},${filter}`,
    "-fps_mode", "vfr", "-frame_pts", "1", "-q:v", "3", join(dir, "%06d.jpg"),
  ]);
}

const jpgs = async (dir: string) => (await readdir(dir)).filter((f) => f.endsWith(".jpg")).sort();

async function bandSignatures(videoPath: string, rawPath: string): Promise<Uint8Array[]> {
  await run("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y", "-i", videoPath,
    "-vf", `fps=1/${FRAME_SPACING_S},${CAPTION_BAND},scale=${SIGNATURE_WIDTH}:${SIGNATURE_HEIGHT},format=gray`,
    "-f", "rawvideo", rawPath,
  ]);
  const raw = await readFile(rawPath);
  await rm(rawPath);
  const size = SIGNATURE_WIDTH * SIGNATURE_HEIGHT;
  return Array.from({ length: Math.floor(raw.length / size) }, (_, i) => raw.subarray(i * size, (i + 1) * size));
}

// Footage moves all the time but captions rarely change, so decide on a tiny picture of the
// band alone. The regular check catches full-screen graphics, which have no band to change.
export function selectCaptionChanges(signatures: Uint8Array[]): number[] {
  const kept: number[] = [];
  signatures.forEach((signature, i) => {
    const last = kept.at(-1);
    if (last === undefined || i - last >= REGULAR_CHECK_FRAMES) return void kept.push(i);
    const previous = signatures[last]!;
    const total = signature.reduce((sum, value, p) => sum + Math.abs(value - previous[p]!), 0);
    if (total / signature.length > BAND_CHANGE_THRESHOLD) kept.push(i);
  });
  return kept;
}

export async function extractFrames(
  videoPath: string,
  dir: string,
  opts: { captionBand?: boolean } = {},
): Promise<Frame[]> {
  await mkdir(dir, { recursive: true });
  if (opts.captionBand) {
    await writeFrames(videoPath, dir, "scale=1280:-2");
    const keep = new Set(selectCaptionChanges(await bandSignatures(videoPath, `${dir}.band`)));
    const files = await jpgs(dir);
    await Promise.all(files.filter((_, i) => !keep.has(i)).map((f) => rm(join(dir, f))));
  } else {
    await writeFrames(videoPath, dir, "mpdecimate,scale=1280:-2");
  }
  return (await jpgs(dir)).map((f) => ({ t: frameTime(f), path: join(dir, f) }));
}

function attribute(line: string, name: string): string | undefined {
  return new RegExp(`(?:^|[,:])${name}=(?:"([^"]*)"|([^,]*))`).exec(line)?.slice(1).find(Boolean);
}

export function selectRenditions(master: string, masterUrl: string): { videoUrl: string; audioUrl: string } {
  const lines = master.split(/\r?\n/).map((l) => l.trim());

  const videos = lines.flatMap((line, i) => {
    const uri = lines[i + 1];
    if (!line.startsWith("#EXT-X-STREAM-INF") || !uri || uri.startsWith("#")) return [];
    const height = Number(attribute(line, "RESOLUTION")?.split("x")[1] ?? 0);
    return [{ height, uri }];
  });
  const audios = lines
    .filter((line) => line.startsWith("#EXT-X-MEDIA") && attribute(line, "TYPE") === "AUDIO")
    .flatMap((line) => {
      const uri = attribute(line, "URI");
      return uri ? [{ bandwidth: Number(attribute(line, "BANDWIDTH") ?? 0), uri }] : [];
    });

  const fitting = videos.filter((v) => v.height <= MAX_VIDEO_HEIGHT);
  const video = (fitting.length ? fitting : videos).sort((a, b) =>
    fitting.length ? b.height - a.height : a.height - b.height,
  )[0];
  const audio = audios.sort((a, b) => b.bandwidth - a.bandwidth)[0];
  if (!video) throw new Error("The stream has no video rendition.");
  if (!audio) throw new Error("The stream has no separate audio rendition.");

  return {
    videoUrl: new URL(video.uri, masterUrl).href,
    audioUrl: new URL(audio.uri, masterUrl).href,
  };
}

export async function downloadHls(
  r: { videoUrl: string; audioUrl: string },
  outPath: string,
  { readTimeoutS = READ_TIMEOUT_S, stallS = STALL_S }: { readTimeoutS?: number; stallS?: number } = {},
): Promise<void> {
  const input = (url: string) => [
    "-seg_max_retry", String(SEGMENT_RETRIES), "-rw_timeout", String(readTimeoutS * 1_000_000),
    "-headers", REFERER, "-i", url,
  ];
  // ffmpeg skips a segment it can't fetch and still exits 0, leaving a hole that durations
  // can't reveal. It only says so in a warning.
  await run(
    "ffmpeg",
    [
      "-hide_banner", "-loglevel", "warning", "-y",
      ...input(r.videoUrl),
      ...input(r.audioUrl),
      "-map", "0:v:0", "-map", "1:a:0", "-c", "copy", outPath,
    ],
    { pattern: /failed too many times/i, message: "The download skipped a stream segment." },
    { file: outPath, stallMs: stallS * 1000, message: "The download stopped receiving data." },
  );
}

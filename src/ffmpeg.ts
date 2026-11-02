import { spawn } from "node:child_process";
import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";

const FRAME_SPACING_S = 4;
const MAX_VIDEO_HEIGHT = 720;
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

function run(command: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr = (stderr + d).slice(-2000)));
    child.on("error", (error: NodeJS.ErrnoException) =>
      reject(
        new Error(
          error.code === "ENOENT" ? `${command} was not found on PATH.` : `${command} could not start.`,
        ),
      ),
    );
    child.on("close", (code) => {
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

export async function extractFrames(videoPath: string, dir: string): Promise<Frame[]> {
  await mkdir(dir, { recursive: true });
  await run("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y", "-i", videoPath,
    "-vf", `fps=1/${FRAME_SPACING_S},mpdecimate,scale=1280:-2`,
    "-fps_mode", "vfr", "-frame_pts", "1", "-q:v", "3", join(dir, "%06d.jpg"),
  ]);
  const files = (await readdir(dir)).filter((f) => f.endsWith(".jpg")).sort();
  return files.map((f) => ({ t: frameTime(f), path: join(dir, f) }));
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
): Promise<void> {
  await run("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y",
    "-headers", REFERER, "-i", r.videoUrl,
    "-headers", REFERER, "-i", r.audioUrl,
    "-map", "0:v:0", "-map", "1:a:0", "-c", "copy", outPath,
  ]);
}

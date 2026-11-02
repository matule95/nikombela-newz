import { mkdir, readFile, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import type { Checkpoint } from "../checkpoint.js";
import type { Config } from "../config.js";
import { type Chunk, cutAudioChunk, planChunks } from "../ffmpeg.js";
import { type Message, ModelResponseError, type OpenRouter } from "../openrouter.js";
import { mapLimit } from "../pool.js";
import type { Gap, Segment } from "../schema.js";

const CONCURRENCY = 3;
const CHUNK_S = 120;
const OVERLAP_S = 30;
const ANCHOR_MIN_WORDS = 5;
const ANCHOR_MARGIN_S = 20;
const ANCHOR_MAX_DRIFT_S = 15;
const MAX_WORDS_PER_MINUTE = 260;
const REPEAT_WORDS = 6;
const REPEAT_LIMIT = 5;
const MAX_TOKENS = 32_000;

export const ChunkTranscript = z.object({
  segments: z.array(
    z.object({
      start_s: z.number(),
      end_s: z.number(),
      speaker: z.string(),
      language: z.string().default("pt"),
      text: z.string(),
      uncertain: z.boolean().default(false),
    }),
  ),
});
export type ChunkTranscript = z.infer<typeof ChunkTranscript>;

const mmss = (seconds: number) => {
  const whole = Math.round(seconds);
  return `${String(Math.floor(whole / 60)).padStart(2, "0")}:${String(whole % 60).padStart(2, "0")}`;
};

const Stamp = z
  .string()
  .regex(/^\d{1,3}:\d{2}$/)
  .transform((t) => {
    const [minutes, seconds] = t.split(":").map(Number);
    return minutes! * 60 + seconds!;
  });

// Gemini's timestamps drift badly when asked for raw seconds (480 for the end of a 600s clip)
// but stay within seconds of the truth as MM:SS.
export const ModelChunk = z.preprocess(
  (value) => (Array.isArray(value) && value.length === 0 ? { segments: [] } : value),
  z.object({
    segments: z.array(
      z
        .object({
          start: Stamp,
          end: Stamp,
          speaker: z.string(),
          language: z.string().default("pt"),
          text: z.string(),
          uncertain: z.boolean().default(false),
        })
        .transform(({ start, end, ...rest }) => ({ start_s: start, end_s: end, ...rest })),
    ),
  }),
);

const buildPrompt = (lengthS: number) => `Transcribe this audio from a Mozambican television news programme, verbatim. The file is exactly ${mmss(lengthS)} long.

Rules:
- Write exactly what is said, in the language it is said. Do not translate, clean up, correct or summarise.
- Return one segment per sentence or speaker turn, and keep each under 15 seconds by splitting long turns at sentence boundaries.
- start and end are the exact MM:SS position in this audio file at which the segment begins and ends. MM:SS is minutes and seconds, so 01:05 is 65 seconds into the file.
- speaker is a consistent label within this clip, such as "Speaker 1". Use a real name only if someone says it.
- language is an ISO 639-1 code where possible, such as "pt". Use "und" if you cannot tell.
- Set uncertain to true when you cannot hear or transcribe the speech reliably, including speech in a local language you cannot follow. Never guess.
- Do not transcribe music or jingles. If the clip has no speech, return {"segments":[]}.

Return only JSON: {"segments":[{"start":"00:00","end":"00:00","speaker":"","language":"","text":"","uncertain":false}]}`;

export function validateChunk(result: ChunkTranscript, chunk: Chunk): string | null {
  const lengthS = chunk.endS - chunk.startS;
  let previous = -Infinity;
  for (const s of result.segments) {
    if (s.start_s < -1 || s.end_s > lengthS + 2 || s.end_s < s.start_s) {
      return `timestamp out of range: ${s.start_s}-${s.end_s}`;
    }
    if (s.start_s < previous) return `segments out of order at ${s.start_s}`;
    previous = s.start_s;
  }

  const words = result.segments
    .flatMap((s) => s.text.toLowerCase().split(/[^\p{L}\p{N}]+/u))
    .filter(Boolean);
  if (lengthS >= 30 && words.length / (lengthS / 60) > MAX_WORDS_PER_MINUTE) {
    return "implausible words per minute";
  }

  const counts = new Map<string, number>();
  for (let i = 0; i + REPEAT_WORDS <= words.length; i++) {
    const phrase = words.slice(i, i + REPEAT_WORDS).join(" ");
    const count = (counts.get(phrase) ?? 0) + 1;
    if (count >= REPEAT_LIMIT) return `phrase repeated ${count} times: ${phrase}`;
    counts.set(phrase, count);
  }
  return null;
}

interface Token {
  word: string;
  segment: number;
  // Offset just past the word and any punctuation attached to it.
  cut: number;
}

function tokens(segments: Segment[], include: (s: Segment) => boolean): Token[] {
  return segments.flatMap((s, segment) => {
    if (!include(s)) return [];
    return [...s.text.matchAll(/[\p{L}\p{N}]+/gu)].map((match) => {
      const space = s.text.slice(match.index).search(/\s/);
      return {
        word: match[0].toLowerCase(),
        segment,
        cut: space === -1 ? s.text.length : match.index + space,
      };
    });
  });
}

// A phrase repeated later in the programme must not pass for the same moment.
function closeInTime(a: Segment, b: Segment): boolean {
  return Math.max(a.start_s, b.start_s) - Math.min(a.end_s, b.end_s) <= ANCHOR_MAX_DRIFT_S;
}

// The two chunks heard the same audio in their overlap, so a run of shared words marks one
// moment in both, even when their clocks disagree by several seconds. The latest run wins,
// because the model sometimes skips a sentence in the first seconds of a clip.
function findAnchor(
  a: Segment[],
  b: Segment[],
  overlap: { startS: number; endS: number },
): { left: Token; right: Token } | null {
  const left = tokens(a, (s) => s.end_s >= overlap.startS - ANCHOR_MARGIN_S);
  const right = tokens(b, (s) => s.start_s <= overlap.endS + ANCHOR_MARGIN_S);

  let best: { leftEnd: number; rightEnd: number } | null = null;
  let row = new Array<number>(right.length + 1).fill(0);
  for (let i = 1; i <= left.length; i++) {
    const next = new Array<number>(right.length + 1).fill(0);
    for (let j = 1; j <= right.length; j++) {
      if (left[i - 1]!.word !== right[j - 1]!.word) continue;
      next[j] = row[j - 1]! + 1;
      const close = closeInTime(a[left[i - 1]!.segment]!, b[right[j - 1]!.segment]!);
      if (next[j]! >= ANCHOR_MIN_WORDS && close) best = { leftEnd: i - 1, rightEnd: j - 1 };
    }
    row = next;
  }
  return best && { left: left[best.leftEnd]!, right: right[best.rightEnd]! };
}

function timeAt(s: Segment, cut: number): number {
  return Math.round(s.start_s + (s.end_s - s.start_s) * (cut / s.text.length));
}

export function stitch(
  chunks: { chunk: Chunk; segments: ChunkTranscript["segments"] }[],
  overlapS = OVERLAP_S,
): Segment[] {
  const parts = [...chunks]
    .sort((x, y) => x.chunk.index - y.chunk.index)
    .map(({ chunk, segments }) => ({
      chunk,
      segments: segments
        .map((s) => ({
          ...s,
          start_s: s.start_s + chunk.startS,
          end_s: s.end_s + chunk.startS,
          speaker: `c${chunk.index}:${s.speaker}`,
        }))
        .sort((x, y) => x.start_s - y.start_s),
      first: 0,
      last: segments.length - 1,
    }));

  for (let i = 0; i + 1 < parts.length; i++) {
    const a = parts[i]!;
    const b = parts[i + 1]!;
    if (b.chunk.index !== a.chunk.index + 1) continue;

    const anchor = findAnchor(a.segments, b.segments, { startS: b.chunk.startS, endS: a.chunk.endS });
    if (anchor) {
      // Join at the exact word: chunk A's text up to it, chunk B's text after it.
      const head = a.segments[anchor.left.segment]!;
      a.segments[anchor.left.segment] = {
        ...head,
        text: head.text.slice(0, anchor.left.cut),
        end_s: timeAt(head, anchor.left.cut),
      };
      a.last = anchor.left.segment;

      const tail = b.segments[anchor.right.segment]!;
      const rest = tail.text.slice(anchor.right.cut).trim();
      if (rest) {
        b.segments[anchor.right.segment] = { ...tail, text: rest, start_s: timeAt(tail, anchor.right.cut) };
      }
      b.first = rest ? anchor.right.segment : anchor.right.segment + 1;
      continue;
    }
    // No shared words, so cut by time, but only drop what the other chunk actually has.
    const boundary = a.chunk.endS - overlapS / 2;
    const middle = (s: Segment) => (s.start_s + s.end_s) / 2;
    const nextInB = b.segments.find((s) => middle(s) >= boundary);
    const lastInA = a.segments[a.last];
    const cutA = Math.max(boundary, nextInB ? middle(nextInB) : Infinity);
    const cutB = Math.min(boundary, lastInA ? lastInA.end_s : -Infinity);
    a.last = a.segments.findLastIndex((s) => middle(s) < cutA);
    const firstInB = b.segments.findIndex((s) => middle(s) >= cutB);
    b.first = firstInB === -1 ? b.segments.length : firstInB;
  }

  return parts.flatMap((p) => p.segments.slice(p.first, p.last + 1));
}

export interface HearDeps {
  or: OpenRouter;
  config: Config;
  checkpoint: Checkpoint;
  loadAudio?: (chunk: Chunk) => Promise<string>;
}

function audioLoader(videoPath: string): (chunk: Chunk) => Promise<string> {
  return async (chunk) => {
    const path = join(dirname(videoPath), "chunks", `${String(chunk.index).padStart(4, "0")}.mp3`);
    await mkdir(dirname(path), { recursive: true });
    await cutAudioChunk(videoPath, chunk, path);
    const data = await readFile(path);
    await rm(path);
    return data.toString("base64");
  };
}

export async function hear(
  deps: HearDeps,
  videoPath: string,
  durationS: number,
): Promise<{ segments: Segment[]; gaps: Gap[] }> {
  const loadAudio = deps.loadAudio ?? audioLoader(videoPath);
  const gaps: Gap[] = [];

  const transcribe = async (chunk: Chunk): Promise<ChunkTranscript> => {
    const messages: Message[] = [
      {
        role: "user",
        content: [
          { type: "text", text: buildPrompt(chunk.endS - chunk.startS) },
          { type: "input_audio", input_audio: { data: await loadAudio(chunk), format: "mp3" } },
        ],
      },
    ];
    const request = (model: string) =>
      deps.or.chatJson({
        model,
        messages,
        schema: ModelChunk,
        validate: (result) => validateChunk(result, chunk),
        maxTokens: MAX_TOKENS,
      });
    return request(deps.config.models.hear).catch((error) => {
      if (error instanceof ModelResponseError) return request(deps.config.models.hearFallback);
      throw error;
    });
  };

  const results = await mapLimit(planChunks(durationS, CHUNK_S, OVERLAP_S), CONCURRENCY, async (chunk) => {
    const name = `hear/${String(chunk.index).padStart(4, "0")}`;
    if (await deps.checkpoint.has(name)) {
      return { chunk, segments: (await deps.checkpoint.read(name, ChunkTranscript)).segments };
    }
    try {
      const result = await transcribe(chunk);
      await deps.checkpoint.write(name, result);
      return { chunk, segments: result.segments };
    } catch (error) {
      if (!(error instanceof ModelResponseError)) throw error;
      gaps.push({ start_s: chunk.startS, end_s: chunk.endS, reason: error.message });
      return null;
    }
  });

  const heard = results.filter((r) => r !== null);
  if (heard.length === 0) throw new Error(`Every chunk failed to transcribe: ${gaps[0]?.reason}`);
  return { segments: stitch(heard), gaps: gaps.sort((a, b) => a.start_s - b.start_s) };
}

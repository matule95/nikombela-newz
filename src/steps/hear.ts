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
const CHUNK_S = 300;
const OVERLAP_S = 30;
const ANCHOR_MIN_WORDS = 5;
const ANCHOR_MARGIN_S = 20;
const SAME_SEGMENT_SHARE = 0.7;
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

const Stamp = z
  .string()
  .regex(/^\d{1,3}:\d{2}$/)
  .transform((t) => {
    const [minutes, seconds] = t.split(":").map(Number);
    return minutes! * 60 + seconds!;
  });

// Gemini's timestamps drift badly when asked for raw seconds (480 for the end of a 600s clip)
// but stay within seconds of the truth as MM:SS.
export const ModelChunk = z.object({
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
});

const PROMPT = `Transcribe this audio from a Mozambican television news programme, verbatim.

Rules:
- Write exactly what is said, in the language it is said. Do not translate, clean up, correct or summarise.
- Return one segment per sentence or speaker turn.
- start and end are the exact MM:SS position in this audio file at which the segment begins and ends. MM:SS is minutes and seconds, so 01:05 is 65 seconds into the file.
- speaker is a consistent label within this clip, such as "Speaker 1". Use a real name only if someone says it.
- language is an ISO 639-1 code where possible, such as "pt". Use "und" if you cannot tell.
- Set uncertain to true when you cannot hear or transcribe the speech reliably, including speech in a local language you cannot follow. Never guess.
- Do not transcribe music or jingles. If the clip has no speech, return an empty list.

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

const wordsOf = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

function tagged(segments: Segment[], indexes: number[]) {
  return indexes.flatMap((index) => wordsOf(segments[index]!.text).map((word) => ({ word, index })));
}

function rangeWhere(segments: Segment[], test: (s: Segment) => boolean): number[] {
  return segments.flatMap((s, i) => (test(s) ? [i] : []));
}

// The two chunks heard the same audio in their overlap, so the longest run of shared words
// marks one moment in both, even when their clocks disagree by several seconds.
function findAnchor(
  a: Segment[],
  b: Segment[],
  overlap: { startS: number; endS: number },
): { lastKept: number; firstKept: number } | null {
  const left = tagged(a, rangeWhere(a, (s) => s.end_s >= overlap.startS - ANCHOR_MARGIN_S));
  const right = tagged(b, rangeWhere(b, (s) => s.start_s <= overlap.endS + ANCHOR_MARGIN_S));

  let best = { length: 0, leftEnd: -1, rightEnd: -1 };
  let row = new Array<number>(right.length + 1).fill(0);
  for (let i = 1; i <= left.length; i++) {
    const next = new Array<number>(right.length + 1).fill(0);
    for (let j = 1; j <= right.length; j++) {
      if (left[i - 1]!.word !== right[j - 1]!.word) continue;
      next[j] = row[j - 1]! + 1;
      if (next[j]! > best.length) best = { length: next[j]!, leftEnd: i - 1, rightEnd: j - 1 };
    }
    row = next;
  }
  if (best.length < ANCHOR_MIN_WORDS) return null;

  // A segment the anchor ends inside stays, so a split sentence can repeat a few words but
  // never lose any. It only goes if chunk A already holds nearly all of its words.
  const lastKept = left[best.leftEnd]!.index;
  const owner = right[best.rightEnd]!.index;
  const finished = right[best.rightEnd + 1]?.index !== owner;
  const repeated = sharedShare(a[lastKept]!.text, b[owner]!.text) >= SAME_SEGMENT_SHARE;
  return { lastKept, firstKept: finished || repeated ? owner + 1 : owner };
}

function sharedShare(kept: string, candidate: string): number {
  const available = new Set(wordsOf(kept));
  const words = wordsOf(candidate);
  return words.filter((word) => available.has(word)).length / words.length;
}

export function stitch(
  chunks: { chunk: Chunk; segments: ChunkTranscript["segments"] }[],
  overlapS = OVERLAP_S,
): Segment[] {
  const parts = [...chunks]
    .sort((x, y) => x.chunk.index - y.chunk.index)
    .map(({ chunk, segments }) => ({
      chunk,
      segments: segments.map((s) => ({
        ...s,
        start_s: s.start_s + chunk.startS,
        end_s: s.end_s + chunk.startS,
        speaker: `c${chunk.index}:${s.speaker}`,
      })),
      first: 0,
      last: segments.length - 1,
    }));

  for (let i = 0; i + 1 < parts.length; i++) {
    const a = parts[i]!;
    const b = parts[i + 1]!;
    if (b.chunk.index !== a.chunk.index + 1) continue;

    const anchor = findAnchor(a.segments, b.segments, { startS: b.chunk.startS, endS: a.chunk.endS });
    if (anchor) {
      a.last = Math.min(a.last, anchor.lastKept);
      b.first = anchor.firstKept;
      continue;
    }
    const boundary = a.chunk.endS - overlapS / 2;
    const middle = (s: Segment) => (s.start_s + s.end_s) / 2;
    a.last = Math.min(a.last, a.segments.findLastIndex((s) => middle(s) < boundary));
    b.first = Math.max(b.segments.findIndex((s) => middle(s) >= boundary), 0);
    if (!b.segments.some((s) => middle(s) >= boundary)) b.first = b.segments.length;
  }

  return parts
    .flatMap((p) => p.segments.slice(p.first, p.last + 1))
    .sort((x, y) => x.start_s - y.start_s);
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
          { type: "text", text: PROMPT },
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

  return {
    segments: stitch(results.filter((r) => r !== null)),
    gaps: gaps.sort((a, b) => a.start_s - b.start_s),
  };
}

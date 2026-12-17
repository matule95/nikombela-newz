import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import type { Checkpoint } from "../checkpoint.js";
import type { Config } from "../config.js";
import { extractFrames, type Frame } from "../ffmpeg.js";
import { type ContentPart, ModelResponseError, type OpenRouter } from "../openrouter.js";
import { mapLimit } from "../pool.js";
import { type Gap, OnScreenEvent } from "../schema.js";

const BATCH_SIZE = 40;
const CONCURRENCY = 3;
const MERGE_WINDOW_S = 30;
const MAX_TOKENS = 16_000;

// The model sometimes sends null for a caption with no name or role.
const optional = z.string().nullish().transform((value) => value ?? undefined);
export const BatchEvents = z.object({
  events: z.array(OnScreenEvent.extend({ name: optional, role: optional })),
});

const PROMPT = `These are frames from a Mozambican television news programme. Each image is preceded by its time, as t=<seconds>.

List the text shown on screen. Copy it exactly, keeping the original language and spelling. Report each distinct item once, at the first frame where it appears.

Kinds:
- caption: the lower-third that names someone. Put the person in name and their job or title in role.
- headline: a story headline.
- ticker: text in the scrolling news band.
- location: a place name or dateline.
- other: anything else useful, such as graphics with figures. Ignore logos, the clock and channel branding.

If a frame has no text, skip it. Do not guess at text you cannot read.

Return only JSON: {"events":[{"t":0,"kind":"caption","text":"","name":"","role":""}]}`;

export function batchFrames(frames: Frame[]): Frame[][] {
  const batches: Frame[][] = [];
  for (let i = 0; i < frames.length; i += BATCH_SIZE) batches.push(frames.slice(i, i + BATCH_SIZE));
  return batches;
}

export function dedupeEvents(events: OnScreenEvent[]): OnScreenEvent[] {
  const lastSeen = new Map<string, number>();
  return [...events]
    .sort((a, b) => a.t - b.t)
    .filter((event) => {
      const key = [event.kind, event.text, event.name, event.role].join("|");
      const previous = lastSeen.get(key);
      lastSeen.set(key, event.t);
      return previous === undefined || event.t - previous >= MERGE_WINDOW_S;
    });
}

export interface SeeDeps {
  or: OpenRouter;
  config: Config;
  checkpoint: Checkpoint;
  loadFrames?: () => Promise<Frame[]>;
}

async function frameParts(batch: Frame[]): Promise<ContentPart[]> {
  const parts: ContentPart[] = [{ type: "text", text: PROMPT }];
  for (const frame of batch) {
    const data = (await readFile(frame.path)).toString("base64");
    parts.push({ type: "text", text: `t=${frame.t}` });
    parts.push({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${data}` } });
  }
  return parts;
}

export async function see(
  deps: SeeDeps,
  videoPath: string,
): Promise<{ events: OnScreenEvent[]; gaps: Gap[] }> {
  const captionBand = deps.config.frameFilter === "caption-band";
  const loadFrames =
    deps.loadFrames ?? (() => extractFrames(videoPath, join(dirname(videoPath), "frames"), { captionBand }));
  const gaps: Gap[] = [];

  const results = await mapLimit(batchFrames(await loadFrames()), CONCURRENCY, async (batch, index) => {
    // Each filter puts different frames in a batch, so their saved batches can't be mixed.
    const name = `see/${captionBand ? "band-" : ""}${String(index).padStart(4, "0")}`;
    if (await deps.checkpoint.has(name)) {
      return (await deps.checkpoint.read(name, BatchEvents)).events;
    }
    try {
      const { events } = await deps.or.chatJson({
        model: deps.config.models.see,
        messages: [{ role: "user", content: await frameParts(batch) }],
        schema: BatchEvents,
        maxTokens: MAX_TOKENS,
      });
      const times = new Set(batch.map((f) => f.t));
      const known = events.filter((e) => times.has(e.t));
      await deps.checkpoint.write(name, { events: known });
      return known;
    } catch (error) {
      if (!(error instanceof ModelResponseError)) throw error;
      gaps.push({ start_s: batch[0]!.t, end_s: batch.at(-1)!.t, reason: error.message });
      return [];
    }
  });

  return { events: dedupeEvents(results.flat()), gaps: gaps.sort((a, b) => a.start_s - b.start_s) };
}

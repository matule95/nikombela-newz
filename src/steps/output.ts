import { randomUUID } from "node:crypto";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { Selection } from "../dates.js";
import { EpisodeOutput, type Gap, type StepCosts, type Story } from "../schema.js";
import { SUMMARISED } from "./summarise.js";

const MEDIA = ["video.mp4", "video.part.mp4", "chunks", "frames"];

export function buildOutput(input: {
  selection: Selection;
  durationS: number;
  stories: Story[];
  audioGaps: Gap[];
  visualGaps: Gap[];
  models: Record<string, string>;
  costUsd: number;
  steps: StepCosts;
  generatedAt: string;
}): EpisodeOutput {
  const { selection } = input;
  return EpisodeOutput.parse({
    episode: {
      date: selection.date,
      date_confidence: selection.dateConfidence,
      title: selection.listing.title,
      url: selection.listing.url,
      duration_s: Math.round(input.durationS),
      alternatives: selection.alternatives,
    },
    stories: input.stories,
    quality: {
      audio_gaps: input.audioGaps,
      visual_gaps: input.visualGaps,
      uncertain_segments: input.stories.flatMap((s) => s.transcript).filter((s) => s.uncertain).length,
      failed_stories: input.stories
        .filter((s) => s.summary === null && SUMMARISED.includes(s.type))
        .map((s) => s.order),
    },
    run: { models: input.models, cost_usd: input.costUsd, steps: input.steps, generated_at: input.generatedAt },
  });
}

export async function writeText(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temp = `${path}.${randomUUID()}.tmp`;
  await writeFile(temp, text);
  await rename(temp, path);
}

export function writeOutput(path: string, output: unknown): Promise<void> {
  return writeText(path, JSON.stringify(output, null, 2));
}

export async function cleanupMedia(workDir: string): Promise<void> {
  await Promise.all(MEDIA.map((name) => rm(join(workDir, name), { recursive: true, force: true })));
}

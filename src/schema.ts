import { z } from "zod";

export const Segment = z.object({
  start_s: z.number(),
  end_s: z.number(),
  speaker: z.string(),
  language: z.string(),
  text: z.string(),
  uncertain: z.boolean(),
});
export type Segment = z.infer<typeof Segment>;

export const OnScreenKind = z.enum(["caption", "headline", "ticker", "location", "other"]);

export const OnScreenEvent = z.object({
  t: z.number(),
  kind: OnScreenKind,
  text: z.string(),
  name: z.string().optional(),
  role: z.string().optional(),
});
export type OnScreenEvent = z.infer<typeof OnScreenEvent>;

export const Gap = z.object({ start_s: z.number(), end_s: z.number(), reason: z.string() });
export type Gap = z.infer<typeof Gap>;

export const StoryType = z.enum(["news", "sports", "weather", "ad", "other"]);
export type StoryType = z.infer<typeof StoryType>;

export const Speaker = z.object({
  name: z.string(),
  role: z.string(),
  source: z.enum(["on_screen", "spoken", "unknown"]),
});
export type Speaker = z.infer<typeof Speaker>;

export const Source = z.object({ title: z.string(), url: z.string() });
export type Source = z.infer<typeof Source>;

export const Story = z.object({
  order: z.number().int(),
  headline: z.string(),
  type: StoryType,
  start_s: z.number(),
  end_s: z.number(),
  speakers: z.array(Speaker),
  on_screen_text: z.array(OnScreenEvent),
  transcript: z.array(Segment),
  research: z.object({
    sources: z.array(Source),
    new_facts: z.array(z.string()),
    conflicts: z.array(z.string()),
  }),
  summary: z.string().nullable(),
  summary_basis: z.enum(["broadcast_only", "broadcast_and_web"]).nullable(),
});
export type Story = z.infer<typeof Story>;

export const EpisodeOutput = z.object({
  episode: z.object({
    date: z.string(),
    date_confidence: z.enum(["high", "low"]),
    title: z.string(),
    url: z.string(),
    duration_s: z.number(),
    alternatives: z.array(z.string()),
  }),
  stories: z.array(Story),
  quality: z.object({
    audio_gaps: z.array(Gap),
    visual_gaps: z.array(Gap),
    uncertain_segments: z.number().int(),
  }),
  run: z.object({
    models: z.record(z.string(), z.string()),
    cost_usd: z.number(),
    generated_at: z.string(),
  }),
});
export type EpisodeOutput = z.infer<typeof EpisodeOutput>;

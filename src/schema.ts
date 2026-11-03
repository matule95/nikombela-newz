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

export const StepCost = z.object({
  usd: z.number(),
  calls: z.number(),
  retries: z.number(),
  prompt_tokens: z.number(),
  completion_tokens: z.number(),
  reasoning_tokens: z.number(),
});
export type StepCost = z.infer<typeof StepCost>;

export const StepCosts = z.record(z.string(), StepCost);
export type StepCosts = z.infer<typeof StepCosts>;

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
    failed_stories: z.array(z.number().int()).default([]),
  }),
  run: z.object({
    models: z.record(z.string(), z.string()),
    cost_usd: z.number(),
    steps: StepCosts.default({}),
    generated_at: z.string(),
  }),
});
export type EpisodeOutput = z.infer<typeof EpisodeOutput>;

export const StoryRefEntry = z.object({ date: z.string(), headline: z.string(), story_ref: z.string() });
export type StoryRefEntry = z.infer<typeof StoryRefEntry>;

export const DigestStory = z.object({
  order: z.number().int(),
  category: StoryType,
  headline: z.string(),
  in_brief: z.string(),
  key_points: z.array(z.string()),
  who: z.array(z.object({ name: z.string(), role: z.string(), said: z.string() })),
  where: z.array(z.string()),
  numbers: z.array(z.string()),
  quote: z.object({ speaker: z.string(), text: z.string() }).nullable(),
  why_it_matters: z.string().nullable(),
  what_next: z.string().nullable(),
  extra_from_web: z.array(z.string()),
  disputed: z.array(z.string()),
  sources: z.array(Source),
  based_on: z.enum(["broadcast_only", "broadcast_and_web"]).nullable(),
  start_s: z.number(),
  end_s: z.number(),
  status: z.enum(["novo", "em_desenvolvimento"]).default("novo"),
  context: z.string().nullable().default(null),
  what_changed: z.string().nullable().default(null),
  timeline: z.array(StoryRefEntry).default([]),
  related: z.array(StoryRefEntry).default([]),
  also_in_episode: z.array(StoryRefEntry).default([]),
  to_verify: z.array(z.string()).default([]),
});
export type DigestStory = z.infer<typeof DigestStory>;

export const EpisodeDigest = z.object({
  episode: z.object({ date: z.string(), title: z.string(), url: z.string() }),
  stories: z.array(DigestStory),
  run: z.object({
    model: z.string(),
    cost_usd: z.number(),
    context_cost_usd: z.number().default(0),
    failed_stories: z.array(z.number().int()).default([]),
    context_applied: z.boolean().default(false),
    steps: StepCosts.default({}),
    generated_at: z.string(),
  }),
});
export type EpisodeDigest = z.infer<typeof EpisodeDigest>;

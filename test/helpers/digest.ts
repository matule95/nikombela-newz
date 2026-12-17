import type { DigestStory, EpisodeDigest } from "../../src/schema.js";

export const story = (extra: Partial<DigestStory> = {}): DigestStory => ({
  order: 1,
  category: "news",
  headline: "Tarifa sobe",
  in_brief: "A tarifa sobe cinco meticais.",
  key_points: ["Ponto um"],
  who: [],
  where: [],
  numbers: [],
  quote: null,
  why_it_matters: null,
  what_next: null,
  extra_from_web: [],
  disputed: [],
  sources: [],
  based_on: "broadcast_only",
  start_s: 0,
  end_s: 1,
  status: "novo",
  context: null,
  what_changed: null,
  timeline: [],
  related: [],
  also_in_episode: [],
  to_verify: [],
  ...extra,
});

export const digest = (stories: DigestStory[], run: Partial<EpisodeDigest["run"]> = {}): EpisodeDigest => ({
  episode: { date: "2026-11-01", title: "01 Nov. 2026", url: "https://www.stvplay.co.mz/x" },
  stories,
  run: { model: "m", cost_usd: 0.27, context_cost_usd: 0.02, failed_stories: [], context_applied: false, steps: {}, generated_at: "x", ...run },
});

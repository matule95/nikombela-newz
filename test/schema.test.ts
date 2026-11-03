import { expect, test } from "vitest";
import { EpisodeDigest, EpisodeOutput, Story } from "../src/schema.js";

const specStory = {
  order: 1,
  headline: "Incêndio na Oncologia do HCM",
  type: "news",
  start_s: 95,
  end_s: 240,
  speakers: [{ name: "Nome", role: "Director", source: "on_screen" }],
  on_screen_text: [{ t: 102, kind: "headline", text: "Pacientes foram retirados com segurança" }],
  transcript: [
    { start_s: 95, end_s: 101, speaker: "Nome", language: "pt", text: "...", uncertain: false },
  ],
  research: { sources: [{ title: "...", url: "https://example.com/a" }], new_facts: ["..."], conflicts: ["..."] },
  summary: "...",
  summary_basis: "broadcast_and_web",
};

const specExample = {
  episode: {
    date: "2026-11-01",
    date_confidence: "high",
    title: "01 Nov. 2026",
    url: "https://www.stvplay.co.mz/jornal-da-noite/season:3/videos/01-nov-2026-1",
    duration_s: 3604,
    alternatives: [],
  },
  stories: [specStory],
  quality: {
    audio_gaps: [{ start_s: 1200, end_s: 1800, reason: "..." }],
    visual_gaps: [],
    uncertain_segments: 3,
  },
  run: {
    models: { hear: "google/gemini-3.7-flash" },
    cost_usd: 0.92,
    generated_at: "2026-11-02T08:00:00Z",
  },
};

test("EpisodeOutput accepts the spec example", () => {
  expect(EpisodeOutput.parse(specExample).stories[0]?.type).toBe("news");
});

test("Story rejects an unknown type", () => {
  expect(() => Story.parse({ ...specStory, type: "gossip" })).toThrow();
});

test("Story rejects an unknown speaker source", () => {
  expect(() => Story.parse({ ...specStory, speakers: [{ name: "x", role: "", source: "guess" }] })).toThrow();
});

test("an ad may have a null summary and no basis", () => {
  const ad = { ...specStory, type: "ad", summary: null, summary_basis: null };
  expect(Story.parse(ad).summary).toBeNull();
});

test("a saved digest with none of the new fields still parses", () => {
  const story = {
    order: 1, category: "news", headline: "h", in_brief: "b", key_points: ["p"], who: [], where: [], numbers: [],
    quote: null, why_it_matters: null, what_next: null, extra_from_web: [], disputed: [], sources: [],
    based_on: null, start_s: 0, end_s: 1,
  };
  const old = {
    episode: { date: "2026-10-31", title: "t", url: "u" },
    stories: [story],
    run: { model: "m", cost_usd: 0, generated_at: "x" },
  };
  const parsed = EpisodeDigest.parse(old);
  expect(parsed.run).toMatchObject({ failed_stories: [], steps: {} });
  expect(parsed.stories[0]).toMatchObject({ also_in_episode: [], to_verify: [] });
});

test("a saved output with no failed stories or steps still parses", () => {
  const old = {
    episode: { date: "d", date_confidence: "high", title: "t", url: "u", duration_s: 1, alternatives: [] },
    stories: [],
    quality: { audio_gaps: [], visual_gaps: [], uncertain_segments: 0 },
    run: { models: {}, cost_usd: 0, generated_at: "x" },
  };
  const parsed = EpisodeOutput.parse(old);
  expect(parsed.quality.failed_stories).toEqual([]);
  expect(parsed.run.steps).toEqual({});
});

import { expect, test } from "vitest";
import { readingMinutes } from "../src/edition.js";
import { EpisodeDigest } from "../src/schema.js";
import { digest, story } from "./helpers/digest.js";

test("reading time is at least 1 minute", () => {
  expect(readingMinutes(digest([]))).toEqual({ quick: 1, full: 1 });
});

test("reading time counts more words for the full read", () => {
  const long = Array.from({ length: 300 }, () => "palavra").join(" ");
  const times = readingMinutes(digest([story({ key_points: [long] })]));
  expect(times.quick).toBe(1);
  expect(times.full).toBe(2);
});

test("a digest saved before this work still parses and is timed", () => {
  const { also_in_episode: _a, to_verify: _b, status: _c, context: _d, what_changed: _e, timeline: _f, related: _g, ...old } =
    story();
  const saved = { episode: digest([]).episode, stories: [old], run: { model: "m", cost_usd: 0, generated_at: "x" } };
  expect(readingMinutes(EpisodeDigest.parse(saved)).quick).toBe(1);
});

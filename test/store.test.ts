import { existsSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { type EpisodeRecord, type LinkRecord, Store } from "../src/store.js";

let dir: string;
let store: Store;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "store-"));
  store = new Store(join(dir, "data", "news.db"));
});
afterEach(() => store.close());

const stories = (date: string) => ({ episodeId: date, date, stories: [story(date, 1), story(date, 2)] });

test("episodeIds lists stored episodes in order", () => {
  store.saveEpisode(stories("2026-11-01"));
  store.saveEpisode(stories("2026-10-31"));
  expect(store.episodeIds()).toEqual(["2026-10-31", "2026-11-01"]);
});

const story = (
  date: string,
  order: number,
  extra: Partial<EpisodeRecord["stories"][number]> = {},
): EpisodeRecord["stories"][number] => ({
  ref: `${date}#${order}`,
  episodeId: date,
  date,
  category: "news",
  headline: `H${order}`,
  card: `card ${order}`,
  embedding: new Float32Array([0.5, 0.25, -1]),
  eventCandidate: null,
  links: [],
  ...extra,
});
const episode = (date: string, ...stories: EpisodeRecord["stories"]): EpisodeRecord => ({
  episodeId: date,
  date,
  stories,
});
const link = (candidateRef: string, finalVerdict: LinkRecord["finalVerdict"] = "same_event"): LinkRecord => ({
  candidateRef,
  similarity: 0.8,
  modelVerdict: "same_event",
  finalVerdict,
  confident: true,
  evidence: "e",
  reason: "r",
  model: "m",
});

test("creates the database folder and file", () => {
  expect(existsSync(join(dir, "data", "news.db"))).toBe(true);
});

test("recentStories respects the window and excludes the given date", () => {
  store.saveEpisode(episode("2026-08-01", story("2026-08-01", 1)));
  store.saveEpisode(episode("2026-10-01", story("2026-10-01", 1)));
  store.saveEpisode(episode("2026-10-20", story("2026-10-20", 1)));
  const recent = store.recentStories("2026-10-20", 60);
  expect(recent.map((s) => s.date)).toEqual(["2026-10-01"]);
});

test("embeddings survive a save and load", () => {
  store.saveEpisode(episode("2026-10-01", story("2026-10-01", 1)));
  const [loaded] = store.recentStories("2026-10-02", 60);
  expect([...loaded!.embedding]).toEqual([0.5, 0.25, -1]);
  expect(loaded!.eventId).toBeNull();
});

test("joining a story with no event creates one holding both", () => {
  store.saveEpisode(episode("2026-10-01", story("2026-10-01", 1)));
  store.saveEpisode(
    episode("2026-10-02", story("2026-10-02", 1, { eventCandidate: "2026-10-01#1", links: [link("2026-10-01#1")] })),
  );
  const history = store.eventStories("2026-10-02#1", 8);
  expect(history.map((s) => s.ref)).toEqual(["2026-10-02#1", "2026-10-01#1"]);
  expect(history[0]!.eventId).toBe(history[1]!.eventId);
  expect(store.event(history[0]!.eventId!)).toMatchObject({ first_date: "2026-10-01", last_date: "2026-10-02" });
});

test("joining a story with an event adds to it and moves last_date", () => {
  store.saveEpisode(episode("2026-10-01", story("2026-10-01", 1)));
  store.saveEpisode(episode("2026-10-02", story("2026-10-02", 1, { eventCandidate: "2026-10-01#1" })));
  store.saveEpisode(episode("2026-10-03", story("2026-10-03", 1, { eventCandidate: "2026-10-02#1" })));
  const history = store.eventStories("2026-10-03#1", 8);
  expect(history).toHaveLength(3);
  expect(store.event(history[0]!.eventId!)).toMatchObject({ first_date: "2026-10-01", last_date: "2026-10-03" });
});

test("two stories in one episode joining the same candidate share one event", () => {
  store.saveEpisode(episode("2026-10-01", story("2026-10-01", 1)));
  store.saveEpisode(
    episode(
      "2026-10-02",
      story("2026-10-02", 1, { eventCandidate: "2026-10-01#1" }),
      story("2026-10-02", 2, { eventCandidate: "2026-10-01#1" }),
    ),
  );
  expect(store.eventStories("2026-10-01#1", 8)).toHaveLength(3);
});

test("every link is stored, including rejected ones", () => {
  store.saveEpisode(episode("2026-10-01", story("2026-10-01", 1), story("2026-10-01", 2)));
  store.saveEpisode(
    episode("2026-10-02", story("2026-10-02", 1, { links: [link("2026-10-01#1", "different"), link("2026-10-01#2", "related")] })),
  );
  expect(store.linksFor("2026-10-02#1").map((l) => l.final_verdict).sort()).toEqual(["different", "related"]);
});

test("saving an episode again replaces its rows and links", () => {
  store.saveEpisode(episode("2026-10-01", story("2026-10-01", 1)));
  store.saveEpisode(episode("2026-10-02", story("2026-10-02", 1, { links: [link("2026-10-01#1", "related")] })));
  store.saveEpisode(episode("2026-10-02", story("2026-10-02", 2)));
  const refs = store.recentStories("2026-10-03", 60).map((s) => s.ref).sort();
  expect(refs).toEqual(["2026-10-01#1", "2026-10-02#2"]);
  expect(store.linksFor("2026-10-02#1")).toEqual([]);
});

test("replacing an episode removes events left with fewer than 2 stories", () => {
  store.saveEpisode(episode("2026-10-01", story("2026-10-01", 1)));
  store.saveEpisode(episode("2026-10-02", story("2026-10-02", 1, { eventCandidate: "2026-10-01#1" })));
  const eventId = store.eventStories("2026-10-02#1", 8)[0]!.eventId!;
  store.saveEpisode(episode("2026-10-02", story("2026-10-02", 1)));
  expect(store.event(eventId)).toBeUndefined();
  expect(store.recentStories("2026-10-03", 60).every((s) => s.eventId === null)).toBe(true);
});

test("eventStories returns newest first and honours the limit", () => {
  store.saveEpisode(episode("2026-10-01", story("2026-10-01", 1)));
  store.saveEpisode(episode("2026-10-02", story("2026-10-02", 1, { eventCandidate: "2026-10-01#1" })));
  store.saveEpisode(episode("2026-10-03", story("2026-10-03", 1, { eventCandidate: "2026-10-02#1" })));
  expect(store.eventStories("2026-10-03#1", 2).map((s) => s.date)).toEqual(["2026-10-03", "2026-10-02"]);
});

test("eventStories returns a story alone when it has no event", () => {
  store.saveEpisode(episode("2026-10-01", story("2026-10-01", 1)));
  expect(store.eventStories("2026-10-01#1", 8).map((s) => s.ref)).toEqual(["2026-10-01#1"]);
});

test("a failed save leaves the database unchanged", () => {
  store.saveEpisode(episode("2026-10-01", story("2026-10-01", 1)));
  const broken = episode("2026-10-02", story("2026-10-02", 1), story("2026-10-02", 2, { eventCandidate: "missing#1" }));
  expect(() => store.saveEpisode(broken)).toThrow(/missing#1/);
  expect(store.recentStories("2026-10-03", 60).map((s) => s.ref)).toEqual(["2026-10-01#1"]);
});

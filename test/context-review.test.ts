import { existsSync, readFileSync } from "node:fs";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { type RunDeps, run } from "../src/cli.js";
import { loadConfig } from "../src/config.js";
import { ModelResponseError, type OpenRouter } from "../src/openrouter.js";
import type { DigestStory, EpisodeDigest } from "../src/schema.js";
import { contextEpisode } from "../src/steps/context.js";
import { evidenceHolds, judgeStory, settleVerdict } from "../src/steps/links.js";
import { Store, type EpisodeRecord } from "../src/store.js";

const config = loadConfig({ OPENROUTER_API_KEY: "x" });

const story = (order: number, headline: string): DigestStory => ({
  order, category: "news", headline, in_brief: `${headline} segundo a FEMATRO`, key_points: ["ponto"],
  who: [], where: ["Maputo"], numbers: [], quote: null, why_it_matters: null, what_next: null,
  extra_from_web: [], disputed: [], sources: [], based_on: "broadcast_only", start_s: 0, end_s: 1,
  status: "novo", context: null, what_changed: null, timeline: [], related: [], also_in_episode: [], to_verify: [],
});
const digest = (date: string, stories: DigestStory[]): EpisodeDigest => ({
  episode: { date, title: date, url: "u" },
  stories,
  run: { model: "m", cost_usd: 0, context_cost_usd: 0, failed_stories: [], context_applied: false, steps: {}, generated_at: "x" },
});
const same = { verdict: "same_event", evidence_today: "FEMATRO", evidence_past: "FEMATRO", confident: true, reason: "" };

type Judge = (refs: string[]) => unknown;
function fakeOr(judge?: Judge) {
  const chatJson = vi.fn(async (req: { model: string; messages: { content: string }[] }) => {
    const refs = [...req.messages.at(-1)!.content.matchAll(/ref="([^"]+)"/g)].map((m) => m[1]!);
    if (req.model === config.models.link) return judge?.(refs) ?? { verdicts: refs.map((ref) => ({ ...same, ref })) };
    return { context: "Antes.", what_changed: "Agora.", refs };
  });
  const embed = vi.fn(async ({ input }: { input: string[] }) => input.map(() => [1, 0]));
  return { chatJson, embed } as unknown as OpenRouter;
}

let dbPath: string;
let logs: string[];
beforeEach(async () => {
  dbPath = join(await mkdtemp(join(tmpdir(), "review-")), "data", "news.db");
  logs = [];
});
const apply = (date: string, stories: DigestStory[], judge?: Judge) =>
  contextEpisode(
    { or: fakeOr(judge), config, dbPath, costUsd: () => 0, log: (l) => void logs.push(l) },
    date,
    digest(date, stories),
  );
const timeline = (d: EpisodeDigest) => d.stories[0]!.timeline.map((t) => t.date);

// Three days of one event, so a rerun has later stories depending on it.
async function threeDays() {
  await apply("2026-10-01", [story(1, "Tarifa um")]);
  await apply("2026-10-02", [story(1, "Tarifa dois")]);
  await apply("2026-10-03", [story(1, "Tarifa tres")]);
}

test("rerunning the first episode of an event keeps the event together", async () => {
  await threeDays();
  await apply("2026-10-01", [story(1, "Tarifa um")]);
  const next = await apply("2026-10-04", [story(1, "Tarifa quatro")]);
  expect(timeline(next)).toEqual(["2026-10-01", "2026-10-02", "2026-10-03"]);
});

test("rerunning the first of two stories keeps their event", async () => {
  await apply("2026-10-01", [story(1, "Tarifa um")]);
  await apply("2026-10-02", [story(1, "Tarifa dois")]);
  await apply("2026-10-01", [story(1, "Tarifa um")]);
  const next = await apply("2026-10-03", [story(1, "Tarifa tres")]);
  expect(timeline(next)).toEqual(["2026-10-01", "2026-10-02"]);
});

test("a story whose verdict changes on rerun leaves the event", async () => {
  await apply("2026-10-01", [story(1, "Tarifa um")]);
  await apply("2026-10-02", [story(1, "Tarifa dois")]);
  await apply("2026-10-02", [story(1, "Tarifa dois")], () => ({ verdicts: [] }));
  const store = new Store(dbPath);
  expect(store.eventStories("2026-10-02#1", 8).map((s) => s.ref)).toEqual(["2026-10-02#1"]);
  store.close();
});

test("a rerun that removes a cited story warns that a rebuild is needed", async () => {
  await apply("2026-10-01", [story(1, "Tarifa um")]);
  await apply("2026-10-02", [story(1, "Tarifa dois")]);
  await apply("2026-10-01", [story(5, "Tarifa um")]);
  expect(logs.join("\n")).toMatch(/npm run context -- --rebuild/);
});

test("a repeated verdict from the model keeps the first and doesn't fail the episode", async () => {
  await apply("2026-10-01", [story(1, "Tarifa um")]);
  const result = await apply("2026-10-02", [story(1, "Tarifa dois")], (refs) => ({
    verdicts: [{ ...same, ref: refs[0] }, { ...same, ref: refs[0], verdict: "different" }],
  }));
  expect(result.stories[0]?.status).toBe("em_desenvolvimento");
});

test("judgeStory keeps only the first verdict per ref", async () => {
  const or = { chatJson: vi.fn(async () => ({ verdicts: [{ ...same, ref: "a" }, { ...same, ref: "a" }] })) };
  const candidate = {
    ref: "a", episodeId: "d", date: "d", category: "news", headline: "h", card: "c",
    embedding: new Float32Array([1]), eventId: null,
  };
  const verdicts = await judgeStory({ or: or as unknown as OpenRouter, config }, "card", [candidate]);
  expect(verdicts).toHaveLength(1);
});

test.each([["para"], ["este ano"], ["Pessoas"], ["Locais"], ["1"], ["sobre a"]])(
  "%s is not evidence",
  (phrase) => {
    const card = "Pessoas: para este ano 1 sobre a\nLocais: Maputo";
    expect(evidenceHolds(phrase, card)).toBe(false);
  },
);

test.each([["Maputo"], ["cinco meticais"], ["2027"], ["13 detidos"], ["Banco de Moçambique"]])(
  "%s is evidence",
  (phrase) => {
    const card = "Maputo, cinco meticais, 2027, 13 detidos, Banco de Moçambique";
    expect(evidenceHolds(phrase, card)).toBe(true);
  },
);

test("two unrelated cards can't be linked through their labels", () => {
  const raw = { ref: "a", verdict: "same_event" as const, evidence_today: "Pessoas", evidence_past: "Pessoas", confident: true, reason: "" };
  const card = (x: string) => `${x}\nLocais: \nPessoas: `;
  expect(settleVerdict(raw, card("um"), card("dois"))).toBe("different");
});

test("two same_event stories with no event both reach the timeline", async () => {
  await apply("2026-10-01", [story(1, "Tarifa um")], () => ({ verdicts: [] }));
  await apply("2026-10-02", [story(1, "Tarifa dois")], () => ({ verdicts: [] }));
  const result = await apply("2026-10-03", [story(1, "Tarifa tres")]);
  expect(timeline(result)).toEqual(["2026-10-01", "2026-10-02"]);
  const store = new Store(dbPath);
  expect(store.eventStories("2026-10-01#1", 8)).toHaveLength(3);
  store.close();
});

test("a same_event story in another event appears under related", async () => {
  const none = () => ({ verdicts: [] });
  await apply("2026-10-01", [story(1, "Tarifa um"), story(2, "Tarifa b um")], none);
  const pairs = (refs: string[]) => ({
    verdicts: refs.filter((r) => r.endsWith("#1")).map((ref) => ({ ...same, ref })),
  });
  await apply("2026-10-02", [story(1, "Tarifa dois")], pairs);
  const second = (refs: string[]) => ({
    verdicts: refs.filter((r) => r === "2026-10-01#2").map((ref) => ({ ...same, ref })),
  });
  await apply("2026-10-03", [story(2, "Tarifa b tres")], second);
  const both = (refs: string[]) => ({
    verdicts: refs.filter((r) => r === "2026-10-02#1" || r === "2026-10-03#2").map((ref) => ({ ...same, ref })),
  });
  const result = await apply("2026-10-04", [story(1, "Tarifa quatro")], both);
  const today = result.stories[0]!;
  expect(today.timeline.map((t) => t.story_ref)).toContain("2026-10-03#2");
  expect(today.related.map((t) => t.story_ref)).toContain("2026-10-02#1");
});

test("if every judged story fails, the step fails and keeps existing links", async () => {
  await apply("2026-10-01", [story(1, "Tarifa um")]);
  await apply("2026-10-02", [story(1, "Tarifa dois")]);
  const broken = () => {
    throw new ModelResponseError("modelo retirado");
  };
  await expect(apply("2026-10-02", [story(1, "Tarifa dois")], broken)).rejects.toThrow(/link/i);
  const store = new Store(dbPath);
  expect(store.eventStories("2026-10-02#1", 8)).toHaveLength(2);
  store.close();
});

const save = (s: Store, date: string) =>
  s.saveEpisode({
    episodeId: date,
    date,
    stories: [
      {
        ref: `${date}#1`, episodeId: date, date, category: "news", headline: "h", card: "c",
        embedding: new Float32Array([1]), eventCandidate: null, links: [],
      } as EpisodeRecord["stories"][number],
    ],
  });

test("saveEpisode reports refs that later stories still cite", () => {
  const store = new Store(dbPath);
  save(store, "2026-10-01");
  store.saveEpisode({
    episodeId: "2026-10-02",
    date: "2026-10-02",
    stories: [
      {
        ref: "2026-10-02#1", episodeId: "2026-10-02", date: "2026-10-02", category: "news", headline: "h",
        card: "c", embedding: new Float32Array([1]), eventCandidate: "2026-10-01#1",
        links: [{ candidateRef: "2026-10-01#1", similarity: 1, modelVerdict: "same_event", finalVerdict: "same_event", confident: true, evidence: "e", reason: "r", model: "m" }],
      },
    ],
  });
  expect(store.saveEpisode({ episodeId: "2026-10-01", date: "2026-10-01", stories: [] }).orphaned).toEqual(["2026-10-01#1"]);
  store.close();
});

// CLI paths
const URL_OK = "https://www.stvplay.co.mz/jornal-da-noite/season:3/videos/31-out-2026-3";
function cliDeps(root: string, lines: string[]): RunDeps {
  const no = () => vi.fn(async () => {
    throw new Error("should not be called");
  });
  return {
    loadConfig: () => config, checkTools: no(), find: no(), download: no(), hear: no(), see: no(),
    storify: no(), research: no(), summarise: no(), digest: no(), cleanupMedia: no(),
    context: vi.fn(async (_d, _id, input) => input),
    log: (line) => void lines.push(line),
  };
}
const digestJson = (date: string) => JSON.stringify({ ...digest(date, []), episode: { date, title: date, url: URL_OK } });

let root: string;
let lines: string[];
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "rebuild-"));
  lines = [];
  await mkdir(join(root, "output"));
  await mkdir(join(root, "data"));
  await writeFile(join(root, "data", "news.db"), "old");
});
const rebuild = (deps: RunDeps) => run({ force: false, root, contextOnly: true, rebuild: true }, deps);
const oldDb = () => readFileSync(join(root, "data", "news.db"), "utf8");

test("--rebuild with no digests keeps the database and says so", async () => {
  await expect(rebuild(cliDeps(root, lines))).rejects.toThrow(/no digests/i);
  expect(oldDb()).toBe("old");
});

test("--rebuild with a corrupt digest keeps the database", async () => {
  await writeFile(join(root, "output", "2026-10-30-digest.json"), digestJson("2026-10-30"));
  await writeFile(join(root, "output", "2026-10-31-digest.json"), "{ corrupt");
  const deps = cliDeps(root, lines);
  await expect(rebuild(deps)).rejects.toThrow(/2026-10-31/);
  expect(deps.context).not.toHaveBeenCalled();
  expect(oldDb()).toBe("old");
});

test("--rebuild failing midway keeps the database and every digest, and says to rerun", async () => {
  await writeFile(join(root, "output", "2026-10-30-digest.json"), digestJson("2026-10-30"));
  await writeFile(join(root, "output", "2026-10-31-digest.json"), digestJson("2026-10-31"));
  const deps = cliDeps(root, lines);
  deps.context = vi.fn(async (_d, id, input) => {
    if (id === "2026-10-31") throw new Error("sem ligação");
    return { ...input, run: { ...input.run, context_cost_usd: 9 } };
  });
  await expect(rebuild(deps)).rejects.toThrow(/npm run context -- --rebuild/);
  expect(oldDb()).toBe("old");
  expect(JSON.parse(readFileSync(join(root, "output", "2026-10-30-digest.json"), "utf8")).run.context_cost_usd).toBe(0);
});

test("--rebuild success replaces the database and writes the digests", async () => {
  await writeFile(join(root, "output", "2026-10-30-digest.json"), digestJson("2026-10-30"));
  const deps = cliDeps(root, lines);
  deps.context = vi.fn(async (d, _id, input) => {
    await writeFile(d.dbPath, "new");
    return { ...input, run: { ...input.run, context_cost_usd: 1 } };
  });
  await rebuild(deps);
  expect(oldDb()).toBe("new");
  expect(existsSync(`${join(root, "data", "news.db")}.rebuild`)).toBe(false);
  expect(JSON.parse(readFileSync(join(root, "output", "2026-10-30-digest.json"), "utf8")).run.context_cost_usd).toBe(1);
});

test("a skipped context names the command to retry", async () => {
  await writeFile(join(root, "output", "2026-10-31-digest.json"), digestJson("2026-10-31"));
  const deps = cliDeps(root, lines);
  deps.context = vi.fn(async () => {
    throw new Error("sem ligação");
  });
  await run({ force: false, root, contextOnly: true, date: "2026-10-31" }, deps);
  expect(lines.join("\n")).toContain("npm run context -- --date 2026-10-31");
});

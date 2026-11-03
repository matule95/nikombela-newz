import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { loadConfig } from "../src/config.js";
import { ModelResponseError, type OpenRouter, ServiceUnavailableError } from "../src/openrouter.js";
import type { DigestStory, EpisodeDigest } from "../src/schema.js";
import { contextEpisode } from "../src/steps/context.js";
import { sameEpisodePairs } from "../src/steps/links.js";
import { Store } from "../src/store.js";

const config = loadConfig({ OPENROUTER_API_KEY: "x" });

const story = (order: number, headline: string, extra: Partial<DigestStory> = {}): DigestStory => ({
  order,
  category: "news",
  headline,
  in_brief: `${headline} segundo a FEMATRO`,
  key_points: ["ponto"],
  who: [],
  where: ["Maputo"],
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
const digest = (date: string, stories: DigestStory[]): EpisodeDigest => ({
  episode: { date, title: date, url: "u" },
  stories,
  run: { model: "m", cost_usd: 0.1, context_cost_usd: 0, failed_stories: [], context_applied: false, steps: {}, generated_at: "x" },
});

const same = { verdict: "same_event", evidence_today: "FEMATRO", evidence_past: "FEMATRO", confident: true, reason: "" };
const writer = (refs: string[]) => ({ context: "Antes, a FEMATRO anunciou.", what_changed: "O Governo reagiu.", refs });

// Stories about fares point one way and everything else another, so similarity is predictable.
function fakeOr(handlers: { judge?: (req: never) => unknown; write?: (req: never) => unknown; embed?: () => never } = {}) {
  const embed = vi.fn(async ({ input }: { input: string[] }) => {
    handlers.embed?.();
    return input.map((card) => {
      if (card.includes("Meio")) return [0.5, 0.866];
      return card.includes("Tarifa") ? [1, 0] : [0, 1];
    });
  });
  const chatJson = vi.fn(async (req: { model: string; messages: { content: string }[] }) => {
    const refs = [...req.messages.at(-1)!.content.matchAll(/ref="([^"]+)"/g)].map((m) => m[1]!);
    if (req.model === config.models.link) {
      return handlers.judge?.(req as never) ?? { verdicts: refs.map((ref) => ({ ...same, ref })) };
    }
    return handlers.write?.(req as never) ?? writer(refs);
  });
  return { embed, chatJson } as unknown as OpenRouter & {
    embed: ReturnType<typeof vi.fn>;
    chatJson: ReturnType<typeof vi.fn>;
  };
}

let dbPath: string;
let logs: string[];
beforeEach(async () => {
  dbPath = join(await mkdtemp(join(tmpdir(), "ctx-")), "data", "news.db");
  logs = [];
});

const run = (or: OpenRouter, id: string, stories: DigestStory[]) =>
  contextEpisode({ or, config, dbPath, costUsd: () => 0.03, log: (l) => void logs.push(l) }, id, digest(id, stories));

const seed = () => run(fakeOr(), "2026-10-30", [story(1, "Tarifa sobe")]);

test("the first run has no history: all novo and no model calls beyond embeddings", async () => {
  const or = fakeOr();
  const result = await run(or, "2026-10-30", [story(1, "Tarifa sobe")]);
  expect(result.stories[0]?.status).toBe("novo");
  expect(or.embed).toHaveBeenCalledTimes(1);
  expect(or.chatJson).not.toHaveBeenCalled();
});

test("with no links, the digest differs only by context_cost_usd", async () => {
  await seed();
  const input = digest("2026-10-31", [story(1, "Festival de Zalala")]);
  const result = await contextEpisode(
    { or: fakeOr(), config, dbPath, costUsd: () => 0.03, log: () => {} },
    "2026-10-31",
    input,
  );
  expect(result).toEqual({ ...input, run: { ...input.run, context_cost_usd: 0.03 } });
});

test("a same_event link gives em_desenvolvimento, timeline and text", async () => {
  await seed();
  const [today] = (await run(fakeOr(), "2026-10-31", [story(2, "Tarifa: Governo reage")])).stories;
  expect(today).toMatchObject({
    status: "em_desenvolvimento",
    context: "Antes, a FEMATRO anunciou.",
    what_changed: "O Governo reagiu.",
    timeline: [{ date: "2026-10-30", headline: "Tarifa sobe", story_ref: "2026-10-30#1" }],
    related: [],
  });
});

test("timeline lists the event's earlier stories oldest first", async () => {
  await seed();
  await run(fakeOr(), "2026-10-31", [story(2, "Tarifa: Governo reage")]);
  const [today] = (await run(fakeOr(), "2026-11-01", [story(3, "Tarifa: nova reunião")])).stories;
  expect(today?.timeline.map((t) => t.date)).toEqual(["2026-10-30", "2026-10-31"]);
});

test("a related link fills related, leaves timeline empty and status novo", async () => {
  await seed();
  const judge = () => ({ verdicts: [{ ...same, ref: "2026-10-30#1", verdict: "related" }] });
  const [today] = (await run(fakeOr({ judge }), "2026-10-31", [story(2, "Tarifa em Nampula")])).stories;
  expect(today).toMatchObject({ status: "novo", timeline: [], what_changed: null });
  expect(today?.related.map((r) => r.story_ref)).toEqual(["2026-10-30#1"]);
});

test("weather stories are skipped and not stored", async () => {
  await run(fakeOr(), "2026-10-30", [story(1, "Tarifa do tempo", { category: "weather" })]);
  const store = new Store(dbPath);
  expect(store.recentStories("2026-11-01", 60)).toEqual([]);
  store.close();
});

test("rerunning a date gives the same links, not self-links", async () => {
  await seed();
  const stories = [story(2, "Tarifa: Governo reage")];
  await run(fakeOr(), "2026-10-31", stories);
  const [again] = (await run(fakeOr(), "2026-10-31", stories)).stories;
  expect(again?.timeline.map((t) => t.story_ref)).toEqual(["2026-10-30#1"]);
});

test("two stories in one episode are not compared with each other", async () => {
  const or = fakeOr();
  await run(or, "2026-10-30", [story(1, "Tarifa sobe"), story(2, "Tarifa desce")]);
  expect(or.chatJson).not.toHaveBeenCalled();
});

test("stale context is cleared when links no longer exist", async () => {
  const stale = story(1, "Festival de Zalala", {
    status: "em_desenvolvimento",
    context: "velho",
    what_changed: "velho",
    timeline: [{ date: "2026-10-01", headline: "h", story_ref: "2026-10-01#1" }],
    related: [{ date: "2026-10-01", headline: "h", story_ref: "2026-10-01#2" }],
  });
  const [today] = (await run(fakeOr(), "2026-10-31", [stale])).stories;
  expect(today).toMatchObject({ status: "novo", context: null, what_changed: null, timeline: [], related: [], also_in_episode: [], to_verify: [] });
});

test("stale context is cleared from stories that are not linked at all", async () => {
  const stale = story(1, "Previsão", { category: "weather", context: "velho" });
  const [today] = (await run(fakeOr(), "2026-10-31", [stale])).stories;
  expect(today?.context).toBeNull();
});

test("context with an unknown ref keeps timeline but drops the text", async () => {
  await seed();
  const [today] = (
    await run(fakeOr({ write: () => writer(["2020-01-01#1"]) }), "2026-10-31", [story(2, "Tarifa: Governo reage")])
  ).stories;
  expect(today).toMatchObject({ context: null, what_changed: null, status: "em_desenvolvimento" });
  expect(today?.timeline).toHaveLength(1);
});

test("context with no refs keeps timeline but drops the text", async () => {
  await seed();
  const [today] = (await run(fakeOr({ write: () => writer([]) }), "2026-10-31", [story(2, "Tarifa: Governo reage")])).stories;
  expect(today?.context).toBeNull();
  expect(today?.timeline).toHaveLength(1);
});

test("a writer failure keeps timeline and empty text", async () => {
  await seed();
  const write = () => {
    throw new ModelResponseError("bad");
  };
  const [today] = (await run(fakeOr({ write }), "2026-10-31", [story(2, "Tarifa: Governo reage")])).stories;
  expect(today?.context).toBeNull();
  expect(today?.timeline).toHaveLength(1);
});

test("a judge failure leaves that story without links and is logged", async () => {
  await seed();
  const judge = (req: { messages: { content: string }[] }) => {
    if (req.messages.at(-1)!.content.includes("Governo reage")) throw new ModelResponseError("bad");
    return { verdicts: [] };
  };
  const { stories } = await run(fakeOr({ judge: judge as never }), "2026-10-31", [
    story(2, "Tarifa: Governo reage"),
    story(3, "Tarifa: outra reacção"),
  ]);
  expect(stories[0]?.status).toBe("novo");
  expect(logs.join("\n")).toMatch(/1 of 2 stories/);
});

test("an outage while embedding rejects and saves nothing", async () => {
  const embed = () => {
    throw new ServiceUnavailableError("down");
  };
  await expect(run(fakeOr({ embed }), "2026-10-30", [story(1, "Tarifa sobe")])).rejects.toThrow(ServiceUnavailableError);
  const store = new Store(dbPath);
  expect(store.recentStories("2026-11-01", 60)).toEqual([]);
  store.close();
});

test("an outage while judging rejects and saves nothing", async () => {
  await seed();
  const judge = () => {
    throw new ServiceUnavailableError("down");
  };
  await expect(run(fakeOr({ judge }), "2026-10-31", [story(2, "Tarifa: Governo reage")])).rejects.toThrow(
    ServiceUnavailableError,
  );
  const store = new Store(dbPath);
  expect(store.recentStories("2026-11-01", 60).map((s) => s.ref)).toEqual(["2026-10-30#1"]);
  store.close();
});

test("the writer gets at most 8 event stories", async () => {
  await seed();
  for (let day = 1; day <= 10; day++) {
    await run(fakeOr(), `2026-11-${String(day).padStart(2, "0")}`, [story(1, "Tarifa continua")]);
  }
  const or = fakeOr();
  await run(or, "2026-11-20", [story(1, "Tarifa termina")]);
  const writerCall = or.chatJson.mock.calls.map((c) => c[0]).find((r) => r.model === config.models.context);
  expect(writerCall.messages.at(-1).content.match(/<past_story/g)).toHaveLength(8);
});

test("context_cost_usd comes from costUsd", async () => {
  expect((await seed()).run.context_cost_usd).toBe(0.03);
});

test("a related link below 0.55 is stored but not shown", async () => {
  await seed();
  const judge = () => ({ verdicts: [{ ...same, ref: "2026-10-30#1", verdict: "related" }] });
  const or = fakeOr({ judge });
  const [today] = (await run(or, "2026-10-31", [story(2, "Meio transporte")])).stories;
  expect(today).toMatchObject({ related: [], context: null });
  expect(or.chatJson.mock.calls.some((c) => c[0].model === config.models.context)).toBe(false);
  const store = new Store(dbPath);
  expect(store.linksFor("2026-10-31#2")[0]?.final_verdict).toBe("related");
  store.close();
});

test("a same_event link below 0.55 still joins the event", async () => {
  await seed();
  const [today] = (await run(fakeOr(), "2026-10-31", [story(2, "Meio transporte")])).stories;
  expect(today?.timeline).toHaveLength(1);
});

test("similar stories in one episode point to each other", async () => {
  const { stories } = await run(fakeOr(), "2026-10-30", [story(1, "Tarifa sobe"), story(2, "Análise: Tarifa")]);
  expect(stories[0]?.also_in_episode).toEqual([
    { date: "2026-10-30", headline: "Análise: Tarifa", story_ref: "2026-10-30#2" },
  ]);
  expect(stories[1]?.also_in_episode.map((e) => e.story_ref)).toEqual(["2026-10-30#1"]);
  expect(stories[0]?.status).toBe("novo");
});

test("stories below 0.75 in one episode are not paired", () => {
  const a = new Float32Array([1, 0]);
  expect(sameEpisodePairs([a, new Float32Array([0.7, 0.714])])).toEqual([]);
  expect(sameEpisodePairs([a, new Float32Array([0.8, 0.6])])).toEqual([[0, 1]]);
});

test("the judge prompt treats stages of one trip as one event", async () => {
  await seed();
  const or = fakeOr();
  await run(or, "2026-10-31", [story(2, "Tarifa: Governo reage")]);
  const judged = or.chatJson.mock.calls.map((c) => c[0]).find((r) => r.model === config.models.link);
  expect(JSON.stringify(judged.messages)).toMatch(/stages of one trip, summit, visit or crisis/i);
});

test("a rerun clears stale same-episode links", async () => {
  const stale = story(1, "Festival de Zalala", {
    also_in_episode: [{ date: "2026-10-31", headline: "h", story_ref: "2026-10-31#9" }],
  });
  const [today] = (await run(fakeOr(), "2026-10-31", [stale])).stories;
  expect(today?.also_in_episode).toEqual([]);
});

test("the judge prompt keeps confident for a real doubt", async () => {
  await seed();
  const or = fakeOr();
  await run(or, "2026-10-31", [story(2, "Tarifa: Governo reage")]);
  const judged = or.chatJson.mock.calls.map((c) => c[0]).find((r) => r.model === config.models.link);
  expect(JSON.stringify(judged.messages)).toMatch(/false only if you have a real doubt/);
});

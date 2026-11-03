import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { Checkpoint } from "../src/checkpoint.js";
import {
  AccountLimitError,
  CostLedger,
  ModelResponseError,
  OpenRouter,
  ServiceUnavailableError,
} from "../src/openrouter.js";
import { EpisodeDigest } from "../src/schema.js";

let ledger: CostLedger;
beforeEach(async () => {
  ledger = await CostLedger.load(new Checkpoint(await mkdtemp(join(tmpdir(), "emb-"))));
});

function client(responses: Response[]) {
  const fake = vi.fn(async (_url: string, _init: RequestInit) => responses.shift()!);
  const or = new OpenRouter("key", ledger, { fetch: fake as unknown as typeof fetch, sleep: async () => {} });
  return { or, fake };
}

const vectors = (...items: { index: number; embedding: number[] }[]) =>
  new Response(JSON.stringify({ data: items, usage: { cost: 0.001 } }));
const call = (or: OpenRouter, input = ["a", "b"]) => or.embed({ model: "m", input });

test("embed posts to the embeddings endpoint and returns vectors in input order", async () => {
  const { or, fake } = client([vectors({ index: 1, embedding: [2] }, { index: 0, embedding: [1] })]);
  expect(await call(or)).toEqual([[1], [2]]);
  expect(fake.mock.calls[0]![0]).toContain("/embeddings");
  expect(JSON.parse(String(fake.mock.calls[0]![1].body))).toMatchObject({ model: "m", input: ["a", "b"] });
});

test("embed records usage.cost", async () => {
  const { or } = client([vectors({ index: 0, embedding: [1] }, { index: 1, embedding: [2] })]);
  await call(or);
  expect(ledger.total).toBeCloseTo(0.001);
});

test("embed with no input makes no call", async () => {
  const { or, fake } = client([]);
  expect(await call(or, [])).toEqual([]);
  expect(fake).not.toHaveBeenCalled();
});

test("embed retries HTTP 500 and raises ServiceUnavailableError when exhausted", async () => {
  const { or, fake } = client(Array.from({ length: 4 }, () => new Response("boom", { status: 500 })));
  await expect(call(or)).rejects.toThrow(ServiceUnavailableError);
  expect(fake).toHaveBeenCalledTimes(4);
});

test("embed rejects a response with the wrong number of vectors", async () => {
  const wrong = () => vectors({ index: 0, embedding: [1] });
  const { or } = client([wrong(), wrong(), wrong(), wrong()]);
  await expect(call(or)).rejects.toThrow(ModelResponseError);
});

test("embed maps HTTP 402 to AccountLimitError", async () => {
  const { or } = client([new Response("no credit", { status: 402 })]);
  await expect(call(or)).rejects.toThrow(AccountLimitError);
});

test("an old digest parses with empty context fields", () => {
  const old = {
    episode: { date: "2026-10-31", title: "t", url: "u" },
    stories: [
      {
        order: 1, category: "news", headline: "H", in_brief: "B", key_points: ["k"], who: [], where: [],
        numbers: [], quote: null, why_it_matters: null, what_next: null, extra_from_web: [], disputed: [],
        sources: [], based_on: "broadcast_only", start_s: 0, end_s: 1,
      },
    ],
    run: { model: "m", cost_usd: 0, generated_at: "x" },
  };
  const digest = EpisodeDigest.parse(old);
  expect(digest.stories[0]).toMatchObject({
    status: "novo", context: null, what_changed: null, timeline: [], related: [], also_in_episode: [], to_verify: [],
  });
  expect(digest.run.context_cost_usd).toBe(0);
});

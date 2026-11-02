import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { z } from "zod";
import { Checkpoint } from "../src/checkpoint.js";
import {
  AccountLimitError,
  CostLedger,
  type Message,
  ModelResponseError,
  OpenRouter,
} from "../src/openrouter.js";

const KEY = "sk-or-secret-key";
const messages: Message[] = [{ role: "user", content: "hi" }];
const schema = z.object({ ok: z.boolean() });

const reply = (content: string, extra: object = {}, status = 200) =>
  new Response(
    JSON.stringify({
      choices: [{ message: { content }, finish_reason: "stop" }],
      usage: { cost: 0.02 },
      ...extra,
    }),
    { status },
  );

let ledger: CostLedger;
let checkpoint: Checkpoint;
beforeEach(async () => {
  checkpoint = new Checkpoint(await mkdtemp(join(tmpdir(), "or-")));
  ledger = await CostLedger.load(checkpoint);
});

function client(responses: (Response | Error)[]) {
  const fake = vi.fn(async (_url: string, _init: RequestInit) => {
    const next = responses.shift();
    if (!next) throw new Error("no more fake responses");
    if (next instanceof Error) throw next;
    return next;
  });
  const or = new OpenRouter(KEY, ledger, {
    fetch: fake as unknown as typeof fetch,
    sleep: async () => {},
  });
  return { or, fake };
}

const call = (or: OpenRouter) => or.chatJson({ model: "m", messages, schema });

test("sends usage.include and records usage.cost", async () => {
  const { or, fake } = client([reply('{"ok":true}')]);
  expect(await call(or)).toEqual({ ok: true });
  const body = JSON.parse(String(fake.mock.calls[0]![1].body));
  expect(body.usage).toEqual({ include: true });
  expect(ledger.total).toBeCloseTo(0.02);
});

test("sends the key as a bearer token", async () => {
  const { or, fake } = client([reply('{"ok":true}')]);
  await call(or);
  expect((fake.mock.calls[0]![1].headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
});

test("strips markdown code fences before parsing", async () => {
  const { or } = client([reply('```json\n{"ok":true}\n```')]);
  expect(await call(or)).toEqual({ ok: true });
});

test("retries HTTP 429 and 500, then succeeds", async () => {
  const { or, fake } = client([
    new Response("slow down", { status: 429 }),
    new Response("boom", { status: 500 }),
    reply('{"ok":true}'),
  ]);
  expect(await call(or)).toEqual({ ok: true });
  expect(fake).toHaveBeenCalledTimes(3);
});

test("retries a network failure", async () => {
  const { or, fake } = client([new Error("socket hang up"), reply('{"ok":true}')]);
  await call(or);
  expect(fake).toHaveBeenCalledTimes(2);
});

test("retries HTTP 200 with an error body", async () => {
  const { or, fake } = client([
    new Response(JSON.stringify({ error: { code: 502, message: "upstream" } }), { status: 200 }),
    reply('{"ok":true}'),
  ]);
  await call(or);
  expect(fake).toHaveBeenCalledTimes(2);
});

test("retries finish_reason length", async () => {
  const truncated = new Response(
    JSON.stringify({ choices: [{ message: { content: '{"ok":' }, finish_reason: "length" }] }),
  );
  const { or, fake } = client([truncated, reply('{"ok":true}')]);
  await call(or);
  expect(fake).toHaveBeenCalledTimes(2);
});

test("retries when zod validation fails", async () => {
  const { or, fake } = client([reply('{"ok":"yes"}'), reply('{"ok":true}')]);
  await call(or);
  expect(fake).toHaveBeenCalledTimes(2);
});

test("retries when validate() returns a reason", async () => {
  const { or, fake } = client([reply('{"ok":false}'), reply('{"ok":true}')]);
  await or.chatJson({ model: "m", messages, schema, validate: (v) => (v.ok ? null : "not ok") });
  expect(fake).toHaveBeenCalledTimes(2);
});

test("throws ModelResponseError after 4 attempts", async () => {
  const { or, fake } = client([reply("nope"), reply("nope"), reply("nope"), reply("nope")]);
  await expect(call(or)).rejects.toThrow(ModelResponseError);
  expect(fake).toHaveBeenCalledTimes(4);
});

test("does not retry HTTP 401", async () => {
  const { or, fake } = client([new Response("bad key", { status: 401 })]);
  await expect(call(or)).rejects.toThrow(/401/);
  expect(fake).toHaveBeenCalledTimes(1);
});

test("HTTP 402 throws AccountLimitError without retrying", async () => {
  const { or, fake } = client([new Response("no credits", { status: 402 })]);
  await expect(call(or)).rejects.toThrow(AccountLimitError);
  expect(fake).toHaveBeenCalledTimes(1);
});

test("a key-limit 403 throws AccountLimitError", async () => {
  const { or } = client([new Response("Key limit exceeded", { status: 403 })]);
  await expect(call(or)).rejects.toThrow(AccountLimitError);
});

test("ledger total survives a reload", async () => {
  const { or } = client([reply('{"ok":true}')]);
  await call(or);
  const reloaded = await CostLedger.load(checkpoint);
  expect(reloaded.total).toBeCloseTo(0.02);
});

test("cost of a rejected attempt is still recorded", async () => {
  const { or } = client([reply('{"ok":"bad"}'), reply('{"ok":true}')]);
  await call(or);
  expect(ledger.total).toBeCloseTo(0.04);
});

test("error messages never contain the API key", async () => {
  const { or } = client([new Response(`invalid key ${KEY}`, { status: 401 })]);
  const error = await call(or).catch((e: Error) => e);
  expect(String(error)).not.toContain(KEY);
});

test("chatText reads annotations url_citation and top-level citations", async () => {
  const body = {
    choices: [
      {
        finish_reason: "stop",
        message: {
          content: "text",
          annotations: [
            { type: "url_citation", url_citation: { url: "https://a.example/1", title: "A" } },
            { type: "url_citation", url_citation: { url: "https://a.example/1", title: "A again" } },
          ],
        },
      },
    ],
    citations: ["https://b.example/2", "ftp://c.example/3"],
    usage: { cost: 0.01 },
  };
  const { or } = client([new Response(JSON.stringify(body))]);
  expect(await or.chatText({ model: "p", messages })).toEqual({
    text: "text",
    citations: [
      { title: "A", url: "https://a.example/1" },
      { title: "https://b.example/2", url: "https://b.example/2" },
    ],
  });
});

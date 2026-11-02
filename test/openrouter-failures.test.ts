import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { z } from "zod";
import { Checkpoint } from "../src/checkpoint.js";
import {
  AccountLimitError,
  CostLedger,
  OpenRouter,
  OpenRouterAuthError,
  ServiceUnavailableError,
} from "../src/openrouter.js";

const messages = [{ role: "user" as const, content: "hi" }];
const schema = z.object({ ok: z.boolean() });

let ledger: CostLedger;
beforeEach(async () => {
  ledger = await CostLedger.load(new Checkpoint(await mkdtemp(join(tmpdir(), "orf-"))));
});

function client(responses: (Response | Error)[], waits: number[] = []) {
  const fake = vi.fn(async () => {
    const next = responses.shift()!;
    if (next instanceof Error) throw next;
    return next;
  });
  const or = new OpenRouter("key", ledger, {
    fetch: fake as unknown as typeof fetch,
    sleep: async (ms) => void waits.push(ms),
  });
  return { or, fake };
}

const call = (or: OpenRouter) => or.chatJson({ model: "m", messages, schema });
const times = <T>(n: number, make: () => T) => Array.from({ length: n }, make);

test("exhausted rate limits raise ServiceUnavailableError, not a content failure", async () => {
  const { or } = client(times(4, () => new Response("slow", { status: 429 })));
  await expect(call(or)).rejects.toThrow(ServiceUnavailableError);
});

test("exhausted network failures raise ServiceUnavailableError", async () => {
  const { or } = client(times(4, () => new Error("down")));
  await expect(call(or)).rejects.toThrow(ServiceUnavailableError);
});

test("the longest backoff is used before giving up", async () => {
  const waits: number[] = [];
  const { or } = client(times(4, () => new Response("boom", { status: 500 })), waits);
  await call(or).catch(() => {});
  expect(waits).toEqual([2_000, 8_000, 30_000]);
});

test("a credit error inside an HTTP 200 body is AccountLimitError", async () => {
  const body = JSON.stringify({ error: { code: 402, message: "Insufficient credits" } });
  const { or, fake } = client([new Response(body, { status: 200 })]);
  await expect(call(or)).rejects.toThrow(AccountLimitError);
  expect(fake).toHaveBeenCalledTimes(1);
});

test("an auth error inside an HTTP 200 body is OpenRouterAuthError", async () => {
  const body = JSON.stringify({ error: { code: 401, message: "Bad key" } });
  const { or } = client([new Response(body, { status: 200 })]);
  await expect(call(or)).rejects.toThrow(OpenRouterAuthError);
});

import { setTimeout as delay } from "node:timers/promises";
import { type ZodType, z } from "zod";
import type { Checkpoint } from "./checkpoint.js";
import { type Source, StepCosts } from "./schema.js";

const ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
const EMBEDDINGS_ENDPOINT = "https://openrouter.ai/api/v1/embeddings";
const BACKOFF_MS = [2_000, 8_000, 30_000];
const COST_CHECKPOINT = "cost";

export class ModelResponseError extends Error {}
export class OpenRouterAuthError extends Error {}
export class AccountLimitError extends Error {}
export class ServiceUnavailableError extends Error {}

// A transient failure says nothing about the content, so it must never become a gap.
class Retryable extends Error {
  constructor(
    message: string,
    readonly transient = false,
  ) {
    super(message);
  }
}

export type ContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } }
  | { type: "input_audio"; input_audio: { data: string; format: string } };

export interface Message {
  role: "system" | "user" | "assistant";
  content: string | ContentPart[];
}

export interface TokenCounts {
  prompt: number;
  completion: number;
  reasoning: number;
}

export class CostLedger {
  total = 0;
  steps: StepCosts = {};
  private current = "unnamed";
  private saving: Promise<void> = Promise.resolve();

  private constructor(
    private readonly checkpoint: Checkpoint,
    private readonly onSpend?: (usd: number) => void,
  ) {}

  static async load(checkpoint: Checkpoint, onSpend?: (usd: number) => void): Promise<CostLedger> {
    const ledger = new CostLedger(checkpoint, onSpend);
    if (await checkpoint.has(COST_CHECKPOINT)) {
      const saved = await checkpoint.read(
        COST_CHECKPOINT,
        z.object({ total: z.number(), steps: StepCosts.default({}) }),
      );
      ledger.total = saved.total;
      ledger.steps = saved.steps;
    }
    return ledger;
  }

  // Steps run one at a time, so everything spent until the next call belongs to this step.
  begin(step: string): void {
    this.current = step;
  }

  private step() {
    this.steps[this.current] ??= {
      usd: 0,
      calls: 0,
      retries: 0,
      prompt_tokens: 0,
      completion_tokens: 0,
      reasoning_tokens: 0,
    };
    return this.steps[this.current]!;
  }

  retry(): void {
    this.step().retries += 1;
  }

  add(usd: number, tokens?: TokenCounts): Promise<void> {
    this.total += usd;
    this.onSpend?.(usd);
    const step = this.step();
    step.usd += usd;
    step.calls += 1;
    step.prompt_tokens += tokens?.prompt ?? 0;
    step.completion_tokens += tokens?.completion ?? 0;
    step.reasoning_tokens += tokens?.reasoning ?? 0;
    const saved = { total: this.total, steps: structuredClone(this.steps) };
    this.saving = this.saving.then(() => this.checkpoint.write(COST_CHECKPOINT, saved));
    return this.saving;
  }
}

const ResponseBody = z.object({
  error: z.object({ code: z.union([z.number(), z.string()]).optional() }).loose().optional(),
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullish(),
        message: z
          .object({
            content: z.string().nullish(),
            annotations: z
              .array(
                z
                  .object({
                    url_citation: z.object({ url: z.string(), title: z.string().nullish() }).optional(),
                  })
                  .loose(),
              )
              .nullish(),
          })
          .loose(),
      }),
    )
    .optional(),
  citations: z.array(z.string()).nullish(),
  data: z.array(z.object({ index: z.number().optional(), embedding: z.array(z.number()) })).optional(),
  usage: z
    .object({
      cost: z.number().nullish(),
      prompt_tokens: z.number().nullish(),
      completion_tokens: z.number().nullish(),
      completion_tokens_details: z.object({ reasoning_tokens: z.number().nullish() }).loose().nullish(),
    })
    .loose()
    .nullish(),
});
type ResponseBody = z.infer<typeof ResponseBody>;

export function stripFences(text: string): string {
  const fenced = /^```[a-z]*\s*([\s\S]*?)\s*```$/i.exec(text.trim());
  return fenced ? fenced[1]! : text.trim();
}

function collectCitations(body: ResponseBody): Source[] {
  const annotated = (body.choices?.[0]?.message.annotations ?? []).flatMap((a) =>
    a.url_citation ? [{ url: a.url_citation.url, title: a.url_citation.title || a.url_citation.url }] : [],
  );
  const plain = (body.citations ?? []).map((url) => ({ url, title: url }));
  const seen = new Set<string>();
  return [...annotated, ...plain].filter(({ url }) => {
    if (!/^https?:\/\//i.test(url) || seen.has(url)) return false;
    seen.add(url);
    return true;
  });
}

interface Options {
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

export class OpenRouter {
  private readonly fetch: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    private readonly apiKey: string,
    private readonly ledger: CostLedger,
    opts: Options = {},
  ) {
    this.fetch = opts.fetch ?? fetch;
    this.sleep = opts.sleep ?? ((ms) => delay(ms));
  }

  private scrub(text: string): string {
    return text.replaceAll(this.apiKey, "[redacted]").slice(0, 300);
  }

  private async post(url: string, payload: object): Promise<ResponseBody> {
    let response: Response;
    try {
      response = await this.fetch(url, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, usage: { include: true } }),
      });
    } catch (error) {
      throw new Retryable(`network error: ${String(error)}`, true);
    }

    const text = await response.text();
    const detail = this.scrub(text);
    if (response.status === 401) throw new OpenRouterAuthError(`OpenRouter rejected the key (401): ${detail}`);
    if (response.status === 402 || (response.status === 403 && /limit/i.test(text))) {
      throw new AccountLimitError(`OpenRouter limit reached (${response.status}): ${detail}`);
    }
    if (response.status === 408 || response.status === 429 || response.status >= 500) {
      throw new Retryable(`HTTP ${response.status}: ${detail}`, true);
    }
    if (!response.ok) throw new ModelResponseError(`HTTP ${response.status}: ${detail}`);

    let body: ResponseBody;
    try {
      body = ResponseBody.parse(JSON.parse(text));
    } catch {
      throw new Retryable(`unreadable response body: ${detail}`, true);
    }
    await this.ledger.add(body.usage?.cost ?? 0, {
      prompt: body.usage?.prompt_tokens ?? 0,
      completion: body.usage?.completion_tokens ?? 0,
      reasoning: body.usage?.completion_tokens_details?.reasoning_tokens ?? 0,
    });
    if (body.error) {
      const message = this.scrub(JSON.stringify(body.error));
      if (body.error.code === 401) throw new OpenRouterAuthError(`OpenRouter rejected the key: ${message}`);
      if (body.error.code === 402) throw new AccountLimitError(`OpenRouter limit reached: ${message}`);
      throw new Retryable(`error in response: ${message}`, true);
    }
    return body;
  }

  private attempt<T>(payload: object, parse: (body: ResponseBody, content: string) => T): Promise<T> {
    return this.withRetries(async () => {
      const body = await this.post(ENDPOINT, payload);
      const choice = body.choices?.[0];
      if (choice?.finish_reason === "length") throw new Retryable("response was truncated");
      if (!choice?.message.content) throw new Retryable("response was empty");
      return parse(body, choice.message.content);
    });
  }

  private async withRetries<T>(task: () => Promise<T>): Promise<T> {
    let last = new Retryable("unknown error");
    for (let attempt = 0; attempt <= BACKOFF_MS.length; attempt++) {
      if (attempt > 0) this.ledger.retry();
      try {
        return await task();
      } catch (error) {
        if (!(error instanceof Retryable)) throw error;
        last = error;
      }
      const wait = BACKOFF_MS[attempt];
      if (wait !== undefined) await this.sleep(wait);
    }
    const message = `no usable response after ${BACKOFF_MS.length + 1} attempts: ${last.message}`;
    throw last.transient ? new ServiceUnavailableError(message) : new ModelResponseError(message);
  }

  chatJson<T>(req: {
    model: string;
    messages: Message[];
    schema: ZodType<T>;
    validate?: (value: T) => string | null;
    maxTokens?: number;
  }): Promise<T> {
    const payload = {
      model: req.model,
      messages: req.messages,
      response_format: { type: "json_object" },
      ...(req.maxTokens ? { max_tokens: req.maxTokens } : {}),
    };
    return this.attempt(payload, (_body, content) => {
      let value: T;
      try {
        value = req.schema.parse(JSON.parse(stripFences(content)));
      } catch (error) {
        throw new Retryable(`invalid JSON from model: ${this.scrub(String(error))}`);
      }
      const problem = req.validate?.(value);
      if (problem) throw new Retryable(`rejected response: ${problem}`);
      return value;
    });
  }

  async embed(req: { model: string; input: string[] }): Promise<number[][]> {
    if (req.input.length === 0) return [];
    return this.withRetries(async () => {
      const body = await this.post(EMBEDDINGS_ENDPOINT, { model: req.model, input: req.input });
      const data = body.data ?? [];
      if (data.length !== req.input.length) {
        throw new Retryable(`expected ${req.input.length} embeddings, got ${data.length}`);
      }
      return [...data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((item) => item.embedding);
    });
  }

  chatText(req: { model: string; messages: Message[] }): Promise<{ text: string; citations: Source[] }> {
    return this.attempt({ model: req.model, messages: req.messages }, (body, text) => ({
      text,
      citations: collectCitations(body),
    }));
  }
}

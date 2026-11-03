import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { Checkpoint } from "../src/checkpoint.js";
import { loadConfig } from "../src/config.js";
import { ModelResponseError, type OpenRouter } from "../src/openrouter.js";
import { EpisodeDigest, type EpisodeOutput, type Story } from "../src/schema.js";
import {
  buildDigestStory,
  digestEpisode,
  Draft,
  type DigestDraft,
  quoteIsVerbatim,
  validateDraft,
} from "../src/steps/digest.js";

const transcript: Story["transcript"] = [
  { start_s: 0, end_s: 5, speaker: "Ana Silva", language: "pt", text: "Os turistas, o que querem, é mesmo ver", uncertain: false },
  { start_s: 5, end_s: 9, speaker: "Ana Silva", language: "pt", text: "países que tenham este tipo de soluções.", uncertain: false },
];
const story: Story = {
  order: 7,
  headline: "Voos entre Maputo e Vilankulo",
  type: "news",
  start_s: 1026,
  end_s: 1183,
  speakers: [{ name: "Ana Silva", role: "Directora", source: "on_screen" }],
  on_screen_text: [{ t: 1030, kind: "location", text: "Vilankulo" }],
  transcript,
  research: {
    sources: [{ title: "A", url: "https://a.example/1" }],
    new_facts: ["Facto da web"],
    conflicts: ["Diferença"],
  },
  summary: "Resumo",
  summary_basis: "broadcast_and_web",
};
const draft: DigestDraft = {
  in_brief: "Maputo e Vilankulo terão três voos semanais a partir de 5 de Novembro.",
  key_points: ["Voos às quartas, sextas e domingos", "Primeiro voo serve a cimeira de turismo"],
  who: [{ name: "Ana Silva", role: "Directora", said: "Defendeu mais companhias aéreas." }],
  where: ["Maputo", "Vilankulo"],
  numbers: ["3 voos semanais"],
  quote: { speaker: "Ana Silva", text: "é mesmo ver países que tenham este tipo de soluções" },
  why_it_matters: "Facilita o turismo interno.",
  what_next: "O primeiro voo está previsto para 5 de Novembro.",
};
const output = (stories: Story[]): EpisodeOutput => ({
  episode: { date: "2026-10-31", date_confidence: "high", title: "31 Out 2026", url: "https://x/ep", duration_s: 2506, alternatives: [] },
  stories,
  quality: { audio_gaps: [], visual_gaps: [], uncertain_segments: 0, failed_stories: [] },
  run: { models: {}, cost_usd: 1, steps: {}, generated_at: "2026-11-02T08:00:00Z" },
});

test("a quote spanning two segments counts as verbatim", () => {
  expect(quoteIsVerbatim("é mesmo ver países que tenham", transcript)).toBe(true);
});

test("punctuation and capitals do not break a verbatim quote", () => {
  expect(quoteIsVerbatim("os turistas o que querem", transcript)).toBe(true);
});

test("a reworded quote is not verbatim", () => {
  expect(quoteIsVerbatim("os turistas querem ver países com soluções", transcript)).toBe(false);
});

test("a translated quote is not verbatim", () => {
  expect(quoteIsVerbatim("tourists want to see countries with solutions", transcript)).toBe(false);
});

test("an empty quote is not verbatim", () => {
  expect(quoteIsVerbatim("  ", transcript)).toBe(false);
});

test("a verbatim quote is kept", () => {
  expect(buildDigestStory(story, draft).quote).toEqual(draft.quote);
});

test("an invented quote is removed", () => {
  const made = { ...draft, quote: { speaker: "Ana Silva", text: "uma frase que ninguém disse" } };
  expect(buildDigestStory(story, made).quote).toBeNull();
});

test("a quote credited to the wrong person is removed", () => {
  const wrong = { ...draft, quote: { speaker: "Outra Pessoa", text: draft.quote!.text } };
  expect(buildDigestStory(story, wrong).quote).toBeNull();
});

test("people who are not in the story are removed", () => {
  const made = { ...draft, who: [...draft.who, { name: "Pessoa Inventada", role: "", said: "" }] };
  expect(buildDigestStory(story, made).who.map((w) => w.name)).toEqual(["Ana Silva"]);
});

test("a person the model gave no role takes it from the story", () => {
  const parsed = Draft.parse({ ...draft, who: [{ name: "Ana Silva" }] });
  expect(buildDigestStory(story, parsed).who[0]).toEqual({ name: "Ana Silva", role: "Directora", said: "" });
});

test("a number given as an object becomes one line of text", () => {
  const parsed = Draft.parse({ ...draft, numbers: [{ value: "3", what: "voos semanais" }] });
  expect(parsed.numbers).toEqual(["3 — voos semanais"]);
});

test("the prompt shows the exact JSON format", async () => {
  const or = fakeOr(async () => draft);
  await run(or, [story]);
  const text = JSON.stringify(or.chatJson.mock.calls[0]![0].messages);
  expect(text).toContain("Return only JSON:");
  expect(text).toContain('\\"numbers\\":[\\"\\"]');
});

test("details the model leaves out don't fail the story", () => {
  const parsed = Draft.parse({ in_brief: draft.in_brief, key_points: draft.key_points });
  expect(parsed).toMatchObject({ who: [], where: [], numbers: [], quote: null, why_it_matters: null, what_next: null });
});

test("sources and web facts come from the story, not the model", () => {
  const result = buildDigestStory(story, draft);
  expect(result.sources).toEqual(story.research.sources);
  expect(result.extra_from_web).toEqual(["Facto da web"]);
  expect(result.disputed).toEqual(["Diferença"]);
  expect(result.based_on).toBe("broadcast_and_web");
});

test("story details are carried over", () => {
  expect(buildDigestStory(story, draft)).toMatchObject({
    order: 7,
    category: "news",
    headline: story.headline,
    start_s: 1026,
    end_s: 1183,
  });
});

test("validateDraft accepts a normal draft", () => {
  expect(validateDraft(draft)).toBeNull();
});

test("validateDraft rejects more than 5 key points", () => {
  expect(validateDraft({ ...draft, key_points: Array.from({ length: 6 }, () => "ponto") })).toMatch(/key points/i);
});

test("validateDraft rejects no key points", () => {
  expect(validateDraft({ ...draft, key_points: [] })).toMatch(/key points/i);
});

test("validateDraft rejects a long key point", () => {
  const long = Array.from({ length: 31 }, () => "palavra").join(" ");
  expect(validateDraft({ ...draft, key_points: [long] })).toMatch(/too long/i);
});

test("validateDraft rejects a long in_brief", () => {
  const long = Array.from({ length: 41 }, () => "palavra").join(" ");
  expect(validateDraft({ ...draft, in_brief: long })).toMatch(/in_brief/i);
});

let checkpoint: Checkpoint;
const config = loadConfig({ OPENROUTER_API_KEY: "x" });
beforeEach(async () => {
  checkpoint = new Checkpoint(await mkdtemp(join(tmpdir(), "dig-")));
});
const fakeOr = (chatJson: (req: unknown) => Promise<unknown>) =>
  ({ chatJson: vi.fn(chatJson) }) as unknown as OpenRouter & { chatJson: ReturnType<typeof vi.fn> };
const run = (or: OpenRouter, stories: Story[]) =>
  digestEpisode({ or, config, checkpoint, costUsd: () => 0.12 }, output(stories));

test("ads and programme segments are left out", async () => {
  const ad: Story = { ...story, order: 8, type: "ad", summary: null, summary_basis: null };
  const or = fakeOr(async () => draft);
  const digest = await run(or, [story, ad]);
  expect(digest.stories.map((s) => s.order)).toEqual([7]);
  expect(or.chatJson).toHaveBeenCalledTimes(1);
});

test("the digest passes its schema and records model and cost", async () => {
  const digest = await run(fakeOr(async () => draft), [story]);
  expect(EpisodeDigest.parse(digest).run).toMatchObject({ model: config.models.digest, cost_usd: 0.12 });
  expect(digest.episode).toEqual({ date: "2026-10-31", title: "31 Out 2026", url: "https://x/ep" });
});

test("the prompt asks for the configured language and keeps quotes original", async () => {
  const or = fakeOr(async () => draft);
  await run(or, [story]);
  const text = JSON.stringify(or.chatJson.mock.calls[0]![0].messages);
  expect(text).toContain("Portuguese, as written in Mozambique");
  expect(text).toContain("exactly as spoken");
});

test("the prompt carries the transcript and web facts", async () => {
  const or = fakeOr(async () => draft);
  await run(or, [story]);
  const text = JSON.stringify(or.chatJson.mock.calls[0]![0].messages);
  expect(text).toContain("países que tenham este tipo de soluções");
  expect(text).toContain("Facto da web");
});

test("finished stories are not reprocessed on rerun", async () => {
  const or = fakeOr(async () => draft);
  await run(or, [story]);
  await run(or, [story]);
  expect(or.chatJson).toHaveBeenCalledTimes(1);
});

test("a failed story stops the digest", async () => {
  const or = fakeOr(async () => {
    throw new ModelResponseError("bad");
  });
  await expect(run(or, [story])).rejects.toThrow(ModelResponseError);
});

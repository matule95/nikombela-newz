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
  checkDates,
  digestEpisode,
  Draft,
  type DigestDraft,
  isLong,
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

const seg = (text: string): Story["transcript"][number] => ({
  start_s: 0, end_s: 1, speaker: "Ana Silva", language: "pt", text, uncertain: false,
});

test("a speaker with an unknown source is left out", () => {
  const s = { ...story, speakers: [{ name: "Desconhecido", role: "", source: "unknown" as const }] };
  const d = { ...draft, who: [{ name: "Desconhecido", role: "", said: "x" }] };
  expect(buildDigestStory(s, d, "2026-10-31").who).toEqual([]);
});

test("a named person who doesn't speak is kept when the story mentions them", () => {
  const s = { ...story, transcript: [seg("O encontro com Vladimir Putin terminou.")] };
  const d = { ...draft, who: [{ name: "Vladimir Putin", role: "Presidente da Rússia", said: "" }] };
  expect(buildDigestStory(s, d, "2026-10-31").who[0]).toMatchObject({
    name: "Vladimir Putin",
    role: "Presidente da Rússia",
  });
});

test("the name check ignores case and accents and uses on-screen text", () => {
  const s = {
    ...story,
    transcript: [],
    on_screen_text: [{ t: 1, kind: "headline" as const, text: "MUSTAFA LEONARDO FALA" }],
  };
  const d = { ...draft, who: [{ name: "Mustafá Leonardo", role: "r", said: "" }] };
  expect(buildDigestStory(s, d, "2026-10-31").who).toHaveLength(1);
});

test("the name check matches whole words", () => {
  const s = { ...story, transcript: [seg("A Chapola abriu.")] };
  const d = { ...draft, who: [{ name: "Daniel Chapo", role: "r", said: "" }] };
  expect(buildDigestStory(s, d, "2026-10-31").who).toEqual([]);
});

test("a one-word name that isn't a speaker is left out", () => {
  const s = { ...story, transcript: [seg("Os moradores reclamam.")] };
  const d = { ...draft, who: [{ name: "Moradores", role: "", said: "" }] };
  expect(buildDigestStory(s, d, "2026-10-31").who).toEqual([]);
});

test("isLong starts at 600 seconds", () => {
  expect(isLong({ start_s: 100, end_s: 699 })).toBe(false);
  expect(isLong({ start_s: 100, end_s: 700 })).toBe(true);
});

test("a long story may have 10 key points, but not 11", () => {
  const points = (n: number) => Array.from({ length: n }, () => "ponto");
  expect(validateDraft({ ...draft, key_points: points(10) }, 10)).toBeNull();
  expect(validateDraft({ ...draft, key_points: points(11) }, 10)).toMatch(/key points/i);
});

test("checkDates flags an old year called current", () => {
  const speech = [seg("O balanço deste ano foi positivo.")];
  expect(checkDates("Projectos aprovados em 2023.", speech, "2026-10-29")).toEqual([
    "Data a confirmar: a história refere 2023 como período actual, numa emissão de 2026.",
  ]);
});

test("checkDates gives one entry, for the oldest year", () => {
  const speech = [seg("O presente ano foi bom.")];
  expect(checkDates("De 2023 e 2021.", speech, "2026-10-29")).toEqual([
    "Data a confirmar: a história refere 2021 como período actual, numa emissão de 2026.",
  ]);
});

test.each([
  ["no old year in the brief", "Projectos aprovados.", "O balanço deste ano.", "2026-10-29"],
  ["no 'this year' in the speech", "Projectos aprovados em 2023.", "O balanço foi positivo.", "2026-10-29"],
  ["the speech mentions this year's date", "Em 2023 houve obras.", "Este ano, em 2026, continua.", "2026-10-29"],
  ["the speech mentions last year", "Em 2023 houve obras.", "Este ano e em 2025.", "2026-10-29"],
  ["the year is only one year old", "Obras em 2025.", "Este ano continua.", "2026-10-29"],
])("checkDates stays quiet with %s", (_, brief, speech, date) => {
  expect(checkDates(brief, [seg(speech)], date)).toEqual([]);
});

test("the date check reaches the digest story", () => {
  const s = { ...story, transcript: [seg("O balanço deste ano foi positivo.")] };
  const d = { ...draft, in_brief: "Balanço de 2023." };
  expect(buildDigestStory(s, d, "2026-10-29").to_verify).toHaveLength(1);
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
  expect(buildDigestStory(story, draft, "2026-10-31").quote).toEqual(draft.quote);
});

test("an invented quote is removed", () => {
  const made = { ...draft, quote: { speaker: "Ana Silva", text: "uma frase que ninguém disse" } };
  expect(buildDigestStory(story, made, "2026-10-31").quote).toBeNull();
});

test("a quote credited to the wrong person is removed", () => {
  const wrong = { ...draft, quote: { speaker: "Outra Pessoa", text: draft.quote!.text } };
  expect(buildDigestStory(story, wrong, "2026-10-31").quote).toBeNull();
});

test("people who are not in the story are removed", () => {
  const made = { ...draft, who: [...draft.who, { name: "Pessoa Inventada", role: "", said: "" }] };
  expect(buildDigestStory(story, made, "2026-10-31").who.map((w) => w.name)).toEqual(["Ana Silva"]);
});

test("a person the model gave no role takes it from the story", () => {
  const parsed = Draft.parse({ ...draft, who: [{ name: "Ana Silva" }] });
  expect(buildDigestStory(story, parsed, "2026-10-31").who[0]).toEqual({ name: "Ana Silva", role: "Directora", said: "" });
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
  const result = buildDigestStory(story, draft, "2026-10-31");
  expect(result.sources).toEqual(story.research.sources);
  expect(result.extra_from_web).toEqual(["Facto da web"]);
  expect(result.disputed).toEqual(["Diferença"]);
  expect(result.based_on).toBe("broadcast_and_web");
});

test("story details are carried over", () => {
  expect(buildDigestStory(story, draft, "2026-10-31")).toMatchObject({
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

const longStory: Story = { ...story, order: 16, start_s: 0, end_s: 3240 };

test("long stories use their own saved draft and ask for 10 points", async () => {
  await checkpoint.write("0016", draft);
  const or = fakeOr(async () => draft);
  await run(or, [longStory]);
  expect(or.chatJson).toHaveBeenCalledTimes(1);
  expect(await checkpoint.has("long-0016")).toBe(true);
  const request = or.chatJson.mock.calls[0]![0];
  expect(JSON.stringify(request.messages)).toContain("1 to 10 points");
  expect(JSON.stringify(request.messages)).toContain("up to two sentences");
  expect(request.validate({ ...draft, key_points: Array.from({ length: 10 }, () => "ponto") })).toBeNull();
});

test("a normal story keeps its saved draft and its limit of 5", async () => {
  await checkpoint.write("0007", draft);
  const or = fakeOr(async () => draft);
  await run(or, [story]);
  expect(or.chatJson).not.toHaveBeenCalled();
});

test("the prompt asks for important people who don't speak", async () => {
  const or = fakeOr(async () => draft);
  await run(or, [story]);
  expect(JSON.stringify(or.chatJson.mock.calls[0]![0].messages)).toContain("named but don't speak");
});

test("the digest passes the episode date to the date check", async () => {
  const s = { ...story, transcript: [seg("O balanço deste ano foi positivo.")] };
  const digest = await run(fakeOr(async () => ({ ...draft, in_brief: "Balanço de 2023.", quote: null })), [s]);
  expect(digest.stories[0]?.to_verify).toHaveLength(1);
});

test("a story the model can't digest is listed, and summarise failures are carried over", async () => {
  const stories = [1, 2, 3].map((order) => ({ ...story, order, headline: `Historia ${order}` }));
  const or = fakeOr(async (req) => {
    if (JSON.stringify(req).includes("Historia 2")) throw new ModelResponseError("bad");
    return draft;
  });
  const input = { ...output(stories), quality: { ...output(stories).quality, failed_stories: [5] } };
  const digest = await digestEpisode({ or, config, checkpoint, costUsd: () => 0 }, input);
  expect(digest.stories.map((s) => s.order)).toEqual([1, 3]);
  expect(digest.run.failed_stories).toEqual([2, 5]);
  expect(await checkpoint.has("0002")).toBe(false);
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

test("the prompt leaves out presenters and doesn't describe silence", async () => {
  const or = fakeOr(async () => draft);
  await run(or, [story]);
  const text = JSON.stringify(or.chatJson.mock.calls[0]![0].messages);
  expect(text).toContain("Leave out the programme's presenters and reporters");
  expect(text).toContain("never say that someone doesn't speak");
});

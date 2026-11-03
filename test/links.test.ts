import { expect, test, vi } from "vitest";
import { loadConfig } from "../src/config.js";
import type { OpenRouter } from "../src/openrouter.js";
import type { DigestStory } from "../src/schema.js";
import {
  buildCard,
  chooseEventCandidate,
  evidenceHolds,
  findCandidates,
  judgeStory,
  type RawVerdict,
  settleVerdict,
} from "../src/steps/links.js";
import type { LinkRecord, StoredStory } from "../src/store.js";

const digestStory: DigestStory = {
  order: 3,
  category: "news",
  headline: "Tarifa do chapa sobe",
  in_brief: "A FEMATRO anunciou mais cinco meticais.",
  key_points: ["Entra em vigor a 7 de Novembro"],
  who: [{ name: "Regina", role: "Utente", said: "" }],
  where: ["Maputo"],
  numbers: ["5 meticais"],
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
};
const stored = (ref: string, date: string, embedding: number[]): StoredStory => ({
  ref,
  episodeId: date,
  date,
  category: "news",
  headline: ref,
  card: `cartão ${ref}`,
  embedding: new Float32Array(embedding),
  eventId: null,
});
const raw = (extra: Partial<RawVerdict> = {}): RawVerdict => ({
  ref: "a",
  verdict: "same_event",
  evidence_today: "Banco de Moçambique",
  evidence_past: "Rogério Zandamela",
  confident: true,
  reason: "",
  ...extra,
});
const today = "O Banco de Moçambique subiu a taxa.";
const past = "Rogério Zandamela anunciou a medida.";

test("the card holds headline, brief, points, places and names", () => {
  const card = buildCard(digestStory);
  for (const part of ["Tarifa do chapa sobe", "FEMATRO", "7 de Novembro", "Maputo", "Regina"]) {
    expect(card).toContain(part);
  }
});

test("the card ignores context from an earlier run", () => {
  const card = buildCard({ ...digestStory, context: "velho contexto", what_changed: "velha mudança" });
  expect(card).toBe(buildCard(digestStory));
});

test("findCandidates returns the 5 closest, best first", () => {
  const pool = [0.9, 0.5, 0.7, 0.8, 0.6, 0.95, 0.75].map((x, i) =>
    stored(`s${i}`, "2026-10-01", [x, Math.sqrt(1 - x * x)]),
  );
  const found = findCandidates(new Float32Array([1, 0]), pool);
  expect(found.map((c) => c.ref)).toEqual(["s5", "s0", "s3", "s6", "s2"]);
  expect(found[0]!.similarity).toBeCloseTo(0.95);
});

test("findCandidates drops anything under 0.45", () => {
  const found = findCandidates(new Float32Array([1, 0]), [stored("low", "2026-10-01", [0.4, 0.9165])]);
  expect(found).toEqual([]);
});

test("findCandidates compares direction, not length", () => {
  const found = findCandidates(new Float32Array([2, 0]), [stored("long", "2026-10-01", [10, 0])]);
  expect(found[0]!.similarity).toBeCloseTo(1);
});

test("evidence matches across accents, case and punctuation", () => {
  expect(evidenceHolds("Banco de MOÇAMBIQUE", "o banco de mocambique, ontem")).toBe(true);
});

test("evidence must match whole words", () => {
  expect(evidenceHolds("banco", "os bancos fecharam")).toBe(false);
});

test("evidence that is not in the card fails", () => {
  expect(evidenceHolds("Tribunal Supremo", today)).toBe(false);
});

test("empty evidence fails", () => {
  expect(evidenceHolds("  ", today)).toBe(false);
});

test("evidence made only of tiny words fails", () => {
  expect(evidenceHolds("o de a", "o de a casa")).toBe(false);
});

test("a short figure counts as evidence", () => {
  expect(evidenceHolds("511", "orçamento de 511 mil milhões")).toBe(true);
});

test("a confirmed confident same_event stays same_event", () => {
  expect(settleVerdict(raw(), today, past)).toBe("same_event");
});

test("an unconfident same_event becomes related", () => {
  expect(settleVerdict(raw({ confident: false }), today, past)).toBe("related");
});

test("same_event with failed evidence becomes different", () => {
  expect(settleVerdict(raw({ evidence_past: "frase inventada" }), today, past)).toBe("different");
});

test("related with failed evidence becomes different", () => {
  expect(settleVerdict(raw({ verdict: "related", evidence_today: "" }), today, past)).toBe("different");
});

test("different stays different without evidence", () => {
  expect(settleVerdict(raw({ verdict: "different", evidence_today: "", evidence_past: "" }), today, past)).toBe("different");
});

const link = (candidateRef: string, finalVerdict: LinkRecord["finalVerdict"], similarity = 0.7): LinkRecord => ({
  candidateRef,
  similarity,
  modelVerdict: finalVerdict,
  finalVerdict,
  confident: true,
  evidence: "",
  reason: "",
  model: "m",
});
const pool = [stored("old", "2026-10-01", [1]), stored("new", "2026-10-20", [1]), stored("other", "2026-10-25", [1])];

test("chooseEventCandidate picks the most recent same_event story", () => {
  expect(chooseEventCandidate([link("old", "same_event", 0.9), link("new", "same_event", 0.5)], pool)).toBe("new");
});

test("chooseEventCandidate ignores related links", () => {
  expect(chooseEventCandidate([link("other", "related"), link("old", "same_event")], pool)).toBe("old");
});

test("chooseEventCandidate returns null without a same_event link", () => {
  expect(chooseEventCandidate([link("other", "related")], pool)).toBeNull();
});

const config = loadConfig({ OPENROUTER_API_KEY: "x" });
const fakeOr = (verdicts: unknown[]) =>
  ({ chatJson: vi.fn(async () => ({ verdicts })) }) as unknown as OpenRouter & { chatJson: ReturnType<typeof vi.fn> };

test("judgeStory drops refs that were not offered", async () => {
  const or = fakeOr([raw({ ref: "old" }), raw({ ref: "invented" })]);
  const verdicts = await judgeStory({ or, config }, today, pool);
  expect(verdicts.map((v) => v.ref)).toEqual(["old"]);
});

test("judgeStory uses the link model", async () => {
  const or = fakeOr([]);
  await judgeStory({ or, config }, today, pool);
  expect(or.chatJson.mock.calls[0]![0].model).toBe(config.models.link);
});

test("judgeStory prompt delimits past stories as data", async () => {
  const or = fakeOr([]);
  await judgeStory({ or, config }, today, pool);
  const text = JSON.stringify(or.chatJson.mock.calls[0]![0].messages);
  expect(text).toContain("past_story");
  expect(text).toContain("cartão old");
  expect(text).toContain("Return only JSON:");
});

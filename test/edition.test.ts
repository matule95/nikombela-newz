import { expect, test } from "vitest";
import { type IndexEntry, readingMinutes, renderEdition, renderIndex } from "../src/edition.js";
import { type DigestStory, EpisodeDigest } from "../src/schema.js";

const story = (extra: Partial<DigestStory> = {}): DigestStory => ({
  order: 1,
  category: "news",
  headline: "Tarifa sobe",
  in_brief: "A tarifa sobe cinco meticais.",
  key_points: ["Ponto um"],
  who: [],
  where: [],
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

const digest = (stories: DigestStory[], run: Partial<EpisodeDigest["run"]> = {}): EpisodeDigest => ({
  episode: { date: "2026-11-01", title: "01 Nov. 2026", url: "https://www.stvplay.co.mz/x" },
  stories,
  run: { model: "m", cost_usd: 0.27, context_cost_usd: 0.02, failed_stories: [], context_applied: false, steps: {}, generated_at: "x", ...run },
});

const entry = (id: string): IndexEntry => ({ id, date: id, stories: 10, quick: 2 });

test("text is escaped", () => {
  const html = renderEdition(digest([story({ headline: `<script>alert("x")</script> & 'y'` })]));
  expect(html).not.toContain("<script>alert");
  expect(html).toContain("&lt;script&gt;");
});

test("only web addresses become links", () => {
  const sources = [
    { title: "bom", url: "https://a.co/x" },
    { title: "mau", url: "javascript:alert(1)" },
  ];
  const html = renderEdition(digest([story({ sources })]));
  expect(html).toContain(`href="https://a.co/x"`);
  expect(html).not.toContain("javascript:");
  expect(html).toContain("mau");
});

test("developing stories come first, then categories in broadcast order", () => {
  const html = renderEdition(
    digest([
      story({ order: 1, headline: "Normal" }),
      story({ order: 2, headline: "Bola", category: "sports" }),
      story({ order: 3, headline: "Continua", status: "em_desenvolvimento" }),
    ]),
  );
  const at = (text: string) => html.indexOf(text);
  expect(at("Em desenvolvimento")).toBeLessThan(at("Continua"));
  expect(at("Continua")).toBeLessThan(at("Normal"));
  expect(at("Normal")).toBeLessThan(at("Bola"));
});

test("a section with no stories is left out", () => {
  const html = renderEdition(digest([story({ category: "weather" })]));
  for (const empty of ["Em desenvolvimento", "Notícias", "Desporto"]) expect(html).not.toContain(`>${empty}<`);
  expect(html).toContain(">Tempo<");
});

test("empty fields are not shown", () => {
  const html = renderEdition(digest([story()]));
  for (const label of ["Citação", "O que vem a seguir", "Fontes", "Cronologia", "Nesta edição", "Em disputa"]) {
    expect(html).not.toContain(label);
  }
});

test("every field with content is shown in the details", () => {
  const ref = { date: "2026-10-30", headline: "Antes", story_ref: "2026-10-30#7" };
  const html = renderEdition(
    digest([
      story({
        who: [{ name: "Ana Silva", role: "Directora", said: "Defendeu mais voos." }],
        where: ["Maputo"],
        numbers: ["3 voos"],
        quote: { speaker: "Ana Silva", text: "É mesmo assim" },
        why_it_matters: "Importa.",
        what_next: "Depois.",
        context: "Antes disto.",
        timeline: [ref],
        related: [ref],
        also_in_episode: [ref],
        extra_from_web: ["Facto"],
        disputed: ["Diferença"],
        sources: [{ title: "A", url: "https://a.co/1" }],
      }),
    ]),
  );
  const details = html.slice(html.indexOf("<details"));
  for (const text of [
    "Pontos-chave", "Quem", "Ana Silva", "Directora", "Defendeu mais voos.", "Onde", "Maputo", "Números", "3 voos",
    "Citação", "É mesmo assim", "Porque importa", "Importa.", "O que vem a seguir", "Depois.", "Contexto", "Antes disto.",
    "Cronologia", "Relacionadas", "Nesta edição", "Da web", "Facto", "Em disputa", "Diferença", "Fontes",
  ]) {
    expect(details).toContain(text);
  }
});

test("headline, brief, what changed and the date mark are outside the details block", () => {
  const html = renderEdition(digest([story({ what_changed: "Mudou", to_verify: ["Data a confirmar: x"] })]));
  const details = html.indexOf("<details");
  for (const text of ["Tarifa sobe", "A tarifa sobe", "Mudou", "Data a confirmar"]) {
    expect(html.indexOf(text)).toBeLessThan(details);
  }
});

test("only the what-changed label is bold", () => {
  expect(renderEdition(digest([story({ what_changed: "Mudou" })]))).toContain("<strong>O que mudou:</strong> Mudou");
});

test("stories have anchors, and history links point to them", () => {
  const ref = { date: "2026-10-30", headline: "Antes", story_ref: "2026-10-30#7" };
  const html = renderEdition(digest([story({ order: 3, timeline: [ref] })]));
  expect(html).toContain(`id="h3"`);
  expect(html).toContain(`href="2026-10-30.html#h7"`);
});

test("a secondary episode's links use its full id", () => {
  const ref = { date: "2026-10-31", headline: "x", story_ref: "2026-10-31-31-out-2026-3#2" };
  expect(renderEdition(digest([story({ related: [ref] })]))).toContain(`href="2026-10-31-31-out-2026-3.html#h2"`);
});

test("failed stories show a notice", () => {
  expect(renderEdition(digest([], { failed_stories: [2, 5] }))).toContain("2 histórias por processar");
  expect(renderEdition(digest([], { failed_stories: [2] }))).toContain("1 história por processar");
  expect(renderEdition(digest([]))).not.toContain("por processar");
});

test("the header shows the date, story count and reading time", () => {
  const html = renderEdition(digest([story()]));
  expect(html).toContain("1 de Novembro de 2026");
  expect(html).toContain("1 história");
  expect(html).toContain("Leitura rápida: 1 min");
});

test("reading time is at least 1 minute, and an empty digest renders", () => {
  expect(readingMinutes(digest([]))).toEqual({ quick: 1, full: 1 });
  expect(renderEdition(digest([]))).toContain("Uso privado");
});

test("reading time counts more words for the full read", () => {
  const long = Array.from({ length: 300 }, () => "palavra").join(" ");
  const times = readingMinutes(digest([story({ key_points: [long] })]));
  expect(times.quick).toBe(1);
  expect(times.full).toBe(2);
});

test("a digest saved before this work renders", () => {
  const { also_in_episode: _a, to_verify: _b, status: _c, context: _d, what_changed: _e, timeline: _f, related: _g, ...old } =
    story();
  const saved = { episode: digest([]).episode, stories: [old], run: { model: "m", cost_usd: 0, generated_at: "x" } };
  expect(renderEdition(EpisodeDigest.parse(saved))).toContain("<details");
});

test("the page links to the programme and the index", () => {
  const html = renderEdition(digest([]));
  expect(html).toContain(`href="https://www.stvplay.co.mz/x"`);
  expect(html).toContain(`href="index.html"`);
});

test("the index lists days newest first", () => {
  const html = renderIndex([entry("2026-10-31"), entry("2026-11-01")]);
  expect(html.indexOf("2026-11-01.html")).toBeLessThan(html.indexOf("2026-10-31.html"));
});

test("the index escapes its links", () => {
  expect(renderIndex([{ ...entry("2026-11-01"), id: '"><b>' }])).not.toContain('"><b>');
});

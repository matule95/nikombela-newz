import type { DigestStory, EpisodeDigest, StoryRefEntry } from "./schema.js";

const WORDS_PER_MINUTE = 200;
const MONTHS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

export interface IndexEntry {
  id: string;
  date: string;
  title: string;
  stories: number;
  quick: number;
}

const STYLE = `
:root {
  color-scheme: light dark;
  --paper: #fbfaf7;
  --ink: #1f2328;
  --muted: #5e6670;
  --line: #e2dfd8;
  --accent: #a33b20;
  --mark: #fdf0d5;
  --mark-ink: #6b4a00;
}
@media (prefers-color-scheme: dark) {
  :root {
    --paper: #16181b;
    --ink: #ece9e2;
    --muted: #a3a9b1;
    --line: #2e3237;
    --accent: #f0916f;
    --mark: #3a2f14;
    --mark-ink: #f4d58d;
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--paper);
  color: var(--ink);
  font: 17px/1.55 Georgia, "Times New Roman", serif;
  overflow-wrap: anywhere;
}
main { max-width: 42rem; margin: 0 auto; padding: 24px 16px 48px; }
h1 { font-size: 2rem; line-height: 1.15; margin: 0 0 4px; }
h2 {
  font: 700 0.8rem/1.3 system-ui, sans-serif;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--accent);
  margin: 36px 0 0;
  padding-bottom: 6px;
  border-bottom: 2px solid var(--accent);
}
h3 { font-size: 1.15rem; line-height: 1.3; margin: 0 0 4px; }
h4 { font: 700 0.8rem/1.3 system-ui, sans-serif; color: var(--muted); margin: 16px 0 4px; }
p { margin: 0 0 6px; }
ul, ol { margin: 0; padding-left: 1.2rem; }
a { color: var(--accent); }
blockquote { margin: 0; padding-left: 12px; border-left: 3px solid var(--line); font-style: italic; }
article { padding: 16px 0; border-bottom: 1px solid var(--line); }
article:target { background: var(--mark); }
details { margin-top: 6px; font-size: 0.95rem; }
summary { cursor: pointer; color: var(--muted); font: 0.85rem system-ui, sans-serif; }
.meta, footer { color: var(--muted); font: 0.85rem/1.5 system-ui, sans-serif; }
.changed { font-weight: 700; }
.mark, .notice {
  background: var(--mark);
  color: var(--mark-ink);
  font: 0.85rem/1.4 system-ui, sans-serif;
  padding: 6px 10px;
  border-radius: 4px;
}
.notice { margin-top: 16px; }
footer { margin-top: 36px; }
`;

const escape = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

const words = (text: string | null | undefined) => (text ?? "").split(/\s+/).filter(Boolean).length;

function longDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return `${day} de ${MONTHS[month! - 1]} de ${year}`;
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

const linkTo = (url: string, text: string) =>
  /^https?:\/\//i.test(url) ? `<a href="${escape(url)}" rel="noreferrer">${escape(text)}</a>` : escape(text);

export function readingMinutes(digest: EpisodeDigest): { quick: number; full: number } {
  const count = (pick: (s: DigestStory) => (string | null)[]) =>
    digest.stories.flatMap(pick).reduce((sum, text) => sum + words(text), 0);
  const quick = count((s) => [s.headline, s.in_brief]);
  const more = count((s) => [
    ...s.key_points,
    ...s.who.map((person) => person.said),
    s.why_it_matters,
    s.what_next,
    ...s.extra_from_web,
    s.context,
    s.what_changed,
  ]);
  const minutes = (total: number) => Math.max(1, Math.ceil(total / WORDS_PER_MINUTE));
  return { quick: minutes(quick), full: minutes(quick + more) };
}

function block(label: string, body: string | null): string {
  return body ? `<h4>${label}</h4>${body}` : "";
}

const list = (items: string[]) => (items.length > 0 ? `<ul>${items.map((i) => `<li>${i}</li>`).join("")}</ul>` : null);
const plainList = (items: string[]) => list(items.map(escape));
const line = (text: string | null) => (text ? `<p>${escape(text)}</p>` : null);

function history(entries: StoryRefEntry[]): string | null {
  return list(
    entries.map(({ date, headline, story_ref }) => {
      const [id, order] = story_ref.split("#");
      return `${escape(date)}: <a href="${escape(`${id}.html#h${order}`)}">${escape(headline)}</a>`;
    }),
  );
}

function details(s: DigestStory): string {
  const people = s.who.map(({ name, role, said }) => {
    const title = role ? `, ${escape(role)}` : "";
    return `<strong>${escape(name)}</strong>${title}${said ? `: ${escape(said)}` : ""}`;
  });
  const quote = s.quote && `<blockquote>${escape(s.quote.text)}</blockquote><p class="meta">${escape(s.quote.speaker)}</p>`;
  const body = [
    block("Pontos-chave", plainList(s.key_points)),
    block("Contexto", line(s.context)),
    block("Cronologia", history(s.timeline)),
    block("Relacionadas", history(s.related)),
    block("Nesta edição", history(s.also_in_episode)),
    block("Quem", list(people)),
    block("Citação", quote),
    block("Onde", line(s.where.join(", ") || null)),
    block("Números", plainList(s.numbers)),
    block("Porque importa", line(s.why_it_matters)),
    block("O que vem a seguir", line(s.what_next)),
    block("Da web", plainList(s.extra_from_web)),
    block("Em disputa", plainList(s.disputed)),
    block("Fontes", list(s.sources.map((source) => linkTo(source.url, source.title)))),
  ].join("");
  return body ? `<details><summary>Mais detalhes</summary>${body}</details>` : "";
}

function renderStory(s: DigestStory): string {
  const changed = s.what_changed ? `<p class="changed">O que mudou: ${escape(s.what_changed)}</p>` : "";
  const marks = s.to_verify.map((note) => `<p class="mark">${escape(note)}</p>`).join("");
  return `<article id="h${s.order}"><h3>${escape(s.headline)}</h3><p>${escape(s.in_brief)}</p>${changed}${marks}${details(s)}</article>`;
}

function section(title: string, stories: DigestStory[]): string {
  return stories.length > 0 ? `<section><h2>${title}</h2>${stories.map(renderStory).join("")}</section>` : "";
}

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="pt">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title>
<style>${STYLE}</style>
</head>
<body><main>${body}</main></body>
</html>
`;
}

export function renderEdition(digest: EpisodeDigest): string {
  const { episode, stories, run } = digest;
  const date = longDate(episode.date);
  const { quick, full } = readingMinutes(digest);
  const developing = stories.filter((s) => s.status === "em_desenvolvimento");
  const others = stories.filter((s) => s.status !== "em_desenvolvimento");
  const missing = run.failed_stories.length;
  const notice = missing > 0
    ? `<p class="notice">${plural(missing, "história por processar", "histórias por processar")}.</p>`
    : "";
  const cost = (run.cost_usd + run.context_cost_usd).toFixed(2);
  return page(
    `Jornal da Noite, ${date}`,
    `<header>
<p class="meta"><a href="index.html">Todas as edições</a></p>
<h1>Jornal da Noite</h1>
<p class="meta">${escape(date)} · ${plural(stories.length, "história", "histórias")} · Leitura rápida: ${quick} min · Completa: ${full} min</p>
</header>
${notice}
${section("Em desenvolvimento", developing)}
${section("Notícias", others.filter((s) => s.category !== "sports" && s.category !== "weather"))}
${section("Desporto", others.filter((s) => s.category === "sports"))}
${section("Tempo", others.filter((s) => s.category === "weather"))}
<footer>${linkTo(episode.url, "Ver o programa")} · Resumo e contexto: $${cost} · Uso privado</footer>`,
  );
}

export function renderIndex(entries: IndexEntry[]): string {
  const rows = [...entries]
    .sort((a, b) => b.id.localeCompare(a.id))
    .map(({ id, date, title, stories, quick }) => {
      const link = `<a href="${escape(id)}.html">${escape(longDate(date))}</a>`;
      return `<li>${link} <span class="meta">${escape(title)} · ${plural(stories, "história", "histórias")} · ${quick} min</span></li>`;
    });
  return page(
    "Jornal da Noite: edições",
    `<header><h1>Jornal da Noite</h1><p class="meta">Todas as edições</p></header>
<ul>${rows.join("")}</ul>
<footer>Uso privado</footer>`,
  );
}

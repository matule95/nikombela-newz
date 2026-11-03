# Daily Edition Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a readable daily page, fuller long stories, a self-healing daily command, tighter links and people, two accuracy fixes and per-step cost tracking.

**Architecture:** The pipeline keeps its steps and gains one output, an HTML page built by code from the digest. `npm run daily` is a thin sequence over the existing `run`. Digest and context logic stay in their own files, with small pure helpers for the new rules.

**Tech Stack:** Node.js 22.13+, TypeScript, tsx, vitest, zod, `node:sqlite`, Playwright with Edge.

**Spec:** `docs/superpowers/specs/2026-11-03-daily-edition-design.md`

## Global Constraints

- One source (STV), on this computer. No server, no publishing, no new dependencies.
- Generated text is in Portuguese. Transcripts and quotes stay in the speaker's language.
- `.env`, `.auth/`, `work/`, `output/`, `experiments/` and `data/` stay out of git.
- The API key and signed URLs never appear in logs or output.
- New schema fields use zod defaults, so existing files stay valid. Fixtures typed as `EpisodeDigest`, `EpisodeOutput` or `DigestStory` gain the new fields so `npm run typecheck` passes.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- The scheduled task is never registered without the user's confirmed time.

## Review Focus

- A digest saved before this work, with none of the new fields, renders a page and survives `--rebuild`.
- A secondary episode id such as `2026-10-31-31-out-2026-3` gets a page and working links, and `daily`'s date logic ignores it.
- If `findMissing` fails, for example when signed out, `daily` still runs the context catch-up, logs the error and exits 1.
- A digest with no stories, or only weather, renders without empty sections, and reading time is at least 1 minute.
- A failed retry of an older episode doesn't stop new episodes from running.

---

### Task 1: Schema fields and cost tracking

**Files:**
- Modify: `src/schema.ts`, `src/openrouter.ts`, `src/cli.ts`, `src/steps/output.ts`
- Test: `test/openrouter.test.ts`, `test/openrouter-failures.test.ts`, `test/schema.test.ts`, `test/cli.test.ts`, and fixtures across `test/`

**Interfaces:**
- Produces in `src/schema.ts`: `StepCost` (`usd`, `calls`, `retries`, `prompt_tokens`, `completion_tokens`, `reasoning_tokens`, all numbers), `type StepCosts = Record<string, StepCost>`.
- `EpisodeOutput.quality.failed_stories: number[]` default `[]`. `EpisodeOutput.run.steps` default `{}`.
- `DigestStory.also_in_episode: StoryRefEntry[]` default `[]`. `DigestStory.to_verify: string[]` default `[]`.
- `EpisodeDigest.run.failed_stories: number[]` default `[]`. `EpisodeDigest.run.steps` default `{}`.
- `CostLedger`: `steps: StepCosts`, `begin(step: string): void`, `add(usd: number, tokens?: { prompt: number; completion: number; reasoning: number }): Promise<void>`, `retry(): void`.
- `buildOutput` input gains `steps: StepCosts`. It sets `quality.failed_stories` in Task 3; here it is `[]`.

- [ ] **Step 1: Write the failing tests**

```ts
test("the ledger totals usd, calls and tokens by step", async () => {
  ledger.begin("hear");
  await ledger.add(0.1, { prompt: 100, completion: 20, reasoning: 5 });
  await ledger.add(0.2, { prompt: 50, completion: 10, reasoning: 0 });
  ledger.begin("see");
  await ledger.add(0.3);
  expect(ledger.steps.hear).toEqual({
    usd: expect.closeTo(0.3), calls: 2, retries: 0, prompt_tokens: 150, completion_tokens: 30, reasoning_tokens: 5,
  });
  expect(ledger.steps.see?.calls).toBe(1);
  expect(ledger.total).toBeCloseTo(0.6);
});

test("step totals survive a reload", async () => {
  ledger.begin("hear");
  await ledger.add(0.1);
  const reloaded = await CostLedger.load(checkpoint);
  expect(reloaded.steps.hear?.usd).toBeCloseTo(0.1);
});

test("a cost file with only a total still loads", async () => {
  await checkpoint.write("cost", { total: 1.5 });
  const reloaded = await CostLedger.load(checkpoint);
  expect(reloaded.total).toBe(1.5);
  expect(reloaded.steps).toEqual({});
});

test("a repeated attempt counts as a retry", async () => {
  // First response has invalid JSON, second is valid, using this file's fake fetch.
  ledger.begin("digest");
  await or.chatJson({ model: "m", messages: [], schema: z.object({ a: z.number() }) });
  expect(ledger.steps.digest?.retries).toBe(1);
  expect(ledger.steps.digest?.calls).toBe(2);
});

test("token counts are read from usage, and a missing field counts as zero", async () => {
  // Fake response: usage { cost: 0.01, prompt_tokens: 10, completion_tokens: 4 }
  ledger.begin("digest");
  await or.chatText({ model: "m", messages: [] });
  expect(ledger.steps.digest).toMatchObject({ prompt_tokens: 10, completion_tokens: 4, reasoning_tokens: 0 });
});

test("a saved digest with none of the new fields still parses", () => {
  const old = { episode: { date: "2026-10-31", title: "t", url: "u" }, stories: [], run: { model: "m", cost_usd: 0, generated_at: "x" } };
  expect(EpisodeDigest.parse(old).run).toMatchObject({ failed_stories: [], steps: {} });
});

test("the output and digest record step costs", async () => {
  // In the cli.test.ts fixture: after run(), output run.steps has hear, see, storify, research and
  // summarise keys, and the digest file's run.steps has digest and context keys.
});
```

- [ ] **Step 2: Run the tests**

Run: `npx vitest run test/openrouter.test.ts test/schema.test.ts test/cli.test.ts`
Expected: FAIL, `ledger.begin` is not a function.

- [ ] **Step 3: Implement**

- A call made before any `begin` goes to a step named `unnamed`. `add` with no `tokens` counts zero tokens. `calls` counts every paid response, so it includes retries.
- `add` saves `{ total, steps }` in the `cost` checkpoint. `load` reads `steps` with `.default({})`.
- `ResponseBody.usage` gains `prompt_tokens`, `completion_tokens` and `completion_tokens_details: { reasoning_tokens }`, all `nullish`.
- `post` passes them to `add`. `withRetries` calls `ledger.retry()` on each attempt after the first.
- In `cli.ts`, `paid` calls `ledger.begin(name)` before its step. `writeDigest` calls `ledger.begin("digest")` and `contextFor` calls `ledger.begin("context")`.
- `writeDigest` and `contextFor` merge their ledger's steps into `run.steps` of the digest they hold: `{ ...digest.run.steps, ...ledger.steps }`.
- At the end of a full run, log one line per step: `  hear: $0.33, 41 calls, 2 retries`.

- [ ] **Step 4: Run the tests**

Run: `npm test` and `npm run typecheck`
Expected: all pass with no type errors.

- [ ] **Step 5: Commit**

```bash
git add src test
git commit -m "feat: track cost, tokens and retries by step"
```

### Task 2: Digest people, long stories and date check

**Files:**
- Modify: `src/steps/digest.ts`
- Test: `test/digest.test.ts`

**Interfaces:**
- Consumes: `DigestStory.to_verify` from Task 1.
- Produces: `LONG_STORY_S = 600`, `isLong(story: { start_s: number; end_s: number }): boolean`, `validateDraft(draft, maxPoints = 5)`, `checkDates(inBrief: string, transcript: Segment[], episodeDate: string): string[]`, `buildDigestStory(story, draft, episodeDate: string)`.

- [ ] **Step 1: Write the failing tests**

```ts
test("a speaker with an unknown source is left out", () => {
  const s = { ...story, speakers: [{ name: "Desconhecido", role: "", source: "unknown" as const }] };
  const d = { ...draft, who: [{ name: "Desconhecido", role: "", said: "x" }] };
  expect(buildDigestStory(s, d, "2026-10-31").who).toEqual([]);
});

test("a named person who doesn't speak is kept when the story mentions them", () => {
  const s = { ...story, transcript: [seg("O encontro com Vladimir Putin terminou.")] };
  const d = { ...draft, who: [{ name: "Vladimir Putin", role: "Presidente da Rússia", said: "" }] };
  expect(buildDigestStory(s, d, "2026-10-31").who[0]).toMatchObject({ name: "Vladimir Putin", role: "Presidente da Rússia" });
});

test("the name check ignores case and accents and uses on-screen text", () => {
  const s = { ...story, transcript: [], on_screen_text: [{ t: 1, kind: "headline" as const, text: "MUSTAFA LEONARDO FALA" }] };
  const d = { ...draft, who: [{ name: "Mustafá Leonardo", role: "r", said: "" }] };
  expect(buildDigestStory(s, d, "2026-10-31").who).toHaveLength(1);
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

test("long stories save their drafts under their own name and allow 10 points", async () => {
  // Fixture: an output with story order 16, 0 to 3240s, and an existing checkpoint 0016 from an older run.
  // The model is called once, `long-0016` is written, and the prompt says 10 points.
  // A normal story with a saved draft makes no model call.
});

test("checkDates flags an old year called current", () => {
  const speech = [seg("O balanço deste ano foi positivo.")];
  expect(checkDates("Projectos aprovados em 2023.", speech, "2026-10-29")).toEqual([
    "Data a confirmar: a história refere 2023 como período actual, numa emissão de 2026.",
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
```

- [ ] **Step 2: Run the tests**

Run: `npx vitest run test/digest.test.ts`
Expected: FAIL, `isLong` and `checkDates` are not exported.

- [ ] **Step 3: Implement**

- Constants: `LONG_STORY_S = 600`, `MAX_LONG_KEY_POINTS = 10`.
- People: a listed speaker stays unless `source === "unknown"`. Anyone else needs 2 or more words, and their last word found in the normalised transcript and on-screen text, using the accent-stripping from `links.ts`. Export a shared `plainWords(text): string[]` from `links.ts` and use it here.
- Prompt: `who` asks for important people, including those named but not speaking. Listed speakers use the list's names and roles. Others use the name and role as given in the material.
- For a long story, the prompt uses 10 key points and "said" of up to two sentences. `validateDraft` gets 10.
- Draft checkpoint name: `long-0016` for long stories, `0016` for others.
- `checkDates` matches years with `/\b20\d{2}\b/g`, and "this year" with `/\b(este ano|deste ano|presente ano|corrente ano|ano em curso)\b/i`. With several old years it uses the oldest, and it returns one entry at most.
- Set `to_verify` in `buildDigestStory`. `digestEpisode` passes `output.episode.date`. Update existing calls in `test/digest.test.ts` to pass a date.

- [ ] **Step 4: Run the tests**

Run: `npm test` and `npm run typecheck`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src test
git commit -m "feat: fuller long stories, better people lists and a date check"
```

### Task 3: One bad story and neutral disputes

**Files:**
- Modify: `src/steps/summarise.ts`, `src/steps/digest.ts`, `src/steps/output.ts`, `src/cli.ts`
- Test: `test/summarise.test.ts`, `test/digest.test.ts`, `test/output.test.ts`, `test/cli-resume.test.ts`

**Interfaces:**
- Consumes: `quality.failed_stories` and `run.failed_stories` from Task 1.
- Produces: `summariseStories` keeps its return type. A failed story comes back with `summary: null`, empty research and `summary_basis: null`. `SUMMARISED` is exported. `writeDigest` in `cli.ts` returns `{ path: string; failed: number[] }`.

- [ ] **Step 1: Write the failing tests**

```ts
test("a story the model can't summarise doesn't stop the others", async () => {
  // chatJson throws ModelResponseError for story 2 only.
  const result = await summariseStories(deps, [news(1), news(2), news(3)], new Map());
  expect(result.map((s) => s.summary)).toEqual(["ok", null, "ok"]);
  expect(await deps.checkpoint.has("summary/0002")).toBe(false);
});

test("an outage still stops summarising", async () => {
  // chatJson throws ServiceUnavailableError.
  await expect(summariseStories(deps, [news(1)], new Map())).rejects.toThrow(ServiceUnavailableError);
});

test("buildOutput lists stories that should have a summary but don't", () => {
  // Stories: news with summary, news with null summary (order 5), ad with null summary.
  expect(built.quality.failed_stories).toEqual([5]);
});

test("a story the model can't digest is listed, and summarise failures are carried over", async () => {
  // output.quality.failed_stories is [5]; chatJson throws ModelResponseError for story 2.
  expect(digest.stories.map((s) => s.order)).toEqual([1, 3]);
  expect(digest.run.failed_stories).toEqual([2, 5]);
});

test("the summarise prompt warns that the transcript can mishear", async () => {
  // The system message matches /machine-made/ and /neutral/.
});

test("a run with a failed story keeps the video and reports it", async () => {
  // deps.digest returns run.failed_stories [2].
  await run({ date: "2026-10-31", force: false }, deps);
  expect(deps.cleanupMedia).not.toHaveBeenCalled();
  expect(lines.join("\n")).toMatch(/1 failed stor/);
});

test("a rerun of an episode with failed stories calls the model only for those", async () => {
  // Real summariseStories over a checkpoint with 0001 saved: one chatJson call, for story 2.
});
```

- [ ] **Step 2: Run the tests**

Run: `npx vitest run test/summarise.test.ts test/digest.test.ts test/output.test.ts test/cli-resume.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

- `summariseStories` and `digestEpisode` catch only `ModelResponseError` around the model call, like `research.ts`.
- `buildOutput`: `failed_stories` is the orders with `summary === null` whose type is in `SUMMARISED`.
- `digestEpisode` sorts its `failed_stories`, joining `output.quality.failed_stories` with its own failures.
- `cli.ts`: media is kept when there are gaps or failed stories. The closing message reads `Finished with 0 audio gap(s), 0 visual gap(s) and 1 failed stories. The video was kept, so run the same command again to retry them.`
- Add to the summarise system prompt: `The transcript is machine-made and can mishear names and numbers, and on-screen text is the better guide to names. When a name or figure differs, describe the difference neutrally, and never say the reporter or the broadcast made a mistake.`

- [ ] **Step 4: Run the tests**

Run: `npm test` and `npm run typecheck`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src test
git commit -m "feat: keep a run going when one story fails"
```

### Task 4: Links

**Files:**
- Modify: `src/steps/links.ts`, `src/steps/context.ts`
- Test: `test/links.test.ts`, `test/context.test.ts`

**Interfaces:**
- Consumes: `DigestStory.also_in_episode` from Task 1.
- Produces in `links.ts`: `MIN_SHOWN_RELATED = 0.55`, `MIN_SAME_EPISODE = 0.75`, exported `similarity`, and `sameEpisodePairs(vectors: Float32Array[]): [number, number][]`, which returns index pairs at or above `MIN_SAME_EPISODE`.

- [ ] **Step 1: Write the failing tests**

In `test/context.test.ts`, the fake embed gives cards containing "Meio" the vector `[0.5, 0.866]`, a similarity of 0.5 with fare stories.

```ts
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
  expect(stories[0]?.also_in_episode).toEqual([{ date: "2026-10-30", headline: "Análise: Tarifa", story_ref: "2026-10-30#2" }]);
  expect(stories[1]?.also_in_episode.map((e) => e.story_ref)).toEqual(["2026-10-30#1"]);
  expect(stories[0]?.status).toBe("novo");
});

test("stories below 0.75 in one episode are not paired", () => {
  const a = new Float32Array([1, 0]);
  expect(sameEpisodePairs([a, new Float32Array([0.7, 0.714])])).toEqual([]);
  expect(sameEpisodePairs([a, new Float32Array([0.8, 0.6])])).toEqual([[0, 1]]);
});

test("the judge prompt treats stages of one trip as one event", async () => {
  // The system message passed to chatJson matches /stages of one trip, summit, visit or crisis/.
});

test("a rerun clears stale same-episode links", async () => {
  // A story with also_in_episode set and no similar story comes back with [].
});
```

- [ ] **Step 2: Run the tests**

Run: `npx vitest run test/links.test.ts test/context.test.ts`
Expected: FAIL.

- [ ] **Step 3: Implement**

- `unlinked` resets `also_in_episode`.
- Only the first `related` filter in `contextEpisode` gains `l.similarity >= MIN_SHOWN_RELATED`. The list of same-event stories in another event doesn't.
- After `linked` is built, `sameEpisodePairs(vectors)` gives the pairs, and each story gets the other's `StoryRefEntry` before `EpisodeDigest.parse`.
- Add to the judge prompt under `same_event`: `Stages of one trip, summit, visit or crisis are same_event. Example: a president's arrival, summit speech and return briefing on one trip.`

- [ ] **Step 4: Run the tests**

Run: `npm test` and `npm run typecheck`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src test
git commit -m "feat: hide weak related links and pair stories within an episode"
```

### Task 5: Daily page

**Files:**
- Create: `src/edition.ts`, `test/edition.test.ts`
- Modify: `src/cli.ts`, `src/steps/output.ts`
- Test: `test/cli-context.test.ts`, `test/cli-digest.test.ts`

**Interfaces:**
- Consumes: `EpisodeDigest` with all Task 1 fields.
- Produces: `renderEdition(digest: EpisodeDigest): string`, `renderIndex(entries: IndexEntry[]): string`, `readingMinutes(digest): { quick: number; full: number }`, `interface IndexEntry { id: string; date: string; title: string; stories: number; quick: number }`, and `writeText(path: string, text: string): Promise<void>` in `output.ts`, which `writeOutput` now uses.

- [ ] **Step 1: Write the failing tests**

```ts
test("text is escaped", () => {
  const html = renderEdition(digest([story({ headline: `<script>alert("x")</script> & 'y'` })]));
  expect(html).not.toContain("<script>alert");
  expect(html).toContain("&lt;script&gt;");
});

test("only web addresses become links", () => {
  const html = renderEdition(digest([story({ sources: [
    { title: "bom", url: "https://a.co/x" },
    { title: "mau", url: "javascript:alert(1)" },
  ] })]));
  expect(html).toContain(`href="https://a.co/x"`);
  expect(html).not.toContain("javascript:");
});

test("developing stories come first, then categories in broadcast order", () => {
  const html = renderEdition(digest([
    story({ order: 1, headline: "Normal" }),
    story({ order: 2, headline: "Desporto", category: "sports" }),
    story({ order: 3, headline: "Continua", status: "em_desenvolvimento" }),
  ]));
  const at = (t: string) => html.indexOf(t);
  expect(at("Em desenvolvimento")).toBeLessThan(at("Continua"));
  expect(at("Continua")).toBeLessThan(at("Normal"));
  expect(at("Normal")).toBeLessThan(at("Desporto"));
});

test("a section with no stories is left out", () => {
  const html = renderEdition(digest([story({ category: "weather" })]));
  for (const empty of ["Em desenvolvimento", "Notícias", "Desporto"]) expect(html).not.toContain(`>${empty}<`);
});

test("empty fields are not shown", () => {
  const html = renderEdition(digest([story({ quote: null, what_next: null, sources: [] })]));
  for (const label of ["Citação", "O que vem a seguir", "Fontes"]) expect(html).not.toContain(label);
});

test("headline, brief, what changed and the date mark are outside the details block", () => {
  const html = renderEdition(digest([story({ what_changed: "Mudou", to_verify: ["Data a confirmar: x"] })]));
  expect(html.indexOf("Mudou")).toBeLessThan(html.indexOf("<details"));
  expect(html.indexOf("Data a confirmar")).toBeLessThan(html.indexOf("<details"));
});

test("stories have anchors, and history links point to them", () => {
  const entry = { date: "2026-10-30", headline: "Antes", story_ref: "2026-10-30#7" };
  const html = renderEdition(digest([story({ order: 3, timeline: [entry] })]));
  expect(html).toContain(`id="h3"`);
  expect(html).toContain(`href="2026-10-30.html#h7"`);
});

test("a secondary episode's links use its full id", () => {
  const entry = { date: "2026-10-31", headline: "x", story_ref: "2026-10-31-31-out-2026-3#2" };
  expect(renderEdition(digest([story({ related: [entry] })]))).toContain(`href="2026-10-31-31-out-2026-3.html#h2"`);
});

test("failed stories show a notice", () => {
  expect(renderEdition(digest([], { failed_stories: [2, 5] }))).toContain("2 histórias por processar");
});

test("reading time is at least 1 minute, and an empty digest renders", () => {
  expect(readingMinutes(digest([]))).toEqual({ quick: 1, full: 1 });
  expect(renderEdition(digest([]))).toContain("Uso privado");
});

test("a digest saved before this work renders", () => {
  expect(renderEdition(EpisodeDigest.parse(oldDigestWithOneStory))).toContain("<details");
});

test("the index lists days newest first", () => {
  const html = renderIndex([entry("2026-10-31"), entry("2026-11-01")]);
  expect(html.indexOf("2026-11-01.html")).toBeLessThan(html.indexOf("2026-10-31.html"));
});
```

In the CLI tests:

```ts
test("context writes the page and the index", async () => {
  await saveDigest("2026-10-31");
  await run({ date: "2026-10-31", contextOnly: true, force: false }, deps);
  expect(existsSync(join(root, "output", "2026-10-31.html"))).toBe(true);
  expect(existsSync(join(root, "output", "index.html"))).toBe(true);
});

test("the page is written when context is skipped", async () => {
  deps.context = fails();
  await saveDigest("2026-10-31");
  await run({ date: "2026-10-31", contextOnly: true, force: false }, deps);
  expect(existsSync(join(root, "output", "2026-10-31.html"))).toBe(true);
});

test("a rebuild writes every page", async () => {
  await saveDigest("2026-10-30");
  await saveDigest("2026-10-31");
  await run({ contextOnly: true, rebuild: true, force: false }, deps);
  expect(existsSync(join(root, "output", "2026-10-30.html"))).toBe(true);
  expect(existsSync(join(root, "output", "2026-10-31.html"))).toBe(true);
});
```

- [ ] **Step 2: Run the tests**

Run: `npx vitest run test/edition.test.ts test/cli-context.test.ts test/cli-digest.test.ts`
Expected: FAIL, the module doesn't exist.

- [ ] **Step 3: Implement `src/edition.ts`**

- Use the section names and field labels from the spec. Labels: Pontos-chave, Quem, Onde, Números, Citação, Porque importa, O que vem a seguir, Contexto, Cronologia, Relacionadas, Nesta edição, Da web, Em disputa, Fontes.
- Quick reading counts headlines and `in_brief`. Full reading adds key points, `said`, why it matters, what next, web facts, context and what changed. Both round up at 200 words a minute.
- `category` of `ad` or `other` never reaches the digest, so no section is needed for them.
- CSS variables on `:root`, with a `prefers-color-scheme: dark` override, a 16px side gutter and a readable line width.
- Source links use `rel="noreferrer"`.

- [ ] **Step 4: Wire it into `cli.ts`**

- `writePage(id)` reads the digest file and writes `<id>.html`. `writeIndex()` reads every digest file and writes `index.html`.
- Call both after `tryContext` in the news, digest and context paths. In `--rebuild`, write every page, then the index.
- Fake digests in CLI tests must parse as `EpisodeDigest`. Fix any that don't.

- [ ] **Step 5: Run the tests**

Run: `npm test` and `npm run typecheck`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add src test
git commit -m "feat: add the daily page and index"
```

### Task 6: Daily command

**Files:**
- Create: `src/daily.ts`, `test/daily.test.ts`
- Modify: `src/cli.ts`, `src/store.ts`, `src/dates.ts`, `src/steps/find.ts`, `package.json`
- Test: `test/cli.test.ts`, `test/store.test.ts`, `test/dates.test.ts`, `test/find.test.ts`

**Interfaces:**
- Produces in `src/daily.ts`:

```ts
export const RETRY_DAYS = 3;
export const MAX_CATCH_UP = 7;

export interface DailyDeps {
  today: string;
  digestIds: () => Promise<string[]>;
  storedEpisodes: () => string[];
  keptVideo: (id: string) => boolean;
  findMissing: (after: string | null) => Promise<string[]>;
  runEpisode: (date: string) => Promise<void>;
  applyContext: (id: string) => Promise<void>;
  rebuild: () => Promise<void>;
  describe: (error: unknown) => string;
  log: (line: string) => void;
}

export interface DailyResult {
  ok: boolean;
  retried: string[];
  added: string[];
  caughtUp: string[];
  rebuilt: boolean;
  errors: string[];
}

export function daily(deps: DailyDeps): Promise<DailyResult>;
```

- `Store.episodeIds(): string[]`, distinct and sorted.
- `datesAfter(listings: EpisodeListing[], after: string | null, seasonYear: number): string[]` in `dates.ts`: unique dates, oldest first, newer than `after`. With `after === null`, only the latest date.
- `findMissing(page: Page, after: string | null): Promise<string[]>` in `find.ts`, reading more pages with `needsMorePages` as `findEpisode` does.
- `Options.daily?: boolean`, flag `--daily`, which can't be combined with any other flag except `--root`. Script: `"daily": "tsx src/cli.ts --daily"`.
- `runDaily(root: string, deps: RunDeps & { findMissing: ... }): Promise<boolean>` in `cli.ts`, which returns `result.ok` and appends the log line. In the entry point, `false` sets `process.exitCode = 1`.

- [ ] **Step 1: Write the failing tests**

`test/daily.test.ts` uses a fake `DailyDeps` with `today: "2026-11-03"`, which records calls.

```ts
test("new dates run oldest first, then nothing else", async () => {
  deps.digestIds = async () => ["2026-10-31"];
  deps.storedEpisodes = () => ["2026-10-31"];
  deps.findMissing = async () => ["2026-11-01", "2026-11-02"];
  const result = await daily(deps);
  expect(calls).toEqual(["run 2026-11-01", "run 2026-11-02"]);
  expect(result).toMatchObject({ ok: true, added: ["2026-11-01", "2026-11-02"], rebuilt: false });
});

test("no digests yet means only the latest episode", async () => {
  deps.digestIds = async () => [];
  await daily(deps);
  expect(deps.findMissing).toHaveBeenCalledWith(null);
});

test("nothing new is a success", async () => {
  expect((await daily(deps)).ok).toBe(true);
  expect(calls).toEqual([]);
});

test("at most 7 episodes run, and the rest are logged", async () => {
  deps.findMissing = async () => dates(9);
  const result = await daily(deps);
  expect(result.added).toHaveLength(7);
  expect(lines.join("\n")).toMatch(/2 more/);
});

test("a failed new date stops the later ones", async () => {
  deps.findMissing = async () => ["2026-11-01", "2026-11-02"];
  deps.runEpisode = failOn("2026-11-01");
  const result = await daily(deps);
  expect(calls).not.toContain("run 2026-11-02");
  expect(result.ok).toBe(false);
  expect(result.errors[0]).toMatch(/2026-11-01/);
});

test("kept videos from the last 3 days are retried first", async () => {
  deps.digestIds = async () => ["2026-10-30", "2026-10-31", "2026-11-02"];
  deps.keptVideo = (id) => id !== "2026-11-02";
  await daily(deps);
  expect(calls).toContain("run 2026-10-31");
  expect(calls).not.toContain("run 2026-10-30");
  expect(lines.join("\n")).toMatch(/2026-10-30.*gaps/);
});

test("a failed retry doesn't stop new dates", async () => {
  deps.digestIds = async () => ["2026-11-02"];
  deps.keptVideo = () => true;
  deps.runEpisode = failOn("2026-11-02");
  deps.findMissing = async () => ["2026-11-03"];
  const result = await daily(deps);
  expect(calls).toContain("run 2026-11-03");
  expect(result.ok).toBe(false);
});

test("a digest with no stored stories gets context", async () => {
  deps.digestIds = async () => ["2026-10-31", "2026-11-01"];
  deps.storedEpisodes = () => ["2026-10-31"];
  await daily(deps);
  expect(calls).toContain("context 2026-11-01");
});

test("context still missing afterwards is a failure", async () => {
  deps.digestIds = async () => ["2026-11-01"];
  deps.storedEpisodes = () => [];
  expect((await daily(deps)).ok).toBe(false);
});

test("saving an episode older than the newest stored triggers one rebuild", async () => {
  deps.digestIds = async () => ["2026-10-31", "2026-11-01"];
  deps.storedEpisodes = () => ["2026-11-01"];
  deps.applyContext = async (id) => { calls.push(`context ${id}`); stored.add(id); };
  const result = await daily(deps);
  expect(calls.at(-1)).toBe("rebuild");
  expect(result.rebuilt).toBe(true);
});

test("a new episode at the end doesn't trigger a rebuild", async () => {
  deps.digestIds = async () => ["2026-11-01"];
  deps.storedEpisodes = () => ["2026-11-01"];
  deps.findMissing = async () => ["2026-11-02"];
  expect((await daily(deps)).rebuilt).toBe(false);
});

test("a failed rebuild is a failure", async () => {
  // As the rebuild test, with deps.rebuild rejecting.
  expect((await daily(deps)).ok).toBe(false);
});

test("a failed search still runs context catch-up", async () => {
  deps.digestIds = async () => ["2026-11-01"];
  deps.storedEpisodes = () => [];
  deps.findMissing = async () => { throw new Error("Not signed in"); };
  const result = await daily(deps);
  expect(calls).toContain("context 2026-11-01");
  expect(result.ok).toBe(false);
  expect(result.errors.join()).toMatch(/signed in/i);
});

test("secondary episodes are ignored for dates but still get context", async () => {
  deps.digestIds = async () => ["2026-10-31", "2026-10-31-31-out-2026-3"];
  deps.storedEpisodes = () => ["2026-10-31"];
  deps.keptVideo = () => true;
  await daily(deps);
  expect(deps.findMissing).toHaveBeenCalledWith("2026-10-31");
  expect(calls).toContain("context 2026-10-31-31-out-2026-3");
  expect(calls).not.toContain("run 2026-10-31-31-out-2026-3");
});
```

Other files:

```ts
// test/store.test.ts
test("episodeIds lists stored episodes in order", () => { /* save 11-01, then 10-31 */ });
// test/dates.test.ts
test("datesAfter gives unique dates, oldest first", () => { /* shared date appears once */ });
test("datesAfter with no date gives only the latest", () => { /* one entry */ });
// test/find.test.ts
test("findMissing reads more pages until it passes the date", async () => { /* fake page */ });
// test/cli.test.ts
test("--daily can't be combined with --date", () => {
  expect(() => parseArgs(["--daily", "--date", "2026-10-31"])).toThrow(/daily/);
});
test("runDaily appends one log line and reports failure", async () => {
  // data/daily.log has one line matching /failed/ and the function returns false.
});
```

- [ ] **Step 2: Run the tests**

Run: `npx vitest run test/daily.test.ts test/store.test.ts test/dates.test.ts test/find.test.ts test/cli.test.ts`
Expected: FAIL, `src/daily.ts` doesn't exist.

- [ ] **Step 3: Implement `daily`**

A date id matches `/^\d{4}-\d{2}-\d{2}$/`. The steps:

1. Note `newestStored`, the last of `storedEpisodes()`.
2. Retry date ids with a kept video on or after `today - RETRY_DAYS`, catching each error. Older ones are logged as `<date> still has gaps`.
3. Call `findMissing` with the newest date id, or `null`. Run the first `MAX_CATCH_UP`, oldest first, stopping at the first error. A `findMissing` error is recorded, and the sequence moves on to step 4.
4. For each digest id not in `storedEpisodes()`, in order, call `applyContext`. If it's still missing afterwards, record an error.
5. If any retried or caught-up id is older than `newestStored`, call `rebuild` once.

- [ ] **Step 4: Implement the rest**

- In `cli.ts`, `runEpisode` is `run({ date, force: false })`, `applyContext` is `run({ date: id, contextOnly: true, force: false })`, and `rebuild` is `run({ contextOnly: true, rebuild: true, force: false })`. `keptVideo` checks `work/<id>/video.mp4`.
- Log line: `<ISO time> ok|failed new=<dates or -> retried=<dates or -> context=<dates or -> rebuilt=yes|no cost=$1.12 <errors>`. Cost sums `run.cost_usd` and `context_cost_usd` from the digest, and `run.cost_usd` from the full record, for new and retried episodes.
- `Store.episodeIds` uses `SELECT DISTINCT episode_id FROM stories ORDER BY episode_id`.

- [ ] **Step 5: Run the tests**

Run: `npm test` and `npm run typecheck`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add src test package.json
git commit -m "feat: add the daily command"
```

### Task 7: Documentation

**Files:**
- Modify: `README.md`, `package.json`, `docs/superpowers/specs/2026-11-03-daily-edition-design.md`

- [ ] **Step 1: Update the README**

- Put `digest` before `context` in the step table.
- Describe the page, `npm run daily`, `data/daily.log`, `also_in_episode`, `to_verify`, `failed_stories` and `run.steps`.
- Add the scheduling command, and say it isn't registered automatically:

```powershell
$action = New-ScheduledTaskAction -Execute "npm.cmd" -Argument "run daily" -WorkingDirectory "D:\Projects\nikombela-newz"
$trigger = New-ScheduledTaskTrigger -Daily -At 07:00
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable
Register-ScheduledTask -TaskName "Nikombela Newz" -Action $action -Trigger $trigger -Settings $settings
```

- Node version becomes 22.13 or later.

- [ ] **Step 2: Set `engines` to `>=22.13` in `package.json`**

- [ ] **Step 3: Check**

Run: `npm test` and `npm run typecheck`
Expected: all pass.

- [ ] **Step 4: Commit**

```bash
git add README.md package.json
git commit -m "docs: describe the daily page and command"
```

### Task 8: Real check

Spends real credit: under $0.50 for steps 2 to 3, and $0.90 to $1.60 for each new episode in step 7.

- [ ] **Step 1: Back up**

Copy `output/` and `data/` to `experiments/before-edition/`.

- [ ] **Step 2: Rerun the digests**

Run `npm run digest -- --date <date>` for each of `2026-10-28` to `2026-11-01`.
Expected: model calls only for the 4 long stories.

- [ ] **Step 3: Rebuild**

Run: `npm run context -- --rebuild`
Expected: every digest and page is rewritten.

- [ ] **Step 4: Compare with the backup**

Write a throwaway script in the scratchpad that compares each digest with its backup, and confirm:
- The 29 Oct summit is in the Chapo timeline on 30 Oct.
- The fare and Tete `same_event` links are kept.
- `to_verify` appears only on `2026-10-29#11`.
- The 10 named people are back, and the labels are gone.
- `also_in_episode` is set only on the 2 debate pairs.
- Other fields are unchanged, apart from those of the 4 long stories.

If a same-event link is lost or a new one is wrong, tune the prompt once, rebuild and recheck. Record the outcome as a ruling.

- [ ] **Step 5: Read the long entries**

Read all 4 long entries, and check them against the transcripts for invented positions.

- [ ] **Step 6: Look at the pages**

With a throwaway Playwright script using Edge, take screenshots of `output/2026-11-01.html` and `output/index.html` at 1280px and 375px, in light and dark mode, and view them. Check there is no horizontal scroll and that links between days work.

- [ ] **Step 7: Run `npm run daily`**

Expected: new episodes run in order, `data/daily.log` gains a line, and a second run reports nothing new. The browser needs a current STV sign-in. If it's signed out, confirm the failure message and log line, ask the user to run `npm run login`, and continue with the rest of this task.

- [ ] **Step 8: Explain the digest cost**

Read `run.steps` from the newest episode. Compare `prompt_tokens`, `completion_tokens`, `reasoning_tokens` and `retries` for the digest step with the estimate of about $0.10, and report the cause.

- [ ] **Step 9: Record the results**

Add the outcome to the spec's Testing section, with any changes to the plan, then commit.

```bash
git add docs
git commit -m "docs: record daily edition results"
```

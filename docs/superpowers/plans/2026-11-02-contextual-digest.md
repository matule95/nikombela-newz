# Contextual Digest Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Link each story to earlier coverage and add background, changes and a timeline to the digest, leaving it unchanged when nothing is strongly related.

**Architecture:** A new `context` step runs after the digest is written. Pure matching logic lives in `links.ts`, the database in `store.ts`, and orchestration in `context.ts`. The step takes the digest as input and produces an updated digest, so any failure leaves the original file alone.

**Tech Stack:** TypeScript, `node:sqlite`, `zod`, `vitest`, OpenRouter embeddings and chat.

**Spec:** `docs/superpowers/specs/2026-11-02-contextual-digest-design.md`

## Global Constraints

- No new npm dependencies.
- `data/` is git-ignored and never committed.
- Defaults: `MODEL_EMBED=baai/bge-m3`, `MODEL_LINK=anthropic/claude-haiku-5.5`, `MODEL_CONTEXT=anthropic/claude-sonnet-5.5`.
- Constants: 60-day window, 5 candidates, minimum similarity 0.45, at most 8 event stories sent to the writer.
- Only `news` and `sports` stories are linked.
- History comes only from stored stories. Web research is not used.
- Context text follows `SUMMARY_LANGUAGE`.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Commits stay local on `feat/contextual-digest`.

## Review Focus

1. The model returns a `ref` that wasn't offered: it is ignored, never stored. (Task 3)
2. The first ever run has an empty database: every story is `novo`, no model is called, and nothing else in the digest changes. (Task 4)
3. The same date runs twice: a story never links to itself or its own episode, and old rows are replaced. (Tasks 2 and 3)
4. A digest that had context is rerun and no longer has links: stale `context` and `timeline` values are cleared. (Task 4)
5. Evidence is empty or only a tiny word like "o": it fails the check, so a trivial phrase can't confirm a link. (Task 3)

---

### Task 1: Configuration, digest fields and embeddings

**Files:**
- Modify: `src/config.ts`, `src/schema.ts`, `src/openrouter.ts`, `src/steps/digest.ts`, `.gitignore`, `.env.example`, `package.json`
- Test: `test/config.test.ts`, `test/openrouter-embed.test.ts`, `test/digest.test.ts`, `test/cli.test.ts`, `test/cli-resume.test.ts`, `test/cli-digest.test.ts`, `test/cheap-mode.test.ts`

**Interfaces:**
- Produces: `Config.models.embed`, `.link`, `.context`.
- Produces from `schema.ts`: `StoryRefEntry = { date: string; headline: string; story_ref: string }`. `DigestStory` gains `status: "novo" | "em_desenvolvimento"` (default `"novo"`), `context: string | null` and `what_changed: string | null` (default `null`), `timeline` and `related: StoryRefEntry[]` (default `[]`). `EpisodeDigest.run` gains `context_cost_usd: number` (default `0`).
- Produces: `OpenRouter.embed(req: { model: string; input: string[] }): Promise<number[][]>`, in input order.

- [ ] **Step 1: Write failing tests**

```ts
test("applies context model defaults", () => {
  const c = loadConfig({ OPENROUTER_API_KEY: "x" });
  expect(c.models.embed).toBe("baai/bge-m3");
  expect(c.models.link).toBe("anthropic/claude-haiku-5.5");
  expect(c.models.context).toBe("anthropic/claude-sonnet-5.5");
});
test("an old digest parses with empty context fields", () => {
  const story = EpisodeDigest.parse(oldDigest).stories[0]!;
  expect(story).toMatchObject({ status: "novo", context: null, what_changed: null, timeline: [], related: [] });
});
test("embed posts to the embeddings endpoint and returns vectors in input order", ...); // response items out of order
test("embed records usage.cost", ...);
test("embed retries HTTP 500 and raises ServiceUnavailableError when exhausted", ...);
test("embed rejects a response with the wrong number of vectors", ...);
test("embed maps HTTP 402 to AccountLimitError", ...);
```

- [ ] **Step 2: Run `npx vitest run test/config.test.ts test/openrouter-embed.test.ts`.** Expected: FAIL.

- [ ] **Step 3: Implement**

Give `post` a `url` parameter, and split the retry loop out of `attempt` into `withRetries<T>(fn: () => Promise<T>)`, so `embed` shares it. Embeddings endpoint: `https://openrouter.ai/api/v1/embeddings`. `buildDigestStory` sets the five new fields to their empty values. Add `data/` to `.gitignore`, the three models to `.env.example`, and script `"context": "tsx src/cli.ts --context-only"`. Add `context_cost_usd: 0` to digest fixtures in the CLI tests.

- [ ] **Step 4: Run `npm test` and `npm run typecheck`.** Expected: PASS.

- [ ] **Step 5: Commit** with message `feat: add context settings, digest fields and embeddings`.

### Task 2: Story store

**Files:**
- Create: `src/store.ts`
- Test: `test/store.test.ts`

**Interfaces:**
- Produces: `StoredStory = { ref: string; episodeId: string; date: string; category: string; headline: string; card: string; embedding: Float32Array; eventId: number | null }`
- Produces: `LinkRecord = { candidateRef: string; similarity: number; modelVerdict: Verdict; finalVerdict: Verdict; confident: boolean; evidence: string; reason: string; model: string }`, with `Verdict = "same_event" | "related" | "different"`.
- Produces: `EpisodeRecord = { episodeId: string; date: string; stories: (Omit<StoredStory, "eventId"> & { eventCandidate: string | null; links: LinkRecord[] })[] }`
- Produces: `class Store { constructor(path: string); recentStories(beforeDate: string, windowDays: number): StoredStory[]; eventStories(ref: string, limit: number): StoredStory[]; saveEpisode(episode: EpisodeRecord): void; close(): void }`

`eventStories` returns the stories in that story's event, newest first, or the story alone if it has no event. `eventCandidate` is the stored story this one joins, chosen in Task 3.

- [ ] **Step 1: Write failing tests**, using a temp folder.

```ts
test("creates the database folder and tables", ...);
test("recentStories respects the window and excludes the given date", ...);
test("embeddings survive a save and load", ...);
test("joining a story with no event creates one holding both", () => {
  // events row exists, both stories share eventId, first_date and last_date span them
});
test("joining a story with an event adds to it and moves last_date", ...);
test("two stories in one episode joining the same candidate share one event", ...);
test("every link is stored, including rejected ones", ...);
test("saving an episode again replaces its rows and links", ...);
test("replacing an episode removes events left with fewer than 2 stories", ...);
test("eventStories returns newest first and honours the limit", ...);
test("a failed save leaves the database unchanged", ...); // bad row mid-transaction
```

- [ ] **Step 2: Run `npx vitest run test/store.test.ts`.** Expected: FAIL.

- [ ] **Step 3: Implement `src/store.ts`**

Use `DatabaseSync` and the spec's tables. Wrap `saveEpisode` in `BEGIN` and `COMMIT`, with `ROLLBACK` on error. Store embeddings as `Float32Array` bytes. Replacing removes rows for that `episode_id`, including links where it appears as `story_ref` or `candidate_ref`. If Vitest can't resolve `node:sqlite`, load it with `createRequire`.

- [ ] **Step 4: Run the tests.** Expected: PASS.

- [ ] **Step 5: Commit** with message `feat: add SQLite story store`.

### Task 3: Matching logic

**Files:**
- Create: `src/steps/links.ts`
- Test: `test/links.test.ts`

**Interfaces:**
- Consumes: `StoredStory`, `LinkRecord`, `Verdict`, `DigestStory`, `OpenRouter`, `Config`.
- Produces: `buildCard(story: DigestStory): string`
- Produces: `findCandidates(embedding: Float32Array, pool: StoredStory[]): (StoredStory & { similarity: number })[]`
- Produces: `evidenceHolds(phrase: string, card: string): boolean`
- Produces: `settleVerdict(raw: RawVerdict, cardToday: string, cardPast: string): Verdict`, where `RawVerdict = { ref: string; verdict: Verdict; evidence_today: string; evidence_past: string; confident: boolean; reason: string }`
- Produces: `chooseEventCandidate(links: LinkRecord[], pool: StoredStory[]): string | null`
- Produces: `judgeStory(deps: { or: OpenRouter; config: Config }, card: string, candidates: StoredStory[]): Promise<RawVerdict[]>`

- [ ] **Step 1: Write failing tests**

```ts
test("the card holds headline, brief, points, places and names", ...);
test("findCandidates returns the 5 closest, best first", ...);
test("findCandidates drops anything under 0.45", ...);
test("evidence matches across accents, case and punctuation", () => {
  expect(evidenceHolds("Banco de MOÇAMBIQUE", "o banco de mocambique, ontem")).toBe(true);
});
test("evidence that is not in the card fails", ...);
test("empty evidence fails", () => expect(evidenceHolds("  ", card)).toBe(false));
test("evidence made only of tiny words fails", () => expect(evidenceHolds("o de a", card)).toBe(false));
test("a confirmed confident same_event stays same_event", ...);
test("an unconfident same_event becomes related", ...);
test("same_event with failed evidence becomes different", ...);
test("related with failed evidence becomes different", ...);
test("different stays different without evidence", ...);
test("chooseEventCandidate picks the most recent same_event story", ...);
test("chooseEventCandidate ignores related links", ...);
test("judgeStory drops refs that were not offered", ...);
test("judgeStory prompt delimits past stories as data", ...);
```

- [ ] **Step 2: Run `npx vitest run test/links.test.ts`.** Expected: FAIL.

- [ ] **Step 3: Implement `src/steps/links.ts`**

Vectors are normalised before comparing. Evidence needs a word of at least 4 characters, or a digit. Judge with `config.models.link`, one call per story, listing every candidate by `ref`. The JSON format is shown in the prompt: `{"verdicts":[{"ref":"","verdict":"different","evidence_today":"","evidence_past":"","confident":false,"reason":""}]}`. Define the three verdicts as in the spec's table, and say that the same place or topic alone is not the same event.

- [ ] **Step 4: Run the tests.** Expected: PASS.

- [ ] **Step 5: Commit** with message `feat: add story matching and evidence checks`.

### Task 4: Context step

**Files:**
- Create: `src/steps/context.ts`
- Test: `test/context.test.ts`

**Interfaces:**
- Consumes: Tasks 1 to 3.
- Produces: `contextEpisode(deps: { or: OpenRouter; config: Config; dbPath: string; costUsd: () => number; log: (line: string) => void }, episodeId: string, digest: EpisodeDigest): Promise<EpisodeDigest>`

- [ ] **Step 1: Write failing tests**, using a real temp database and a fake `or`.

```ts
test("the first run has no history: all novo and no model calls beyond embeddings", ...); // Review Focus 2
test("with no links, the digest differs only by context_cost_usd", ...);
test("a same_event link gives em_desenvolvimento, timeline and text", ...);
test("timeline lists the event's earlier stories oldest first", ...);
test("a related link fills related, leaves timeline empty and status novo", ...);
test("weather stories are skipped and not stored", ...);
test("rerunning a date gives the same links, not self-links", ...);       // Review Focus 3
test("stale context is cleared when links no longer exist", ...);         // Review Focus 4
test("context with an unknown ref keeps timeline but drops the text", ...);
test("context with no refs keeps timeline but drops the text", ...);
test("a writer failure keeps timeline and empty text", ...);
test("a judge failure leaves that story without links and is logged", ...);
test("an outage while embedding rejects and saves nothing", ...);
test("the writer gets at most 8 event stories", ...);
test("context_cost_usd comes from costUsd", ...);
```

- [ ] **Step 2: Run `npx vitest run test/context.test.ts`.** Expected: FAIL.

- [ ] **Step 3: Implement `src/steps/context.ts`**

Order: open the store; embed all eligible cards in one call; for each story, up to 4 at a time, find candidates, judge if there are any, settle verdicts, and write context if it has an accepted link. Then `saveEpisode`, close the store in `finally`, and return the updated digest. Non-eligible stories keep their fields as they are, reset to empty values. Story refs are `<episodeId>#<order>`. `ModelResponseError` is handled per story. `AccountLimitError`, `ServiceUnavailableError` and `OpenRouterAuthError` propagate, so nothing is saved. Writer JSON: `{"context":"","what_changed":"","refs":[""]}`, validated against the stored refs given.

- [ ] **Step 4: Run the tests.** Expected: PASS.

- [ ] **Step 5: Commit** with message `feat: add contextual digest step`.

### Task 5: CLI

**Files:**
- Modify: `src/cli.ts`, `README.md`, `docs/superpowers/specs/2026-11-02-contextual-digest-design.md` (only if behaviour changed)
- Test: `test/cli-context.test.ts`, `test/cli.test.ts`, `test/cli-resume.test.ts`, `test/cli-digest.test.ts`, `test/cheap-mode.test.ts`

**Interfaces:**
- Consumes: `contextEpisode`.
- Produces: `RunDeps.context: typeof contextEpisode`. `Options` gains `contextOnly?: boolean` and `rebuild?: boolean`. Flags: `--context-only`, `--rebuild`.

- [ ] **Step 1: Write failing tests**

```ts
test("--context-only needs --date or --rebuild", ...);
test("--rebuild with --date is rejected", ...);
test("a full run applies context after the digest and before cleanup", ...);
test("a context failure logs Context skipped and the run still succeeds", ...);
test("after a context failure the digest file is byte-identical", ...);
test("after a context failure media cleanup still runs", ...);
test("--context-only updates a saved digest with no browser or media", ...);
test("--context-only reports a missing digest clearly", ...);
test("--rebuild deletes the database and replays digests in date order", ...);
test("--rebuild stops and names the date when one fails", ...);
test("context cost starts from zero on each run", ...);
```

- [ ] **Step 2: Run `npx vitest run test/cli-context.test.ts`.** Expected: FAIL.

- [ ] **Step 3: Implement**

`dbPath` is `<root>/data/news.db`. Cost uses a `CostLedger` on `<work>/<id>/context`, removed at the start of each context run. The full run wraps the step in `try`/`catch` and logs `Context skipped: <reason>`. A digest is only rewritten after the step succeeds. `--rebuild` removes `news.db` with its `-wal` and `-shm` files, then replays `output/*-digest.json` sorted by name. The episode id is the file name without `-digest.json`. Add `context: track("context", ...)` to CLI test deps, returning its input digest. Update the README: commands, new fields, models.

- [ ] **Step 4: Run `npm test` and `npm run typecheck`.** Expected: PASS.

- [ ] **Step 5: Commit** with message `feat: run context in the pipeline and add its command`.

### Task 6: Real check

**Files:**
- Modify: `README.md`, `docs/superpowers/specs/2026-11-02-contextual-digest-design.md`

- [ ] **Step 1: Load existing digests**

```bash
npm run context -- --rebuild
```

Expected: 3 episodes loaded, with cost printed. Few or no links is normal.

- [ ] **Step 2: Run 2 nearby episodes**

```bash
npm run news -- --date 2026-10-29
```

```bash
npm run news -- --date 2026-10-30
```

Then rebuild, so every episode links in date order. Expected: both complete, about $1.70 each at 90 minutes or less.

- [ ] **Step 3: Review links**

Read every accepted `same_event` and `related` link, and a sample of rejected ones, against the stories. Confirm each timeline entry is truly the same event. If there are false links, tune and fix with a failing test first.

- [ ] **Step 4: Measure**

Record the step's cost per episode in the spec, replacing the estimate, along with the threshold if it changed.

- [ ] **Step 5: Commit** with message `docs: record contextual digest results`.

# Reader Site Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the old static daily pages with the approved proposta reader, fed by small JSON files built from the existing digests at no model cost.

**Architecture:**
- **Reader:** The reader moves from `experiments/proposta/` (git-ignored) to a tracked `web/` folder.
- **Site builder:** A new code-only builder (`src/site.ts`) builds `output/site/`. It copies `web/` there and writes `data/editions.json`, plus one `data/<id>.json` for each digest.
- **Commands:**
  - `npm run pages` rebuilds the site from the digests on disk. It does not load the config and makes no model calls.
  - Every pipeline path that wrote the old pages now calls the same builder.
- **Server:** `npm run serve` serves only `output/site/`, through a strict allow-list.

**Tech Stack:** TypeScript on Node ≥ 22.13, tsx, zod, vitest, Playwright (already a dependency), vanilla JS in the reader.

**Spec:**
- The agreed scope (conversation of 2026-12-17): move the reader, per-edition data, a free rebuild command, a server allow-list and updated tests.
- `PRODUCT.md`: the reader hierarchy and "proposta is the final style".
- `DESIGN.md`: the visual system.
- `.impeccable/surfaces/experiments-proposta-index-html.md`: the surface brief.
- The reader's look and behaviour do not change. Only its data loading changes.

## Global Constraints

- Never run `npm run daily`, `news`, `digest` or `context`, and never use `--rebuild`. These commands spend money. `npm run pages` is free and is safe to run.
- Never publish transcripts. The site carries only digest fields: `episode` (as id, date, title and url) and `stories`. It never carries `run` or anything from `output/<id>.json`.
- Commit only on the owner's request. The branch `feat/daily-edition` already has other uncommitted work (`package.json`, `src/dates.ts`, `src/ffmpeg.ts`, `src/steps/*`, tests, and the untracked `src/serve.ts` and `test/serve.test.ts`). Stage only the files that each task names. Use `git add -p` for `package.json`.
- Reader copy stays in Portuguese (Mozambique). Code comments and docs are in ASD-STE100 Simplified Technical English.
- Reader storage key: `nn-reader-v1`. The old static pages had no storage, so nothing needs to migrate.
- The site layout is fixed. Other tasks rely on these names:
  - `output/site/index.html`, `app.css`, `app.js`;
  - `fonts/Geist-Variable.woff2`, `fonts/GeistMono-Variable.woff2`;
  - `data/editions.json`, `data/<id>.json`.

## Review Focus

1. **Unreadable digest:** The site still builds, the bad edition is left out, and the log names it. A paid daily run must not fail at the last, free step. (Task 1, test `a digest that can't be read is skipped and named`.)
2. **No digests yet:** The reader shows "Ainda não há edições." and does not show a blank page. (Task 1, test `no digests gives an empty index`; Task 3, e2e `an empty site says so`.)
3. **Edition data does not load** (offline, or the file is missing): the reader shows "Não foi possível abrir esta edição." with a "Tentar de novo" button. (Task 3, e2e `a missing edition file shows a retry`.)
4. **Links to other stories:** A timeline, related or same-edition link that points to an edition not in the index shows as plain text and is not a dead link. (Task 3, e2e `a link to an unknown edition is plain text`.)
5. **Path tricks against the server:** `/data/../2026-11-01.json`, `/fonts/%2e%2e/.env`, `/data/x.json.tmp`, `/app.js/` and `/data/a/b.json` all return 404. (Task 2, test table.)

---

### Task 1: Site builder (`src/site.ts`)

**Files:**
- Create: `src/site.ts`
- Create: `test/helpers/digest.ts` (move the `story()` and `digest()` helpers here from `test/edition.test.ts`, unchanged)
- Test: `test/site.test.ts`

**Interfaces:**
- Consumes: `EpisodeDigest`, `DigestStory` from `src/schema.ts`; `readingMinutes` from `src/edition.ts`; `writeText` from `src/steps/output.ts` (atomic temp-and-rename write).
- Produces:
  ```ts
  export const DIGEST_SUFFIX = "-digest.json";             // move it here from cli.ts; cli imports it
  export async function digestIds(root: string): Promise<string[]>; // move it here from cli.ts, unchanged
  export interface EditionIndexEntry { id: string; date: string; title: string; url: string; stories: number; minutes: number }
  export interface EditionFile { id: string; date: string; title: string; url: string; stories: Array<DigestStory & { key: string }> }
  export function indexEntry(id: string, digest: EpisodeDigest): EditionIndexEntry;   // date = episode.date.slice(0, 10); minutes = readingMinutes(digest).quick
  export function editionFile(id: string, digest: EpisodeDigest): EditionFile;        // key = `${id}#${story.order}`
  export interface SiteResult { editions: number; skipped: string[] }
  export async function buildSite(root: string, opts?: { webDir?: string; log?: (line: string) => void }): Promise<SiteResult>;
  ```
  - `buildSite` defaults `webDir` to `fileURLToPath(new URL("../web/", import.meta.url))`. It copies `webDir` into `<root>/output/site/` with `cp(..., { recursive: true, force: true })`.
  - It writes each `data/<id>.json`, and then writes `data/editions.json` last as `{ "editions": EditionIndexEntry[] }`, sorted by id, oldest first.
  - When a digest fails to parse, it logs `Pages: skipped <id>: <reason>` and continues.
  - At the end, it logs `Pages: <n> editions in output/site`.

- [ ] **Step 1: Write the failing tests** in `test/site.test.ts`. Use a temp `root` with `output/` and a temp `webDir` that holds `index.html` containing `<p>leitor</p>`.
  - `editionFile keeps only reader fields`: `Object.keys(editionFile("2026-11-01", d))` equals `["id","date","title","url","stories"]`. `stories[0].key` is `"2026-11-01#1"`. `JSON.stringify(...)` does not contain `"cost_usd"`.
  - `indexEntry counts stories and minutes`: for `digest([story(), story({ order: 2 })])`, the result equals `{ id: "2026-11-01", date: "2026-11-01", title: "01 Nov. 2026", url: "https://www.stvplay.co.mz/x", stories: 2, minutes: 1 }`.
  - `buildSite writes the reader and the data`: write `2026-11-01-digest.json` and `2026-10-31-digest.json`, then run `buildSite`.
    - `output/site/index.html` contains `leitor`.
    - `data/editions.json` lists the ids `["2026-10-31","2026-11-01"]` in that order.
    - `data/2026-11-01.json` parses, and its `id` is `"2026-11-01"`.
    - The result is `{ editions: 2, skipped: [] }`.
  - `a digest that can't be read is skipped and named`: also write `2026-11-02-digest.json` containing `{`.
    - The result is `{ editions: 2, skipped: ["2026-11-02"] }`.
    - The log has one line that starts with `Pages: skipped 2026-11-02:`.
    - `data/2026-11-02.json` does not exist.
  - `no digests gives an empty index`: `data/editions.json` deep-equals `{ editions: [] }`.
  - `the full record is never copied`: write `output/2026-11-01.json` containing `{"transcript":"secret"}` beside the digest. No file under `output/site/` contains `secret`.
- [ ] **Step 2: Run** `npx vitest run test/site.test.ts`. Expected: FAIL, because `../src/site.js` does not exist.
- [ ] **Step 3: Implement** `src/site.ts` with the interfaces above. Move `DIGEST_SUFFIX` and `digestIds` out of `src/cli.ts`, and import them back there so that cli behaviour does not change. Change `test/edition.test.ts` to import the helpers from `test/helpers/digest.ts`.
- [ ] **Step 4: Run** `npx vitest run test/site.test.ts test/edition.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** (only when the owner has asked): `git add src/site.ts test/site.test.ts test/helpers/digest.ts test/edition.test.ts src/cli.ts` and `git commit -m "feat: build reader data from the digests"`.

### Task 2: Server allow-list for the site (`src/serve.ts`)

**Files:**
- Modify: `src/serve.ts`
- Test: `test/serve.test.ts`

**Interfaces:**
- Consumes: the site layout in Global Constraints.
- Produces:
  ```ts
  export function siteFile(path: string, dir: string): { file: string; type: string } | null; // replaces pageFile
  export function createSiteServer(dir: string): Server;                                     // replaces createPageServer
  ```
  - The allowed names are listed below. Each name is matched after the query is removed and the path is decoded. A failed decode gives `null`.

    | Name | Pattern |
    |---|---|
    | empty name, or `index.html` | literal |
    | `app.css`, `app.js` | literal |
    | font files | `^fonts\/[\w-]+\.woff2$` |
    | data files | `^data\/[\w-]+\.json$` |

  - Content types:
    - `.html`: `text/html; charset=utf-8`
    - `.css`: `text/css; charset=utf-8`
    - `.js`: `text/javascript; charset=utf-8`
    - `.json`: `application/json; charset=utf-8`
    - `.woff2`: `font/woff2`
  - Keep `Cache-Control: no-cache`, the 405 response for methods other than GET and HEAD, and the 404 text `Página não encontrada.`
  - The CLI main serves `output/site`. Its start-up lines stay the same, except that the first line says `Serving the reader at http://localhost:<port>`.

- [ ] **Step 1: Rewrite the tests.** The fixture dir is `output/site/` with `index.html`, `app.js`, `fonts/Geist-Variable.woff2`, `data/editions.json` and `data/2026-11-01.json`. `output/2026-11-01.json` and `.env` sit outside it.
  - `/` and `/index.html` give 200 with `text/html`. `/app.js?v=8` gives 200 with `text/javascript`. `/fonts/Geist-Variable.woff2` gives `font/woff2`. `/data/editions.json` gives `application/json`.
  - The 404 table is `/2026-11-01.json`, `/data/../2026-11-01.json`, `/data/%2e%2e/2026-11-01.json`, `/fonts/%2e%2e/%2e%2e/.env`, `/data/x.json.tmp`, `/data/a/b.json`, `/app.js/`, `/%` and `/old.html`.
  - `POST /` gives 405.
- [ ] **Step 2: Run** `npx vitest run test/serve.test.ts`. Expected: FAIL, because `siteFile` and `createSiteServer` are not exported.
- [ ] **Step 3: Implement** `siteFile` and `createSiteServer` in `src/serve.ts`, and change the main block to `createSiteServer(join("output", "site"))`.
- [ ] **Step 4: Run** `npx vitest run test/serve.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** (only when the owner has asked): `git add src/serve.ts test/serve.test.ts` and `git commit -m "feat: serve the reader site with a strict allow-list"`.

### Task 3: The reader in `web/`, fed by the data files

**Files:**
- Create: `web/index.html`, `web/app.css`, `web/app.js`, `web/fonts/Geist-Variable.woff2`, `web/fonts/GeistMono-Variable.woff2` and `web/fonts/Geist-OFL.txt`. Copy all of them from `experiments/proposta/`.
- Test: `test/reader.e2e.test.ts`

**Interfaces:**
- Consumes: `buildSite` (Task 1, with the default `webDir`); `createSiteServer` (Task 2); `story()` and `digest()` from `test/helpers/digest.ts`.
- Produces: the reader's data contract.
  - `app.js` first fetches `data/editions.json`. It fetches `data/<id>.json` only when it needs an edition, and keeps each loaded edition in a `Map`.
  - No code reads `window.NN`, and `index.html` no longer loads `../basics/data.js`.

Changes in `web/app.js`. These are the only behaviour changes. The look stays as it is.

- **Data and routing:**
  - `route()` becomes async. It awaits the editions that the view needs before it renders:
    - the day view and the story view need one edition;
    - the away view needs the missed editions;
    - the editions list needs none, because its "seen" counts come from the `st.seen` keys that start with `<id>#`, and its story counts come from `stories` in the index.
  - Links in the timeline, related and same-edition sections check whether the edition id is in the index. They do not use `byKey`. When the id is unknown, the entry renders as the existing `.na` plain-text row.
- **Remove:** the `.demo` "Só nesta amostra" panel and its handlers. Change `KEY` to `"nn-reader-v1"`.
- **New states.** Both use the existing `.end` component and do not add a new style.
  - **Empty index:** "Ainda não há edições." with the sub-line "O Jornal da Noite aparece aqui depois da primeira execução diária."
  - **Fetch failure:** "Não foi possível abrir esta edição." with a secondary button "Tentar de novo" that calls `route()` again.
- **`web/index.html`:** Change the font preload paths and the script tag so that they are relative to the site root (`fonts/…`, `app.js?v=1`, `app.css?v=1`).

- [ ] **Step 1: Write the failing e2e tests** in `test/reader.e2e.test.ts`.
  - **Setup:** Build a site in a temp root from 2 fixture digests (`2026-10-31` with 1 story, `2026-11-01` with 2 stories). Serve it with `createSiteServer` on port 0, and open it in Playwright `chromium` (headless, viewport 390×844).
  - `the day page lists the latest edition's stories`: `h1.title` contains "1 de novembro" (match the existing `dayTitle` format), and `.list .row` has a count of 2.
  - `a story opens and shows its sections`: `goto('#/e/2026-11-01/1')`. Then `h1` has the fixture headline, and `.blk h2` contains "Pontos-chave".
  - `a link to an unknown edition is plain text`: the fixture story has `related: [{ story_ref: "2025-01-01#1", date: "2025-01-01", headline: "Antiga" }]`. The "Relacionadas" row contains `.na` with "Antiga" and has no `a[href*="2025-01-01"]`.
  - `a missing edition file shows a retry`: delete `data/2026-11-01.json` after the build. The page shows "Não foi possível abrir esta edição." and a button named "Tentar de novo".
  - `an empty site says so`: build from a root with no digests. The page shows "Ainda não há edições."
  - `no request leaves the site`: record `page.on("request")`. Every request URL starts with the server base. This proves that nothing loads `../basics/data.js`.
- [ ] **Step 2: Run** `npx vitest run test/reader.e2e.test.ts`. Expected: FAIL, because `web/` does not exist yet and `buildSite` fails to copy it.
- [ ] **Step 3: Implement.** Copy the files into `web/`, and then make the `app.js` and `index.html` changes above.
- [ ] **Step 4: Run** `npx vitest run test/reader.e2e.test.ts`. Expected: PASS. Then run `node --check web/app.js`. Expected: no output.
- [ ] **Step 5: Visual check.** Run `npm run pages` (free), then `npm run serve`, and open `http://localhost:8080` at 390×844 in light and dark mode.
  - Compare it with `.impeccable/review/mobile.png` and `mobile-story.png`. The layout must match. Only the edition and the counts may differ, because the site now has more editions.
  - Then run `impeccable detect --json web` from the project root. Expected: `[]`.
- [ ] **Step 6: Commit** (only when the owner has asked): `git add web test/reader.e2e.test.ts` and `git commit -m "feat: add the approved reader as the site"`.

### Task 4: Wire the builder into every pipeline path, add `npm run pages`, remove the old pages

**Files:**
- Modify: `src/cli.ts`, `src/edition.ts`, `package.json` (one hunk only), `README.md`
- Modify tests: `test/cli-context.test.ts`, `test/cli-digest.test.ts`, `test/edition.test.ts`

**Interfaces:**
- Consumes: `buildSite`, `digestIds` and `DIGEST_SUFFIX` from `src/site.ts`.
- Produces:
  - The npm script `"pages": "tsx src/site.ts"`.
  - The `src/site.ts` main block (same guard as `serve.ts`) runs `buildSite(".", { log: console.log })` and exits with code 1 only when copying `web/` fails.

- [ ] **Step 1: Update the failing assertions.**
  - In `test/cli-context.test.ts` and `test/cli-digest.test.ts`, replace each `existsSync(page("<id>.html"))` with `existsSync(join(root, "output", "site", "data", "<id>.json"))`.
  - Replace `readFileSync(page("index.html"), …).toContain("<id>.html")` with a check that `editions.json` lists `<id>`.
  - In `test/edition.test.ts`, delete the `renderEdition` and `renderIndex` tests, and keep the `readingMinutes` tests.
- [ ] **Step 2: Run** `npx vitest run test/cli-context.test.ts test/cli-digest.test.ts`. Expected: FAIL, because the `output/site/data/...` files are missing.
- [ ] **Step 3: Implement.**
  - In `src/cli.ts`, replace `writePage(id)` + `writeIndex()` at all four call sites (rebuild, context-only, digest-only, full run) with one `await buildSite(root, { log: deps.log })`. In the rebuild loop, call it once after the loop, not once for each id.
  - Delete `writePage`, `writeIndex`, and the `renderEdition`/`renderIndex` imports.
  - In `src/edition.ts`, delete `STYLE`, `renderEdition`, `renderIndex`, `IndexEntry` and their private helpers. Keep `readingMinutes`, because `experiments/app-build.ts` and the site builder use it.
  - Add the `pages` script to `package.json`.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: all pass, and no type errors.
- [ ] **Step 5: Update `README.md`.**
  - In the steps table, change the `page` row to: `| page | Builds the reader site (output/site) from the digests | code only |`.
  - Replace the "Open `output/index.html`…" paragraph with:
    - `npm run pages` rebuilds the site from the digests, at no cost.
    - `npm run serve` serves it at `http://localhost:8080` and on the local network.
    - The site holds only digest data and never transcripts.
    - Old `output/*.html` files from earlier runs are no longer used, and you can delete them.
- [ ] **Step 6: Run** `npm run pages`. Expected: the log ends with `Pages: 49 editions in output/site` and has no `skipped` lines. If there are more digests by then, the count is higher.
- [ ] **Step 7: Commit** (only when the owner has asked):
  - `git add src/cli.ts src/edition.ts README.md test/cli-context.test.ts test/cli-digest.test.ts test/edition.test.ts`;
  - `git add -p package.json`, and stage only the `pages` line;
  - `git commit -m "feat: build the reader site on every run and add npm run pages"`.

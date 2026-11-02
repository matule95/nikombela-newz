# Contextual Digest: Design

**Date:** 2026-11-02
**Status:** Design approved in chat; awaiting review of this spec

## Goal

When a story continues or echoes something already reported, the digest says so: background, what changed, and a timeline of earlier coverage. The aim is a quick daily catch-up. When nothing is strongly related, the digest looks exactly as it does today.

**Success means:**

- Real follow-ups across consecutive episodes are linked.
- A separate event on a similar topic is never placed in a timeline.
- Every claim about the past points to a stored story.
- A failure in this step never loses or damages the normal digest.

## Scope

**Included:** one source (STV), news and sports stories, one database on this computer, the 3 existing episodes.

**Not included:** other shows or sources, a server, publishing, the `pattern` and `still_unknown` fields, splitting long debates, and the speaker merge fix.

## How it works

The `context` step runs after the digest is written, so the digest already exists if this step fails. For each news or sports story:

1. **Embed** a card of the story with `baai/bge-m3`.
2. **Find candidates:** the 5 most similar stored stories from the 60 days before this episode. Stories from the same episode are excluded.
3. **Judge:** `anthropic/claude-haiku-5.5` gives each candidate a verdict, with evidence.
4. **Check:** code confirms the evidence. Failed links are logged and dropped.
5. **Write context:** only for stories with an accepted link, `anthropic/claude-sonnet-5.5` writes `context` and `what_changed`.

When all stories are done, the episode is saved to the database in one transaction, and the digest file is rewritten with the new fields.

A story's **card** is its headline, `in_brief`, key points, `where`, and the names in `who`.

## Link rules

| Verdict | Meaning | Effect |
|---|---|---|
| `same_event` | The same event or a direct development of it | Joins an event and its timeline |
| `related` | Same topic or kind of issue, but a separate event | Appears in `related`, never in `timeline` |
| `different` | Anything else | Logged only |

For `same_event` and `related`, the model must quote one phrase from each card naming what they share: a person, place, date or figure. Code checks that each phrase appears in its card, ignoring case, accents and punctuation. If a check fails, the verdict becomes `different`. The model also returns `confident`; a `same_event` that isn't confident becomes `related`. A missed link costs less than an invented history.

**Events:** a `same_event` link joins the candidate's event. If the candidate has none, a new event is created holding both stories. If a story links to two events, it joins the one with the most recent story. Events are never merged automatically.

**Thresholds:** candidates need a cosine similarity of at least 0.45. This is a starting value, to be tuned from the logged decisions.

## Digest fields

Added to each `DigestStory`. All are optional, so existing digests remain valid.

| Field | Type | Empty value | Written by |
|---|---|---|---|
| `status` | `"novo"` or `"em_desenvolvimento"` | `"novo"` | Code |
| `context` | string | `null` | Sonnet |
| `what_changed` | string | `null` | Sonnet |
| `timeline` | `{ date, headline, story_ref }[]` | `[]` | Code |
| `related` | `{ date, headline, story_ref }[]` | `[]` | Code |

`status` is `em_desenvolvimento` when the story belongs to an event with earlier stories.

Sonnet receives today's digest entry and the event's stored cards, at most the 8 most recent, with related cards. It returns `context`, `what_changed` and `refs`, the `story_ref` values it relied on. Text follows `SUMMARY_LANGUAGE`. If any ref is unknown, or a story with an event gets no refs, both text fields are dropped for that story while `timeline` and `related` stay.

The run section gains `context_cost_usd`.

## Storage

`data/news.db`, under the run's root, using Node's built-in `node:sqlite`. `data/` is git-ignored. Nothing new is installed.

```sql
stories(
  ref TEXT PRIMARY KEY,   -- "<episode id>#<order>", such as 2026-10-31#7
  episode_id TEXT, date TEXT, category TEXT, headline TEXT,
  card TEXT, embedding BLOB,
  event_id INTEGER REFERENCES events(id)
)
events(id INTEGER PRIMARY KEY, title TEXT, first_date TEXT, last_date TEXT)
links(
  story_ref TEXT, candidate_ref TEXT, similarity REAL,
  model_verdict TEXT, final_verdict TEXT, confident INTEGER,
  evidence TEXT, reason TEXT, model TEXT, created_at TEXT,
  PRIMARY KEY (story_ref, candidate_ref)
)
```

`links` keeps every judged candidate, including rejected ones, so matching can be reviewed and tuned.

Similarity search runs in plain code behind one function, `findCandidates`, so it can move to `sqlite-vec` later without other changes.

## Commands

```bash
npm run news
npm run context -- --date 2026-10-31
npm run context -- --rebuild
```

`npm run news` includes the step. `--date` runs it for a saved digest. `--rebuild` clears the database and replays every saved digest in date order, because a story only links to earlier ones. Running an episode again replaces that episode's rows, and `--force` on `npm run news` does the same.

The saved run data for an episode is not needed, only its digest file.

## Configuration

| Variable | Default |
|---|---|
| `MODEL_EMBED` | `baai/bge-m3` |
| `MODEL_LINK` | `anthropic/claude-haiku-5.5` |
| `MODEL_CONTEXT` | `anthropic/claude-sonnet-5.5` |

## Code

| File | Responsibility |
|---|---|
| `src/store.ts` | Database setup, reads, and saving an episode in one transaction |
| `src/steps/context.ts` | Runs the step for one episode |
| `src/steps/links.ts` | Cards, candidates, verdicts and evidence checks |
| `src/openrouter.ts` | Gains `embed(texts)`, using the same retries and cost tracking |
| `src/schema.ts` | The new optional digest fields |
| `src/cli.ts` | Runs the step, and the `context` command |

## Failures

- Any failure in the step, including an OpenRouter outage or lack of credit, leaves the digest as written. The run prints `Context skipped: <reason>` and still succeeds.
- Nothing reaches the database until all of an episode's stories are done, and the digest file is only rewritten after that save.
- A context-writing failure for one story keeps its `timeline` and `related`, with empty text.
- A judge failure for one story treats it as having no links, and the run says how many stories were affected.
- Web research text is not used here. History comes only from stored stories.

## Testing

**Automated, no spending:** evidence checks, including accents and invented phrases; verdict downgrades; event joining; candidate window and exclusions; refs validation; empty fields leaving a digest unchanged; a failed step leaving the digest byte-identical; replacing an episode's rows; rebuild order.

**Real check, done on 5 episodes (28 Oct to 1 Nov 2026):** 62 stories gave 120 judged pairs, with 3 `same_event` and 17 `related` links. All 3 `same_event` links were right: the Chapo Russia trip, the Maputo fare rise and the Tete heat wave. The 12 closest rejected pairs were correctly rejected. The step cost $0.00 to $0.03 per episode, about $0.02 on average, so the 0.45 threshold stays for now.

Weak `related` links are the main thing to watch. Some are true but of little value, such as a road project and the budget sharing only "este ano". Over-caution is the other: the 29 Oct summit stayed `related` to the Chapo trip event, so it isn't in that event's timeline, although the writer mentions it through `related`.

# Daily Edition: Design

**Date:** 2026-11-03
**Status:** Design approved in chat; awaiting review of this spec

## Goal

Make the pipeline something you can read in two minutes and leave running every day. It follows a review of the 5 episodes from 28 Oct to 1 Nov 2026, which found accurate output that was slow to read, thin on long debates, and dependent on manual steps.

**Success means:**

- One page gives a day's news in about 2 minutes, with details on demand.
- A 54-minute debate gets more than a 2-minute report.
- A missed day, a late episode or a skipped context step fixes itself on the next `npm run daily`.
- One bad story never stops a run.
- Each run shows where its money went.

## Scope

**Included:** the six parts below, for STV's *Jornal da Noite*, on this computer.

**Not included:** merging the summary and digest calls, a server, other shows, publishing, splitting debates into several stories, and rewriting old summaries.

The merge is left out because skipping the second transcript read saves only about $0.04 on a 60-minute episode, at Sonnet's $2 and $10 per million tokens. Part 6 measures the real costs, so any later saving starts from data.

## 1. Daily page

`output/<id>.html` is built by code from the digest, with no model call. `output/index.html` lists every day, newest first.

Each page is one file with inline CSS and no scripts. It works in light and dark mode and at phone width. Everything is in Portuguese.

| Part | Content |
|---|---|
| Header | Date, story count, quick and full reading time at 200 words a minute |
| Notice | Stories that could not be processed, when there are any |
| Em desenvolvimento | Stories with status `em_desenvolvimento`, in broadcast order |
| Notícias, Desporto, Tempo | The remaining stories, in broadcast order |
| Footer | Programme link, cost, "Uso privado" |

Each story always shows its headline, `in_brief`, `what_changed` if present, and a "Data a confirmar" mark if `to_verify` has entries. A `<details>` block holds everything else: key points, people, places, numbers, quote, why it matters, what next, context, timeline, related, stories from the same episode, web facts, disputed points and sources.

Each story has the anchor `h<order>`. Timeline and related entries link to `<id>.html#h<order>`, built from `story_ref`. All text is escaped, and only `http` and `https` URLs become links.

Pages are written after the digest and context in every path: `news`, `digest`, `context` and `--rebuild`. If context is skipped, the page is still written.

`src/edition.ts` holds a pure `renderEdition(digest)` and `renderIndex(entries)`.

## 2. Long stories

A story of 600 seconds or more is long. So far that is 4 stories.

| | Normal | Long |
|---|---|---|
| Key points | up to 5 | up to 10 |
| `who[].said` | one short sentence | up to two sentences on their position |

Long drafts are saved as `digest/long-<order>`, so older saved drafts are not reused for them, while normal stories keep theirs.

**Same-episode links:** a new `also_in_episode` digest field, in the `StoryRefEntry` format, defaults to `[]`. The context step fills it for stories in one episode with a similarity of 0.75 or more, in both directions. On our data this finds the two debate pairs and nothing else. It adds no model call, and a story with only this field stays `novo`.

## 3. Daily command

`npm run daily` takes no arguments and runs these steps in order:

1. **Retry:** any episode from the last 3 days whose video was kept, meaning it has gaps or failed stories.
2. **New episodes:** every listed date with no digest, oldest first, up to 7 in one run. The search looks 3 days behind the newest digest, so an episode listed late is still found. Dates after today are ignored and noted, because titles are hand-typed, and dates before the first digest are never fetched. With no digests yet, only the latest episode runs.
3. **Context catch-up:** any digest with news or sports whose `run.context_applied` is false, oldest first. A failure stops the later ones.
4. **Rebuild:** if a step saved an episode older than the newest one stored at that moment, run the existing rebuild.

Nothing new is a success. An episode more than 3 days old that still has gaps is left alone and named in the log.

**Order:** if a new episode fails, later dates are not attempted, because a story only links to earlier ones. The next run starts from the failed date.

**Log and exit:** each run appends one line to `data/daily.log`, even after a failure: time, dates, result, what this run actually spent, notes and errors. Exit code 1 means something failed, so it shows as a failed task. A sign-out message tells you to run `npm run login`.

`src/daily.ts` holds the sequence, with injected dependencies like `run`. `findMissing(after)` in `src/steps/find.ts` returns the selections, using the same date resolution as `findEpisode`.

**Scheduling:** the README gives a `Register-ScheduledTask` command that runs daily and starts as soon as the computer is on if it missed the time. Registering it changes system settings, so it happens only after you confirm a time. The suggested time is 07:00. The computer must be on and signed in.

**One bad story:** in `summarise` and `digest`, a `ModelResponseError` for one story no longer stops the run.

- Nothing is saved for that story, so a rerun retries only it.
- Its order goes in `quality.failed_stories` in the full record, and `run.failed_stories` in the digest. Both default to `[]`, and the digest's list includes the stories that failed in `summarise`.
- The video is kept, as with gaps, so `finished()` already treats the episode as unfinished and no new download is needed.
- Transient errors, auth errors and account limits stop the run as they do today, and progress stays saved.

A story that failed in `summarise` keeps `summary: null`, but is still listed in `failed_stories`, which tells it apart from ads.

## 4. Links and people

**Related links:** a `related` link needs a similarity of 0.55 or more to be shown. Below that it stays in `links` with its verdict, but doesn't reach the digest or the writer. On our data this keeps the 6 strong links and hides 7, including the useful El Niño and Tete link. `same_event` links are unaffected.

**Same event:** the judge prompt gains: stages of one trip, summit, visit or crisis are `same_event`. Example: a president's arrival, summit speech and return briefing on one trip.

**People**, in `buildDigestStory`:

- A listed speaker is kept unless their `source` is `unknown`, which removes labels like "Desconhecido", "Pivô" and "Popular".
- Anyone else is kept if their name has at least two words and its last word appears in the story's transcript or on-screen text, ignoring case and accents. Their role comes from the draft.
- The digest prompt now asks for important people who are named but don't speak.

Saved drafts already hold these names, so this applies to past episodes at no cost. Cards change as a result, so past episodes need a rebuild.

## 5. Accuracy

**Date check:** a new `to_verify` digest field, `string[]`, defaults to `[]`. Code adds an entry when all of these hold:

- `in_brief` cites a year at least 2 years before the episode.
- The transcript says "este ano", "deste ano", "presente ano", "corrente ano" or "ano em curso".
- The transcript doesn't mention the episode's year or the year before it.

The entry reads: `Data a confirmar: a história refere <ano> como período actual, numa emissão de <ano do episódio>.`

On our 5 episodes this flags only the APIEX story. It is tuned on that one example, so it will miss other cases.

**Neutral disputes:** the summarise prompt gains: the transcript is machine-made and can mishear names and numbers, on-screen text is the better guide to names, and a mismatch is described neutrally, without saying the reporter or broadcast made a mistake. This applies to new episodes only.

## 6. Cost tracking

`CostLedger` records by step: `usd`, `calls`, `retries`, `prompt_tokens`, `completion_tokens` and `reasoning_tokens`.

- `cli.ts` names the step before it starts. Steps run one at a time, so a single current step is enough.
- `post` reads the token counts from `usage`, and `withRetries` counts each repeat.
- Totals are saved in the `cost` checkpoint. Older files with only `total` still load.
- Output gains `run.steps`, in both the full record and the digest, defaulting to `{}`. The run also logs one line per step.

## Housekeeping

The README covers the page, `daily` and the new fields, and lists context after digest. `engines` becomes `>=22.13`.

## Failures

- A failed page write stops the command with an error, but the digest and database stay as they were. The next run writes it again.
- The context step's failure rules don't change.
- A daily rebuild that fails leaves the database and digests as they were, and exits with 1.
- If the account runs out of credit, `daily` stops. Progress is saved, and the next run resumes.

## Testing

**Automated, no spending:**

- Page: escaping, non-web URLs, section order, empty fields hidden, failed-story notice, anchors and links, reading time.
- Long stories: the 600-second boundary, the key point limits, separate draft names, `also_in_episode` at 0.75 in both directions.
- Daily: order, the limit of 7, stopping at a failed date, nothing new, retry window, context catch-up, rebuild only when an older episode was saved, log lines, exit code.
- One bad story: the run finishes, the story is listed, the video is kept, and a rerun calls the model only for that story.
- Links and people: the 0.55 cut, unknown speakers, named non-speakers.
- Date check: the three conditions, each alone not being enough.
- Cost: step totals, retries, older `cost` files, missing token fields.

**Real check:**

1. Rerun the digest for the 5 episodes, then rebuild. This should cost under $0.50.
2. Confirm: the 29 Oct summit in the Chapo timeline, the other 2 `same_event` links kept, only the APIEX story flagged, the 10 named people back, the labels gone, and the other digest fields unchanged.
3. Read the 54-minute debate entry.
4. Open pages in Edge at desktop and phone width.
5. Run `npm run daily` once. It will process any new episodes, at about $0.90 to $1.60 each.
6. Read `run.steps` and report why the digest costs more than estimated.

**Real check, done on 5 episodes (28 Oct to 1 Nov 2026):**

- **Links:** after one prompt tuning pass, 4 `same_event` links: the 29 Oct summit now joins the Chapo timeline, and the fare and Tete links stayed. The model first called the summit the same event but wasn't confident, so "confident" was redefined as having no real doubt. 7 stories show related links.
- **People:** all 10 named people are back, and labels like "Desconhecido" are gone. "Munícipe" stays on one story, because it was an on-screen caption.
- **Date check:** only the APIEX story is flagged.
- **Same episode:** only the 2 debate pairs are paired.
- **Long stories:** the 4 entries grew to about 200 words each. Their main facts and positions were checked against the transcripts or web facts. Their `who` lists predate the prompt change, so 3 of them still include a presenter or reporter.
- **Pages:** checked in Edge at 1280px and 375px, in light and dark mode, with no horizontal scroll and working links between days.
- **Daily:** on the live site it correctly found nothing new, as 1 Nov was the latest episode. A probe confirmed the search reads the real list. On a copy, it caught up 5 episodes, and it rebuilt after a late one. The copy check came before the final review's fixes. The fixes are covered by tests and one more live run, but not a repeat of that check. A full run on a new episode is still untested.
- **Other fields:** unchanged, apart from the 4 long stories.
- **Cost:** $0.47 for the digests and rebuilds, plus about $0.10 for the daily check on the copy.

**Why the digest costs more than estimated:** no measured call was retried, and two causes showed up. Hidden thinking is 35% to 42% of output tokens. On days with the scrolling ticker, its repeated fragments add up to 76% more input (37,617 on-screen characters against 49,176 of transcript on 1 Nov), and many belong to other stories. Only the 4 long-story calls have token data so far, so a full new episode will give the complete picture.

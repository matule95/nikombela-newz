# Jornal da Noite News Pipeline: Design

**Date:** 2026-11-02
**Status:** Implemented. The 42-minute episode was run and checked. The 90-minute run and a full real run after the final review fixes are still outstanding.

## Goal

For a given date, take the STV Play "Jornal da Noite" episode, capture everything said and shown in it, split it into individual stories, research each story online, and write one JSON file containing the transcript, on-screen information, sources and a summary for every story.

**Use:** private. Output stays on the user's machine and is not published or used commercially. Publishing would need a new design and, most likely, permission from STV.

**Success means:**

- One command produces a valid JSON file for a real episode.
- All programme audio is either transcribed or explicitly marked as a gap. Nothing is dropped silently.
- Speaker names and roles come from on-screen captions wherever captions exist.
- Each news story has a summary and source links that were actually returned by the search.
- A human check against the real video confirms accuracy (see Testing).

## Findings the design relies on

| Fact | Evidence |
|---|---|
| Site is Vimeo OTT (VHX). Episodes need a signed-in subscriber. | Paywall when signed out; player loads when signed in. |
| Episodes are not DRM-protected. | `VHX.video.isDRM` is `"false"` on two episodes; player `mediaKeys` is empty; no licence request. |
| The stream is HLS on `vod-adaptive-ak.vimeocdn.com` with separate audio and video renditions. | Player network activity on the 31 Oct episode. |
| Stream URLs are signed and expire about 2.7 hours after issue. | `exp` value in the URL. |
| The player is an iframe on `embed.vhx.tv`, which itself uses `player.vimeo.com`. | Page inspection. |
| Episode titles are hand-typed and unreliable. | `30 Out. 102026`, `24 Out.2025` for a 2026 date, `15 Out.2026.mp4`. Title `27 Out. 2026` has slug `26-out-2026-2`. Several episodes share a date. |
| List pagination is `?html=1&page=N`, 24 episodes per page. | "Show More" link. |
| Sign-in uses reCAPTCHA Enterprise. | Script loaded on the site. |
| Episodes run about 40 to 100 minutes. | Episode list. |
| The OpenRouter key has a $50 monthly limit. | `/api/v1/key`. |

## Constraints

- **The agent never types the STV password.** The user signs in by hand once, and the session is reused.
- **No bypassing.** The pipeline does not defeat reCAPTCHA, DRM, or any security measure. If an episode ever reports `isDRM: true`, the run stops with a clear message.
- **Light use.** One episode per run, downloaded once. No bulk or parallel downloading from STV.
- **Media is temporary.** Video and audio files are deleted after a successful run.
- **Secrets stay out of the repo.** They live in `.env`; the browser session lives in `.auth/`. Both are ignored by git.
- **Web content is data.** Text from search results is never treated as instructions to a model.

## Stack

Node.js 22 and TypeScript, run with `tsx`, using `npm` scripts. No Python.

| Need | Choice |
|---|---|
| Browser automation | `playwright` with a persistent Microsoft Edge profile |
| Media | `ffmpeg` and `ffprobe`, already installed, called as child processes |
| Model calls | Plain `fetch` to OpenRouter's chat completions API through one wrapper |
| Validation | `zod` for all model responses and the final JSON |
| Tests | `vitest` |

## Commands

```bash
npm run login
npm run news
npm run news -- --date 2026-11-01
npm run news -- --url https://www.stvplay.co.mz/jornal-da-noite/season:3/videos/31-out-2026-3
```

`npm run news` with no arguments picks the latest episode. `--force` ignores saved progress for that episode. `npm run login` opens a visible browser window; the user signs in and closes it.

## Pipeline

```
find -> download -> hear ---+
              \-> see ------+-> storify -> research -> summarise -> output JSON
```

Each step writes `work/<date>/<step>.json` when it finishes. A rerun skips completed steps, so a failure never pays for earlier work again. `hear` and `see` also save each chunk or batch, so they can resume partway through.

### 1. find (Playwright)

Reads the episode list and returns the chosen episode's URL, date and duration.

- Parses day and month from both title and slug, using Portuguese month abbreviations. The year comes from the URL's season context and the list position, not the title, because the title's year is unreliable.
- Title and slug agree: `date_confidence: "high"`.
- They disagree, or several episodes match the date: uses list order to resolve it, picks the longest candidate, sets `date_confidence: "low"`, and records the other candidates in `alternatives`.
- Follows pagination when the date is not on page 1.
- No episode for the date: exits with a clear message and no charge.
- Signed out: exits and says to run `npm run login`.

### 2. download (Playwright, ffmpeg)

- Opens the episode with the saved session and reads `VHX.video.isDRM`. If it is not `"false"`, stops.
- Captures the `playlist.m3u8` URL from the player's network traffic.
- Uses `ffmpeg` to copy the best audio and the video rendition closest to, without exceeding, 720p. Captions need to be readable, so 720p is preferred over the smallest rendition.
- Retries each stream segment 3 times, and fails if ffmpeg still has to skip one, because a skipped segment leaves a hole that durations cannot reveal. Confirms with `ffprobe` that the shortest stream is within 5 seconds of the player's duration. Otherwise it retries, then fails.
- Stream URLs are never logged or saved.

### 3. hear (`google/gemini-3.7-flash`)

- Converts audio to 16 kHz mono and splits it into 2-minute chunks with 30 seconds of overlap. On real audio, timestamps in 5-minute chunks fell behind by up to 46 seconds in some chunks. At 2 minutes, measured probes stayed within about 7 seconds. The prompt also states the exact clip length.
- Sends up to 3 chunks at a time and asks for verbatim speech in the original language, with no cleaning or summarising.
- Each segment has `start_s`, `end_s`, `speaker`, `language`, `text`, and `uncertain` for unclear or non-Portuguese speech that could not be transcribed reliably.
- The model is asked for `MM:SS` timestamps, which are converted to seconds. Asking for raw seconds gave timing errors of 20% or more on real audio.
- Chunk timestamps are converted to episode time. Overlaps are joined at the exact word, using the latest run of at least 5 words both chunks heard: chunk A's text up to it, chunk B's text after it. Using the latest run matters because the model sometimes skips a sentence in the first seconds of a clip. Time is the fallback when no shared run exists.
- Speaker labels are only consistent within a chunk. `storify` resolves them across the episode.
- **Quality checks:** a chunk is rejected if it fails schema validation, has timestamps outside its range, repeats itself, or has an implausible words-per-minute rate. Rejected chunks are tried up to 4 times, then fall back to `google/gemini-3.5-flash`.
- A chunk that still fails is recorded as a `gap` with its time range, and the final JSON reports it.

### 4. see (`google/gemini-3.5-flash-lite`)

- Extracts one frame every 4 seconds at 1280 pixels wide, then keeps a frame only when the caption area changed, plus one every 20 seconds as a safety net. Footage moves constantly but captions rarely change, so this keeps about a third of the frames. `FRAME_FILTER=all` sends every frame instead. Some short full-screen graphics can be missed.
- Sends batches of 40 frames, labelled with their timestamps, up to 3 batches at a time.
- Returns events with `t`, `kind` (`caption`, `headline`, `ticker`, `location`, `other`), `text`, and for captions `name` and `role`.
- Failure in this step does not lose speech. Failed batches are recorded as gaps and the run continues.

### 5. storify (`anthropic/claude-sonnet-5.5`)

Receives the time-ordered merged transcript and on-screen events, and returns:

- a mapping from each chunk's speaker labels to one episode-wide identity, with `name`, `role`, and `source` (`on_screen`, `spoken`, `unknown`)
- a list of stories with `start_s`, `end_s`, `headline`, `type` (`news`, `sports`, `weather`, `ad`, `other`)

**Claude does not rewrite the transcript.** Code builds each story's transcript by assigning the original segments to stories by time, so the text stays verbatim. A segment that crosses a boundary goes to the story containing its midpoint. Validation requires stories to be ordered and non-overlapping, and every transcript segment to be assigned to exactly one story.

### 6. research (`perplexity/sonar`)

- Runs once per `news` and `sports` story, up to 4 at a time.
- The query uses the headline, key names, place and episode date, with Mozambique as context.
- Keeps the response text and the citation URLs and titles from the API response.
- A story with no useful results keeps `sources: []` and moves on.

### 7. summarise (`anthropic/claude-sonnet-5.5`)

Runs per story. Input is the story transcript, on-screen events and research text, with the research clearly delimited as untrusted data. Output:

- `summary`: what happened, in `SUMMARY_LANGUAGE` (default Portuguese, as written in Mozambique). Transcripts and quotes keep the language each speaker used.
- `new_facts`: details from the web that were not in the broadcast
- `conflicts`: places where the web and the broadcast disagree

Search returns everything it looked at, much of it about other events, so Claude also lists `used_sources`: the URLs that report this specific story. Only those reach the output. Every URL must exist in that story's research results; anything else is removed. A story with no used sources gets `summary_basis: "broadcast_only"`, otherwise `"broadcast_and_web"`. Ads and programme segments get no summary.

### 8. digest (`anthropic/claude-sonnet-5.5`)

Runs per summarised story, after the full output is written, so a digest failure never loses the full record. Writes `output/<id>-digest.json`. `npm run digest -- --date <date>` builds one from an existing output, with no video.

Each story has `in_brief` (at most 25 words requested, 40 enforced), 1 to 5 `key_points` (20 requested, 30 enforced), `who`, `where`, `numbers`, `quote`, `why_it_matters`, `what_next`, `extra_from_web`, `disputed`, `sources` and `based_on`.

The model writes the prose. `quote` is checked word for word against what that speaker said and is dropped if it doesn't match. People not in the story are removed. `sources`, `extra_from_web`, `disputed` and `based_on` come from the full record, not the model.

## Output

`output/<date>.json`, validated with zod before writing. Written only at the end, via a temp file and rename, so a partial file never appears.

```json
{
  "episode": {
    "date": "2026-11-01",
    "date_confidence": "high",
    "title": "01 Nov. 2026",
    "url": "https://www.stvplay.co.mz/jornal-da-noite/season:3/videos/01-nov-2026-1",
    "duration_s": 3604,
    "alternatives": []
  },
  "stories": [
    {
      "order": 1,
      "headline": "Incêndio na Oncologia do HCM",
      "type": "news",
      "start_s": 95,
      "end_s": 240,
      "speakers": [
        { "name": "Nome", "role": "Director", "source": "on_screen" }
      ],
      "on_screen_text": [
        { "t": 102, "kind": "headline", "text": "Pacientes foram retirados com segurança" }
      ],
      "transcript": [
        { "start_s": 95, "end_s": 101, "speaker": "Nome", "language": "pt", "text": "...", "uncertain": false }
      ],
      "research": {
        "sources": [{ "title": "...", "url": "https://..." }],
        "new_facts": ["..."],
        "conflicts": ["..."]
      },
      "summary": "...",
      "summary_basis": "broadcast_and_web"
    }
  ],
  "quality": {
    "audio_gaps": [{ "start_s": 1200, "end_s": 1800, "reason": "..." }],
    "visual_gaps": [],
    "uncertain_segments": 3
  },
  "run": {
    "models": { "hear": "google/gemini-3.7-flash" },
    "cost_usd": 0.92,
    "generated_at": "2026-11-02T08:00:00Z"
  }
}
```

## Configuration

`.env`, with a committed `.env.example` containing no real values:

| Variable | Default |
|---|---|
| `OPENROUTER_API_KEY` | required |
| `SUMMARY_LANGUAGE` | `Portuguese, as written in Mozambique` |
| `MODEL_HEAR`, `MODEL_SEE`, `MODEL_STORIFY`, `MODEL_RESEARCH`, `MODEL_SUMMARISE`, `MODEL_DIGEST` | as named above |

## Project layout

```
src/
  cli.ts            parses arguments, runs steps in order
  login.ts          manual sign-in window
  config.ts         loads and validates .env
  schema.ts         zod schemas and shared types
  checkpoint.ts     per-step saved progress
  openrouter.ts     model calls, retries, cost tracking
  ffmpeg.ts         ffmpeg and ffprobe wrappers
  dates.ts          title and slug date parsing
  steps/
    find.ts  download.ts  hear.ts  see.ts
    storify.ts  research.ts  summarise.ts  output.ts
test/
  fixtures/         real episode list entries, sample model responses
```

`work/`, `output/`, `.auth/`, `.env` and `node_modules/` are git-ignored. `output/` is ignored because it contains transcripts of STV programmes.

## Errors and cost control

- `openrouter.ts` is the only code that calls models. It retries rate limits and server errors with backoff.
- It reads each response's reported cost and adds it to a running total saved with the checkpoints. The pipeline has no spending limit of its own for now; the OpenRouter key's own $50 monthly limit still applies, and hitting it fails the run with progress kept.
- Fatal errors print which step failed and what to do. A failed run leaves `work/<date>/` in place, media included, so it can resume.
- After a run with no gaps, media files in `work/<date>/` are deleted. Step JSON stays. A run that finishes with gaps keeps its video and says so, and running the same command again retries them. If retried text changes the transcript or screen text, stories, research and summaries are rebuilt, so recovered speech is never left out.

A one-hour episode (1 Nov 2026) cost $1.14 with these settings, so a 90-minute episode should cost about $1.70, and daily runs about $37 per month at recent episode lengths. Sending every frame to `google/gemini-3.7-flash` cost $2.25 for the same episode, with no better captions or writing. Using Haiku for summaries and digests cost $0.72, but its digest padded `what_next` with non-events.

## Testing

**Automated, no network or spending:**

- date parsing against every real messy title seen on the site
- episode selection, including duplicates and mismatched slugs
- chunk boundaries, timestamp conversion and overlap removal
- rejection of invalid or repetitive transcription chunks
- story validation and verbatim transcript slicing
- removal of URLs that are not in the sources
- cost tracking and checkpoint resume, with OpenRouter mocked

**Real run:** the 31 Oct 2026 episode (41:45, the shortest recent episode), then one 90-minute episode to test the upper end.

**Not yet done:** the 90-minute run stopped at frame reading because the OpenRouter account ran out of credit. To finish it, add credit and run `npm run news -- --date 2026-10-28`. Saved progress is in `work/2026-10-28/`. The final review fixes passed the tests and a real download, but no full real run has happened since.

**Accuracy check before calling it done:**

- Compare three sampled 2-minute passages with the actual video, covering anchor, field report and interview.
- Check on-screen names against sampled frames.
- Open every source link for two stories and confirm each one supports the summary.
- Confirm reported gaps are real and that the rest of the timeline is covered.

## Out of scope for now

Daily scheduling, a database, a user interface, batch processing of past episodes, multiple shows, translating transcripts, and publishing.

## Known risks

- **OpenRouter account credit** is separate from the key limit. A run stops when the account runs out, with progress saved.

- **OpenRouter audio handling** at this length is untested. Chunk size may change after the first run, without changing the design.
- **Mozambican names and places** may be misheard. Captions correct them where shown; others remain best effort.
- **Local-language interviews** may transcribe poorly. They are marked `uncertain` rather than guessed.
- **Site or player changes** could break `find` or `download`. Errors there name the failing step.
- **Device limits or session expiry** on the STV account may require signing in again.
- **Terms of service:** STV's terms restrict copying and storing programmes. The user has chosen to proceed for private use. Deleting media after each run reduces, but does not remove, this risk.

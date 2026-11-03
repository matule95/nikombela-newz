# Nikombela Newz

Turns an episode of STV's *Jornal da Noite* into a daily page you can read in about two minutes, and two JSON files behind it: a full record with a verbatim transcript, on-screen information, web sources and a summary for every story, and a short digest.

Everything generated is in Portuguese. Transcripts and quotes stay in the language each speaker used.

**Private use only.** STV Play's terms restrict copying and storing programmes, and forbid commercial or public use. Keep the output to yourself. The pipeline does not get around DRM or any other protection, and it stops if an episode is DRM-protected.

## How it works

| Step | What happens | Tool |
|---|---|---|
| find | Picks the episode, working around hand-typed titles | Playwright with Edge |
| download | Saves the video once, after checking it has no DRM | ffmpeg |
| hear | Transcribes overlapping 2-minute chunks and joins them word by word | `google/gemini-3.7-flash` |
| see | Reads names, roles, headlines and tickers from the frames where the caption area changed | `google/gemini-3.5-flash-lite` |
| storify | Names the speakers and splits the show into stories | `anthropic/claude-sonnet-5.5` |
| research | Searches the web for each story | `perplexity/sonar` |
| summarise | Summarises each story and keeps only sources about it | `anthropic/claude-sonnet-5.5` |
| digest | Writes the short version of each story | `anthropic/claude-sonnet-5.5` |
| context | Links stories to earlier coverage and adds background to the digest | `baai/bge-m3`, `anthropic/claude-haiku-5.5`, `anthropic/claude-sonnet-5.5` |
| page | Builds the daily page from the digest | code only |

Claude never rewrites the transcript. Code assigns the original text to stories, so it stays verbatim. In the digest, code checks each quote word for word against what that speaker said, and removes it if it doesn't match.

## Setup

You need Node.js 22.13 or later, ffmpeg on your PATH, Microsoft Edge, an STV Play subscription and an OpenRouter key.

```bash
npm install
```

Copy `.env.example` to `.env` and add your `OPENROUTER_API_KEY`.

Then sign in to STV Play once. A browser window opens, you sign in, and it closes by itself. The session is saved in `.auth/`, and your password is never stored.

```bash
npm run login
```

## Usage

Every day, process whatever is new:

```bash
npm run daily
```

This retries recent episodes that had gaps or failed stories, runs every new episode, oldest first (up to 7 at a time), retries any skipped context, and rebuilds the links if an older episode was saved late. If a new episode fails, later ones wait for the next run, so the history stays in order. To get past an episode that can never work, run a later date with `npm run news -- --date`. Each run adds a line to `data/daily.log` with what it spent, and exits with 1 if something failed. If the account runs out of credit, it stops and the next run resumes.

To run it automatically, open PowerShell and register a scheduled task. This isn't done for you, and the computer must be on and signed in. If it misses the time, it runs as soon as it can.

```powershell
$action = New-ScheduledTaskAction -Execute "npm.cmd" -Argument "run daily" -WorkingDirectory "D:\Projects\nikombela-newz"
$trigger = New-ScheduledTaskTrigger -Daily -At 07:00
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable
Register-ScheduledTask -TaskName "Nikombela Newz" -Action $action -Trigger $trigger -Settings $settings
```

Latest episode only:

```bash
npm run news
```

A specific date:

```bash
npm run news -- --date 2026-10-31
```

A specific episode:

```bash
npm run news -- --url https://www.stvplay.co.mz/jornal-da-noite/season:3/videos/31-out-2026-3
```

Run an episode again from scratch:

```bash
npm run news -- --date 2026-10-31 --force
```

Build a digest for an episode you've already run, with no video or re-download:

```bash
npm run digest -- --date 2026-10-31
```

Open `output/index.html` to see every day, or `output/<date>.html` for one. Each page puts developing stories first and shows one line per story, with the details a click away. Nothing on it calls a model.

The full record is written to `output/<date>.json`, and the digest to `output/<date>-digest.json`. Both show what they cost, and `run.steps` breaks that down by step, with calls, retries and tokens. In the full record, `quality` lists any audio or visual gaps and `failed_stories`, the stories a model couldn't handle. A failed story doesn't stop the run: the video is kept, and the next run retries only that story.

Each digest story has `in_brief`, up to 5 `key_points`, `who`, `where`, `numbers`, a verbatim `quote`, `why_it_matters`, `what_next`, `extra_from_web`, `disputed` and `sources`. A story of 10 minutes or more gets up to 10 key points and a fuller position for each person. Ads and programme segments are left out.

`to_verify` flags a story that treats an old year as the present, which may be a mishearing or old footage. It's a narrow check, so it will miss some cases.

When a story continues or echoes earlier coverage, its digest entry also has `status`, `context`, `what_changed`, `timeline` and `related`. They stay empty when nothing is strongly related, and every link needs quoted evidence from both stories. Related stories need a similarity of 0.55 or more to be shown. `also_in_episode` points to a very similar story in the same episode, usually a debate and the report it discusses. Stories are kept in `data/news.db`, and rejected links are logged there too. If this step fails, the run prints `Context skipped` and the normal digest stays as it was.

Add context to a saved digest:

```bash
npm run context -- --date 2026-10-31
```

A story only links to earlier ones, so after running an older episode by hand, rebuild the database in date order. `npm run daily` does this for you:

```bash
npm run context -- --rebuild
```

If a run fails, run the same command again, using `--date` if a newer episode has come out. Finished work is saved in `work/<date>/`, so it continues without paying twice.

After a clean run, the video and audio files are deleted. If a run finishes with gaps, it says so and keeps the video, so running the same command again retries them.

If two episodes share a date, `--date` picks the longest. To run the other one, use `--url`. It gets its own file, named `output/<date>-<slug>.json`.

If it says you are signed out, run `npm run login` again.

## Configuration

Set these in `.env`:

| Variable | Default |
|---|---|
| `OPENROUTER_API_KEY` | required |
| `SUMMARY_LANGUAGE` | `Portuguese, as written in Mozambique` |
| `MODEL_HEAR` | `google/gemini-3.7-flash` |
| `MODEL_HEAR_FALLBACK` | `google/gemini-3.5-flash` |
| `FRAME_FILTER` | `caption-band` (or `all` to send every frame) |
| `MODEL_SEE` | `google/gemini-3.5-flash-lite` |
| `MODEL_STORIFY` | `anthropic/claude-sonnet-5.5` |
| `MODEL_RESEARCH` | `perplexity/sonar` |
| `MODEL_SUMMARISE` | `anthropic/claude-sonnet-5.5` |
| `MODEL_DIGEST` | `anthropic/claude-sonnet-5.5` |
| `MODEL_EMBED` | `baai/bge-m3` |
| `MODEL_LINK` | `anthropic/claude-haiku-5.5` |
| `MODEL_CONTEXT` | `anthropic/claude-sonnet-5.5` |

To keep a run apart from the normal output, for example to try other settings, add `--root experiments/test`.

The pipeline has no spending limit of its own. Your OpenRouter key's limit and account balance still apply. A one-hour episode costs about $1.15.

## Development

```bash
npm test
```

```bash
npm run typecheck
```

## Status

Episodes of 42, 60 and 92 minutes have been run end to end. A long studio analysis counts as one story, with a fuller digest entry.

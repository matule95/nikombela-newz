# Nikombela Newz

Turns an episode of STV's *Jornal da Noite* into a JSON file with a verbatim transcript, on-screen information, web sources and a summary for every story.

**Private use only.** STV Play's terms restrict copying and storing programmes, and forbid commercial or public use. Keep the output to yourself. The pipeline does not get around DRM or any other protection, and it stops if an episode is DRM-protected.

## How it works

| Step | What happens | Tool |
|---|---|---|
| find | Picks the episode, working around hand-typed titles | Playwright with Edge |
| download | Saves the video once, after checking it has no DRM | ffmpeg |
| hear | Transcribes overlapping 2-minute chunks and joins them word by word | `google/gemini-3.7-flash` |
| see | Reads names, roles, headlines and tickers from frames | `google/gemini-3.7-flash` |
| storify | Names the speakers and splits the show into stories | `anthropic/claude-sonnet-5.5` |
| research | Searches the web for each story | `perplexity/sonar` |
| summarise | Summarises each story and keeps only sources about it | `anthropic/claude-sonnet-5.5` |

Claude never rewrites the transcript. Code assigns the original text to stories, so it stays verbatim.

## Setup

You need Node.js 22 or later, ffmpeg on your PATH, Microsoft Edge, an STV Play subscription and an OpenRouter key.

```bash
npm install
```

Copy `.env.example` to `.env` and add your `OPENROUTER_API_KEY`.

Then sign in to STV Play once. A browser window opens, you sign in, and it closes by itself. The session is saved in `.auth/`, and your password is never stored.

```bash
npm run login
```

## Usage

Latest episode:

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

The result is written to `output/<date>.json`. Each file ends with what it cost and which models were used, and `quality` lists any audio or visual gaps.

If a run fails, run the same command again, using `--date` if a newer episode has come out. Finished work is saved in `work/<date>/`, so it continues without paying twice.

After a clean run, the video and audio files are deleted. If a run finishes with gaps, it says so and keeps the video, so running the same command again retries them.

If two episodes share a date, `--date` picks the longest. To run the other one, use `--url`. It gets its own file, named `output/<date>-<slug>.json`.

If it says you are signed out, run `npm run login` again.

## Configuration

Set these in `.env`:

| Variable | Default |
|---|---|
| `OPENROUTER_API_KEY` | required |
| `SUMMARY_LANGUAGE` | `English` |
| `MODEL_HEAR` | `google/gemini-3.7-flash` |
| `MODEL_HEAR_FALLBACK` | `google/gemini-3.5-flash` |
| `MODEL_SEE` | `google/gemini-3.7-flash` |
| `MODEL_STORIFY` | `anthropic/claude-sonnet-5.5` |
| `MODEL_RESEARCH` | `perplexity/sonar` |
| `MODEL_SUMMARISE` | `anthropic/claude-sonnet-5.5` |

The pipeline has no spending limit of its own. Your OpenRouter key's limit still applies.

## Development

```bash
npm test
```

```bash
npm run typecheck
```

## Status

A 42-minute episode was run end to end and checked against the video. A 90-minute episode has not finished yet, because the OpenRouter account ran out of credit, so very long episodes are unproven.

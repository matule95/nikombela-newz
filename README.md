# Nikombela Newz

Turns an episode of STV's *Jornal da Noite* into a daily edition in a phone-first reader site, which you can read in about two minutes, and two JSON files behind it: a full record with a verbatim transcript, on-screen information, web sources and a summary for every story, and a short digest.

Everything generated is in Portuguese. Transcripts and quotes stay in the language each speaker used.

**Private use only.** STV Play's terms restrict copying and storing programmes, and forbid commercial or public use. Keep the output to yourself. The pipeline does not get around DRM or any other protection, and it stops if an episode is DRM-protected.

## How it works

| Step | What happens | Tool |
|---|---|---|
| find | Picks the episode, working around hand-typed titles | Playwright with Edge or Chrome |
| download | Saves the video once, after checking it has no DRM | ffmpeg |
| hear | Transcribes overlapping 2-minute chunks and joins them word by word | `google/gemini-3.7-flash` |
| see | Reads names, roles, headlines and tickers from the frames where the caption area changed | `google/gemini-3.5-flash-lite` |
| storify | Names the speakers and splits the show into stories | `anthropic/claude-sonnet-5.5` |
| research | Searches the web for each story | `perplexity/sonar` |
| summarise | Summarises each story and keeps only sources about it | `anthropic/claude-sonnet-5.5` |
| digest | Writes the short version of each story | `anthropic/claude-sonnet-5.5` |
| context | Links stories to earlier coverage and adds background to the digest | `baai/bge-m3`, `anthropic/claude-haiku-5.5`, `anthropic/claude-sonnet-5.5` |
| page | Builds the reader site (`output/site`) from the digests | code only |

Claude never rewrites the transcript. Code assigns the original text to stories, so it stays verbatim. In the digest, code checks each quote word for word against what that speaker said, and removes it if it doesn't match.

## Setup

It runs on Windows and Linux. You need:

- Node.js 22.13 or later
- ffmpeg and ffprobe on your PATH
- Microsoft Edge or Google Chrome (Playwright's own Chromium can't play the H.264 video)
- an STV Play subscription and an OpenRouter key

| | Windows (PowerShell) | Linux (Debian or Ubuntu) |
|---|---|---|
| ffmpeg | `winget install Gyan.FFmpeg` | `sudo apt install ffmpeg` |
| Edge | Installed with Windows | `npx playwright install msedge` |
| Chrome (instead of Edge) | `npx playwright install chrome` | `npx playwright install chrome` |

On other Linux systems, install ffmpeg with the system's package manager. Playwright supports Edge and Chrome on x64 Linux only.

```bash
npm install
```

Copy `.env.example` to `.env` and add your `OPENROUTER_API_KEY`:

```bash
cp .env.example .env              # Linux
Copy-Item .env.example .env       # Windows PowerShell
```

To use Chrome instead of Edge, add `BROWSER=chrome` to `.env`. After you change the browser, run `npm run login` again.

Then sign in to STV Play once. A browser window opens, you sign in, and it closes by itself. The session is saved in `.auth/`, and your password is never stored. The sign-in needs a screen. On a Linux server with no desktop, connect with `ssh -X` (or a remote desktop) so that the window opens on your own screen. Copying `.auth/` from another computer usually doesn't work, because the browser encrypts the saved session for that computer. All other commands run with no window.

```bash
npm run login
```

## Usage

Every day, process whatever is new:

```bash
npm run daily
```

This retries recent episodes that had gaps or failed stories, runs every new episode, oldest first (up to 7 at a time), retries any skipped context, and rebuilds the links if an older episode was saved late. If a new episode fails, later ones wait for the next run, so the history stays in order. To get past an episode that can never work, run a later date with `npm run news -- --date`. Each run adds a line to `data/daily.log` with what it spent, and exits with 1 if something failed. If the account runs out of credit, it stops and the next run resumes.

To run it automatically every morning, set up a schedule. This isn't done for you, and the computer must be on. If it misses the time, it runs as soon as it can.

On Windows, open PowerShell in the project folder and register a scheduled task. It runs while you are signed in.

```powershell
$action = New-ScheduledTaskAction -Execute "npm.cmd" -Argument "run daily" -WorkingDirectory (Get-Location).Path
$trigger = New-ScheduledTaskTrigger -Daily -At 07:00
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable
Register-ScheduledTask -TaskName "Nikombela Newz" -Action $action -Trigger $trigger -Settings $settings
```

On Linux, use a systemd user timer. Run this in the project folder. It writes the two unit files with this folder and your current Node.js, then starts the timer:

```bash
mkdir -p ~/.config/systemd/user
cat > ~/.config/systemd/user/nikombela-newz.service <<UNIT
[Unit]
Description=Nikombela Newz daily run

[Service]
Type=oneshot
WorkingDirectory=$PWD
Environment=PATH=$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin
ExecStart=$(command -v npm) run daily
UNIT
cat > ~/.config/systemd/user/nikombela-newz.timer <<UNIT
[Unit]
Description=Run Nikombela Newz every morning

[Timer]
OnCalendar=*-*-* 07:00
Persistent=true

[Install]
WantedBy=timers.target
UNIT
systemctl --user daemon-reload
systemctl --user enable --now nikombela-newz.timer
```

`Persistent=true` makes a missed run start as soon as the computer is on again. To let it run while you are signed out, run `sudo loginctl enable-linger $USER` once. To see the runs, use `journalctl --user -u nikombela-newz`.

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

Every run also builds the reader site in `output/site`. It is the reader app from `web/`, with `data/editions.json` and one `data/<date>.json` for each digest. The site holds only digest data and never transcripts. The design is recorded in `DESIGN.md`.

To build the site again from the digests that you already have, at no cost:

```bash
npm run pages
```

To read it, run `npm run serve`. It serves the site at `http://localhost:8080`, and prints the address for phones on your local network. If a phone can't open it, the firewall is blocking port 8080. On Windows, set the network to Private (Settings, Network & internet, your connection, Network profile type) and allow Node.js when Windows asks. On Linux with ufw, run `sudo ufw allow 8080/tcp`. Do this only on a network you trust. The reader shows developing stories first, with one line per story. A story page opens the key points, and the reference details stay closed until you open them. Nothing on the site calls a model.

Earlier runs wrote `output/index.html` and `output/<date>.html`. These files are no longer used, and you can delete them.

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

To keep a run apart from the normal output, for example to try other settings, add `--root experiments/test`. Git ignores `experiments/`, so a test run does not get into a commit.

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

## Licence

The code is under the [MIT licence](LICENSE). The Geist fonts in `web/fonts/` are under the SIL Open Font License (`web/fonts/Geist-OFL.txt`).

The *Jornal da Noite* and everything in it belong to STV. This tool needs your own STV Play subscription. What it writes (`output/`, `work/` and `data/`) is for your own use. It is kept out of this repository, and you must not publish it without STV's permission.

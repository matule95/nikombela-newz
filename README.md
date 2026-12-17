# Nikombela Newz

Nikombela Newz makes a daily edition from one episode of the STV news programme *Jornal da Noite*. You read the edition on a reader site that is for phones first. It takes approximately two minutes to read.

The tool also writes two JSON files:

- A full record. For each story, it has a verbatim transcript, the information on the screen, web sources and a summary.
- A digest. It has a short version of each story.

All the text that the tool writes is in Portuguese. Transcripts and quotes stay in the language of each speaker.

## STV Play terms

Read the [STV Play terms](https://www.stvplay.co.mz/tos) before you use this tool. The terms (Acordo de Termos e Uso da STV Play, 13 February 2025) give a licence for personal and non-commercial use only.

Section 5.2 of the terms forbids these actions, unless the terms or STV permit them:

- Copy, store or archive a programme. You can download a programme only if STV Play gives a download function for it.
- Make derivative works of a programme, or modify, translate or adapt it.
- Use a programme for commercial, public or promotional purposes.
- Redistribute, retransmit or show a programme in public.

Section 6.4 forbids the extraction or reproduction of any part of the STV Play Service without written permission from STV.

This tool downloads episodes with ffmpeg, not with an STV Play download function. It also writes transcripts and summaries. Thus, use of the tool can be in conflict with sections 5.2 and 6.4, also when you keep the output for your own use only. Written permission from STV can permit these actions. Do not publish the output without that permission.

The tool does not bypass DRM or other protection. If an episode has DRM, the tool stops.

This project is independent. It has no connection with STV.

## How it works

| Step | What the step does | Tool |
|---|---|---|
| find | Finds the episode. People type the titles by hand, so this step accepts small differences in them. | Playwright with Edge or Chrome |
| download | Makes sure that the video has no DRM. Then it saves the video one time. | ffmpeg |
| hear | Transcribes the audio in 2-minute parts that overlap. Then it joins the parts word by word. | `google/gemini-3.7-flash` |
| see | Reads names, roles, headlines and tickers from the frames. It uses only the frames where the caption area changes. | `google/gemini-3.5-flash-lite` |
| storify | Identifies the speakers. Divides the show into stories. | `anthropic/claude-sonnet-5.5` |
| research | Searches the web for each story. | `perplexity/sonar` |
| summarise | Writes a summary of each story. Keeps only the sources about that story. | `anthropic/claude-sonnet-5.5` |
| digest | Writes the short version of each story. | `anthropic/claude-sonnet-5.5` |
| context | Links each story to earlier stories. Adds background to the digest. | `baai/bge-m3`, `anthropic/claude-haiku-5.5`, `anthropic/claude-sonnet-5.5` |
| page | Makes the reader site (`output/site`) from the digests. | Code only |

Claude does not change the transcript. Code puts the original text into the stories, so the text stays verbatim. In the digest, code compares each quote with the words of that speaker. If a quote is not the same word for word, code removes it.

## Installation

The tool operates on Windows and Linux. You must have:

- Node.js 22.13 or later.
- ffmpeg and ffprobe 5.1 or later on your PATH.
- Microsoft Edge or Google Chrome. The Chromium browser of Playwright cannot play the H.264 video.
- An STV Play subscription.
- An OpenRouter key.

| | Windows (PowerShell) | Linux (Debian or Ubuntu) |
|---|---|---|
| ffmpeg | `winget install Gyan.FFmpeg` | `sudo apt install ffmpeg` |
| Edge | Windows installs it | `npx playwright install msedge` |
| Chrome (in place of Edge) | `npx playwright install chrome` | `npx playwright install chrome` |

On other Linux systems, use the package manager of the system to install ffmpeg. Playwright can use Edge and Chrome on x64 Linux only.

Install the packages:

```bash
npm install
```

Copy `.env.example` to `.env`. Then add your `OPENROUTER_API_KEY` to `.env`:

```bash
cp .env.example .env              # Linux
Copy-Item .env.example .env       # Windows PowerShell
```

To use Chrome in place of Edge, add `BROWSER=chrome` to `.env`. If you change the browser, run `npm run login` again.

Sign in to STV Play one time:

```bash
npm run login
```

A browser window opens. Sign in, and the window closes automatically. The tool saves the session in `.auth/`. It does not keep your password.

The sign-in must have a screen. All the other commands operate without a window.

You cannot copy `.auth/` to a different computer, because the browser encrypts the saved session for each computer. To use your session on a server without a screen, move it with a file:

1. On the computer where you signed in, run `npm run login -- --export .auth/session.json`.
2. Copy `.auth/session.json` to the same folder on the server.
3. On the server, run `npm run login -- --import .auth/session.json`.
4. Delete `.auth/session.json` on the two computers. The file contains your session, so keep it as safe as a password.

If the import does not work, connect to the server with `ssh -X` or with a remote desktop, and run `npm run login` there.

## Operation

### Daily run

Each day, run this command to process all new episodes:

```bash
npm run daily
```

This command does these steps:

1. It runs the recent episodes that have gaps or failed stories again.
2. It runs each new episode, the oldest first. It runs a maximum of 7 episodes at one time.
3. It runs the context steps that it skipped again.
4. If the tool saved an older episode late, it makes the links again.

If a new episode fails, the later episodes wait for the next run. This keeps the history in the correct order. If an episode always fails, run a later date with `npm run news -- --date`.

Each run adds a line to `data/daily.log`. The line shows the cost of the run. If a step fails, the exit code is 1. If the account has no more credit, the run stops. The next run continues from that point.

### Automatic daily run

To run the tool automatically each morning, set a schedule. The tool does not set the schedule for you. The computer must be on. If the computer is off at the scheduled time, the run starts when the computer is on again.

On Windows, open PowerShell in the project folder. Then register a scheduled task. The task runs only while you are signed in.

```powershell
$action = New-ScheduledTaskAction -Execute "npm.cmd" -Argument "run daily" -WorkingDirectory (Get-Location).Path
$trigger = New-ScheduledTaskTrigger -Daily -At 07:00
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable
Register-ScheduledTask -TaskName "Nikombela Newz" -Action $action -Trigger $trigger -Settings $settings
```

On Linux, use a systemd user timer. Run these commands in the project folder. They write the two unit files with this folder and your current Node.js. Then they start the timer:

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

With `Persistent=true`, a missed run starts when the computer is on again. To let the timer run while you are signed out, run `sudo loginctl enable-linger $USER` one time. To see the runs, use `journalctl --user -u nikombela-newz`.

### Service on a server

`npm run service` starts one process that does two jobs:

- It serves the reader site, the same as `npm run serve`.
- It looks for a new episode every 30 minutes.

When the service starts, it makes the site from the digests. Then it does the first check. The next check starts 30 minutes after the last check stops, so two checks never run at the same time.

A check opens the STV Play list one time. If the latest episode already has a digest, the check stops and costs nothing. If it has no digest, the check runs the missing episodes in date order, and updates the site after each episode.

The service does not run episodes with gaps again, and it does not do the context steps that it skipped. To do these, stop the service and run `npm run daily`. Do not run `npm run daily` or `npm run news` while the service operates.

If an episode fails 3 times on one day (UTC), the service does not run it again until the next day. A check that finds nothing does not write to `data/daily.log`. The same failure is written one time only.

To run the service on a Linux server with systemd:

1. Copy the project to the server. Install it as in "Installation". Copy your `.env`, and copy `output/` and `data/` if you have digests.
2. Move your STV Play session to the server (see "Installation").
3. Write the unit file `/etc/systemd/system/nikombela-newz.service`. Change the paths to your project folder and to your Node.js:

```ini
[Unit]
Description=Nikombela Newz reader and episode checks
After=network-online.target
Wants=network-online.target

[Service]
WorkingDirectory=/home/nikombela-newz
Environment=PATH=/root/.nvm/versions/node/v22.24.0/bin:/usr/local/bin:/usr/bin:/bin
Environment=PORT=8887
Environment=HOST=0.0.0.0
ExecStart=/root/.nvm/versions/node/v22.24.0/bin/npm run service
Restart=on-failure
RestartSec=30
User=root

[Install]
WantedBy=multi-user.target
```

4. Start the service, and let it start each time the server starts:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now nikombela-newz
```

To control the service, use `sudo service nikombela-newz start`, `stop`, `restart` or `status`. To see the checks, use `journalctl -u nikombela-newz -f`.

With `HOST=0.0.0.0`, all the internet can open the site. Read "STV Play terms" before you do this.

To put a new version on the server, send the committed code from your computer. Then install the packages and start the service again. The `npm` on the server must be the one from the unit file:

```bash
git archive HEAD | ssh <server> "tar -x -C /home/nikombela-newz"
ssh <server> "cd /home/nikombela-newz && npm ci && sudo service nikombela-newz restart"
```

### Other commands

To run only the latest episode:

```bash
npm run news
```

To run a specific date:

```bash
npm run news -- --date 2026-10-31
```

To run a specific episode:

```bash
npm run news -- --url https://www.stvplay.co.mz/jornal-da-noite/season:3/videos/31-out-2026-3
```

To run an episode again from the start:

```bash
npm run news -- --date 2026-10-31 --force
```

To make a digest for an episode that you ran before, use this command. It does not use the video and does not download it again:

```bash
npm run digest -- --date 2026-10-31
```

### Reader site

Each run also makes the reader site in `output/site`. The site has the reader app from `web/`, `data/editions.json` and one `data/<date>.json` file for each digest. The site contains only digest data. It does not contain transcripts. `DESIGN.md` records the design.

To make the site again from your digests, run this command. It has no cost:

```bash
npm run pages
```

To read the site, run `npm run serve`. The site is then available at `http://localhost:8080`. The command also shows the address for phones on your local network.

If a phone cannot open the site, the firewall blocks port 8080. Do these steps only on a network that you trust:

- On Windows, set the network to Private (Settings, Network & internet, your connection, Network profile type). When Windows asks, give access to Node.js.
- On Linux with ufw, run `sudo ufw allow 8080/tcp`.

The reader first shows the stories that continue from earlier days. Each story has one line. A story page shows the key points. The reference details stay closed until you open them. The site does not use a model.

Earlier runs wrote `output/index.html` and `output/<date>.html`. The tool does not use these files now. You can delete them.

### Output files

The tool writes the full record to `output/<date>.json` and the digest to `output/<date>-digest.json`. Each file shows its cost. `run.steps` shows the cost of each step, with the calls, retries and tokens.

In the full record, `quality` shows the audio and visual gaps. `failed_stories` shows the stories that a model could not process. A failed story does not stop the run. The tool keeps the video, and the next run processes only that story again.

Each digest story has these fields: `in_brief`, a maximum of 5 `key_points`, `who`, `where`, `numbers`, a verbatim `quote`, `why_it_matters`, `what_next`, `extra_from_web`, `disputed` and `sources`. A story of 10 minutes or longer has a maximum of 10 key points. It also has a longer description of the position of each person. The digest does not contain ads and programme segments.

`to_verify` identifies a story that gives an old year as the current year. The cause can be a transcription error or old video. The check is limited, so it does not find all cases.

### Context

A story can continue or repeat earlier coverage. Then its digest entry also has `status`, `context`, `what_changed`, `timeline` and `related`. These fields stay empty if no story is strongly related. Each link must have quoted evidence from the two stories. The tool shows a related story only if the similarity is 0.55 or more.

`also_in_episode` points to a very similar story in the same episode. Usually, this is a debate and the report that the debate is about.

The tool keeps the stories in `data/news.db`. It also records the rejected links there. If this step fails, the run shows `Context skipped`, and the digest does not change.

To add context to a saved digest:

```bash
npm run context -- --date 2026-10-31
```

A story links only to earlier stories. If you run an older episode manually, make the database again in date order. `npm run daily` does this automatically:

```bash
npm run context -- --rebuild
```

### If a run fails

If a run fails, run the same command again. If a newer episode is available, use `--date`. The tool saves the finished work in `work/<date>/`, so you do not pay two times.

After a run without problems, the tool deletes the video and audio files. If a run has gaps, the tool tells you and keeps the video. Run the same command again to process the gaps again.

If two episodes have the same date, `--date` selects the longest episode. To run the other episode, use `--url`. The tool writes it to a different file: `output/<date>-<slug>.json`.

If the tool tells you that you are signed out, run `npm run login` again.

## Configuration

Set these variables in `.env`:

| Variable | Default |
|---|---|
| `OPENROUTER_API_KEY` | Necessary |
| `SUMMARY_LANGUAGE` | `Portuguese, as written in Mozambique` |
| `MODEL_HEAR` | `google/gemini-3.7-flash` |
| `MODEL_HEAR_FALLBACK` | `google/gemini-3.5-flash` |
| `FRAME_FILTER` | `caption-band` (or `all` to send all frames) |
| `MODEL_SEE` | `google/gemini-3.5-flash-lite` |
| `MODEL_STORIFY` | `anthropic/claude-sonnet-5.5` |
| `MODEL_RESEARCH` | `perplexity/sonar` |
| `MODEL_SUMMARISE` | `anthropic/claude-sonnet-5.5` |
| `MODEL_DIGEST` | `anthropic/claude-sonnet-5.5` |
| `MODEL_EMBED` | `baai/bge-m3` |
| `MODEL_LINK` | `anthropic/claude-haiku-5.5` |
| `MODEL_CONTEXT` | `anthropic/claude-sonnet-5.5` |
| `PORT` | `8080` (the port of `npm run serve` and `npm run service`) |
| `HOST` | `127.0.0.1` (`npm run service` only; `0.0.0.0` opens the site to all networks) |
| `CHECK_INTERVAL_MINUTES` | `30` (`npm run service` only) |

To keep a run separate from the usual output, add `--root experiments/test`. For example, do this to test different settings. Git ignores `experiments/`, so a test run does not go into a commit.

The pipeline does not have its own cost limit. The limit of your OpenRouter key and your account balance still apply. A one-hour episode costs approximately $1.15.

## Development

To run the tests:

```bash
npm test
```

To do a type check:

```bash
npm run typecheck
```

## Status

The tool processed episodes of 42, 60 and 92 minutes from start to end. A long analysis in the studio is one story, with a longer digest entry.

## Licence

The code has the [MIT licence](LICENSE). The Geist fonts in `web/fonts/` have the SIL Open Font License (`web/fonts/Geist-OFL.txt`).

*Jornal da Noite* and all its content belong to STV. To use this tool, you must have your own STV Play subscription. The tool output (`output/`, `work/` and `data/`) is for your own use only. This repository does not contain it. Do not publish it without permission from STV.

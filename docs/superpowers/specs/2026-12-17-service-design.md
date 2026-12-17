# Service: one process that serves the reader and checks for new episodes

Date: 2026-12-17. Status: approved.

## Intent

The digest must be on the reader site soon after STV publishes an episode, without a manual step. One long-running process does two jobs: it serves the reader site, and every 30 minutes it checks for a new *Jornal da Noite* episode. If the latest episode already has a digest, the check does nothing. If not, the check makes the digest and updates the site.

This is a proof of concept on the user's VPS (`ssh stickers`), on port 8887, with the existing digests copied there. The user set the STV rights question aside for the proof of concept.

## Goals

- `npm run service` starts one process that serves the site and checks for episodes.
- A check is cheap when there is nothing new: one visit to the STV Play show page, no model calls.
- The site on the VPS starts with all existing digests.
- The service starts when the VPS starts and starts again after a crash.

## Non-goals

- No retries of episodes with gaps, and no catch-up of skipped context steps. `npm run daily` stays for that, run by hand.
- No public launch, no domain, no HTTPS. That waits for STV permission.
- No change to the reader app.

## Anti-goals

- Two checks at the same time (two paid runs of one episode).
- Paying again and again for an episode that always fails.
- A daily.log with a line every 30 minutes.
- Changes to the other services on the VPS (its Chrome, its Node, its ports).

## Approaches

1. **One process, loop and server together (picked).** `src/service.ts` starts the reader server from `serve.ts` and runs a check loop that reuses `runDaily` in a new service mode. One unit, one log, one thing to restart.
2. Two units: `npm run serve` as a service, and a systemd timer every 30 minutes that runs a check command. Rejected: the user asked for one service, and a timer can start a check while a one-hour run continues.
3. Docker container. Rejected: the pipeline needs a real Edge with a saved session and a headed sign-in, which is harder in a container, and nothing else in the project uses Docker.

## Design

**Check (service mode of `daily()`).**

- No retries of kept-video episodes at the start.
- Search the listing as `daily()` does now. Take the latest listed date on or before today. If it already has a digest, stop: the result is "idle", and nothing runs.
- Otherwise run the missing dates in date order, as `daily()` does now (a maximum of 7; a failure stops the later dates). `run()` already writes the site after each episode.
- No context catch-up loop.
- Rebuild the links when an episode was saved behind the newest one, as now.
- A date that failed 3 times on the current day is not run again until the next day. The check notes it and stops there, so later dates wait.

**Loop.**

- The first check runs at start. The next check starts `CHECK_INTERVAL_MINUTES` (default 30) after the last one ends, so checks never overlap.
- A check that throws does not stop the loop or the server.
- `data/daily.log` gets a line only when a check ran an episode, rebuilt, or failed. The same failure text on consecutive checks is written one time. Each check writes one short line to stdout (the journal).

**Server.**

- The same file rules as `npm run serve` (`createSiteServer`).
- `PORT` (default 8080) and `HOST` (default 127.0.0.1). On the VPS: `PORT=8887`, `HOST=0.0.0.0`.

**VPS setup.**

- Code in `/home/nikombela-newz`, copied with `git archive HEAD` over SSH. `npm ci` there.
- Node 22 LTS through the nvm that is already on the VPS, referenced by its full path in the unit, as the other units do.
- Microsoft Edge through `npx playwright install msedge`. The old system Chrome stays as it is.
- `.env` copied from this computer. `output/` and `data/` copied. `work/` not copied.
- Sign-in: `npm run login` needs a window. Done once by the user over a forwarded display; the builder gives the steps.
- Unit `/etc/systemd/system/nikombela-newz.service`: `User=root` like the other units, `Restart=on-failure`, `EnvironmentFile` for `PORT` and `HOST`, `WantedBy=multi-user.target`. Controlled with `sudo service nikombela-newz start|stop|status`.
- README: a new section for the service and the VPS.

## Left to the builder

- The names of the new option and fields in `daily()`.
- How the failure count is kept (in memory is enough; a restart resets it).
- No lock against a manual `npm run daily` on the VPS: the README says to stop the service first.

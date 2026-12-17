// npm run service: one process that serves the reader site and checks for a new episode every
// CHECK_INTERVAL_MINUTES (30). A check does nothing when the latest listed episode already has a digest.
import { existsSync } from "node:fs";
import { appendFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { withBrowser } from "./browser.js";
import { describeFailure, realDeps, runDaily } from "./cli.js";
import { type DailyResult, MAX_FAILURES_PER_DAY } from "./daily.js";
import { createSiteServer } from "./serve.js";
import { buildSite } from "./site.js";
import { findMissing } from "./steps/find.js";

export interface ServiceDeps {
  check: (opts: {
    blocked: (date: string) => boolean;
    record: (line: string, result: DailyResult) => Promise<void>;
  }) => Promise<boolean>;
  today: () => string;
  appendLog: (line: string) => Promise<void>;
  log: (line: string) => void;
}

export function createService(deps: ServiceDeps): { tick: () => Promise<void> } {
  // Failures per date, keyed by day, so a date that keeps failing stops costing money until tomorrow.
  const failures = new Map<string, number>();
  const key = (date: string) => `${deps.today()}|${date}`;
  // The last failure written to daily.log. The same failure again is not written again.
  let lastFailure: string | null = null;

  const keep = async (line: string, failure: string | null) => {
    if (failure !== null && failure === lastFailure) return;
    lastFailure = failure;
    await deps.appendLog(line);
  };

  const record = async (line: string, result: DailyResult) => {
    for (const date of result.failed) failures.set(key(date), (failures.get(key(date)) ?? 0) + 1);
    // Any check that ends well closes the last failure, so the same failure later is written again.
    if (result.ok) lastFailure = null;
    if (result.idle) {
      deps.log("Check: no new episode.");
      return;
    }
    deps.log(line);
    const worked = result.added.length + result.retried.length + result.caughtUp.length > 0 || result.rebuilt;
    if (!result.ok) await keep(line, result.errors.join(" | "));
    else if (worked) await keep(line, null);
  };

  const tick = async () => {
    try {
      await deps.check({ blocked: (date) => (failures.get(key(date)) ?? 0) >= MAX_FAILURES_PER_DAY, record });
    } catch (error) {
      const message = describeFailure(error).replace(/\s+/g, " ");
      deps.log(`Check failed: ${message}`);
      try {
        await keep(`${new Date().toISOString()} failed ${message}`, message);
      } catch (logError) {
        deps.log(`The daily log could not be written: ${describeFailure(logError)}`);
      }
    }
  };
  return { tick };
}

// The next check starts intervalMs after the last one ends, so two checks never overlap.
export async function runLoop(
  tick: () => Promise<void>,
  intervalMs: number,
  sleep: (ms: number) => Promise<void>,
  stopped: () => boolean,
): Promise<void> {
  while (!stopped()) {
    await tick();
    await sleep(intervalMs);
  }
}

function positive(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} must be a positive number, not "${value}".`);
  return n;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const port = positive(process.env.PORT, 8080, "PORT");
  const host = process.env.HOST?.trim() || "127.0.0.1";
  const minutes = positive(process.env.CHECK_INTERVAL_MINUTES, 30, "CHECK_INTERVAL_MINUTES");
  const root = ".";

  // The site must exist before the first request, also on a new server.
  await buildSite(root, { log: console.log });
  const server = createSiteServer(join(root, "output", "site"));
  server.listen(port, host, () => console.log(`Serving the reader at http://${host}:${port}`));

  // Stop at once: a check that runs is stopped with the process, and its checkpoints keep the finished steps.
  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.on(signal, () => {
      console.log(`Stopping (${signal}).`);
      server.close();
      process.exit(0);
    });
  }

  const search = (after: string | null) => withBrowser((page) => findMissing(page, after));
  const service = createService({
    check: (opts) => runDaily(root, { ...realDeps, findMissing: search }, { service: { blocked: opts.blocked }, record: opts.record }),
    today: () => new Date().toISOString().slice(0, 10),
    appendLog: async (line) => {
      await mkdir(join(root, "data"), { recursive: true });
      await appendFile(join(root, "data", "daily.log"), `${line}\n`);
    },
    log: (line) => console.log(line),
  });
  console.log(`Checking for a new episode every ${minutes} minutes.`);
  await runLoop(service.tick, minutes * 60_000, (ms) => delay(ms), () => false);
}

import { daysBefore } from "./store.js";

export const RETRY_DAYS = 3;
export const MAX_CATCH_UP = 7;

const DATE_ID = /^\d{4}-\d{2}-\d{2}$/;

export interface DailyDeps {
  today: string;
  digestIds: () => Promise<string[]>;
  storedEpisodes: () => string[];
  keptVideo: (id: string) => boolean;
  // A digest with no news or sports has nothing to store, so it never counts as missing.
  needsContext: (id: string) => Promise<boolean>;
  findMissing: (after: string | null) => Promise<string[]>;
  runEpisode: (date: string) => Promise<void>;
  applyContext: (id: string) => Promise<void>;
  rebuild: () => Promise<void>;
  describe: (error: unknown) => string;
  log: (line: string) => void;
}

export interface DailyResult {
  ok: boolean;
  retried: string[];
  added: string[];
  caughtUp: string[];
  rebuilt: boolean;
  errors: string[];
}

export async function daily(deps: DailyDeps): Promise<DailyResult> {
  const result: DailyResult = { ok: true, retried: [], added: [], caughtUp: [], rebuilt: false, errors: [] };
  const fail = (what: string, error: unknown) => result.errors.push(`${what}: ${deps.describe(error)}`);
  const newestStored = deps.storedEpisodes().at(-1) ?? "";
  const dates = (await deps.digestIds()).filter((id) => DATE_ID.test(id));

  const retryFrom = daysBefore(deps.today, RETRY_DAYS);
  for (const date of dates.filter(deps.keptVideo)) {
    if (date < retryFrom) {
      deps.log(`${date} still has gaps or failed stories, and is too old to retry.`);
      continue;
    }
    try {
      await deps.runEpisode(date);
      result.retried.push(date);
    } catch (error) {
      fail(date, error);
    }
  }

  let missing: string[] = [];
  try {
    missing = await deps.findMissing(dates.at(-1) ?? null);
  } catch (error) {
    fail("search", error);
  }
  if (missing.length > MAX_CATCH_UP) {
    deps.log(`${missing.length - MAX_CATCH_UP} more episodes will run next time.`);
  }
  for (const date of missing.slice(0, MAX_CATCH_UP)) {
    try {
      await deps.runEpisode(date);
      result.added.push(date);
    } catch (error) {
      // A story only links to earlier ones, so later dates must wait for this one.
      fail(date, error);
      break;
    }
  }

  const stored = new Set(deps.storedEpisodes());
  for (const id of (await deps.digestIds()).filter((digest) => !stored.has(digest))) {
    if (!(await deps.needsContext(id))) continue;
    try {
      await deps.applyContext(id);
    } catch (error) {
      fail(id, error);
      continue;
    }
    if (deps.storedEpisodes().includes(id)) result.caughtUp.push(id);
    else result.errors.push(`${id}: context is still missing.`);
  }

  // Anything saved behind the newest episode could have been linked by later stories.
  if ([...result.retried, ...result.added, ...result.caughtUp].some((id) => id < newestStored)) {
    try {
      await deps.rebuild();
      result.rebuilt = true;
    } catch (error) {
      fail("rebuild", error);
    }
  }

  result.ok = result.errors.length === 0;
  return result;
}

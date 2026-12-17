import { daysBefore } from "./store.js";

export const RETRY_DAYS = 3;
export const MAX_CATCH_UP = 7;
export const MAX_FAILURES_PER_DAY = 3;
// STV sometimes lists a day after the one that followed it.
const LATE_LISTING_DAYS = 3;

const DATE_ID = /^\d{4}-\d{2}-\d{2}$/;

export interface DailyDeps {
  today: string;
  digestIds: () => Promise<string[]>;
  storedEpisodes: () => string[];
  keptVideo: (id: string) => boolean;
  // False for a digest with its context, and for one with no news or sports to link.
  needsContext: (id: string) => Promise<boolean>;
  findMissing: (after: string | null) => Promise<string[]>;
  runEpisode: (date: string) => Promise<void>;
  applyContext: (id: string) => Promise<void>;
  rebuild: () => Promise<void>;
  outOfCredit: (error: unknown) => boolean;
  describe: (error: unknown) => string;
  log: (line: string) => void;
  // Service mode: the 30-minute check. No retries and no context catch-up, and nothing at all
  // when the latest listed episode already has a digest. A blocked date waits for the next day.
  service?: { blocked: (date: string) => boolean };
}

export interface DailyResult {
  ok: boolean;
  retried: string[];
  added: string[];
  caughtUp: string[];
  rebuilt: boolean;
  notes: string[];
  errors: string[];
  // Service mode only: the latest listed episode already had a digest, so nothing ran.
  idle: boolean;
  // Dates whose episode run threw.
  failed: string[];
}

export async function daily(deps: DailyDeps): Promise<DailyResult> {
  const result: DailyResult = {
    ok: true,
    retried: [],
    added: [],
    caughtUp: [],
    rebuilt: false,
    notes: [],
    errors: [],
    idle: false,
    failed: [],
  };
  let needsRebuild = false;
  let stopped = false;

  const note = (line: string) => {
    deps.log(line);
    result.notes.push(line);
  };
  const fail = (what: string, error: unknown) => {
    result.errors.push(`${what}: ${deps.describe(error)}`);
    stopped ||= deps.outOfCredit(error);
  };
  // Anything saved behind the newest episode could have been linked by later stories.
  const save = async (id: string, work: () => Promise<void>) => {
    const late = id < (deps.storedEpisodes().at(-1) ?? "");
    await work();
    needsRebuild ||= late;
  };
  const finished = () => {
    result.ok = result.errors.length === 0;
    return result;
  };

  const dates = (await deps.digestIds()).filter((id) => DATE_ID.test(id));

  const retryFrom = daysBefore(deps.today, RETRY_DAYS);
  for (const date of deps.service ? [] : dates.filter(deps.keptVideo)) {
    if (date < retryFrom) {
      note(`${date} still has gaps or failed stories, and is too old to retry.`);
      continue;
    }
    try {
      await save(date, () => deps.runEpisode(date));
      result.retried.push(date);
      if (deps.keptVideo(date)) note(`${date} still has gaps or failed stories, and will be retried.`);
    } catch (error) {
      result.failed.push(date);
      fail(date, error);
      if (stopped) return finished();
    }
  }

  let listed: string[] = [];
  try {
    const newest = dates.at(-1);
    listed = await deps.findMissing(newest ? daysBefore(newest, LATE_LISTING_DAYS) : null);
  } catch (error) {
    fail("search", error);
    if (stopped) return finished();
  }
  const first = dates[0] ?? "";
  const ahead = listed.filter((date) => date > deps.today);
  if (ahead.length > 0) note(`Ignored dates after today, probably typing errors: ${ahead.join(", ")}.`);
  if (deps.service && result.errors.length === 0) {
    const latest = listed.filter((date) => date <= deps.today).at(-1);
    if (latest === undefined || dates.includes(latest)) {
      result.idle = true;
      return finished();
    }
  }
  const missing = listed.filter((date) => date > first && date <= deps.today && !dates.includes(date));
  if (missing.length > MAX_CATCH_UP) note(`${missing.length - MAX_CATCH_UP} more episodes will run next time.`);
  for (const date of missing.slice(0, MAX_CATCH_UP)) {
    if (deps.service?.blocked(date)) {
      note(`${date} failed ${MAX_FAILURES_PER_DAY} times today; it runs again tomorrow.`);
      break;
    }
    try {
      await save(date, () => deps.runEpisode(date));
      result.added.push(date);
      if (deps.keptVideo(date)) note(`${date} finished with gaps or failed stories, and will be retried.`);
    } catch (error) {
      // A story only links to earlier ones, so later dates must wait for this one.
      result.failed.push(date);
      fail(date, error);
      break;
    }
  }
  if (stopped) return finished();

  for (const id of deps.service ? [] : await deps.digestIds()) {
    try {
      if (!(await deps.needsContext(id))) continue;
    } catch (error) {
      fail(id, error);
      continue;
    }
    try {
      await save(id, () => deps.applyContext(id));
    } catch (error) {
      fail(id, error);
      break;
    }
    if (await deps.needsContext(id)) {
      result.errors.push(`${id}: context is still missing.`);
      break;
    }
    result.caughtUp.push(id);
  }
  if (stopped) return finished();

  if (needsRebuild) {
    try {
      await deps.rebuild();
      result.rebuilt = true;
    } catch (error) {
      fail("rebuild", error);
    }
  }
  return finished();
}

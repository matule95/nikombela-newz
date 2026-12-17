import { beforeEach, expect, test, vi } from "vitest";
import { daily, type DailyDeps } from "../src/daily.js";

let calls: string[];
let lines: string[];
let deps: DailyDeps;
beforeEach(() => {
  calls = [];
  lines = [];
  deps = {
    today: "2026-11-03",
    digestIds: async () => [],
    storedEpisodes: () => [],
    keptVideo: () => false,
    needsContext: async (id) => !deps.storedEpisodes().includes(id),
    outOfCredit: () => false,
    findMissing: vi.fn(async () => []),
    runEpisode: async (date) => void calls.push(`run ${date}`),
    applyContext: async (id) => void calls.push(`context ${id}`),
    rebuild: async () => void calls.push("rebuild"),
    describe: (error) => (error instanceof Error ? error.message : String(error)),
    log: (line) => void lines.push(line),
  };
});

const failOn = (bad: string) => async (date: string) => {
  calls.push(`run ${date}`);
  if (date === bad) throw new Error("download failed");
};
const dates = (n: number) => Array.from({ length: n }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);

test("new dates run oldest first, then nothing else", async () => {
  deps.digestIds = async () => ["2026-10-31"];
  deps.storedEpisodes = () => ["2026-10-31"];
  deps.findMissing = async () => ["2026-11-01", "2026-11-02"];
  const result = await daily(deps);
  expect(calls).toEqual(["run 2026-11-01", "run 2026-11-02"]);
  expect(result).toMatchObject({ ok: true, added: ["2026-11-01", "2026-11-02"], rebuilt: false });
});

test("the search looks 3 days back from the newest digest", async () => {
  deps.digestIds = async () => ["2026-10-30", "2026-10-31"];
  deps.storedEpisodes = () => ["2026-10-30", "2026-10-31"];
  await daily(deps);
  expect(deps.findMissing).toHaveBeenCalledWith("2026-10-28");
});

test("no digests yet means only the latest episode", async () => {
  await daily(deps);
  expect(deps.findMissing).toHaveBeenCalledWith(null);
});

test("nothing new is a success", async () => {
  expect((await daily(deps)).ok).toBe(true);
  expect(calls).toEqual([]);
});

test("at most 7 episodes run, and the rest are noted", async () => {
  deps.today = "2026-11-30";
  deps.findMissing = async () => dates(9);
  const result = await daily(deps);
  expect(result.added).toHaveLength(7);
  expect(result.notes.join()).toMatch(/2 more/);
});

test("a failed new date stops the later ones", async () => {
  deps.findMissing = async () => ["2026-11-01", "2026-11-02"];
  deps.runEpisode = failOn("2026-11-01");
  const result = await daily(deps);
  expect(calls).not.toContain("run 2026-11-02");
  expect(result.ok).toBe(false);
  expect(result.errors[0]).toMatch(/2026-11-01/);
});

test("kept videos from the last 3 days are retried first", async () => {
  deps.digestIds = async () => ["2026-10-30", "2026-10-31", "2026-11-02"];
  deps.storedEpisodes = () => ["2026-10-30", "2026-10-31", "2026-11-02"];
  deps.keptVideo = (id) => id !== "2026-11-02";
  deps.findMissing = async () => ["2026-11-03"];
  const result = await daily(deps);
  expect(calls.slice(0, 2)).toEqual(["run 2026-10-31", "run 2026-11-03"]);
  expect(calls).not.toContain("run 2026-10-30");
  expect(result.retried).toEqual(["2026-10-31"]);
  expect(result.notes.join()).toMatch(/2026-10-30.*too old/);
});

test("a failed retry doesn't stop new dates", async () => {
  deps.digestIds = async () => ["2026-11-02"];
  deps.storedEpisodes = () => ["2026-11-02"];
  deps.keptVideo = () => true;
  deps.runEpisode = failOn("2026-11-02");
  deps.findMissing = async () => ["2026-11-03"];
  const result = await daily(deps);
  expect(calls).toContain("run 2026-11-03");
  expect(result).toMatchObject({ ok: false, retried: [] });
});

test("a digest with no stored stories gets context", async () => {
  const stored = new Set(["2026-10-31"]);
  deps.digestIds = async () => ["2026-10-31", "2026-11-01"];
  deps.storedEpisodes = () => [...stored].sort();
  deps.applyContext = async (id) => {
    calls.push(`context ${id}`);
    stored.add(id);
  };
  const result = await daily(deps);
  expect(result).toMatchObject({ ok: true, caughtUp: ["2026-11-01"], rebuilt: false });
});

test("a new episode whose context was skipped is tried again in the same run", async () => {
  let saved: string[] = [];
  deps.digestIds = async () => saved;
  deps.findMissing = async () => ["2026-11-01"];
  deps.runEpisode = async (date) => void (saved = [date]);
  await daily(deps);
  expect(calls).toEqual(["context 2026-11-01"]);
});

test("context still missing afterwards is a failure", async () => {
  deps.digestIds = async () => ["2026-11-01"];
  const result = await daily(deps);
  expect(result.ok).toBe(false);
  expect(result.errors[0]).toMatch(/2026-11-01/);
});

test("a digest with nothing to link never counts as missing", async () => {
  deps.digestIds = async () => ["2026-11-01"];
  deps.needsContext = async () => false;
  expect(await daily(deps)).toMatchObject({ ok: true, caughtUp: [] });
  expect(calls).toEqual([]);
});

const olderEpisodeCaughtUp = () => {
  const stored = new Set(["2026-11-01"]);
  deps.digestIds = async () => ["2026-10-31", "2026-11-01"];
  deps.storedEpisodes = () => [...stored].sort();
  deps.applyContext = async (id) => {
    calls.push(`context ${id}`);
    stored.add(id);
  };
};

test("saving an episode older than the newest stored triggers one rebuild", async () => {
  olderEpisodeCaughtUp();
  const result = await daily(deps);
  expect(calls.at(-1)).toBe("rebuild");
  expect(calls.filter((c) => c === "rebuild")).toHaveLength(1);
  expect(result.rebuilt).toBe(true);
});

test("retrying an older episode triggers a rebuild", async () => {
  deps.digestIds = async () => ["2026-11-01", "2026-11-02"];
  deps.storedEpisodes = () => ["2026-11-01", "2026-11-02"];
  deps.keptVideo = (id) => id === "2026-11-01";
  expect((await daily(deps)).rebuilt).toBe(true);
});

test("a new episode at the end doesn't trigger a rebuild", async () => {
  deps.digestIds = async () => ["2026-11-01"];
  deps.storedEpisodes = () => ["2026-11-01"];
  deps.findMissing = async () => ["2026-11-02"];
  expect((await daily(deps)).rebuilt).toBe(false);
});

test("a failed rebuild is a failure", async () => {
  olderEpisodeCaughtUp();
  deps.rebuild = async () => {
    throw new Error("disk full");
  };
  const result = await daily(deps);
  expect(result).toMatchObject({ ok: false, rebuilt: false });
  expect(result.errors.join()).toMatch(/disk full/);
});

test("a failed search still runs context catch-up", async () => {
  deps.digestIds = async () => ["2026-11-01"];
  deps.findMissing = async () => {
    throw new Error("Not signed in");
  };
  const result = await daily(deps);
  expect(calls).toContain("context 2026-11-01");
  expect(result.ok).toBe(false);
  expect(result.errors.join()).toMatch(/signed in/i);
});

test("secondary episodes are ignored for dates but still get context", async () => {
  deps.digestIds = async () => ["2026-10-31", "2026-10-31-31-out-2026-3"];
  deps.storedEpisodes = () => ["2026-10-31"];
  deps.keptVideo = () => true;
  deps.today = "2026-11-01";
  await daily(deps);
  expect(deps.findMissing).toHaveBeenCalledWith("2026-10-28");
  expect(calls).toContain("context 2026-10-31-31-out-2026-3");
  expect(calls).not.toContain("run 2026-10-31-31-out-2026-3");
});

// Episodes that really land in storage, so the order of saves matters.
function stateful(digests: string[], stored: string[]) {
  const saved = new Set(stored);
  const ids = new Set(digests);
  deps.digestIds = async () => [...ids].sort();
  deps.storedEpisodes = () => [...saved].sort();
  deps.runEpisode = async (date) => {
    calls.push(`run ${date}`);
    ids.add(date);
    saved.add(date);
  };
  deps.applyContext = async (id) => {
    calls.push(`context ${id}`);
    saved.add(id);
  };
}

test("context that comes back after a newer episode ran still triggers a rebuild", async () => {
  stateful(["2026-11-01", "2026-11-02"], ["2026-11-01"]);
  deps.today = "2026-11-04";
  deps.findMissing = async () => ["2026-11-03"];
  const result = await daily(deps);
  expect(calls).toEqual(["run 2026-11-03", "context 2026-11-02", "rebuild"]);
  expect(result.rebuilt).toBe(true);
});

test("catching up several episodes in order needs no rebuild", async () => {
  stateful(["2026-10-30", "2026-10-31", "2026-11-01"], []);
  expect((await daily(deps)).rebuilt).toBe(false);
});

test("a stored episode whose context was skipped gets it again", async () => {
  stateful(["2026-11-01"], ["2026-11-01"]);
  let skipped = true;
  deps.needsContext = async () => skipped;
  deps.applyContext = async (id) => {
    calls.push(`context ${id}`);
    skipped = false;
  };
  expect(await daily(deps)).toMatchObject({ ok: true, caughtUp: ["2026-11-01"] });
});

test("a failed catch-up stops the later ones, and gives its reason", async () => {
  stateful(["2026-10-31", "2026-11-01"], []);
  deps.applyContext = async (id) => {
    calls.push(`context ${id}`);
    throw new Error("Context skipped: limit reached");
  };
  const result = await daily(deps);
  expect(calls).toEqual(["context 2026-10-31"]);
  expect(result.errors.join()).toMatch(/limit reached/);
});

test("running out of credit on a retry stops everything else", async () => {
  stateful(["2026-11-01", "2026-11-02"], ["2026-11-01"]);
  deps.keptVideo = (id) => id === "2026-11-02";
  deps.outOfCredit = () => true;
  deps.runEpisode = async (date) => {
    calls.push(`run ${date}`);
    throw new Error("limit");
  };
  deps.findMissing = vi.fn(async () => ["2026-11-03"]);
  const result = await daily(deps);
  expect(calls).toEqual(["run 2026-11-02"]);
  expect(deps.findMissing).not.toHaveBeenCalled();
  expect(result.ok).toBe(false);
});

test("running out of credit on a new episode skips catch-up and rebuild", async () => {
  stateful(["2026-10-31"], []);
  deps.outOfCredit = () => true;
  deps.findMissing = async () => ["2026-11-01"];
  deps.runEpisode = failOn("2026-11-01");
  await daily(deps);
  expect(calls).toEqual(["run 2026-11-01"]);
});

test("an episode that finishes with gaps is noted", async () => {
  stateful([], []);
  deps.findMissing = async () => ["2026-11-01"];
  deps.keptVideo = () => true;
  const result = await daily(deps);
  expect(result.notes.join()).toMatch(/2026-11-01.*retried/);
});

test("an unreadable digest is an error for that day and doesn't stop the run", async () => {
  stateful(["2026-10-31", "2026-11-01"], []);
  deps.needsContext = async (id) => {
    if (id === "2026-10-31") throw new Error("bad file");
    return true;
  };
  const result = await daily(deps);
  expect(calls).toContain("context 2026-11-01");
  expect(result.errors.join()).toMatch(/bad file/);
});

test("a date after today is ignored and noted", async () => {
  stateful(["2026-11-01"], ["2026-11-01"]);
  deps.findMissing = async () => ["2026-11-02", "2026-11-12"];
  const result = await daily(deps);
  expect(result.added).toEqual(["2026-11-02"]);
  expect(result.notes.join()).toMatch(/2026-11-12/);
});

test("an episode listed after a newer one still runs, and triggers a rebuild", async () => {
  stateful(["2026-10-31", "2026-11-03"], ["2026-10-31", "2026-11-03"]);
  deps.today = "2026-11-04";
  deps.findMissing = async () => ["2026-11-01", "2026-11-03"];
  const result = await daily(deps);
  expect(calls).toEqual(["run 2026-11-01", "rebuild"]);
  expect(result.rebuilt).toBe(true);
});

test("dates older than the first digest are never fetched", async () => {
  stateful(["2026-11-01"], ["2026-11-01"]);
  deps.findMissing = async () => ["2026-10-30", "2026-10-31", "2026-11-01"];
  expect((await daily(deps)).added).toEqual([]);
});

test("a failed episode is named in failed", async () => {
  deps.findMissing = async () => ["2026-11-01"];
  deps.runEpisode = failOn("2026-11-01");
  expect((await daily(deps)).failed).toEqual(["2026-11-01"]);
});

test("service mode: the latest date with a digest means nothing runs", async () => {
  deps.service = { blocked: () => false };
  deps.digestIds = async () => ["2026-11-01", "2026-11-02"];
  deps.storedEpisodes = () => ["2026-11-01", "2026-11-02"];
  deps.keptVideo = () => true;
  deps.findMissing = async () => ["2026-10-31", "2026-11-02"];
  const result = await daily(deps);
  expect(calls).toEqual([]);
  expect(result).toMatchObject({ ok: true, idle: true });
});

test("service mode: no retries and no context catch-up", async () => {
  deps.service = { blocked: () => false };
  deps.digestIds = async () => ["2026-11-01"];
  deps.keptVideo = () => true;
  deps.needsContext = async () => true;
  deps.findMissing = async () => ["2026-11-02"];
  const result = await daily(deps);
  expect(calls).toEqual(["run 2026-11-02"]);
  expect(result.idle).toBe(false);
});

test("service mode: missing dates run oldest first", async () => {
  deps.service = { blocked: () => false };
  deps.digestIds = async () => ["2026-10-31"];
  deps.storedEpisodes = () => ["2026-10-31"];
  deps.findMissing = async () => ["2026-11-01", "2026-11-02"];
  await daily(deps);
  expect(calls).toEqual(["run 2026-11-01", "run 2026-11-02"]);
});

test("service mode: a blocked date stops the check, and later dates wait", async () => {
  deps.service = { blocked: (date) => date === "2026-11-01" };
  deps.findMissing = async () => ["2026-11-01", "2026-11-02"];
  const result = await daily(deps);
  expect(calls).toEqual([]);
  expect(result.notes.join()).toMatch(/2026-11-01.*tomorrow/);
  expect(result.ok).toBe(true);
});

test("service mode: only dates after today listed is idle", async () => {
  deps.service = { blocked: () => false };
  deps.findMissing = async () => ["2026-11-30"];
  const result = await daily(deps);
  expect(calls).toEqual([]);
  expect(result.idle).toBe(true);
});

test("service mode: out of credit stops the check", async () => {
  deps.service = { blocked: () => false };
  deps.findMissing = async () => ["2026-11-01", "2026-11-02"];
  deps.runEpisode = failOn("2026-11-01");
  deps.outOfCredit = () => true;
  const result = await daily(deps);
  expect(calls).toEqual(["run 2026-11-01"]);
  expect(result.ok).toBe(false);
});

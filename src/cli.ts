import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, mkdir, readdir, readFile, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs as parseFlags } from "node:util";
import { z } from "zod";
import { withBrowser } from "./browser.js";
import { Checkpoint } from "./checkpoint.js";
import { type Config, loadConfig } from "./config.js";
import { daily, type DailyResult } from "./daily.js";
import type { Selection } from "./dates.js";
import { readingMinutes, renderEdition, renderIndex } from "./edition.js";
import { checkTools } from "./ffmpeg.js";
import { AccountLimitError, CostLedger, OpenRouter } from "./openrouter.js";
import { EpisodeDigest, EpisodeOutput, type StepCost, Story } from "./schema.js";
import { contextEpisode, LINKED } from "./steps/context.js";
import { digestEpisode } from "./steps/digest.js";
import { downloadEpisode } from "./steps/download.js";
import { findEpisode, findMissing } from "./steps/find.js";
import { hear } from "./steps/hear.js";
import { buildOutput, cleanupMedia, writeOutput, writeText } from "./steps/output.js";
import { researchStories } from "./steps/research.js";
import { see } from "./steps/see.js";
import { type BuiltStory, storify } from "./steps/storify.js";
import { summariseStories } from "./steps/summarise.js";
import { Store } from "./store.js";

const SITE_HOST = "www.stvplay.co.mz";
const KEPT_ON_FORCE = "video.mp4";
const STORIFY_INPUT = "storify-input";
const DIGEST_DIR = "digest";
const CONTEXT_DIR = "context";
const DIGEST_SUFFIX = "-digest.json";
const CONTEXT_SKIPPED = "Context skipped:";
const STORY_DEPENDENT = ["research", "summary", DIGEST_DIR];
const BuiltStories = z.array(Story.omit({ research: true, summary: true, summary_basis: true }));

export interface Options {
  date?: string;
  url?: string;
  force: boolean;
  digestOnly?: boolean;
  contextOnly?: boolean;
  rebuild?: boolean;
  daily?: boolean;
  root?: string;
}

export function parseArgs(argv: string[]): Options {
  const { values } = parseFlags({
    args: argv,
    options: {
      date: { type: "string" },
      url: { type: "string" },
      force: { type: "boolean", default: false },
      "digest-only": { type: "boolean", default: false },
      "context-only": { type: "boolean", default: false },
      rebuild: { type: "boolean", default: false },
      daily: { type: "boolean", default: false },
      root: { type: "string" },
    },
  });
  const { date, url, force, "digest-only": digestOnly, "context-only": contextOnly, rebuild, daily: isDaily, root } = values;
  if (isDaily && (date || url || force || digestOnly || contextOnly || rebuild)) {
    throw new Error("--daily takes no other options, apart from --root.");
  }
  if (date && url) throw new Error("Use either --date or --url, not both.");
  if (digestOnly && !date) throw new Error("A digest needs --date, such as --date 2026-10-31.");
  if (rebuild && date) throw new Error("Use either --date or --rebuild, not both.");
  if (contextOnly && !date && !rebuild) throw new Error("A context run needs --date or --rebuild.");
  if (rebuild && !contextOnly) throw new Error("--rebuild only works with `npm run context`.");
  if (date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("--date must look like YYYY-MM-DD.");
    const parsed = new Date(`${date}T00:00:00Z`);
    if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
      throw new Error(`--date ${date} is not a real date.`);
    }
  }
  if (url && URL.parse(url)?.host !== SITE_HOST) throw new Error(`--url must be a ${SITE_HOST} address.`);
  return {
    ...(date ? { date } : {}),
    ...(url ? { url } : {}),
    ...(digestOnly ? { digestOnly } : {}),
    ...(contextOnly ? { contextOnly } : {}),
    ...(rebuild ? { rebuild } : {}),
    ...(isDaily ? { daily: isDaily } : {}),
    ...(root ? { root } : {}),
    force: force ?? false,
  };
}

export interface RunDeps {
  loadConfig: () => Config;
  checkTools: () => Promise<void>;
  find: (target: { date?: string; url?: string }) => Promise<Selection>;
  download: (sel: Selection, workDir: string) => Promise<{ videoPath: string; durationS: number }>;
  hear: typeof hear;
  see: typeof see;
  storify: typeof storify;
  research: typeof researchStories;
  summarise: typeof summariseStories;
  digest: typeof digestEpisode;
  context: typeof contextEpisode;
  cleanupMedia: (workDir: string) => Promise<void>;
  log: (line: string) => void;
  onSpend?: (usd: number) => void;
}

const realDeps: RunDeps = {
  loadConfig,
  checkTools,
  find: (target) => withBrowser((page) => findEpisode(page, target)),
  download: (sel, workDir) => withBrowser((page) => downloadEpisode(page, sel, workDir)),
  hear,
  see,
  storify,
  research: researchStories,
  summarise: summariseStories,
  digest: digestEpisode,
  context: contextEpisode,
  cleanupMedia,
  log: console.log,
};

class StepFailure extends Error {
  constructor(
    readonly step: string,
    override readonly cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause));
  }
}

export function describeFailure(error: unknown): string {
  const cause = error instanceof StepFailure ? error.cause : error;
  const message = cause instanceof Error ? cause.message : String(cause);
  const prefix = error instanceof StepFailure ? `Failed at step "${error.step}": ` : "";
  if (cause instanceof AccountLimitError) {
    return `${prefix}${message}\nThe OpenRouter account limit was reached. Progress is saved, so add credit or raise the limit, then run the same command again.`;
  }
  return `${prefix}${message}`;
}

const stepLine = (name: string, s: StepCost) =>
  `  ${name}: $${s.usd.toFixed(2)}, ${s.calls} calls, ${s.retries} retries`;

async function digestIds(root: string): Promise<string[]> {
  const outputDir = join(root, "output");
  const names = existsSync(outputDir) ? await readdir(outputDir) : [];
  return names
    .filter((name) => name.endsWith(DIGEST_SUFFIX))
    .map((name) => name.slice(0, -DIGEST_SUFFIX.length))
    .sort();
}

async function clearProgress(workDir: string): Promise<void> {
  if (!existsSync(workDir)) return;
  const entries = (await readdir(workDir)).filter((name) => name !== KEPT_ON_FORCE);
  await Promise.all(entries.map((name) => rm(join(workDir, name), { recursive: true, force: true })));
}

export async function run(opts: Options, deps: RunDeps = realDeps): Promise<string> {
  const root = opts.root ?? ".";
  const config = deps.loadConfig();

  const outputFor = (id: string) => join(root, "output", `${id}.json`);
  const workFor = (id: string) => join(root, "work", id);

  const writeDigest = async (id: string, output: EpisodeOutput) => {
    // Its own folder, so the digest reports its own cost and can be built from a past output.
    const checkpoint = new Checkpoint(join(workFor(id), DIGEST_DIR));
    const ledger = await CostLedger.load(checkpoint, deps.onSpend);
    ledger.begin(DIGEST_DIR);
    const or = new OpenRouter(config.openrouterApiKey, ledger);
    const digest = await deps.digest({ or, config, checkpoint, costUsd: () => ledger.total }, output);
    const path = join(root, "output", `${id}${DIGEST_SUFFIX}`);
    await writeOutput(path, { ...digest, run: { ...digest.run, steps: { ...digest.run.steps, ...ledger.steps } } });
    for (const [name, cost] of Object.entries(ledger.steps)) deps.log(stepLine(name, cost));
    return { path, failed: digest.run.failed_stories };
  };

  const digestFor = (id: string) => join(root, "output", `${id}${DIGEST_SUFFIX}`);
  const dbPath = join(root, "data", "news.db");

  const reasonFor = (error: unknown) => (error instanceof Error ? error.message : String(error));
  const readDigest = async (id: string) =>
    EpisodeDigest.parse(JSON.parse(await readFile(digestFor(id), "utf8")));

  const writeIndex = async () => {
    const entries = await Promise.all(
      (await digestIds(root)).map(async (id) => {
        const digest = await readDigest(id);
        return { id, date: digest.episode.date, stories: digest.stories.length, quick: readingMinutes(digest).quick };
      }),
    );
    await writeText(join(root, "output", "index.html"), renderIndex(entries));
  };

  const writePage = async (id: string) => {
    await writeText(join(root, "output", `${id}.html`), renderEdition(await readDigest(id)));
  };

  const contextFor = async (id: string, digest: EpisodeDigest, path: string): Promise<EpisodeDigest> => {
    const dir = join(workFor(id), CONTEXT_DIR);
    await rm(dir, { recursive: true, force: true });
    const ledger = await CostLedger.load(new Checkpoint(dir), deps.onSpend);
    ledger.begin(CONTEXT_DIR);
    const or = new OpenRouter(config.openrouterApiKey, ledger);
    const updated = await deps.context(
      { or, config, dbPath: path, costUsd: () => ledger.total, log: deps.log },
      id,
      digest,
    );
    const linked = updated.stories.filter((s) => s.timeline.length > 0 || s.related.length > 0).length;
    deps.log(`Context: ${linked} of ${updated.stories.length} stories linked, $${ledger.total.toFixed(2)}`);
    return {
      ...updated,
      run: { ...updated.run, context_applied: true, steps: { ...updated.run.steps, ...ledger.steps } },
    };
  };

  // The digest file is only replaced once the step has fully succeeded.
  const tryContext = async (id: string): Promise<void> => {
    try {
      await writeOutput(digestFor(id), await contextFor(id, await readDigest(id), dbPath));
    } catch (error) {
      deps.log(`${CONTEXT_SKIPPED} ${reasonFor(error)} To retry: npm run context -- --date ${id}`);
    }
  };

  if (opts.rebuild) {
    const ids = await digestIds(root);
    if (ids.length === 0) throw new Error("No digests to rebuild from. The database was left as it was.");

    const digests: EpisodeDigest[] = [];
    for (const id of ids) {
      try {
        digests.push(await readDigest(id));
      } catch (error) {
        throw new Error(`Digest for ${id} can't be read: ${reasonFor(error)}. Nothing was changed.`);
      }
    }

    // Replayed beside the live database, so a failure leaves history and digests as they were.
    const rebuilding = `${dbPath}.rebuild`;
    await rm(rebuilding, { force: true });
    const updated: EpisodeDigest[] = [];
    for (const [i, id] of ids.entries()) {
      deps.log(`[${id}]`);
      try {
        updated.push(await contextFor(id, digests[i]!, rebuilding));
      } catch (error) {
        await rm(rebuilding, { force: true });
        throw new Error(
          `Context failed for ${id}: ${reasonFor(error)}. The database and digests were left as they were. ` +
            "Run `npm run context -- --rebuild` to try again.",
        );
      }
    }
    if (existsSync(rebuilding)) await rename(rebuilding, dbPath);
    for (const [i, id] of ids.entries()) {
      await writeOutput(digestFor(id), updated[i]);
      await writePage(id);
    }
    await writeIndex();
    return dbPath;
  }

  if (opts.contextOnly) {
    const id = opts.date!;
    if (!existsSync(digestFor(id))) throw new Error(`No digest for ${id}. Run \`npm run news\` for it first.`);
    await tryContext(id);
    await writePage(id);
    await writeIndex();
    return digestFor(id);
  }

  if (opts.digestOnly) {
    const path = outputFor(opts.date!);
    if (!existsSync(path)) throw new Error(`No output for ${opts.date}. Run \`npm run news\` for it first.`);
    const { path: digestPath } = await writeDigest(
      opts.date!,
      EpisodeOutput.parse(JSON.parse(await readFile(path, "utf8"))),
    );
    await tryContext(opts.date!);
    await writePage(opts.date!);
    await writeIndex();
    deps.log(`Done: ${digestPath}`);
    return digestPath;
  }

  await deps.checkTools();

  // Media only outlives a finished run when it had gaps, so that a rerun can retry them.
  const finished = (id: string) =>
    !opts.force && existsSync(outputFor(id)) && !existsSync(join(workFor(id), KEPT_ON_FORCE));
  if (opts.date && finished(opts.date)) {
    deps.log(`Already done: ${outputFor(opts.date)}. Use --force to run it again.`);
    return outputFor(opts.date);
  }

  const step = async <T>(name: string, fn: () => Promise<T>): Promise<T> => {
    deps.log(`[${name}]`);
    try {
      return await fn();
    } catch (error) {
      throw new StepFailure(name, error);
    }
  };

  const selection = await step("find", () => deps.find(opts));
  const id = selection.secondary ? `${selection.date}-${selection.listing.slug}` : selection.date;
  const outputPath = outputFor(id);
  if (finished(id)) {
    deps.log(`Already done: ${outputPath}. Use --force to run it again.`);
    return outputPath;
  }

  const workDir = workFor(id);
  if (opts.force) await clearProgress(workDir);
  const checkpoint = new Checkpoint(workDir);
  const ledger = await CostLedger.load(checkpoint, deps.onSpend);
  const or = new OpenRouter(config.openrouterApiKey, ledger);
  const shared = { or, config, checkpoint };

  const { videoPath, durationS } = await step("download", async () => {
    await mkdir(workDir, { recursive: true });
    return deps.download(selection, workDir);
  });
  const paid = async <T>(name: string, fn: () => Promise<T>): Promise<T> => {
    ledger.begin(name);
    const result = await step(name, fn);
    deps.log(`  $${ledger.total.toFixed(2)} so far`);
    return result;
  };

  const heard = await paid("hear", () => deps.hear(shared, videoPath, durationS));
  const seen = await paid("see", () => deps.see(shared, videoPath));

  const stories: BuiltStory[] = await paid("storify", async () => {
    // hear and see retry their gaps on every run, so saved stories may predate recovered text.
    const fingerprint = createHash("sha256").update(JSON.stringify([heard.segments, seen.events])).digest("hex");
    const current =
      (await checkpoint.has(STORIFY_INPUT)) &&
      (await checkpoint.read(STORIFY_INPUT, z.string())) === fingerprint;
    if (current) return checkpoint.read("storify", BuiltStories);

    await Promise.all(
      STORY_DEPENDENT.map((name) => rm(join(workDir, name), { recursive: true, force: true })),
    );
    const built = await deps.storify(shared, heard.segments, seen.events, durationS);
    await checkpoint.write("storify", built);
    await checkpoint.write(STORIFY_INPUT, fingerprint);
    return built;
  });
  const research = await paid("research", () => deps.research(shared, stories, selection.date));
  const summarised = await paid("summarise", () => deps.summarise(shared, stories, research));

  const output = await step("output", async () => {
    const built = buildOutput({
      selection,
      durationS,
      stories: summarised,
      audioGaps: heard.gaps,
      visualGaps: seen.gaps,
      models: config.models,
      costUsd: ledger.total,
      steps: ledger.steps,
      generatedAt: new Date().toISOString(),
    });
    await writeOutput(outputPath, built);
    return built;
  });
  const { path: digestPath, failed } = await step("digest", () => writeDigest(id, output));
  deps.log("[context]");
  await tryContext(id);
  await step("page", async () => {
    await writePage(id);
    await writeIndex();
  });

  for (const [name, cost] of Object.entries(ledger.steps)) deps.log(stepLine(name, cost));
  deps.log(`Digest: ${digestPath}`);
  deps.log(`Done: ${outputPath} (${summarised.length} stories, $${ledger.total.toFixed(2)})`);
  if (heard.gaps.length > 0 || seen.gaps.length > 0 || failed.length > 0) {
    deps.log(
      `Finished with ${heard.gaps.length} audio gap(s), ${seen.gaps.length} visual gap(s) ` +
        `and ${failed.length} failed stories. The video was kept, so run the same command again to retry them.`,
    );
  } else {
    await deps.cleanupMedia(workDir);
  }
  return outputPath;
}

export async function runDaily(
  root: string,
  deps: RunDeps & { findMissing: (after: string | null) => Promise<string[]> },
): Promise<boolean> {
  const dbPath = join(root, "data", "news.db");
  let spent = 0;
  const paying = { ...deps, onSpend: (usd: number) => void (spent += usd) };
  const storedEpisodes = () => {
    const store = new Store(dbPath);
    try {
      return store.episodeIds();
    } finally {
      store.close();
    }
  };
  // run() keeps going when context fails, so its reason has to be caught from the log.
  const applyContext = async (id: string) => {
    let skipped: string | undefined;
    const log = (line: string) => {
      if (line.startsWith(CONTEXT_SKIPPED)) skipped = line;
      deps.log(line);
    };
    await run({ date: id, contextOnly: true, force: false, root }, { ...paying, log });
    if (skipped) throw new Error(skipped);
  };

  let result: DailyResult;
  try {
    result = await daily({
      today: new Date().toISOString().slice(0, 10),
      digestIds: () => digestIds(root),
      storedEpisodes,
      keptVideo: (id) => existsSync(join(root, "work", id, KEPT_ON_FORCE)),
      needsContext: async (id) => {
        const file = join(root, "output", `${id}${DIGEST_SUFFIX}`);
        const digest = EpisodeDigest.parse(JSON.parse(await readFile(file, "utf8")));
        return !digest.run.context_applied && digest.stories.some((s) => LINKED.includes(s.category));
      },
      findMissing: deps.findMissing,
      runEpisode: async (date) => void (await run({ date, force: false, root }, paying)),
      applyContext,
      rebuild: async () => void (await run({ contextOnly: true, rebuild: true, force: false, root }, paying)),
      outOfCredit: (error) => (error instanceof StepFailure ? error.cause : error) instanceof AccountLimitError,
      describe: describeFailure,
      log: deps.log,
    });
  } catch (error) {
    const errors = [describeFailure(error)];
    result = { ok: false, retried: [], added: [], caughtUp: [], rebuilt: false, notes: [], errors };
  }

  const listed = (ids: string[]) => ids.join(",") || "-";
  const line = [
    new Date().toISOString(),
    result.ok ? "ok" : "failed",
    `new=${listed(result.added)}`,
    `retried=${listed(result.retried)}`,
    `context=${listed(result.caughtUp)}`,
    `rebuilt=${result.rebuilt ? "yes" : "no"}`,
    `cost=$${spent.toFixed(2)}`,
    ...[...result.notes, ...result.errors].map((text) => text.replace(/\s+/g, " ")),
  ].join(" ");
  await mkdir(join(root, "data"), { recursive: true });
  await appendFile(join(root, "data", "daily.log"), `${line}\n`);
  deps.log(line);
  return result.ok;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (existsSync(".env")) process.loadEnvFile(".env");
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.daily) {
      const search = (after: string | null) => withBrowser((page) => findMissing(page, after));
      if (!(await runDaily(opts.root ?? ".", { ...realDeps, findMissing: search }))) process.exitCode = 1;
    } else {
      await run(opts);
    }
  } catch (error) {
    console.error(describeFailure(error));
    process.exitCode = 1;
  }
}

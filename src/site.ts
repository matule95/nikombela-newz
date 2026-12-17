// Builds the reader site in output/site: the reader files from web/, and small JSON files from the digests.
// Code only: it calls no model, so it is free to run again at any time.
// It reads only the digests. The full records (output/<id>.json, with transcripts) never go into the site.
import { existsSync } from "node:fs";
import { cp, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readingMinutes } from "./edition.js";
import { type DigestStory, EpisodeDigest } from "./schema.js";
import { writeOutput } from "./steps/output.js";

export const DIGEST_SUFFIX = "-digest.json";
const WEB_DIR = fileURLToPath(new URL("../web/", import.meta.url));

export async function digestIds(root: string): Promise<string[]> {
  const outputDir = join(root, "output");
  const names = existsSync(outputDir) ? await readdir(outputDir) : [];
  return names
    .filter((name) => name.endsWith(DIGEST_SUFFIX))
    .map((name) => name.slice(0, -DIGEST_SUFFIX.length))
    .sort();
}

export interface EditionIndexEntry {
  id: string;
  date: string;
  title: string;
  url: string;
  stories: number;
  minutes: number;
  lead: string;
}

export interface EditionFile {
  id: string;
  date: string;
  title: string;
  url: string;
  stories: Array<DigestStory & { key: string }>;
}

export interface SiteResult {
  editions: number;
  skipped: string[];
}

// The reader's section order after "Continua". The Edições list shows this story for each day.
const SECTION_ORDER = ["news", "sports", "weather"];

function leadHeadline(stories: DigestStory[]): string {
  const rank = (s: DigestStory) => SECTION_ORDER.indexOf(s.category);
  const lead = stories
    .filter((s) => s.status !== "em_desenvolvimento" && rank(s) >= 0)
    .sort((a, b) => rank(a) - rank(b) || a.order - b.order)[0];
  return (lead ?? stories[0])?.headline ?? "";
}

export function indexEntry(id: string, digest: EpisodeDigest): EditionIndexEntry {
  const { date, title, url } = digest.episode;
  return {
    id,
    date: date.slice(0, 10),
    title,
    url,
    stories: digest.stories.length,
    minutes: readingMinutes(digest).quick,
    lead: leadHeadline(digest.stories),
  };
}

export function editionFile(id: string, digest: EpisodeDigest): EditionFile {
  const { date, title, url } = digest.episode;
  return { id, date: date.slice(0, 10), title, url, stories: digest.stories.map((s) => ({ ...s, key: `${id}#${s.order}` })) };
}

export async function buildSite(
  root: string,
  opts: { webDir?: string; log?: (line: string) => void } = {},
): Promise<SiteResult> {
  const log = opts.log ?? console.log;
  const siteDir = join(root, "output", "site");
  await cp(opts.webDir ?? WEB_DIR, siteDir, { recursive: true, force: true });

  const entries: EditionIndexEntry[] = [];
  const skipped: string[] = [];
  for (const id of await digestIds(root)) {
    let digest: EpisodeDigest;
    try {
      digest = EpisodeDigest.parse(JSON.parse(await readFile(join(root, "output", `${id}${DIGEST_SUFFIX}`), "utf8")));
    } catch (error) {
      // One bad digest must not stop the site: the other editions still go out.
      skipped.push(id);
      log(`Pages: skipped ${id}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
      continue;
    }
    await writeOutput(join(siteDir, "data", `${id}.json`), editionFile(id, digest));
    entries.push(indexEntry(id, digest));
  }
  // The index is written last, so it never names an edition file that is not there yet.
  await writeOutput(join(siteDir, "data", "editions.json"), { editions: entries });
  // Then remove the files of editions that are gone or unreadable, so the server can't hand them out.
  const keep = new Set([...entries.map((e) => `${e.id}.json`), "editions.json"]);
  for (const name of await readdir(join(siteDir, "data"))) {
    if (!keep.has(name)) await rm(join(siteDir, "data", name), { force: true });
  }
  log(`Pages: ${entries.length} editions in ${join("output", "site")}`);
  return { editions: entries.length, skipped };
}

// npm run pages: rebuild the site from the digests on disk. No config and no model calls are needed.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  buildSite(".", { log: console.log }).catch((error: unknown) => {
    console.error(`Pages: the site was not built: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test } from "vitest";
import { buildSite, editionFile, indexEntry } from "../src/site.js";
import { digest, story } from "./helpers/digest.js";

let root: string;
let webDir: string;
const site = (...parts: string[]) => join(root, "output", "site", ...parts);
const saveDigest = (id: string, text = JSON.stringify(digest([story()]))) =>
  writeFile(join(root, "output", `${id}-digest.json`), text);

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "site-"));
  await mkdir(join(root, "output"));
  webDir = join(root, "web");
  await mkdir(webDir);
  await writeFile(join(webDir, "index.html"), "<p>leitor</p>");
});

const filesUnder = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesUnder(path) : [path];
  });

test("editionFile keeps only reader fields", () => {
  const file = editionFile("2026-11-01", digest([story()]));
  expect(Object.keys(file)).toEqual(["id", "date", "title", "url", "stories"]);
  expect(file.stories[0]!.key).toBe("2026-11-01#1");
  expect(JSON.stringify(file)).not.toContain("cost_usd");
});

test("indexEntry counts stories and minutes", () => {
  expect(indexEntry("2026-11-01", digest([story(), story({ order: 2 })]))).toEqual({
    id: "2026-11-01",
    date: "2026-11-01",
    title: "01 Nov. 2026",
    url: "https://www.stvplay.co.mz/x",
    stories: 2,
    minutes: 1,
    lead: "Tarifa sobe",
  });
});

test("the index names each day's lead story, not a developing one", () => {
  const d = digest([
    story({ order: 1, headline: "Continua", status: "em_desenvolvimento" }),
    story({ order: 2, headline: "Tempo", category: "weather" }),
    story({ order: 3, headline: "Notícia" }),
  ]);
  expect(indexEntry("2026-11-01", d).lead).toBe("Notícia");
  expect(indexEntry("2026-11-01", digest([story({ headline: "Só esta", status: "em_desenvolvimento" })])).lead).toBe("Só esta");
});

test("buildSite writes the reader and the data", async () => {
  await saveDigest("2026-11-01");
  await saveDigest("2026-10-31");
  const result = await buildSite(root, { webDir, log: () => {} });
  expect(readFileSync(site("index.html"), "utf8")).toContain("leitor");
  const index = JSON.parse(readFileSync(site("data", "editions.json"), "utf8"));
  expect(index.editions.map((e: { id: string }) => e.id)).toEqual(["2026-10-31", "2026-11-01"]);
  expect(JSON.parse(readFileSync(site("data", "2026-11-01.json"), "utf8")).id).toBe("2026-11-01");
  expect(result).toEqual({ editions: 2, skipped: [] });
});

test("a digest that can't be read is skipped and named", async () => {
  await saveDigest("2026-11-01");
  await saveDigest("2026-10-31");
  await saveDigest("2026-11-02", "{");
  const lines: string[] = [];
  const result = await buildSite(root, { webDir, log: (line) => lines.push(line) });
  expect(result).toEqual({ editions: 2, skipped: ["2026-11-02"] });
  expect(lines.filter((line) => line.startsWith("Pages: skipped 2026-11-02:"))).toHaveLength(1);
  expect(existsSync(site("data", "2026-11-02.json"))).toBe(false);
});

test("no digests gives an empty index", async () => {
  await buildSite(root, { webDir, log: () => {} });
  expect(JSON.parse(readFileSync(site("data", "editions.json"), "utf8"))).toEqual({ editions: [] });
});

test("the full record is never copied", async () => {
  await saveDigest("2026-11-01");
  await writeFile(join(root, "output", "2026-11-01.json"), JSON.stringify({ transcript: "secret" }));
  await buildSite(root, { webDir, log: () => {} });
  for (const file of filesUnder(site())) expect(readFileSync(file, "utf8")).not.toContain("secret");
});

test("an edition that is no longer in the digests is removed from the site", async () => {
  await saveDigest("2026-11-01");
  await saveDigest("2026-11-02");
  await buildSite(root, { webDir, log: () => {} });
  await rm(join(root, "output", "2026-11-01-digest.json"));
  await saveDigest("2026-11-02", "{");
  await buildSite(root, { webDir, log: () => {} });
  expect(existsSync(site("data", "2026-11-01.json"))).toBe(false);
  expect(existsSync(site("data", "2026-11-02.json"))).toBe(false);
  expect(existsSync(site("data", "editions.json"))).toBe(true);
});

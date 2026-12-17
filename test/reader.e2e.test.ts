// End-to-end checks of the reader in a real browser: built from fixture digests, served by the site server.
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { afterAll, afterEach, beforeAll, expect, test } from "vitest";
import type { EpisodeDigest } from "../src/schema.js";
import { createSiteServer } from "../src/serve.js";
import { buildSite } from "../src/site.js";
import { digest, story } from "./helpers/digest.js";

let browser: Browser;
let server: Server | undefined;
let page: Page;

beforeAll(async () => {
  browser = await chromium.launch({ channel: "msedge", headless: true }); // same browser as the pipeline
});
afterAll(() => browser.close());
afterEach(async () => {
  await page?.close();
  if (server) await new Promise((resolve) => server!.close(resolve));
  server = undefined;
});

const onDate = (date: string, d: EpisodeDigest): EpisodeDigest => ({ ...d, episode: { ...d.episode, date } });

const FIXTURES: Record<string, EpisodeDigest> = {
  "2026-10-31": onDate("2026-10-31", digest([story({ headline: "Chuva no centro" })])),
  "2026-11-01": digest([
    story({
      headline: "Tarifa sobe",
      key_points: ["Ponto um"],
      related: [{ story_ref: "2025-01-01#1", date: "2025-01-01", headline: "Antiga" }],
    }),
    story({ order: 2, headline: "Ponte reaberta" }),
  ]),
};

async function openSite(digests: Record<string, EpisodeDigest>, hash = "#/", before?: (siteDir: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "reader-"));
  await mkdir(join(root, "output"));
  for (const [id, d] of Object.entries(digests)) {
    await writeFile(join(root, "output", `${id}-digest.json`), JSON.stringify(d));
  }
  await buildSite(root, { log: () => {} });
  const siteDir = join(root, "output", "site");
  if (before) await before(siteDir);
  server = createSiteServer(siteDir);
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const requests: string[] = [];
  page.on("request", (request) => void requests.push(request.url()));
  await page.goto(`${base}/${hash}`);
  return { base, requests };
}

test("the day page lists the latest edition's stories", async () => {
  await openSite(FIXTURES);
  await expect.poll(() => page.locator("h1.title").textContent()).toContain("1 de Novembro");
  expect(await page.locator(".item").count()).toBe(2);
});

test("a story opens and shows its sections", async () => {
  await openSite(FIXTURES, "#/e/2026-11-01/1");
  await expect.poll(() => page.locator("h1").first().textContent()).toContain("Tarifa sobe");
  expect(await page.locator(".blk h2").allTextContents()).toContain("Pontos-chave");
});

test("a link to an unknown edition is plain text", async () => {
  await openSite(FIXTURES, "#/e/2026-11-01/1");
  await page.locator("summary", { hasText: "Relacionadas" }).click();
  await expect.poll(() => page.locator(".na", { hasText: "Antiga" }).count()).toBe(1);
  expect(await page.locator('a[href*="2025-01-01"]').count()).toBe(0);
});

test("a missing edition file shows a retry", async () => {
  await openSite(FIXTURES, "#/", (siteDir) => rm(join(siteDir, "data", "2026-11-01.json")));
  await expect.poll(() => page.getByText("Não foi possível abrir esta edição.").count()).toBe(1);
  expect(await page.getByRole("button", { name: "Tentar de novo" }).count()).toBe(1);
});

test("an empty site says so", async () => {
  await openSite({});
  await expect.poll(() => page.getByText("Ainda não há edições.").count()).toBe(1);
});

test("no request leaves the site", async () => {
  const { base, requests } = await openSite(FIXTURES);
  await expect.poll(() => page.locator(".item").count()).toBe(2);
  expect(requests.length).toBeGreaterThan(0);
  for (const url of requests) expect(url.startsWith(base)).toBe(true);
});

test("an index that fails to load never claims there are no editions", async () => {
  await openSite(FIXTURES, "#/", (siteDir) => rm(join(siteDir, "data", "editions.json")));
  await expect.poll(() => page.getByText("Não foi possível abrir as edições.").count()).toBe(1);
  await page.evaluate(() => (location.hash = "#/dias"));
  await page.waitForTimeout(300);
  expect(await page.getByText("Ainda não há edições.").count()).toBe(0);
  expect(await page.getByRole("button", { name: "Tentar de novo" }).count()).toBe(1);
});

test("an edition with no stories says so, without a network error", async () => {
  await openSite({ ...FIXTURES, "2026-11-02": onDate("2026-11-02", digest([])) });
  await expect.poll(() => page.getByText("Esta edição não tem histórias.").count()).toBe(1);
  expect(await page.getByText("Verifique a ligação").count()).toBe(0);
});

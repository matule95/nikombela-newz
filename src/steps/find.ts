import type { Page } from "playwright";
import { assertSignedIn } from "../browser.js";
import {
  datesAfter,
  type EpisodeListing,
  parseDayMonth,
  type Selection,
  selectByUrl,
  selectEpisode,
} from "../dates.js";

const SHOW_URL = "https://www.stvplay.co.mz/jornal-da-noite";
const MAX_PAGES = 14;
const DURATION = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/;

export class EpisodeNotFoundError extends Error {}

export function parseListingLinks(links: { href: string; text: string }[]): EpisodeListing[] {
  const byUrl = new Map<string, { title?: string; durationS?: number }>();
  for (const { href, text } of links) {
    if (!href.startsWith(`${SHOW_URL}/season:`) || !href.includes("/videos/")) continue;
    const entry = byUrl.get(href) ?? {};
    byUrl.set(href, entry);
    const value = text.trim();
    const duration = DURATION.exec(value);
    if (duration) {
      entry.durationS = Number(duration[1] ?? 0) * 3600 + Number(duration[2]) * 60 + Number(duration[3]);
    } else if (value) {
      entry.title = value;
    }
  }
  return [...byUrl].flatMap(([url, { title, durationS }]) =>
    title && durationS !== undefined
      ? [{ title, durationS, url, slug: url.slice(url.lastIndexOf("/") + 1) }]
      : [],
  );
}

export function needsMorePages(listings: EpisodeListing[], date: string, seasonYear: number): boolean {
  const last = listings.at(-1);
  const parsed = last && (parseDayMonth(last.slug) ?? parseDayMonth(last.title));
  if (!parsed) return true;
  const lastDate = `${seasonYear}-${String(parsed.month).padStart(2, "0")}-${String(parsed.day).padStart(2, "0")}`;
  return lastDate >= date;
}

async function readPage(page: Page, url: string): Promise<EpisodeListing[]> {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const links = await page.$$eval('a[href*="/videos/"]', (anchors) =>
    anchors.map((a) => ({ href: (a as HTMLAnchorElement).href, text: (a as HTMLElement).innerText ?? "" })),
  );
  return parseListingLinks(links);
}

async function readSeasonYear(page: Page): Promise<number> {
  const label = await page.locator("select.js-switch-season option[selected]").first().textContent();
  const seasonYear = Number(label?.trim());
  if (!Number.isInteger(seasonYear)) throw new Error("Could not read the season year from the show page.");
  return seasonYear;
}

export async function findMissing(page: Page, after: string | null): Promise<string[]> {
  const listings = await readPage(page, SHOW_URL);
  await assertSignedIn(page);
  if (listings.length === 0) throw new EpisodeNotFoundError("No episodes on the show page.");
  const seasonYear = await readSeasonYear(page);
  for (let n = 2; n <= MAX_PAGES && after !== null && needsMorePages(listings, after, seasonYear); n++) {
    const more = await readPage(page, `${SHOW_URL}?html=1&page=${n}`);
    if (more.length === 0) break;
    listings.push(...more);
  }
  return datesAfter(listings, after, seasonYear);
}

export async function findEpisode(page: Page, target: { date?: string; url?: string }): Promise<Selection> {
  const listings = await readPage(page, SHOW_URL);
  await assertSignedIn(page);
  const seasonYear = await readSeasonYear(page);

  const wanted = target.url?.split("?")[0];
  const pending = () =>
    wanted
      ? !listings.some((l) => l.url === wanted)
      : target.date !== undefined && needsMorePages(listings, target.date, seasonYear);

  for (let n = 2; n <= MAX_PAGES && pending(); n++) {
    const more = await readPage(page, `${SHOW_URL}?html=1&page=${n}`);
    if (more.length === 0) break;
    listings.push(...more);
  }

  const selection = wanted
    ? selectByUrl(listings, wanted, seasonYear)
    : selectEpisode(listings, target.date ?? "latest", seasonYear);
  if (!selection) {
    throw new EpisodeNotFoundError(`No episode found for ${wanted ?? target.date ?? "latest"}.`);
  }
  return selection;
}

import { readFileSync } from "node:fs";
import type { Page } from "playwright";
import { expect, test, vi } from "vitest";
import { findMissing, needsMorePages, parseListingLinks } from "../src/steps/find.js";

const fixture = JSON.parse(
  readFileSync(new URL("./fixtures/listing-links.json", import.meta.url), "utf8"),
) as { href: string; text: string }[];

test("parses duration, title and slug", () => {
  expect(parseListingLinks(fixture)[0]).toMatchObject({
    title: "02 Nov. 2026",
    slug: "02-nov-2026-1",
    durationS: 3730,
    url: "https://www.stvplay.co.mz/jornal-da-noite/season:3/videos/02-nov-2026-1",
  });
});

test("parses mm:ss durations", () => {
  expect(parseListingLinks(fixture)[1]?.durationS).toBe(2585);
});

test("ignores links that are not episodes", () => {
  const links = [
    { href: "https://www.stvplay.co.mz/browse", text: "BROWSE" },
    { href: "https://www.stvplay.co.mz/outro-show/season:1/videos/a", text: "12:00" },
    { href: "https://www.stvplay.co.mz/outro-show/season:1/videos/a", text: "Outro" },
    ...fixture,
  ];
  expect(parseListingLinks(links)).toHaveLength(3);
});

test("keeps page order", () => {
  expect(parseListingLinks(fixture).map((e) => e.slug)).toEqual([
    "02-nov-2026-1",
    "19-out-2026-3",
    "18-out-102026",
  ]);
});

test("an entry with no duration is skipped", () => {
  const links = [{ href: fixture[0]!.href, text: "02 Nov. 2026" }];
  expect(parseListingLinks(links)).toEqual([]);
});

test("needsMorePages continues while entries are newer than the target", () => {
  const listings = parseListingLinks(fixture);
  expect(needsMorePages(listings, "2026-10-12", 2026)).toBe(true);
});

test("needsMorePages stops once an older entry is seen", () => {
  const listings = parseListingLinks(fixture);
  expect(needsMorePages(listings, "2026-10-19", 2026)).toBe(false);
});

test("needsMorePages continues when the last entry is on the target date", () => {
  const listings = parseListingLinks(fixture);
  expect(needsMorePages(listings, "2026-10-18", 2026)).toBe(true);
});

const episode = (slug: string, title: string) => [
  { href: `https://www.stvplay.co.mz/jornal-da-noite/season:3/videos/${slug}`, text: title },
  { href: `https://www.stvplay.co.mz/jornal-da-noite/season:3/videos/${slug}`, text: "50:00" },
];

function fakePage(pages: { href: string; text: string }[][]) {
  let current = -1;
  const goto = vi.fn(async () => void current++);
  const page = {
    goto,
    $$eval: async () => pages[current] ?? [],
    locator: () => ({ count: async () => 0, first: () => ({ textContent: async () => "2026" }) }),
  };
  return { page: page as unknown as Page, goto };
}

test("findMissing reads more pages until it passes the date", async () => {
  const { page, goto } = fakePage([
    [...episode("01-nov-2026", "01 Nov 2026"), ...episode("31-out-2026", "31 Out 2026")],
    [...episode("30-out-2026", "30 Out 2026"), ...episode("29-out-2026", "29 Out 2026")],
  ]);
  expect(await findMissing(page, "2026-10-30")).toEqual(["2026-10-31", "2026-11-01"]);
  expect(goto).toHaveBeenCalledTimes(2);
});

test("findMissing with no date reads one page and gives the latest", async () => {
  const { page, goto } = fakePage([[...episode("01-nov-2026", "01 Nov 2026")]]);
  expect(await findMissing(page, null)).toEqual(["2026-11-01"]);
  expect(goto).toHaveBeenCalledTimes(1);
});

test("findMissing fails when the show page lists nothing", async () => {
  const { page } = fakePage([[]]);
  await expect(findMissing(page, null)).rejects.toThrow(/no episodes/i);
});

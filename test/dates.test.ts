import { describe, expect, test } from "vitest";
import { datesAfter, type EpisodeListing, parseDayMonth, selectByUrl, selectEpisode } from "../src/dates.js";

const BASE = "https://www.stvplay.co.mz/jornal-da-noite/season:3/videos/";
const ep = (title: string, slug: string, durationS = 3000): EpisodeListing => ({
  title,
  slug,
  url: BASE + slug,
  durationS,
});

test.each([
  ["01 Nov. 2026", 1, 11],
  ["31 Out 2026", 31, 10],
  ["30 Out. 102026", 30, 10],
  ["24 Out.2025", 24, 10],
  ["15 Out.2026.mp4", 15, 10],
  ["26-out-2026-2", 26, 10],
  ["30-out-102026", 30, 10],
  ["05 Dez 2026", 5, 12],
  ["3 FEV 2026", 3, 2],
])("parseDayMonth(%s)", (text, day, month) => {
  expect(parseDayMonth(text)).toEqual({ day, month });
});

test.each([
  ["01122026", 1, 12],
  ["21112026", 21, 11],
  ["jornal-da-noite-10102026-vimeo", 10, 10],
])("parseDayMonth reads a date written as digits only (%s)", (text, day, month) => {
  expect(parseDayMonth(text)).toEqual({ day, month });
});

test("parseDayMonth rejects digits that are not a date", () => {
  expect(parseDayMonth("12345678")).toBeNull();
  expect(parseDayMonth("01132026")).toBeNull();
});

test("parseDayMonth returns null for text with no date", () => {
  expect(parseDayMonth("Episode 1")).toBeNull();
});

test("parseDayMonth rejects an impossible day", () => {
  expect(parseDayMonth("45 Out 2026")).toBeNull();
});

describe("selectEpisode", () => {
  const list = [ep("01 Nov. 2026", "01-nov-2026-1"), ep("31 Out 2026", "31-out-2026-3")];

  test("title year is ignored in favour of seasonYear", () => {
    const s = selectEpisode([ep("24 Out.2025", "24-out-2025-1")], "2026-10-24", 2026);
    expect(s?.date).toBe("2026-10-24");
    expect(s?.dateConfidence).toBe("high");
  });

  test("title/slug mismatch uses list order and is low confidence", () => {
    const l = [
      ep("27 Out.2026", "27-out-2026-3"),
      ep("27 Out. 2026", "26-out-2026-2"),
      ep("25 Out.2026", "25-out-2026-1"),
    ];
    const s = selectEpisode(l, "2026-10-26", 2026);
    expect(s?.listing.slug).toBe("26-out-2026-2");
    expect(s?.dateConfidence).toBe("low");
  });

  test("duplicate dates choose the longest and record alternatives", () => {
    const l = [ep("27 Out. 2026", "27-out-2026-1", 3005), ep("27 Out.2026", "27-out-2026-3", 6049)];
    const s = selectEpisode(l, "2026-10-27", 2026);
    expect(s?.listing.durationS).toBe(6049);
    expect(s?.dateConfidence).toBe("low");
    expect(s?.alternatives).toEqual([BASE + "27-out-2026-1"]);
  });

  test("an edition whose title and slug agree wins over a longer programme dated only by its title", () => {
    const l = [ep("22 Nov. 2026", "22-nov-2026", 3478), ep("22 Nov.2026", "pontos-de-vista", 3610)];
    const s = selectEpisode(l, "2026-11-22", 2026);
    expect(s?.listing.slug).toBe("22-nov-2026");
    expect(s?.alternatives).toEqual([BASE + "pontos-de-vista"]);
  });

  test("latest returns the first entry", () => {
    expect(selectEpisode(list, "latest", 2026)?.date).toBe("2026-11-01");
  });

  test("unknown date returns null", () => {
    expect(selectEpisode(list, "2026-01-01", 2026)).toBeNull();
  });

  test("an empty list returns null", () => {
    expect(selectEpisode([], "latest", 2026)).toBeNull();
  });

  test("an entry with a date only in the slug still resolves", () => {
    const s = selectEpisode([ep("Edição especial", "20-out-2026-3")], "2026-10-20", 2026);
    expect(s?.listing.slug).toBe("20-out-2026-3");
    expect(s?.dateConfidence).toBe("low");
  });
});

test("selectByUrl finds the listing and keeps its date", () => {
  const list = [ep("01 Nov. 2026", "01-nov-2026-1"), ep("31 Out 2026", "31-out-2026-3")];
  expect(selectByUrl(list, BASE + "31-out-2026-3", 2026)?.date).toBe("2026-10-31");
});

test("selectByUrl marks a programme dated only by its title as secondary", () => {
  const list = [ep("22 Nov. 2026", "22-nov-2026", 3478), ep("22 Nov.2026", "pontos-de-vista", 3610)];
  expect(selectByUrl(list, BASE + "pontos-de-vista", 2026)?.secondary).toBe(true);
  expect(selectByUrl(list, BASE + "22-nov-2026", 2026)?.secondary).toBe(false);
});

test("selectByUrl returns null for a URL not in the list", () => {
  expect(selectByUrl([], BASE + "31-out-2026-3", 2026)).toBeNull();
});

test("datesAfter gives unique dates, oldest first", () => {
  const listings = [
    ep("02 Nov 2026", "02-nov-2026"),
    ep("01 Nov 2026", "01-nov-2026"),
    ep("01 Nov 2026", "01-nov-2026-2"),
    ep("31 Out 2026", "31-out-2026"),
  ];
  expect(datesAfter(listings, "2026-10-31", 2026)).toEqual(["2026-11-01", "2026-11-02"]);
});

test("datesAfter with no date gives only the latest", () => {
  const listings = [ep("02 Nov 2026", "02-nov-2026"), ep("01 Nov 2026", "01-nov-2026")];
  expect(datesAfter(listings, null, 2026)).toEqual(["2026-11-02"]);
});

test("datesAfter with nothing newer is empty", () => {
  expect(datesAfter([ep("01 Nov 2026", "01-nov-2026")], "2026-11-01", 2026)).toEqual([]);
});

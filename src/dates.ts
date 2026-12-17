export interface EpisodeListing {
  title: string;
  slug: string;
  url: string;
  durationS: number;
}

export interface Selection {
  listing: EpisodeListing;
  date: string;
  dateConfidence: "high" | "low";
  alternatives: string[];
  // A shorter episode on a shared date, which needs its own files.
  secondary?: boolean;
}

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const DAY_MONTH = new RegExp(`(?<!\\d)(\\d{1,2})[\\s.\\-]*(${MONTHS.join("|")})`, "i");

// Some titles are only digits, such as "01122026".
const DIGITS_ONLY = /(?<!\d)(\d{2})(\d{2})20\d{2}(?!\d)/;

export function parseDayMonth(text: string): { day: number; month: number } | null {
  const named = DAY_MONTH.exec(text);
  const digits = named ? null : DIGITS_ONLY.exec(text);
  if (!named && !digits) return null;
  const day = Number((named ?? digits)![1]);
  const month = named ? MONTHS.indexOf(named[2]!.toLowerCase()) + 1 : Number(digits![2]);
  if (day < 1 || day > 31 || month < 1 || month > 12) return null;
  return { day, month };
}

const iso = (year: number, d: { day: number; month: number }) =>
  `${year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;

interface Resolved {
  listing: EpisodeListing;
  date: string;
  confidence: "high" | "low";
}

// Titles are hand-typed, so a date is only trusted when title and slug agree. List order
// (newest first) settles the rest.
function resolveDates(listings: EpisodeListing[], seasonYear: number): Resolved[] {
  const parsed = listings.map((listing) => {
    const title = parseDayMonth(listing.title);
    const slug = parseDayMonth(listing.slug);
    return {
      listing,
      title: title && iso(seasonYear, title),
      slug: slug && iso(seasonYear, slug),
    };
  });
  const agreed = (i: number) => {
    const entry = parsed[i];
    return entry?.title && entry.title === entry.slug ? entry.title : undefined;
  };
  const between = (date: string, i: number) => {
    const newer = parsed.slice(0, i).map((_, j) => agreed(i - 1 - j)).find(Boolean);
    const older = parsed.slice(i + 1).map((_, j) => agreed(i + 1 + j)).find(Boolean);
    return (!newer || date < newer) && (!older || date > older);
  };

  return parsed.flatMap(({ listing, title, slug }, i): Resolved[] => {
    if (title && title === slug) return [{ listing, date: title, confidence: "high" }];
    if (title && slug) {
      const date = between(title, i) && !between(slug, i) ? title : slug;
      return [{ listing, date, confidence: "low" }];
    }
    const only = title ?? slug;
    return only ? [{ listing, date: only, confidence: "low" }] : [];
  });
}

// Another programme on the same date can be longer, but its slug has no date. So prefer the
// entries whose title and slug agree, and then the longest.
function mainEpisode(candidates: Resolved[]): Resolved {
  const agreed = candidates.filter((c) => c.confidence === "high");
  return (agreed.length ? agreed : candidates).reduce((a, b) =>
    b.listing.durationS > a.listing.durationS ? b : a,
  );
}

export function datesAfter(listings: EpisodeListing[], after: string | null, seasonYear: number): string[] {
  const resolved = resolveDates(listings, seasonYear);
  if (after === null) return resolved.slice(0, 1).map((r) => r.date);
  return [...new Set(resolved.map((r) => r.date))].filter((date) => date > after).sort();
}

export function selectEpisode(
  listings: EpisodeListing[],
  target: string,
  seasonYear: number,
): Selection | null {
  const resolved = resolveDates(listings, seasonYear);
  const date = target === "latest" ? resolved[0]?.date : target;
  const candidates = resolved.filter((r) => r.date === date);
  if (!date || candidates.length === 0) return null;

  const best = mainEpisode(candidates);
  return {
    listing: best.listing,
    date,
    dateConfidence: candidates.length > 1 ? "low" : best.confidence,
    alternatives: candidates.filter((c) => c !== best).map((c) => c.listing.url),
  };
}

export function selectByUrl(
  listings: EpisodeListing[],
  url: string,
  seasonYear: number,
): Selection | null {
  const resolved = resolveDates(listings, seasonYear);
  const found = resolved.find((r) => r.listing.url === url);
  if (!found) return null;
  const main = mainEpisode(resolved.filter((r) => r.date === found.date));
  return {
    listing: found.listing,
    date: found.date,
    dateConfidence: found.confidence,
    alternatives: [],
    secondary: main !== found,
  };
}

// Reading time for an edition. The reader site (src/site.ts) shows the quick time in the edition index.
import type { DigestStory, EpisodeDigest } from "./schema.js";

const WORDS_PER_MINUTE = 200;

const words = (text: string | null | undefined) => (text ?? "").split(/\s+/).filter(Boolean).length;

export function readingMinutes(digest: EpisodeDigest): { quick: number; full: number } {
  const count = (pick: (s: DigestStory) => (string | null)[]) =>
    digest.stories.flatMap(pick).reduce((sum, text) => sum + words(text), 0);
  const quick = count((s) => [s.headline, s.in_brief]);
  const more = count((s) => [
    ...s.key_points,
    ...s.who.map((person) => person.said),
    s.why_it_matters,
    s.what_next,
    ...s.extra_from_web,
    s.context,
    s.what_changed,
  ]);
  const minutes = (total: number) => Math.max(1, Math.ceil(total / WORDS_PER_MINUTE));
  return { quick: minutes(quick), full: minutes(quick + more) };
}

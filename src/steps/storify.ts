import { z } from "zod";
import type { Config } from "../config.js";
import type { OpenRouter } from "../openrouter.js";
import { type OnScreenEvent, type Segment, Speaker, StoryType } from "../schema.js";

// Small overruns are trimmed to the episode's end rather than costing a retry.
const END_TOLERANCE_S = 30;
const MAX_TOKENS = 48_000;

const DraftStory = z.object({
  start_s: z.number(),
  end_s: z.number(),
  headline: z.string(),
  type: StoryType,
});
export type DraftStory = z.infer<typeof DraftStory>;

const StorifyResponse = z.object({
  speakers: z.record(z.string(), Speaker),
  stories: z.array(DraftStory),
});

export type SpeakerMap = Record<string, Speaker>;

export interface BuiltStory extends DraftStory {
  order: number;
  speakers: Speaker[];
  transcript: Segment[];
  on_screen_text: OnScreenEvent[];
}

const PROMPT = `Below is the timeline of one episode of Jornal da Noite, a Mozambican television news programme. Lines are in time order, labelled with seconds from the start. Speech lines show a speaker label. "ON SCREEN" lines show text that appeared on screen.

Do two things.

1. Identify the speakers.
Speaker labels start with a chunk prefix such as "c3:", and are only consistent within that chunk, so one person can have several labels. Give every label a name, role and source:
- Use an on-screen caption when it fits. A caption usually appears as that person starts speaking. Set source to "on_screen".
- Otherwise use a name said aloud, and set source to "spoken".
- Otherwise use a descriptive name in Portuguese such as "Pivô" or "Repórter" if the role is clear, or "Desconhecido", with source "unknown".
Copy names exactly as shown on screen. Never invent a name.

2. Split the episode into stories.
A story is one news item, from the anchor's introduction to the end of its report. Give each one start_s, end_s, a short headline in the original language, and a type:
- news, sports, weather
- ad: commercial breaks and sponsorships
- other: opening titles, closing, promos, anything that is not a story
Cover the whole episode in order, with no overlaps.

Do not write any transcript text.

Return only JSON: {"speakers":{"c0:Speaker 1":{"name":"","role":"","source":"on_screen"}},"stories":[{"start_s":0,"end_s":0,"headline":"","type":"news"}]}

`;

export function validateStories(stories: DraftStory[], durationS: number): string | null {
  if (stories.length === 0) return "no stories returned";
  let previousEnd = 0;
  for (const story of stories) {
    if (story.end_s <= story.start_s) return `story at ${story.start_s}s ends before it starts`;
    if (story.start_s < previousEnd) return `stories overlap or are out of order at ${story.start_s}s`;
    if (story.end_s > durationS + END_TOLERANCE_S) return `story runs past the end at ${story.end_s}s`;
    previousEnd = story.end_s;
  }
  return null;
}

export function clampStories(stories: DraftStory[], durationS: number): DraftStory[] {
  return stories.map((s) => ({ ...s, end_s: Math.min(s.end_s, durationS) }));
}

function storyIndexAt(stories: DraftStory[], t: number): number {
  return Math.max(stories.findLastIndex((s) => s.start_s <= t), 0);
}

export function assignSegments(
  stories: DraftStory[],
  segments: Segment[],
  speakers: SpeakerMap,
  events: OnScreenEvent[],
): BuiltStory[] {
  const built: BuiltStory[] = stories.map((story, i) => ({
    ...story,
    order: i + 1,
    speakers: [],
    transcript: [],
    on_screen_text: [],
  }));

  for (const segment of segments) {
    const target = built[storyIndexAt(stories, (segment.start_s + segment.end_s) / 2)]!;
    const speaker = speakers[segment.speaker] ?? { name: segment.speaker, role: "", source: "unknown" as const };
    target.transcript.push({ ...segment, speaker: speaker.name });
    if (!target.speakers.some((s) => s.name === speaker.name)) target.speakers.push(speaker);
  }
  for (const event of events) {
    built[storyIndexAt(stories, event.t)]!.on_screen_text.push(event);
  }
  return built;
}

function screenText(e: OnScreenEvent): string {
  const extras = [e.name, e.role].filter((part) => part && !e.text.includes(part));
  return [e.text, ...extras].filter(Boolean).join(" | ");
}

export function buildTimeline(segments: Segment[], events: OnScreenEvent[]): string {
  const lines = [
    ...segments.map((s) => ({ t: s.start_s, line: `[${s.start_s}s] ${s.speaker}: ${s.text}` })),
    ...events.map((e) => ({ t: e.t, line: `[${e.t}s] ON SCREEN ${e.kind}: ${screenText(e)}` })),
  ];
  return lines
    .sort((a, b) => a.t - b.t)
    .map((l) => l.line)
    .join("\n");
}

export async function storify(
  deps: { or: OpenRouter; config: Config },
  segments: Segment[],
  events: OnScreenEvent[],
  durationS: number,
): Promise<BuiltStory[]> {
  const { speakers, stories } = await deps.or.chatJson({
    model: deps.config.models.storify,
    messages: [
      {
        role: "user",
        content: `${PROMPT}The episode is ${Math.floor(durationS)} seconds long, so the last story ends at ${Math.floor(durationS)}s.\n\nTimeline:\n${buildTimeline(segments, events)}`,
      },
    ],
    schema: StorifyResponse,
    validate: (r) => validateStories(r.stories, durationS),
    maxTokens: MAX_TOKENS,
  });
  return assignSegments(clampStories(stories, durationS), segments, speakers, events);
}

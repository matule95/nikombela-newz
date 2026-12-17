import { expect, test, vi } from "vitest";
import { loadConfig } from "../src/config.js";
import type { OpenRouter } from "../src/openrouter.js";
import type { OnScreenEvent, Segment } from "../src/schema.js";
import {
  assignSegments,
  buildTimeline,
  clampStories,
  type DraftStory,
  storify,
  validateStories,
} from "../src/steps/storify.js";

const story = (start_s: number, end_s: number, headline = "H"): DraftStory => ({
  start_s,
  end_s,
  headline,
  type: "news",
});
const seg = (start_s: number, end_s: number, text = "texto", speaker = "c0:Speaker 1"): Segment => ({
  start_s,
  end_s,
  speaker,
  language: "pt",
  text,
  uncertain: false,
});

test("rejects overlapping stories", () => {
  expect(validateStories([story(0, 100), story(90, 200)], 300)).toMatch(/overlap/i);
});

test("rejects stories out of order", () => {
  expect(validateStories([story(100, 200), story(0, 50)], 300)).toMatch(/overlap|order/i);
});

test("rejects an empty story list", () => {
  expect(validateStories([], 300)).toMatch(/no stories/i);
});

test("rejects a story that ends before it starts", () => {
  expect(validateStories([story(100, 50)], 300)).toMatch(/ends before/i);
});

test("accepts stories that touch", () => {
  expect(validateStories([story(0, 100), story(100, 200)], 300)).toBeNull();
});

test("clamps an end time past the episode by up to 30s", () => {
  expect(validateStories([story(0, 304)], 300)).toBeNull();
  expect(validateStories([story(0, 310)], 300)).toBeNull();
  expect(validateStories([story(0, 330)], 300)).toBeNull();
  expect(clampStories([story(0, 310)], 300)[0]?.end_s).toBe(300);
});

test("rejects an end time beyond that", () => {
  expect(validateStories([story(0, 400)], 300)).toMatch(/past the end/i);
});

const texts = (built: ReturnType<typeof assignSegments>) => built.map((s) => s.transcript.map((t) => t.text));

test("every segment lands in exactly one story", () => {
  const segments = [seg(10, 12, "a"), seg(150, 152, "b"), seg(250, 252, "c")];
  const built = assignSegments([story(0, 100), story(100, 200), story(200, 300)], segments, {}, []);
  expect(texts(built)).toEqual([["a"], ["b"], ["c"]]);
});

test("a segment between stories goes to the preceding story", () => {
  const built = assignSegments([story(0, 100), story(200, 300)], [seg(150, 152, "x")], {}, []);
  expect(texts(built)).toEqual([["x"], []]);
});

test("a boundary-crossing segment goes by midpoint", () => {
  const built = assignSegments([story(0, 100), story(100, 200)], [seg(90, 130, "x")], {}, []);
  expect(texts(built)).toEqual([[], ["x"]]);
});

test("segments before the first story go to the first story", () => {
  const built = assignSegments([story(50, 100)], [seg(10, 12, "x")], {}, []);
  expect(texts(built)).toEqual([["x"]]);
});

test("segments after the last story go to the last story", () => {
  const built = assignSegments([story(0, 100)], [seg(500, 505, "x")], {}, []);
  expect(texts(built)).toEqual([["x"]]);
});

test("transcript text is byte-identical to the input", () => {
  const text = "  Eh, eh... o patrão não quer saber!  ";
  const built = assignSegments([story(0, 100)], [seg(10, 12, text)], {}, []);
  expect(built[0]?.transcript[0]?.text).toBe(text);
});

test("speaker labels are replaced by resolved names", () => {
  const speakers = { "c0:Speaker 1": { name: "Alexandre Dabala", role: "Motorista", source: "on_screen" as const } };
  const built = assignSegments([story(0, 100)], [seg(10, 12)], speakers, []);
  expect(built[0]?.transcript[0]?.speaker).toBe("Alexandre Dabala");
  expect(built[0]?.speakers).toEqual([speakers["c0:Speaker 1"]]);
});

test("one person with several labels is listed once", () => {
  const person = { name: "Ana", role: "Jornalista", source: "on_screen" as const };
  const built = assignSegments(
    [story(0, 100)],
    [seg(1, 2, "a", "c0:Speaker 1"), seg(3, 4, "b", "c1:Speaker 2")],
    { "c0:Speaker 1": person, "c1:Speaker 2": person },
    [],
  );
  expect(built[0]?.speakers).toEqual([person]);
});

test("an unmapped label keeps speaker source unknown", () => {
  const built = assignSegments([story(0, 100)], [seg(10, 12)], {}, []);
  expect(built[0]?.speakers).toEqual([{ name: "c0:Speaker 1", role: "", source: "unknown" }]);
});

test("on-screen events are attached to the story containing them", () => {
  const events: OnScreenEvent[] = [
    { t: 10, kind: "headline", text: "A" },
    { t: 150, kind: "headline", text: "B" },
  ];
  const built = assignSegments([story(0, 100), story(100, 200)], [], {}, events);
  expect(built.map((s) => s.on_screen_text.map((e) => e.text))).toEqual([["A"], ["B"]]);
});

test("order is numbered from 1", () => {
  const built = assignSegments([story(0, 100), story(100, 200)], [], {}, []);
  expect(built.map((s) => s.order)).toEqual([1, 2]);
});

test("buildTimeline merges speech and screen text in time order", () => {
  const lines = buildTimeline([seg(20, 22, "fala")], [{ t: 10, kind: "caption", text: "Ana | Jornalista", name: "Ana" }]);
  expect(lines.split("\n")).toEqual([
    "[10s] ON SCREEN caption: Ana | Jornalista",
    "[20s] c0:Speaker 1: fala",
  ]);
});

test("storify sends only the timeline and applies the response", async () => {
  const chatJson = vi.fn(async () => ({
    speakers: { "c0:Speaker 1": { name: "Ana", role: "Pivô", source: "on_screen" } },
    stories: [story(0, 304, "Abertura")],
  }));
  const or = { chatJson } as unknown as OpenRouter;
  const config = loadConfig({ OPENROUTER_API_KEY: "x" });
  const built = await storify({ or, config }, [seg(10, 12, "fala")], [], 300);
  expect(built[0]).toMatchObject({ headline: "Abertura", end_s: 300, order: 1 });
  expect(built[0]?.transcript[0]).toMatchObject({ speaker: "Ana", text: "fala" });
});

test("storify tells the model how long the episode is", async () => {
  const chatJson = vi.fn(async (_req: { messages: { content: string }[] }) => ({
    speakers: {},
    stories: [story(0, 2710, "Abertura")],
  }));
  const or = { chatJson } as unknown as OpenRouter;
  const config = loadConfig({ OPENROUTER_API_KEY: "x" });
  await storify({ or, config }, [seg(10, 12, "fala")], [], 2710.12);
  expect(chatJson.mock.calls[0]![0].messages[0]!.content).toContain("The episode is 2710 seconds long");
});

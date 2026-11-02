import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { Checkpoint } from "../src/checkpoint.js";
import { loadConfig } from "../src/config.js";
import { ModelResponseError, type OpenRouter } from "../src/openrouter.js";
import { researchStories } from "../src/steps/research.js";
import type { BuiltStory } from "../src/steps/storify.js";

const config = loadConfig({ OPENROUTER_API_KEY: "x" });
const story = (order: number, type: BuiltStory["type"]): BuiltStory => ({
  order,
  type,
  headline: `Incêndio ${order}`,
  start_s: 0,
  end_s: 10,
  speakers: [{ name: "Ana Silva", role: "Directora", source: "on_screen" }],
  on_screen_text: [{ t: 1, kind: "location", text: "Maputo" }],
  transcript: [{ start_s: 0, end_s: 5, speaker: "Ana Silva", language: "pt", text: "Houve um incêndio.", uncertain: false }],
});

let checkpoint: Checkpoint;
beforeEach(async () => {
  checkpoint = new Checkpoint(await mkdtemp(join(tmpdir(), "res-")));
});

const fakeOr = (chatText: (req: unknown) => Promise<unknown>) =>
  ({ chatText: vi.fn(chatText) }) as unknown as OpenRouter & { chatText: ReturnType<typeof vi.fn> };
const found = { text: "Mais detalhes", citations: [{ title: "A", url: "https://a.example/1" }] };

test("researches news and sports only", async () => {
  const or = fakeOr(async () => found);
  const result = await researchStories(
    { or, config, checkpoint },
    [story(1, "news"), story(2, "sports"), story(3, "ad"), story(4, "weather"), story(5, "other")],
    "2026-10-31",
  );
  expect(or.chatText).toHaveBeenCalledTimes(2);
  expect([...result.keys()].sort()).toEqual([1, 2]);
});

test("query contains headline, date and Mozambique", async () => {
  const or = fakeOr(async () => found);
  await researchStories({ or, config, checkpoint }, [story(1, "news")], "2026-10-31");
  const prompt = JSON.stringify(or.chatText.mock.calls[0]![0].messages);
  expect(prompt).toContain("Incêndio 1");
  expect(prompt).toContain("2026-10-31");
  expect(prompt).toContain("Mozambique");
  expect(prompt).toContain("Ana Silva");
  expect(prompt).toContain("Maputo");
});

test("no results gives sources [] and continues", async () => {
  const or = fakeOr(async () => ({ text: "Nada", citations: [] }));
  const result = await researchStories({ or, config, checkpoint }, [story(1, "news")], "2026-10-31");
  expect(result.get(1)?.sources).toEqual([]);
});

test("a failed research call gives sources [] and continues", async () => {
  const or = fakeOr(async () => {
    throw new ModelResponseError("bad");
  });
  const result = await researchStories({ or, config, checkpoint }, [story(1, "news")], "2026-10-31");
  expect(result.get(1)).toEqual({ text: "", sources: [] });
});

test("completed stories are not reprocessed on rerun", async () => {
  const or = fakeOr(async () => found);
  await researchStories({ or, config, checkpoint }, [story(1, "news")], "2026-10-31");
  const again = await researchStories({ or, config, checkpoint }, [story(1, "news")], "2026-10-31");
  expect(or.chatText).toHaveBeenCalledTimes(1);
  expect(again.get(1)?.sources).toEqual(found.citations);
});

import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { Checkpoint } from "../src/checkpoint.js";
import { loadConfig } from "../src/config.js";
import { ModelResponseError, type OpenRouter, ServiceUnavailableError } from "../src/openrouter.js";
import { hear, ModelChunk, stitch } from "../src/steps/hear.js";

const left = { index: 0, startS: 0, endS: 120 };
const right = { index: 1, startS: 90, endS: 210 };
const seg = (start_s: number, end_s: number, text: string) => ({
  start_s,
  end_s,
  speaker: "Speaker 1",
  language: "pt",
  text,
  uncertain: false,
});

test("stitch keeps chunk A's closing words when chunk B heard nothing", () => {
  const result = stitch([
    { chunk: left, segments: [seg(10, 15, "inicio"), seg(108, 114, "muito obrigado e até amanhã")] },
    { chunk: right, segments: [] },
  ]);
  expect(result.map((s) => s.text)).toEqual(["inicio", "muito obrigado e até amanhã"]);
});

test("stitch keeps chunk B's opening words when chunk A heard nothing", () => {
  const result = stitch([
    { chunk: left, segments: [] },
    { chunk: right, segments: [seg(5, 9, "abertura"), seg(40, 45, "depois")] },
  ]);
  expect(result.map((s) => s.text)).toEqual(["abertura", "depois"]);
});

test("stitch keeps text that only chunk A has when no words are shared", () => {
  const result = stitch([
    { chunk: left, segments: [seg(100, 104, "antes"), seg(108, 114, "só o primeiro ouviu isto")] },
    { chunk: right, segments: [seg(40, 45, "depois")] },
  ]);
  expect(result.map((s) => s.text)).toEqual(["antes", "só o primeiro ouviu isto", "depois"]);
});

test("stitch still removes the overlap when both chunks heard different wording", () => {
  const result = stitch([
    { chunk: left, segments: [seg(95, 100, "um dois"), seg(110, 118, "tres quatro")] },
    { chunk: right, segments: [seg(5, 10, "uma duas"), seg(20, 28, "tres versao b"), seg(40, 45, "depois")] },
  ]);
  expect(result.map((s) => s.text)).toEqual(["um dois", "tres versao b", "depois"]);
});

test("stitch ignores a repeated phrase whose two copies are far apart in time", () => {
  const phrase = "o presidente da república de moçambique";
  const result = stitch([
    { chunk: left, segments: [seg(72, 77, phrase), seg(100, 104, "texto do meio"), seg(108, 114, "mais texto")] },
    { chunk: right, segments: [seg(48, 53, phrase), seg(60, 64, "depois")] },
  ]);
  const text = result.map((s) => s.text).join(" ");
  expect(text).toContain("texto do meio");
  expect(text).toContain("depois");
});

test("ModelChunk accepts a bare empty list", () => {
  expect(ModelChunk.parse([]).segments).toEqual([]);
});

let checkpoint: Checkpoint;
const config = loadConfig({ OPENROUTER_API_KEY: "x" });
beforeEach(async () => {
  checkpoint = new Checkpoint(await mkdtemp(join(tmpdir(), "joins-")));
});
const fakeOr = (chatJson: (req: unknown) => Promise<unknown>) =>
  ({ chatJson: vi.fn(chatJson) }) as unknown as OpenRouter & { chatJson: ReturnType<typeof vi.fn> };
const loadAudio = async () => "QUJD";

test("the prompt spells out the empty answer", async () => {
  const or = fakeOr(async () => ({ segments: [] }));
  await hear({ or, config, checkpoint, loadAudio }, "v.mp4", 100);
  expect(or.chatJson.mock.calls[0]![0].messages[0].content[0].text).toContain('{"segments":[]}');
});

test("every chunk failing stops the run instead of reporting gaps", async () => {
  const or = fakeOr(async () => {
    throw new ModelResponseError("bad");
  });
  await expect(hear({ or, config, checkpoint, loadAudio }, "v.mp4", 300)).rejects.toThrow(/every chunk/i);
});

test("a service outage stops the run instead of becoming a gap", async () => {
  const or = fakeOr(async () => {
    throw new ServiceUnavailableError("down");
  });
  await expect(hear({ or, config, checkpoint, loadAudio }, "v.mp4", 100)).rejects.toThrow(ServiceUnavailableError);
});

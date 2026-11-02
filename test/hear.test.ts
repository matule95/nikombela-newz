import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { Checkpoint } from "../src/checkpoint.js";
import { loadConfig } from "../src/config.js";
import { AccountLimitError, ModelResponseError, type OpenRouter } from "../src/openrouter.js";
import { hear, ModelChunk, stitch, validateChunk } from "../src/steps/hear.js";

const chunk = { index: 0, startS: 0, endS: 600 };
const seg = (start_s: number, end_s: number, text = "Boa noite", speaker = "Speaker 1") => ({
  start_s,
  end_s,
  speaker,
  language: "pt",
  text,
  uncertain: false,
});

test("accepts an empty chunk (music or ads)", () => {
  expect(validateChunk({ segments: [] }, chunk)).toBeNull();
});

test("rejects timestamps outside the chunk", () => {
  expect(validateChunk({ segments: [seg(700, 705)] }, chunk)).toMatch(/timestamp/i);
});

test("rejects a segment that ends before it starts", () => {
  expect(validateChunk({ segments: [seg(20, 10)] }, chunk)).toMatch(/timestamp/i);
});

test("rejects a 6-word phrase repeated 5 or more times", () => {
  const phrase = "o governo anunciou hoje novas medidas";
  const segments = Array.from({ length: 5 }, (_, i) => seg(i * 10, i * 10 + 5, phrase));
  expect(validateChunk({ segments }, chunk)).toMatch(/repeat/i);
});

test("rejects more than 260 words per minute", () => {
  const text = Array.from({ length: 2700 }, (_, i) => `palavra${i}`).join(" ");
  expect(validateChunk({ segments: [seg(0, 600, text)] }, chunk)).toMatch(/words per minute/i);
});

test("does not reject a normal news passage", () => {
  const text = Array.from({ length: 1500 }, (_, i) => `palavra${i}`).join(" ");
  expect(validateChunk({ segments: [seg(0, 600, text)] }, chunk)).toBeNull();
});

test("the rate check ignores a very short final chunk", () => {
  const short = { index: 4, startS: 2280, endS: 2290 };
  expect(validateChunk({ segments: [seg(0, 10, "muito obrigado e boa noite a todos os telespectadores")] }, short)).toBeNull();
});

const a = { index: 0, startS: 0, endS: 600 };
const b = { index: 1, startS: 570, endS: 1170 };

test("stitch removes overlap duplicates using midpoints", () => {
  const result = stitch([
    { chunk: a, segments: [seg(100, 105, "um"), seg(580, 590, "duplicado")] },
    { chunk: b, segments: [seg(10, 20, "duplicado"), seg(40, 50, "dois")] },
  ]);
  expect(result.map((s) => s.text)).toEqual(["um", "duplicado", "dois"]);
  expect(result[1]?.start_s).toBe(580);
});

test("stitch converts to episode time", () => {
  const result = stitch([{ chunk: b, segments: [seg(40, 50)] }]);
  expect(result[0]?.start_s).toBe(610);
  expect(result[0]?.end_s).toBe(620);
});

test("stitch keeps segments in time order", () => {
  const result = stitch([{ chunk: a, segments: [seg(50, 60, "b"), seg(10, 20, "a")] }]);
  expect(result.map((s) => s.text)).toEqual(["a", "b"]);
});

test("stitch prefixes speakers by chunk", () => {
  const result = stitch([{ chunk: a, segments: [seg(0, 5)] }, { chunk: b, segments: [seg(100, 105)] }]);
  expect(result[0]?.speaker).toBe("c0:Speaker 1");
  expect(result[1]?.speaker).toBe("c1:Speaker 1");
});

let checkpoint: Checkpoint;
const config = loadConfig({ OPENROUTER_API_KEY: "x" });
beforeEach(async () => {
  checkpoint = new Checkpoint(await mkdtemp(join(tmpdir(), "hear-")));
});

const fakeOr = (chatJson: (req: { model: string }) => Promise<unknown>) =>
  ({ chatJson: vi.fn(chatJson) }) as unknown as OpenRouter & { chatJson: ReturnType<typeof vi.fn> };
const loadAudio = async () => "QUJD";

test("a failed chunk tries the fallback model", async () => {
  const or = fakeOr(async ({ model }) => {
    if (model === config.models.hear) throw new ModelResponseError("bad");
    return { segments: [seg(1, 2)] };
  });
  const { segments, gaps } = await hear({ or, config, checkpoint, loadAudio }, "v.mp4", 100);
  expect(segments).toHaveLength(1);
  expect(gaps).toEqual([]);
});

test("a chunk failing both models becomes a gap with its time range", async () => {
  const or = fakeOr(async (req) => {
    if (JSON.stringify(req).includes("QkFE")) throw new ModelResponseError("bad");
    return { segments: [] };
  });
  const audio = async (c: { index: number }) => (c.index === 0 ? "QkFE" : "QUJD");
  const { gaps } = await hear({ or, config, checkpoint, loadAudio: audio }, "v.mp4", 200);
  expect(gaps).toEqual([{ start_s: 0, end_s: 120, reason: expect.stringContaining("bad") }]);
});

test("completed chunks are not resent on rerun", async () => {
  const or = fakeOr(async () => ({ segments: [seg(1, 2)] }));
  await hear({ or, config, checkpoint, loadAudio }, "v.mp4", 100);
  await hear({ or, config, checkpoint, loadAudio }, "v.mp4", 100);
  expect(or.chatJson).toHaveBeenCalledTimes(1);
});

test("AccountLimitError is not converted to a gap", async () => {
  const or = fakeOr(async () => {
    throw new AccountLimitError("limit");
  });
  await expect(hear({ or, config, checkpoint, loadAudio }, "v.mp4", 100)).rejects.toThrow(AccountLimitError);
});

test("audio is sent as base64 mp3", async () => {
  const or = fakeOr(async () => ({ segments: [] }));
  await hear({ or, config, checkpoint, loadAudio }, "v.mp4", 100);
  const content = or.chatJson.mock.calls[0]![0].messages[0].content;
  expect(content).toContainEqual({ type: "input_audio", input_audio: { data: "QUJD", format: "mp3" } });
});

const SHARED = "o voo inaugural está previsto para cinco de novembro em vilankulo";

test("stitch keeps a sentence that a time cut would lose when chunk clocks disagree", () => {
  // Chunk A places it after the 585s boundary and chunk B places it before, so a pure
  // time cut would drop it from both.
  const result = stitch([
    { chunk: a, segments: [seg(100, 105, "um"), seg(590, 595, SHARED)] },
    { chunk: b, segments: [seg(8, 13, SHARED), seg(30, 35, "dois")] },
  ]);
  expect(result.map((s) => s.text)).toEqual(["um", SHARED, "dois"]);
});

test("stitch removes a duplicate that a time cut would keep twice", () => {
  const result = stitch([
    { chunk: a, segments: [seg(575, 580, SHARED)] },
    { chunk: b, segments: [seg(20, 25, SHARED), seg(40, 45, "dois")] },
  ]);
  expect(result.filter((s) => s.text === SHARED)).toHaveLength(1);
  expect(result.at(-1)?.text).toBe("dois");
});

test("stitch loses no words when the chunks split a sentence differently", () => {
  const result = stitch([
    { chunk: a, segments: [seg(580, 594, SHARED)] },
    {
      chunk: b,
      segments: [
        seg(10, 14, "o voo inaugural está previsto para"),
        seg(14, 18, "cinco de novembro em vilankulo disse o ministro"),
        seg(30, 35, "dois"),
      ],
    },
  ]);
  const words = result.map((s) => s.text).join(" ");
  expect(words).toContain("disse o ministro");
  expect(words).toContain("dois");
  expect(words).toContain("inaugural");
});

test("stitch keeps everything either side of a failed chunk", () => {
  const c = { index: 2, startS: 1140, endS: 1740 };
  const result = stitch([
    { chunk: a, segments: [seg(590, 595, "fim de a")] },
    { chunk: c, segments: [seg(2, 5, "inicio de c")] },
  ]);
  expect(result.map((s) => s.text)).toEqual(["fim de a", "inicio de c"]);
});

test("rejects timestamps that run backwards", () => {
  expect(validateChunk({ segments: [seg(50, 55), seg(20, 25)] }, chunk)).toMatch(/order/i);
});

test("ModelChunk converts MM:SS to seconds", () => {
  const raw = { segments: [{ start: "01:05", end: "01:09", speaker: "S", language: "pt", text: "x" }] };
  expect(ModelChunk.parse(raw).segments[0]).toMatchObject({ start_s: 65, end_s: 69, uncertain: false });
});

test("ModelChunk rejects bare seconds", () => {
  const raw = { segments: [{ start: "65", end: "69", speaker: "S", language: "pt", text: "x" }] };
  expect(() => ModelChunk.parse(raw)).toThrow();
});

test("the prompt asks for MM:SS timestamps", async () => {
  const or = fakeOr(async () => ({ segments: [] }));
  await hear({ or, config, checkpoint, loadAudio }, "v.mp4", 100);
  const text = or.chatJson.mock.calls[0]![0].messages[0].content[0].text;
  expect(text).toContain("MM:SS");
});

test("a 12 minute episode is cut into 2 minute chunks", async () => {
  const or = fakeOr(async () => ({ segments: [] }));
  await hear({ or, config, checkpoint, loadAudio }, "v.mp4", 720);
  expect(or.chatJson).toHaveBeenCalledTimes(8);
});

test("stitch keeps one copy of a sentence the chunks wrote slightly differently", () => {
  const result = stitch([
    { chunk: a, segments: [seg(575, 585, "dizem não estar preparados para pagar mais cinco meticais a partir do dia 7 de novembro")] },
    { chunk: b, segments: [seg(10, 20, "dizem não estar preparados para pagar mais cinco meticais a partir do dia sete de novembro"), seg(30, 35, "dois")] },
  ]);
  const text = result.map((s) => s.text).join(" ");
  expect(text.match(/dizem/g)).toHaveLength(1);
  expect(text).toContain("dois");
});

test("stitch joins inside long segments at the shared words, losing and repeating nothing", () => {
  const before = "alfa bravo charlie delta";
  const shared = "echo foxtrot golf hotel india juliet";
  const after = "kilo lima mike november";
  const result = stitch([
    { chunk: a, segments: [seg(540, 598, `${before} ${shared}`)] },
    { chunk: b, segments: [seg(0, 50, `${shared} ${after}`)] },
  ]);
  expect(result.map((s) => s.text).join(" ")).toBe(`${before} ${shared} ${after}`);
});

test("stitch drops what chunk A wrote after the join in favour of chunk B", () => {
  const shared = "echo foxtrot golf hotel india juliet";
  const result = stitch([
    { chunk: a, segments: [seg(570, 590, shared), seg(590, 600, "kilo li")] },
    { chunk: b, segments: [seg(0, 20, shared), seg(20, 40, "kilo lima mike")] },
  ]);
  expect(result.map((s) => s.text).join(" ")).toBe(`${shared} kilo lima mike`);
});

test("a trimmed segment keeps its punctuation and original spelling", () => {
  const result = stitch([
    { chunk: a, segments: [seg(570, 590, "Echo, foxtrot golf hotel india.")] },
    { chunk: b, segments: [seg(0, 20, "echo foxtrot golf hotel india. Juliet, Kilo!")] },
  ]);
  expect(result.map((s) => s.text).join(" ")).toBe("Echo, foxtrot golf hotel india. Juliet, Kilo!");
});

test("a trimmed segment's times move with the text", () => {
  const result = stitch([
    { chunk: a, segments: [seg(570, 590, "echo foxtrot golf hotel india")] },
    { chunk: b, segments: [seg(0, 20, "echo foxtrot golf hotel india kilo lima mike november oscar")] },
  ]);
  expect(result[1]?.start_s).toBeGreaterThan(570);
  expect(result[1]?.end_s).toBe(590);
});

test("the prompt states the exact clip length", async () => {
  const or = fakeOr(async () => ({ segments: [] }));
  await hear({ or, config, checkpoint, loadAudio }, "v.mp4", 100);
  const text = or.chatJson.mock.calls[0]![0].messages[0].content[0].text;
  expect(text).toContain("01:40");
});

test("the prompt limits segment length", async () => {
  const or = fakeOr(async () => ({ segments: [] }));
  await hear({ or, config, checkpoint, loadAudio }, "v.mp4", 100);
  expect(or.chatJson.mock.calls[0]![0].messages[0].content[0].text).toContain("15 seconds");
});

test("stitch joins at the latest shared run, because a chunk can skip its opening words", () => {
  const long = "alfa bravo charlie delta echo foxtrot golf hotel india juliet";
  const skipped = "esta frase foi ignorada no segundo excerto";
  const late = "kilo lima mike november oscar";
  const result = stitch([
    { chunk: a, segments: [seg(570, 580, long), seg(580, 588, skipped), seg(588, 598, late)] },
    { chunk: b, segments: [seg(0, 10, long), seg(10, 20, late), seg(30, 35, "papa quebec")] },
  ]);
  expect(result.map((s) => s.text).join(" ")).toBe(`${long} ${skipped} ${late} papa quebec`);
});

import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { Checkpoint } from "../src/checkpoint.js";
import { loadConfig } from "../src/config.js";
import { AccountLimitError, ModelResponseError, type OpenRouter } from "../src/openrouter.js";
import type { OnScreenEvent } from "../src/schema.js";
import { BatchEvents, batchFrames, dedupeEvents, see } from "../src/steps/see.js";

const config = loadConfig({ OPENROUTER_API_KEY: "x" });
const event = (t: number, text: string, kind: OnScreenEvent["kind"] = "ticker"): OnScreenEvent => ({ t, kind, text });

test("batches 95 frames into 40, 40, 15", () => {
  const frames = Array.from({ length: 95 }, (_, i) => ({ t: i * 4, path: `${i}.jpg` }));
  expect(batchFrames(frames).map((b) => b.length)).toEqual([40, 40, 15]);
});

test("merges repeated identical events, keeping the first time", () => {
  expect(dedupeEvents([event(8, "A"), event(12, "A"), event(16, "A")])).toEqual([event(8, "A")]);
});

test("keeps the same text when it reappears later", () => {
  const result = dedupeEvents([event(8, "A"), event(100, "A")]);
  expect(result.map((e) => e.t)).toEqual([8, 100]);
});

test("the same text of a different kind is kept", () => {
  const result = dedupeEvents([event(8, "A", "ticker"), event(8, "A", "headline")]);
  expect(result).toHaveLength(2);
});

test("a long-running caption merges against its latest sighting", () => {
  const result = dedupeEvents([event(0, "A"), event(25, "A"), event(50, "A")]);
  expect(result).toEqual([event(0, "A")]);
});

let checkpoint: Checkpoint;
let frames: { t: number; path: string }[];
beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), "see-"));
  checkpoint = new Checkpoint(join(dir, "ck"));
  const path = join(dir, "f.jpg");
  await writeFile(path, "jpeg");
  frames = Array.from({ length: 45 }, (_, i) => ({ t: i * 4, path }));
});

const fakeOr = (chatJson: (req: unknown) => Promise<unknown>) =>
  ({ chatJson: vi.fn(chatJson) }) as unknown as OpenRouter & { chatJson: ReturnType<typeof vi.fn> };
const loadFrames = async () => frames;
const firstFrameLabel = (req: unknown) =>
  (req as { messages: { content: { text?: string }[] }[] }).messages[0]!.content[1]!.text;

test("drops events whose t matches no frame in the batch", async () => {
  const or = fakeOr(async () => ({ events: [event(8, "real"), event(9999, "invented")] }));
  const { events } = await see({ or, config, checkpoint, loadFrames }, "v.mp4");
  expect(events.map((e) => e.text)).toEqual(["real"]);
});

test("a failed batch becomes a visual gap and the run continues", async () => {
  const or = fakeOr(async (req) => {
    if (firstFrameLabel(req) === "t=0") throw new ModelResponseError("bad");
    return { events: [event(160, "kept")] };
  });
  const { events, gaps } = await see({ or, config, checkpoint, loadFrames }, "v.mp4");
  expect(events.map((e) => e.text)).toEqual(["kept"]);
  expect(gaps).toHaveLength(1);
  expect(gaps[0]).toMatchObject({ start_s: 0, end_s: 156 });
});

test("completed batches are not resent on rerun", async () => {
  const or = fakeOr(async () => ({ events: [] }));
  await see({ or, config, checkpoint, loadFrames }, "v.mp4");
  await see({ or, config, checkpoint, loadFrames }, "v.mp4");
  expect(or.chatJson).toHaveBeenCalledTimes(2);
});

test("each frame is preceded by its timestamp", async () => {
  const or = fakeOr(async () => ({ events: [] }));
  await see({ or, config, checkpoint, loadFrames }, "v.mp4");
  const call = or.chatJson.mock.calls.find(([req]) => firstFrameLabel(req) === "t=0")!;
  const content = call[0].messages[0].content;
  expect(content[1]).toEqual({ type: "text", text: "t=0" });
  expect(content[2].type).toBe("image_url");
  expect(content[2].image_url.url).toMatch(/^data:image\/jpeg;base64,/);
});

test("AccountLimitError stops the run", async () => {
  const or = fakeOr(async () => {
    throw new AccountLimitError("limit");
  });
  await expect(see({ or, config, checkpoint, loadFrames }, "v.mp4")).rejects.toThrow(AccountLimitError);
});

test("a caption with an empty name or role from the model is accepted", () => {
  const parsed = BatchEvents.parse({ events: [{ t: 4, kind: "caption", text: "Ana", name: null, role: null }] });
  expect(parsed.events).toEqual([{ t: 4, kind: "caption", text: "Ana" }]);
});

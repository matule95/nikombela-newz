import { mkdtemp, readdir, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test } from "vitest";
import { z } from "zod";
import { Checkpoint } from "../src/checkpoint.js";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "ckpt-"));
});

const Thing = z.object({ a: z.number() });

test("write then read round-trips and creates nested folders", async () => {
  const c = new Checkpoint(dir);
  await c.write("hear/0003", { a: 1 });
  expect(await c.has("hear/0003")).toBe(true);
  expect(await c.read("hear/0003", Thing)).toEqual({ a: 1 });
});

test("a missing checkpoint is reported as absent", async () => {
  expect(await new Checkpoint(dir).has("nope")).toBe(false);
});

test("an interrupted write leaves no readable checkpoint", async () => {
  await mkdir(join(dir, "hear"), { recursive: true });
  await writeFile(join(dir, "hear", "0001.json.tmp"), '{"a":');
  expect(await new Checkpoint(dir).has("hear/0001")).toBe(false);
});

test("write leaves no temp file behind", async () => {
  await new Checkpoint(dir).write("find", { a: 1 });
  expect(await readdir(dir)).toEqual(["find.json"]);
});

test("read rejects a checkpoint that fails its schema", async () => {
  const c = new Checkpoint(dir);
  await c.write("find", { a: "x" });
  await expect(c.read("find", Thing)).rejects.toThrow();
});

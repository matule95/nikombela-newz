import { spawnSync } from "node:child_process";
import { createReadStream, readFileSync } from "node:fs";
import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, expect, test } from "vitest";
import { downloadHls, probeShortestStreamS } from "../src/ffmpeg.js";

let dir: string;
let origin: string;
let stalled = false;
const server = createServer((req, res) => {
  // The first request for one segment goes silent halfway, like a connection that dropped.
  if (req.url === "/stall-v/m1.ts" && !stalled) {
    stalled = true;
    const body = readFileSync(join(dir, "ok-v", "m1.ts"));
    res.writeHead(200, { "Content-Length": body.length });
    res.write(body.subarray(0, 1000));
    return;
  }
  // A segment that never answers at all, like a connection that opened and then went quiet.
  if (req.url === "/hang-v/m1.ts") return;
  createReadStream(join(dir, req.url!.slice(1).replace(/^(stall|hang)-/, "ok-")))
    .on("error", () => res.writeHead(404).end())
    .pipe(res);
});
const ffmpeg = (...args: string[]) =>
  expect(spawnSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args]).status).toBe(0);

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "hls-"));
  for (const set of ["ok", "bad"]) {
    await mkdir(join(dir, `${set}-v`));
    await mkdir(join(dir, `${set}-a`));
    ffmpeg(
      "-f", "lavfi", "-i", "testsrc=s=320x180:d=24:r=10", "-pix_fmt", "yuv420p", "-g", "20",
      "-hls_time", "4", "-hls_list_size", "0", join(dir, `${set}-v`, "m.m3u8"),
    );
    ffmpeg(
      "-f", "lavfi", "-i", "sine=frequency=440:duration=24", "-c:a", "aac",
      "-hls_time", "4", "-hls_list_size", "0", join(dir, `${set}-a`, "m.m3u8"),
    );
  }
  const segments = (await readdir(join(dir, "bad-a"))).filter((f) => f.endsWith(".ts")).sort();
  await rm(join(dir, "bad-a", segments[2]!));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
  server.closeAllConnections();
  server.close();
});

test("a complete stream downloads", async () => {
  const out = join(dir, "ok.mp4");
  await downloadHls({ videoUrl: `${origin}/ok-v/m.m3u8`, audioUrl: `${origin}/ok-a/m.m3u8` }, out);
  expect(await probeShortestStreamS(out)).toBeCloseTo(24, 0);
});

test("a missing segment fails the download, without naming the URL", async () => {
  const failure = await downloadHls(
    { videoUrl: `${origin}/bad-v/m.m3u8`, audioUrl: `${origin}/bad-a/m.m3u8` },
    join(dir, "bad.mp4"),
  ).catch((e: Error) => e);
  expect(failure).toBeInstanceOf(Error);
  expect(String(failure)).toMatch(/segment/i);
  expect(String(failure)).not.toContain(origin);
});

test("a segment that goes silent is fetched again", async () => {
  const out = join(dir, "stall.mp4");
  await downloadHls({ videoUrl: `${origin}/stall-v/m.m3u8`, audioUrl: `${origin}/stall-a/m.m3u8` }, out, { readTimeoutS: 1 });
  expect(stalled).toBe(true);
  expect(await probeShortestStreamS(out)).toBeCloseTo(24, 0);
}, 20_000);

test("a download that stops receiving data fails instead of waiting forever", async () => {
  const started = Date.now();
  const failure = await downloadHls(
    { videoUrl: `${origin}/hang-v/m.m3u8`, audioUrl: `${origin}/hang-a/m.m3u8` },
    join(dir, "hang.mp4"),
    { stallS: 3 },
  ).catch((e: Error) => e);
  expect(String(failure)).toMatch(/stopped receiving data/i);
  expect(Date.now() - started).toBeLessThan(20_000);
}, 30_000);

test("probeShortestStreamS reports truncated audio", async () => {
  const out = join(dir, "short.mp4");
  ffmpeg(
    "-f", "lavfi", "-i", "testsrc=s=320x180:d=20:r=10", "-f", "lavfi", "-i", "sine=duration=12",
    "-pix_fmt", "yuv420p", out,
  );
  expect(await probeShortestStreamS(out)).toBeCloseTo(12, 0);
});

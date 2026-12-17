import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test } from "vitest";
import { createSiteServer, siteFile } from "../src/serve.js";

let server: Server;
let base: string;
beforeEach(async () => {
  const root = await mkdtemp(join(tmpdir(), "serve-"));
  const dir = join(root, "output", "site");
  await mkdir(join(dir, "fonts"), { recursive: true });
  await mkdir(join(dir, "data"));
  await writeFile(join(dir, "index.html"), "<p>leitor</p>");
  await writeFile(join(dir, "app.js"), "// app");
  await writeFile(join(dir, "app.css"), "p{}");
  await writeFile(join(dir, "fonts", "Geist-Variable.woff2"), "font");
  await writeFile(join(dir, "data", "editions.json"), '{"editions":[]}');
  await writeFile(join(dir, "data", "2026-11-01.json"), "{}");
  await writeFile(join(dir, "data", "x.json.tmp"), "{}");
  await writeFile(join(dir, "old.html"), "<p>velha</p>");
  await writeFile(join(root, "output", "2026-11-01.json"), '{"transcript":"secret"}');
  await writeFile(join(root, ".env"), "OPENROUTER_API_KEY=secret");
  server = createSiteServer(dir);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(() => new Promise((resolve) => server.close(resolve)));

test.each([
  ["/", "text/html"],
  ["/index.html", "text/html"],
  ["/app.js?v=8", "text/javascript"],
  ["/app.css", "text/css"],
  ["/fonts/Geist-Variable.woff2", "font/woff2"],
  ["/data/editions.json", "application/json"],
  ["/data/2026-11-01.json", "application/json"],
])("%s is served as %s", async (path, type) => {
  const response = await fetch(`${base}${path}`);
  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toContain(type);
  expect(response.headers.get("cache-control")).toBe("no-cache");
});

test("the root is the reader", async () => {
  expect(await (await fetch(`${base}/`)).text()).toContain("leitor");
});

test.each([
  ["/2026-11-01.json"],
  ["/data/../2026-11-01.json"],
  ["/data/%2e%2e/2026-11-01.json"],
  ["/data/..%2f..%2f2026-11-01.json"],
  ["/fonts/%2e%2e/%2e%2e/.env"],
  ["/data/x.json.tmp"],
  ["/data/a/b.json"],
  ["/app.js/"],
  ["/%"],
  ["/old.html"],
])("%s is not served", async (path) => {
  const response = await fetch(`${base}${path}`);
  expect(response.status).toBe(404);
  expect(await response.text()).not.toContain("secret");
});

test("only the reader's own files are allowed", () => {
  expect(siteFile("/", "d")).toEqual({ file: join("d", "index.html"), type: "text/html; charset=utf-8" });
  expect(siteFile("/data/2026-10-31-31-out-2026-3.json", "d")?.file).toBe(join("d", "data", "2026-10-31-31-out-2026-3.json"));
  for (const path of ["/a/b.html", "/../x.html", "/.env", "/x.json", "/data/x.json.tmp", "/fonts/x.ttf", "/app.js.map"]) {
    expect(siteFile(path, "d")).toBeNull();
  }
});

test("writing is refused", async () => {
  expect((await fetch(`${base}/`, { method: "POST" })).status).toBe(405);
});

import { createServer, type Server } from "node:http";
import { readFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_PORT = 8080;

// The reader's own files, and nothing else. Transcripts and work files stay outside the site folder,
// and these names can't climb out of it: no "..", no extra folders, no other extensions.
const ALLOWED = /^(?:index\.html|app\.css|app\.js|fonts\/[\w-]+\.woff2|data\/[\w-]+\.json)$/;
const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  woff2: "font/woff2",
};

export function siteFile(path: string, dir: string): { file: string; type: string } | null {
  let name: string;
  try {
    name = decodeURIComponent(path.split("?")[0]!).slice(1) || "index.html";
  } catch {
    return null;
  }
  if (!ALLOWED.test(name)) return null;
  return { file: join(dir, ...name.split("/")), type: TYPES[name.slice(name.lastIndexOf(".") + 1)]! };
}

export function createSiteServer(dir: string): Server {
  return createServer(async (request, response) => {
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405).end();
      return;
    }
    const found = siteFile(request.url ?? "/", dir);
    const body = found && (await readFile(found.file).catch(() => null));
    if (!found || !body) {
      response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" }).end("Página não encontrada.");
      return;
    }
    response
      .writeHead(200, { "Content-Type": found.type, "Cache-Control": "no-cache" })
      .end(request.method === "HEAD" ? undefined : body);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || DEFAULT_PORT;
  createSiteServer(join("output", "site")).listen(port, "0.0.0.0", () => {
    const addresses = Object.values(networkInterfaces())
      .flat()
      .filter((address) => address?.family === "IPv4" && !address.internal);
    console.log(`Serving the reader at http://localhost:${port}`);
    for (const address of addresses) console.log(`On your network: http://${address!.address}:${port}`);
  });
}

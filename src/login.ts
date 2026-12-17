import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { assertSignedIn, isSignedIn, withBrowser } from "./browser.js";
import { exportState, importState, parseLoginArgs, type StorageState } from "./session.js";

const LOGIN_URL = "https://www.stvplay.co.mz/login";
const SHOW_URL = "https://www.stvplay.co.mz/jornal-da-noite";
const WAIT_MS = 15 * 60 * 1000;

async function signIn(): Promise<void> {
  await withBrowser(
    async (page) => {
      await page.goto(LOGIN_URL);
      console.log("Sign in to STV Play in the browser window. It closes by itself when you're done.");
      const deadline = Date.now() + WAIT_MS;
      while (Date.now() < deadline) {
        await delay(2_000);
        if (page.isClosed()) throw new Error("The window was closed before sign-in finished.");
        if (!page.url().includes("/login") && (await isSignedIn(page))) {
          console.log("Signed in. The session is saved.");
          return;
        }
      }
      throw new Error("Timed out waiting for sign-in.");
    },
    { headed: true },
  );
}

// npm run login -- --export <file>: writes the session cookies to a file, for another computer.
async function exportTo(file: string): Promise<void> {
  await withBrowser(async (page) => {
    await page.goto(SHOW_URL, { waitUntil: "domcontentloaded" });
    await assertSignedIn(page);
    const state = await exportState(page);
    await writeFile(file, JSON.stringify(state), { mode: 0o600 });
    console.log(`Session written to ${file}. It works like a password: delete it after the import.`);
  });
}

// npm run login -- --import <file>: puts a session from another computer into this computer's profile.
async function importFrom(file: string): Promise<void> {
  const state = JSON.parse(await readFile(file, "utf8")) as StorageState;
  await withBrowser(async (page) => {
    await importState(page, state);
    await page.goto(SHOW_URL, { waitUntil: "domcontentloaded" });
    await assertSignedIn(page);
    console.log("Signed in with the imported session. The session is saved. Delete the file now.");
  });
}

if (existsSync(".env")) process.loadEnvFile(".env");

try {
  const login = parseLoginArgs(process.argv.slice(2));
  if (login.action === "export") await exportTo(login.file);
  else if (login.action === "import") await importFrom(login.file);
  else await signIn();
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}

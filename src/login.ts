import { existsSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { isSignedIn, withBrowser } from "./browser.js";

const LOGIN_URL = "https://www.stvplay.co.mz/login";
const WAIT_MS = 15 * 60 * 1000;

// BROWSER in .env picks the browser, the same as for the pipeline.
if (existsSync(".env")) process.loadEnvFile(".env");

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
).catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});

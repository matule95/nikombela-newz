import { join } from "node:path";
import { chromium, type Page } from "playwright";

const PROFILE_DIR = join(".auth", "profile");

export class SignedOutError extends Error {
  constructor() {
    super("Not signed in to STV Play. Run `npm run login` and sign in, then run this again.");
  }
}

export async function withBrowser<T>(
  fn: (page: Page) => Promise<T>,
  opts: { headed?: boolean } = {},
): Promise<T> {
  // Edge has the H.264 codecs that Playwright's bundled Chromium lacks.
  const context = await chromium.launchPersistentContext(PROFILE_DIR, {
    channel: "msedge",
    headless: !opts.headed,
    args: ["--mute-audio"],
  });
  try {
    return await fn(context.pages()[0] ?? (await context.newPage()));
  } finally {
    await context.close().catch(() => {});
  }
}

export async function isSignedIn(page: Page): Promise<boolean> {
  return (await page.locator('a[href*="/login"]').count()) === 0;
}

export async function assertSignedIn(page: Page): Promise<void> {
  if (!(await isSignedIn(page))) throw new SignedOutError();
}

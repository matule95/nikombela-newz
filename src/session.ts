// Moves an STV Play session between computers. The browser profile in .auth/ can't be copied:
// the browser encrypts its cookies for one computer. So the cookies go out as a Playwright storage state,
// and come in on the other computer into its own profile.
import { parseArgs } from "node:util";
import type { BrowserContext, Page } from "playwright";

export type StorageState = Awaited<ReturnType<BrowserContext["storageState"]>>;
type Cookie = StorageState["cookies"][number];
type Item = StorageState["origins"][number]["localStorage"][number];

export type LoginAction = { action: "signin" } | { action: "export" | "import"; file: string };

export function parseLoginArgs(argv: string[]): LoginAction {
  const { values } = parseArgs({
    args: argv,
    options: { export: { type: "string" }, import: { type: "string" } },
    strict: true,
  });
  if (values.export !== undefined && values.import !== undefined) {
    throw new Error("Use only one of --export and --import.");
  }
  if (values.export !== undefined) return { action: "export", file: values.export };
  if (values.import !== undefined) return { action: "import", file: values.import };
  return { action: "signin" };
}

// The part of a Playwright page that importState uses.
export interface SessionPage {
  context(): { addCookies(cookies: Cookie[]): Promise<void> };
  goto(url: string): Promise<unknown>;
  evaluate(fn: (items: Item[]) => void, items: Item[]): Promise<unknown>;
}

export async function importState(page: SessionPage, state: StorageState): Promise<void> {
  await page.context().addCookies(state.cookies);
  for (const { origin, localStorage } of state.origins) {
    if (localStorage.length === 0) continue;
    await page.goto(origin);
    await page.evaluate((items) => {
      for (const { name, value } of items) window.localStorage.setItem(name, value);
    }, localStorage);
  }
}

export async function exportState(page: Page): Promise<StorageState> {
  return page.context().storageState();
}

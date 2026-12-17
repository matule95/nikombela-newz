import { describe, expect, it } from "vitest";
import { browserChannel } from "../src/browser.js";

describe("browserChannel", () => {
  it("uses Edge when BROWSER is not set or is empty", () => {
    expect(browserChannel({})).toBe("msedge");
    expect(browserChannel({ BROWSER: " " })).toBe("msedge");
  });

  it("accepts edge and chrome in any case", () => {
    expect(browserChannel({ BROWSER: "Edge" })).toBe("msedge");
    expect(browserChannel({ BROWSER: "CHROME" })).toBe("chrome");
  });

  it("refuses other browsers", () => {
    expect(() => browserChannel({ BROWSER: "firefox" })).toThrow(/edge" or "chrome/);
  });
});

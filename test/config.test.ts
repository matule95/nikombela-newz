import { expect, test } from "vitest";
import { loadConfig } from "../src/config.js";

test("requires OPENROUTER_API_KEY", () => {
  expect(() => loadConfig({})).toThrow(/OPENROUTER_API_KEY/);
});

test("applies spec defaults", () => {
  const c = loadConfig({ OPENROUTER_API_KEY: "x" });
  expect(c.summaryLanguage).toBe("Portuguese, as written in Mozambique");
  expect(c.models.digest).toBe("anthropic/claude-sonnet-5.5");
  expect(c.models.hear).toBe("google/gemini-3.7-flash");
  expect(c.models.hearFallback).toBe("google/gemini-3.5-flash");
  expect(c.models.see).toBe("google/gemini-3.5-flash-lite");
  expect(c.models.storify).toBe("anthropic/claude-sonnet-5.5");
  expect(c.models.research).toBe("perplexity/sonar");
  expect(c.models.summarise).toBe("anthropic/claude-sonnet-5.5");
});

test("applies context model defaults", () => {
  const c = loadConfig({ OPENROUTER_API_KEY: "x" });
  expect(c.models.embed).toBe("baai/bge-m3");
  expect(c.models.link).toBe("anthropic/claude-haiku-5.5");
  expect(c.models.context).toBe("anthropic/claude-sonnet-5.5");
});

test("env overrides a default model and the language", () => {
  const c = loadConfig({ OPENROUTER_API_KEY: "x", MODEL_SEE: "other/m", SUMMARY_LANGUAGE: "Portuguese" });
  expect(c.models.see).toBe("other/m");
  expect(c.summaryLanguage).toBe("Portuguese");
});

test("an empty key counts as missing", () => {
  expect(() => loadConfig({ OPENROUTER_API_KEY: "  " })).toThrow(/OPENROUTER_API_KEY/);
});

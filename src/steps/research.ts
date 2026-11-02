import { z } from "zod";
import type { Checkpoint } from "../checkpoint.js";
import type { Config } from "../config.js";
import { ModelResponseError, type OpenRouter } from "../openrouter.js";
import { mapLimit } from "../pool.js";
import { Source } from "../schema.js";
import type { BuiltStory } from "./storify.js";

const CONCURRENCY = 4;
const GIST_CHARS = 800;

export const Research = z.object({ text: z.string(), sources: z.array(Source) });
export type Research = z.infer<typeof Research>;

function buildQuery(story: BuiltStory, date: string): string {
  const people = story.speakers.filter((s) => s.source !== "unknown").map((s) => `${s.name} (${s.role})`);
  const screen = story.on_screen_text.map((e) => e.text);
  const gist = story.transcript.map((s) => s.text).join(" ").slice(0, GIST_CHARS);
  return `Find what has been reported online about this news story from Mozambique, broadcast on ${date} by the television channel STV. Prefer Mozambican and international news sources, and reports published around that date. Report only what sources say, and say so if you find nothing about this story.

Headline: ${story.headline}
People: ${people.join("; ") || "unknown"}
On-screen text: ${screen.join("; ") || "none"}
What the broadcast said: ${gist}`;
}

export async function researchStories(
  deps: { or: OpenRouter; config: Config; checkpoint: Checkpoint },
  stories: BuiltStory[],
  date: string,
): Promise<Map<number, Research>> {
  const eligible = stories.filter((s) => s.type === "news" || s.type === "sports");

  const results = await mapLimit(eligible, CONCURRENCY, async (story): Promise<[number, Research]> => {
    const name = `research/${String(story.order).padStart(4, "0")}`;
    if (await deps.checkpoint.has(name)) return [story.order, await deps.checkpoint.read(name, Research)];
    try {
      const { text, citations } = await deps.or.chatText({
        model: deps.config.models.research,
        messages: [{ role: "user", content: buildQuery(story, date) }],
      });
      const research = { text, sources: citations };
      await deps.checkpoint.write(name, research);
      return [story.order, research];
    } catch (error) {
      if (!(error instanceof ModelResponseError)) throw error;
      return [story.order, { text: "", sources: [] }];
    }
  });
  return new Map(results);
}

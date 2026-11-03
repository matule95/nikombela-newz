export interface Config {
  openrouterApiKey: string;
  summaryLanguage: string;
  frameFilter: "all" | "caption-band";
  models: {
    hear: string;
    hearFallback: string;
    see: string;
    storify: string;
    research: string;
    summarise: string;
    digest: string;
    embed: string;
    link: string;
    context: string;
  };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const openrouterApiKey = env.OPENROUTER_API_KEY?.trim();
  if (!openrouterApiKey) {
    throw new Error("OPENROUTER_API_KEY is not set. Add it to .env (see .env.example).");
  }
  const frameFilter = env.FRAME_FILTER?.trim() || "caption-band";
  if (frameFilter !== "all" && frameFilter !== "caption-band") {
    throw new Error("FRAME_FILTER must be all or caption-band.");
  }
  return {
    openrouterApiKey,
    frameFilter,
    summaryLanguage: env.SUMMARY_LANGUAGE?.trim() || "Portuguese, as written in Mozambique",
    models: {
      hear: env.MODEL_HEAR || "google/gemini-3.7-flash",
      hearFallback: env.MODEL_HEAR_FALLBACK || "google/gemini-3.5-flash",
      see: env.MODEL_SEE || "google/gemini-3.5-flash-lite",
      storify: env.MODEL_STORIFY || "anthropic/claude-sonnet-5.5",
      research: env.MODEL_RESEARCH || "perplexity/sonar",
      summarise: env.MODEL_SUMMARISE || "anthropic/claude-sonnet-5.5",
      digest: env.MODEL_DIGEST || "anthropic/claude-sonnet-5.5",
      embed: env.MODEL_EMBED || "baai/bge-m3",
      link: env.MODEL_LINK || "anthropic/claude-haiku-5.5",
      context: env.MODEL_CONTEXT || "anthropic/claude-sonnet-5.5",
    },
  };
}

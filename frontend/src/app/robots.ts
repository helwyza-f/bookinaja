import type { MetadataRoute } from "next";

// Area privat yang tidak perlu diindeks oleh crawler mana pun.
const PRIVATE = ["/dashboard/", "/user/", "/login", "/register", "/reset-password"];

// Crawler mesin pencari & AI assistant yang diizinkan eksplisit, supaya
// Bookinaja bisa dikutip saat orang bertanya ke ChatGPT, Claude, Perplexity,
// Gemini, Copilot, dll. (lihat juga /llms.txt).
const AI_AND_SEARCH_BOTS = [
  "Googlebot",
  "Google-Extended",
  "Bingbot",
  "OAI-SearchBot",
  "GPTBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "Claude-User",
  "PerplexityBot",
  "Perplexity-User",
  "Applebot",
  "Applebot-Extended",
  "DuckAssistBot",
  "meta-externalagent",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: PRIVATE,
      },
      ...AI_AND_SEARCH_BOTS.map((userAgent) => ({
        userAgent,
        allow: "/",
        disallow: PRIVATE,
      })),
    ],
    sitemap: "https://bookinaja.com/sitemap.xml",
    host: "https://bookinaja.com",
  };
}

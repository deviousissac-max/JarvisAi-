import "dotenv/config";
import { readFileSync } from "node:fs";

const env = (k: string, d = "") => process.env[k]?.trim() ?? d;

export const config = {
  port: Number(env("PORT", "8787")),
  groqKey: env("GROQ_API_KEY"),
  groqModel: env("GROQ_MODEL", "openai/gpt-oss-120b"),
  groqSttModel: env("GROQ_STT_MODEL", "whisper-large-v3-turbo"),
  fishKey: env("FISH_AUDIO_API_KEY"),
  fishModelId: env("FISH_AUDIO_MODEL_ID"),
  tavilyKey: env("TAVILY_API_KEY"),
  searchMonthlyLimit: Number(env("SEARCH_MONTHLY_LIMIT", "150")),
  accessToken: env("APP_ACCESS_TOKEN"),
  memoryFile: env("MEMORY_FILE", "./data/memory.json"),
  memoryInjectLimit: Number(env("MEMORY_INJECT_LIMIT", "40")),
  googleClientId: env("GOOGLE_CLIENT_ID"),
  googleClientSecret: env("GOOGLE_CLIENT_SECRET"),
  googleRedirectPath: env("GOOGLE_REDIRECT_PATH", "/api/google/callback"),
  baseAppUrl: env("BASE_APP_URL"), // e.g. https://jarvis-xxxx.onrender.com — used for the OAuth redirect
  tokenFile: env("GOOGLE_TOKEN_FILE", "./data/google-tokens.json"),
};

export const GROQ_BASE = "https://api.groq.com/openai/v1";
export const FISH_TTS_URL = "https://api.fish.audio/v1/tts";
export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_SCOPES = [
  "openid",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.readonly",
];

export function configStatus() {
  return {
    groq: Boolean(config.groqKey),
    fish: Boolean(config.fishKey && config.fishModelId),
    search: Boolean(config.tavilyKey),
    google: Boolean(config.googleClientId && config.googleClientSecret),
  };
}

export function readSystemPromptOverride(): string | null {
  try { return readFileSync("prompts/system.txt", "utf8"); } catch { return null; }
}

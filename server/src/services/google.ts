import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID, createHash } from "node:crypto";
import { config, GOOGLE_TOKEN_URL, GOOGLE_SCOPES } from "../config.js";

export interface StoredToken {
  access_token?: string;
  refresh_token?: string;
  expiry?: number; // epoch ms
  email?: string;
}
export interface Tokens extends StoredToken { access_token: string }

const FILE = path.resolve(config.tokenFile);
let cache: StoredToken | null = null;

async function load(): Promise<StoredToken | null> {
  if (cache) return cache;
  try { cache = JSON.parse(await fs.readFile(FILE, "utf8")); } catch { cache = null; }
  return cache;
}

async function save(t: StoredToken) {
  cache = t;
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  await fs.writeFile(FILE + ".tmp", JSON.stringify(t));
  await fs.rename(FILE + ".tmp", FILE);
}

export function googleConfigured(): boolean {
  return Boolean(config.googleClientId && config.googleClientSecret);
}

export function redirectUri(): string {
  return config.baseAppUrl?.replace(/\/+$/, "") + config.googleRedirectPath;
}

export function buildAuthUrl(state: string): string {
  const p = new URLSearchParams({
    client_id: config.googleClientId,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: GOOGLE_SCOPES.join(" "),
    access_type: "offline", // get a refresh token
    prompt: "consent",
    state,
  });
  return `${"https://accounts.google.com/o/oauth2/v2/auth"}?${p}`;
}

export async function exchangeCode(code: string): Promise<StoredToken> {
  const r = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: config.googleClientId,
      client_secret: config.googleClientSecret,
      redirect_uri: redirectUri(),
      grant_type: "authorization_code",
    }),
  });
  if (!r.ok) throw new Error(`token exchange failed (${r.status})`);
  const d: any = await r.json();
  const t: StoredToken = {
    access_token: d.access_token,
    refresh_token: d.refresh_token,
    expiry: Date.now() + (d.expires_in ?? 3600) * 1000 - 60_000,
  };
  // Fetch the account email for status display
  try {
    const me = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${t.access_token}` },
    });
    if (me.ok) t.email = (await me.json()).email;
  } catch { /* non-fatal */ }
  await save(t);
  return t;
}

export async function disconnect() {
  cache = null;
  await fs.rm(FILE, { force: true });
}

export async function isConnected(): Promise<{ connected: boolean; email?: string }> {
  const t = await load();
  return { connected: Boolean(t?.refresh_token), email: t?.email };
}

/** Returns a valid access token, refreshing it if expired. */
export async function getAccessToken(): Promise<string | null> {
  const t = await load();
  if (!t?.refresh_token) return null;
  if (t.access_token && t.expiry && t.expiry > Date.now()) return t.access_token;
  try {
    const r = await fetch(GOOGLE_TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        refresh_token: t.refresh_token,
        client_id: config.googleClientId,
        client_secret: config.googleClientSecret,
        grant_type: "refresh_token",
      }),
    });
    if (!r.ok) return null;
    const d: any = await r.json();
    await save({ ...t, access_token: d.access_token, expiry: Date.now() + (d.expires_in ?? 3600) * 1000 - 60_000 });
    return d.access_token;
  } catch { return null; }
}

/** Authenticated Google API call, JSON in / JSON out. */
export async function googleApi(method: string, url: string, body?: unknown): Promise<any> {
  const token = await getAccessToken();
  if (!token) throw new Error("NOT_CONNECTED");
  const r = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (r.status === 401) throw new Error("NOT_CONNECTED");
  if (!r.ok) {
    const t = await r.text().catch(() => "");
    throw new Error(`google api ${r.status}: ${t.slice(0, 200)}`);
  }
  const ct = r.headers.get("content-type") ?? "";
  return ct.includes("json") ? r.json() : r.text();
}

export function newState(): string {
  const s = randomUUID() + Date.now().toString(36);
  return createHash("sha256").update(s).digest("hex").slice(0, 32);
}

import { googleApi } from "./google.js";
import { ApiError } from "../middleware.js";

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const CAL = "https://www.googleapis.com/calendar/v3/calendars/primary";

function needConnected() {
  throw new ApiError(503, "Google is not connected yet, sir. Use the Connect Google button in the Calendar or Apps tab.");
}

async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); }
  catch (e: any) {
    if (e?.message === "NOT_CONNECTED") needConnected();
    console.error("[google]", e?.message);
    throw new ApiError(502, "The Google service returned an error.");
  }
}

export async function searchEmail(query: string, max = 5): Promise<any[]> {
  return guard(async () => {
    const list = await googleApi("GET", `${GMAIL}/messages?maxResults=${max}&q=${encodeURIComponent(query)}`);
    const msgs = await Promise.all((list.messages ?? []).slice(0, max).map(async (m: any) => {
      const d = await googleApi("GET", `${GMAIL}/messages/${m.id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From&metadataHeaders=Date`);
      const h: Record<string, string> = {};
      for (const x of d.payload?.headers ?? []) h[x.name.toLowerCase()] = x.value;
      return { id: d.id, snippet: d.snippet, subject: h.subject ?? "(no subject)", from: h.from ?? "", date: h.date ?? "" };
    }));
    return msgs;
  });
}

export async function readEmail(id: string): Promise<string> {
  return guard(async () => {
    const d = await googleApi("GET", `${GMAIL}/messages/${id}?format=full`);
    const h: Record<string, string> = {};
    for (const x of d.payload?.headers ?? []) h[x.name.toLowerCase()] = x.value;
    let body = "";
    const part = d.payload;
    if (part?.body?.data) body = Buffer.from(part.body.data, "base64").toString("utf8");
    else if (part?.parts) {
      const textPart = part.parts.find((p: any) => p.mimeType === "text/plain") ?? part.parts[0];
      if (textPart?.body?.data) body = Buffer.from(textPart.body.data, "base64").toString("utf8");
    }
    return `From: ${h.from ?? "?"}\nTo: ${h.to ?? "?"}\nSubject: ${h.subject ?? "(no subject)"}\nDate: ${h.date ?? ""}\n\n${(body || d.snippet || "").slice(0, 4000)}`;
  });
}

export async function sendEmail(to: string, subject: string, body: string): Promise<string> {
  return guard(async () => {
    const raw = Buffer.from(
      `To: ${to}\r\nSubject: ${subject}\r\nContent-Type: text/plain; charset="UTF-8"\r\n\r\n${body}`
    ).toString("base64url");
    const d = await googleApi("POST", `${GMAIL}/messages/send`, { raw });
    return `Sent (message id: ${d.id}).`;
  });
}

export async function listEvents(max = 10): Promise<any[]> {
  return guard(async () => {
    const now = new Date().toISOString();
    const d = await googleApi("GET", `${CAL}/events?maxResults=${max}&timeMin=${now}&singleEvents=true&orderBy=startTime`);
    return (d.items ?? []).map((e: any) => ({
      id: e.id,
      summary: e.summary ?? "(untitled)",
      start: e.start?.dateTime ?? e.start?.date ?? "?",
      end: e.end?.dateTime ?? e.end?.date ?? "?",
      location: e.location ?? "",
    }));
  });
}

export async function createEvent(summary: string, startISO: string, opts: { description?: string; location?: string; durationMinutes?: number }): Promise<string> {
  return guard(async () => {
    const start = new Date(startISO);
    if (isNaN(start.getTime())) throw new ApiError(400, "Invalid event date/time.");
    const end = new Date(start.getTime() + (opts.durationMinutes ?? 60) * 60_000);
    const body = {
      summary,
      description: opts.description ?? "",
      location: opts.location ?? "",
      start: { dateTime: start.toISOString() },
      end: { dateTime: end.toISOString() },
    };
    const d = await googleApi("POST", `${CAL}/events`, body);
    return `Created "${summary}" (event id: ${d.id}) for ${start.toISOString()}.`;
  });
}

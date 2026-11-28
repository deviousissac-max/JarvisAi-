import { z } from "zod";
import * as memory from "../services/memory.js";
import { config } from "../config.js";
import { evaluate } from "./calculator.js";
import * as searchBudget from "../services/searchBudget.js";
import * as googleTools from "../services/googleTools.js";
import * as google from "../services/google.js";

export interface ToolResult { output: string; confirm?: { actionId: string } }
export interface ToolDef {
  name: string; description: string; parameters: any; requiresConfirmation?: boolean;
  handler: (args: any) => Promise<ToolResult>;
}

const pending = new Map<string, { tool: ToolDef; args: any; expires: number }>();
setInterval(() => { const now = Date.now(); for (const [k, v] of pending) if (v.expires < now) pending.delete(k); }, 60_000);

function ok(output: string): ToolResult { return { output } }
function fail(msg: string): ToolResult { return { output: `ERROR: ${msg}` } }

const defs: ToolDef[] = [
  {
    name: "save_memory",
    description: "Persist a durable fact, preference, or instruction about the user. Only confirm success if the tool reports success.",
    parameters: { type: "object", properties: { text: { type: "string", description: "The fact to remember, phrased concisely." } }, required: ["text"] },
    handler: async (a) => { const t = z.string().min(2).parse(a.text); const m = await memory.addMemory(t); return ok(`Saved (id=${m.id}).`); },
  },
  {
    name: "update_memory",
    description: "Update an existing memory by its id with new text.",
    parameters: { type: "object", properties: { id: { type: "string" }, text: { type: "string" } }, required: ["id", "text"] },
    handler: async (a) => { const m = await memory.updateMemory(z.string().parse(a.id), z.string().min(2).parse(a.text)); return m ? ok("Updated.") : fail("No memory with that id."); },
  },
  {
    name: "delete_memory",
    description: "Delete a stored memory by id. CONSEQUENTIAL: requires the user's confirmation first.",
    parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    requiresConfirmation: true,
    handler: async (a) => { const done = await memory.deleteMemory(z.string().parse(a.id)); return done ? ok("Deleted.") : fail("No memory with that id."); },
  },
  {
    name: "list_memories",
    description: "List currently stored memories with their ids.",
    parameters: { type: "object", properties: {} },
    handler: async () => {
      const list = await memory.listMemories();
      return ok(list.length ? list.map((m) => `${m.id}: ${m.text}`).join("\n") : "No memories stored.");
    },
  },
  {
    name: "get_time",
    description: "Get the current UTC date and time.",
    parameters: { type: "object", properties: {} },
    handler: async () => ok(new Date().toUTCString()),
  },
  {
    name: "calculator",
    description: "Evaluate an arithmetic expression (supports + - * / % ^ and parentheses).",
    parameters: { type: "object", properties: { expression: { type: "string" } }, required: ["expression"] },
    handler: async (a) => {
      try { const expr = z.string().min(1).max(300).parse(a.expression); return ok(`${evaluate(expr)}`); }
      catch { return fail("Invalid or unsupported expression."); }
    },
  },
  {
    name: "web_search",
    description: "Search the web for current information. Returns results with snippets and source URLs.",
    parameters: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
    handler: async (a) => {
      if (!config.tavilyKey) return fail("Web search is unavailable (no search API configured). Tell the user plainly; do not fabricate results.");
      const budgetMsg = await searchBudget.checkBudget();
      if (budgetMsg) return { output: budgetMsg };
      const q = z.string().min(2).max(400).parse(a.query);
      try {
        const r = await fetch("https://api.tavily.com/search", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            api_key: config.tavilyKey, query: q, max_results: 5,
            search_depth: "basic", // always 1 credit, never the 2-credit "advanced" mode
          }),
        });
        if (!r.ok) return fail("Search provider error.");
        const d: any = await r.json();
        await searchBudget.recordSearch();
        const lines = (d.results ?? []).map((x: any) => `${x.title}\n${x.url}\n${x.content?.slice(0, 400)}`);
        return ok([d.answer, ...lines].filter(Boolean).join("\n\n") || "No results found.");
      } catch { return fail("Search request failed."); }
    },
  },
  {
    name: "search_email",
    description: "Search the user's Gmail inbox. Returns a short list with ids, senders, subjects, and snippets. Use Gmail search syntax (e.g. 'from:john subject:invoice newer_than:7d').",
    parameters: { type: "object", properties: { query: { type: "string" }, max: { type: "number" } }, required: ["query"] },
    handler: async (a) => {
      if (!(await google.isConnected()).connected) return fail("Google account not connected. Tell the user to open the Calendar or Apps tab and tap Connect Google.");
      try {
        const msgs = await googleTools.searchEmail(z.string().min(2).max(200).parse(a.query), Math.min(10, Math.max(1, Number(a.max) || 5)));
        return ok(msgs.length ? msgs.map((m) => `[${m.id}] From: ${m.from}\nSubject: ${m.subject}\n${m.snippet}`).join("\n\n") : "No matching messages.");
      } catch { return fail("Gmail search failed."); }
    },
  },
  {
    name: "read_email",
    description: "Read one email in full by its message id (from search_email).",
    parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    handler: async (a) => {
      if (!(await google.isConnected()).connected) return fail("Google account not connected.");
      try { return ok(await googleTools.readEmail(z.string().min(1).parse(a.id))); }
      catch { return fail("Could not read that message."); }
    },
  },
  {
    name: "send_email",
    description: "Send an email from the user's Gmail account. CONSEQUENTIAL: requires the user's confirmation first.",
    parameters: {
      type: "object",
      properties: {
        to: { type: "string", description: "Recipient email address" },
        subject: { type: "string" },
        body: { type: "string", description: "Plain text body" },
      },
      required: ["to", "subject", "body"],
    },
    requiresConfirmation: true,
    handler: async (a) => {
      if (!(await google.isConnected()).connected) return fail("Google account not connected.");
      const to = z.string().email().parse(a.to);
      const subject = z.string().min(1).max(200).parse(a.subject);
      const body = z.string().min(1).max(8000).parse(a.body);
      return ok(await googleTools.sendEmail(to, subject, body));
    },
  },
  {
    name: "list_events",
    description: "List the user's upcoming Google Calendar events.",
    parameters: { type: "object", properties: { max: { type: "number" } }, required: [] },
    handler: async (a) => {
      if (!(await google.isConnected()).connected) return fail("Google account not connected. Tell the user to open the Calendar or Apps tab and tap Connect Google.");
      try {
        const events = await googleTools.listEvents(Math.min(20, Math.max(1, Number(a.max) || 10)));
        return ok(events.length ? events.map((e) => `${e.start} — ${e.summary}${e.location ? ` (at ${e.location})` : ""} [${e.id}]`).join("\n") : "No upcoming events on the calendar, sir.");
      } catch { return fail("Calendar listing failed."); }
    },
  },
  {
    name: "create_event",
    description: "Create an event on the user's Google Calendar. CONSEQUENTIAL: requires the user's confirmation first.",
    parameters: {
      type: "object",
      properties: {
        summary: { type: "string" },
        startISO: { type: "string", description: "Start time in ISO 8601 format, e.g. 2026-11-30T14:00:00" },
        durationMinutes: { type: "number" },
        location: { type: "string" },
        description: { type: "string" },
      },
      required: ["summary", "startISO"],
    },
    requiresConfirmation: true,
    handler: async (a) => {
      if (!(await google.isConnected()).connected) return fail("Google account not connected.");
      return ok(await googleTools.createEvent(
        z.string().min(1).max(300).parse(a.summary),
        z.string().min(8).parse(a.startISO),
        { description: a.description, location: a.location, durationMinutes: Number(a.durationMinutes) || 60 }
      ));
    },
  },
];

export function toolSchemas() {
  return defs.map((d) => ({ type: "function" as const, function: { name: d.name, description: d.description, parameters: d.parameters } }));
}

export async function executeTool(name: string, args: any): Promise<ToolResult> {
  const def = defs.find((d) => d.name === name);
  if (!def) return fail("Unknown tool.");
  if (def.requiresConfirmation) {
    const actionId = Math.random().toString(36).slice(2);
    pending.set(actionId, { tool: def, args, expires: Date.now() + 5 * 60_000 });
    const desc =
      name === "delete_memory" ? `Delete the stored memory (id: ${String(args?.id ?? "").slice(0, 24)})` :
      name === "send_email" ? `Send email to ${args?.to}: "${String(args?.subject ?? "").slice(0, 80)}"` :
      name === "create_event" ? `Create calendar event "${String(args?.summary ?? "").slice(0, 80)}" at ${args?.startISO}` :
      `Run ${name}`;
    return { output: `CONFIRMATION_REQUIRED: ask the user to confirm this action — "${desc}" — via the Confirm button in the app. Do not claim it is done yet.`, confirm: { actionId } };
  }
  try { return await def.handler(args); } catch (e: any) {
    return fail(e?.issues ? "Invalid tool arguments." : "Tool execution failed.");
  }
}

export async function confirmAction(actionId: string): Promise<ToolResult> {
  const p = pending.get(actionId);
  if (!p) return fail("Confirmation expired or unknown. Ask the user to restate the request.");
  pending.delete(actionId);
  return p.tool.handler(p.args);
}

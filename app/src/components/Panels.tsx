import React, { useEffect, useState } from "react";
import { useApp } from "../state";
import { api } from "../api";
import type { CalendarEvent, Memory, Status } from "../types";

export function SettingsPanel({ status, onClose }: { status: Status | null; onClose: () => void }) {
  const { persist, setSettings } = useApp();
  const [memories, setMemories] = useState<Memory[]>([]);
  const s = persist.settings;

  useEffect(() => { api.listMemories().then((r) => setMemories(r.memories)).catch(() => {}); }, []);

  return (
    <div className="sheet"><div className="sheet-inner">
      <h2>Settings</h2>
      <label className="row"><span>Spoken responses</span>
        <input type="checkbox" checked={s.speechEnabled} onChange={(e) => setSettings({ speechEnabled: e.target.checked })} /></label>
      <label className="row"><span>Automatic speech</span>
        <input type="checkbox" checked={s.autoSpeak} onChange={(e) => setSettings({ autoSpeak: e.target.checked })} /></label>
      <label className="row"><span>Long-term memory</span>
        <input type="checkbox" checked={s.memoryEnabled} onChange={(e) => setSettings({ memoryEnabled: e.target.checked })} /></label>
      <label className="row"><span>Volume</span>
        <input type="range" min="0" max="1" step="0.05" value={s.volume}
          onChange={(e) => setSettings({ volume: Number(e.target.value) })} /></label>
      <label className="row"><span>Speech speed</span>
        <input type="range" min="0.7" max="1.3" step="0.05" value={s.speed}
          onChange={(e) => setSettings({ speed: Number(e.target.value) })} /></label>

      <label className="col">
        <span>AI model {status && !status.configured.groq ? "(Groq key missing)" : ""}</span>
        <select value={s.model || status?.model || ""} onChange={(e) => setSettings({ model: e.target.value })}>
          {(status?.models?.length ? status.models : [status?.model ?? "—"]).map((m) =>
            <option key={m} value={m}>{m}</option>)}
        </select>
      </label>
      <label className="col">
        <span>Voice input method</span>
        <select value={s.sttMode} onChange={(e) => setSettings({ sttMode: e.target.value as "auto" | "server" })}>
          <option value="auto">Auto (on-device if available)</option>
          <option value="server">Server transcription (most reliable on iOS)</option>
        </select>
      </label>

      <div className="col"><span>Connection status</span>
        <ul className="status-list">
          <li>Groq AI: {status?.configured.groq ? "✓ connected" : "✗ not configured"}</li>
          <li>Fish Audio voice: {status?.configured.fish ? "✓ connected" : "✗ not configured"}</li>
          <li>Web search: {status?.configured.search ? "✓ available" : "— disabled"}</li>
          {status?.search && (
            <li className="dim">Search budget: {status.search.remaining} of {status.search.limit} left this month</li>
          )}
          <li>Google (Gmail + Calendar): {status?.google?.connected ? `✓ ${status.google.email ?? "connected"}` : status?.configured.google ? "— not yet linked (tap Connect in Calendar tab)" : "✗ not configured"}</li>
        </ul>
      </div>

      <h3>Memories ({memories.length})</h3>
      <ul className="memory-list">
        {memories.map((m) => (
          <li key={m.id}>
            <span>{m.text}</span>
            <button className="ghost sm" onClick={async () => {
              await api.deleteMemory(m.id);
              setMemories((ms) => ms.filter((x) => x.id !== m.id));
            }}>Forget</button>
          </li>
        ))}
        {memories.length === 0 && <li className="dim">No stored memories.</li>}
      </ul>
      {memories.length > 0 && (
        <button className="ghost" onClick={async () => { await api.clearMemories(); setMemories([]); }}>
          Clear all memories
        </button>
      )}

      <h3>Conversation history</h3>
      <p className="dim">Sessions are stored on this device (last 12). Clear them from the History drawer.</p>

      <h3>About</h3>
      <p className="dim">JARVIS — Personal AI Assistant v1.2.0. React + Vite PWA · Node/TypeScript backend · Groq AI · Fish Audio voice · Tavily search · Google Gmail & Calendar.</p>
      <button className="primary" onClick={onClose}>Done</button>
    </div></div>
  );
}

export function AppsPanel({ status, onClose }: { status: Status | null; onClose: () => void }) {
  return (
    <div className="sheet"><div className="sheet-inner">
      <h2>Systems</h2>
      <ul className="status-list">
        <li>AI core (Groq): {status?.configured.groq ? "ONLINE" : "NOT CONFIGURED"}</li>
        <li>Voice synthesis (Fish Audio): {status?.configured.fish ? "ONLINE" : "NOT CONFIGURED"}</li>
        <li>Speech recognition (Whisper): ONLINE</li>
        <li>Long-term memory: ONLINE</li>
        <li>Calculator tool: ONLINE</li>
        <li>Web search: {status?.configured.search ? "ONLINE" : "NOT CONFIGURED"}
          {status?.search && status.configured.search && (
            <span className="dim"> — {status.search.remaining} of {status.search.limit} searches left this month</span>
          )}
        </li>
        <li>Gmail: {status?.google?.connected ? "CONNECTED" : status?.configured.google ? "READY — link in Calendar tab" : "NOT CONFIGURED"}</li>
        <li>Calendar: {status?.google?.connected ? "CONNECTED" : status?.configured.google ? "READY — link in Calendar tab" : "NOT CONFIGURED"}</li>
      </ul>
      <p className="dim">Simply ask JARVIS to use any online system directly, sir.</p>
      <button className="primary" onClick={onClose}>Done</button>
    </div></div>
  );
}

export function CalendarPanel({ status, onClose }: { status: Status | null; onClose: () => void }) {
  const [events, setEvents] = useState<CalendarEvent[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const connected = status?.google?.connected ?? false;
  const configured = status?.configured.google ?? false;

  useEffect(() => {
    if (!connected) { setEvents(null); return; }
    api.calendarEvents()
      .then((r) => setEvents(r.events))
      .catch(() => setErr("Could not load calendar events."));
  }, [connected]);

  return (
    <div className="sheet"><div className="sheet-inner">
      <h2>Calendar</h2>
      {!configured && (
        <>
          <p className="dim">Google integration is not configured on the server yet. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (from Google Cloud Console) in Render → Environment, then redeploy.</p>
        </>
      )}
      {configured && !connected && (
        <>
          <p className="dim">Connect your Google account to give JARVIS access to Gmail and Calendar. You can revoke access anytime with the Disconnect button.</p>
          <button className="primary" onClick={() => { window.location.href = "/api/google/connect"; }}>Connect Google</button>
        </>
      )}
      {connected && (
        <>
          <p className="dim">Linked account: {status?.google?.email ?? "connected"}</p>
          {events === null && !err && <p className="dim">Loading events…</p>}
          {err && <p className="notice">{err}</p>}
          {events && events.length === 0 && <p className="dim">No upcoming events.</p>}
          <ul className="memory-list">
            {(events ?? []).map((e) => (
              <li key={e.id}>
                <span>
                  <strong>{e.summary}</strong><br />
                  <span className="dim">{new Date(e.start).toLocaleString()}</span>
                  {e.location && <span className="dim"> · {e.location}</span>}
                </span>
              </li>
            ))}
          </ul>
          <button className="ghost" onClick={async () => {
            await api.googleDisconnect().catch(() => {});
            window.location.reload();
          }}>Disconnect Google</button>
        </>
      )}
      <button className="primary" onClick={onClose}>Done</button>
    </div></div>
  );
}

export function HistoryDrawer({ onClose }: { onClose: () => void }) {
  const { persist, selectSession, deleteSession, newSession } = useApp();
  return (
    <div className="sheet left"><div className="sheet-inner">
      <h2>History</h2>
      <button className="primary" onClick={() => { newSession(); onClose(); }}>New conversation</button>
      {persist.sessions.map((s) => (
        <div key={s.id} className={`session ${s.id === persist.activeSessionId ? "active" : ""}`}>
          <button onClick={() => { selectSession(s.id); onClose(); }}>
            <strong>{s.title || "Conversation"}</strong>
            <span className="dim">{new Date(s.updatedAt).toLocaleString()} · {s.messages.length} msgs</span>
          </button>
          <button className="ghost sm" onClick={() => deleteSession(s.id)}>Delete</button>
        </div>
      ))}
      {persist.sessions.length === 0 && <p className="dim">No saved conversations yet.</p>}
      <button className="primary" onClick={onClose}>Close</button>
    </div></div>
  );
}

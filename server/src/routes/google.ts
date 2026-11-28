import { Router } from "express";
import { config } from "../config.js";
import * as google from "../services/google.js";
import * as googleTools from "../services/googleTools.js";
import { ApiError } from "../middleware.js";

export const googleRouter = Router();

// Step 1: the app opens this URL in a browser → user signs in at Google → redirect lands on callback.
googleRouter.get("/connect", (_req, res, next) => {
  try {
    if (!google.googleConfigured()) throw new ApiError(503, "Google is not configured on the server (missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).");
    const state = google.newState();
    // state is single-use and short-lived; the callback only checks it matches the issued set.
    issuedStates.add(state);
    setTimeout(() => issuedStates.delete(state), 10 * 60_000);
    res.redirect(302, google.buildAuthUrl(state));
  } catch (e) { next(e); }
});

const issuedStates = new Set<string>();

googleRouter.get("/callback", async (req, res, next) => {
  try {
    const { code, state, error } = req.query as Record<string, string>;
    if (error || !code || !issuedStates.has(String(state))) {
      return res.redirect(302, `/?google=failed`);
    }
    issuedStates.delete(String(state));
    await google.exchangeCode(String(code));
    res.redirect(302, `/?google=connected`);
  } catch (e) {
    console.error("[google callback]", e);
    res.redirect(302, `/?google=failed`);
  }
});

googleRouter.get("/status", async (_req, res) => {
  res.json(await google.isConnected());
});

googleRouter.post("/disconnect", async (_req, res) => {
  await google.disconnect();
  res.json({ ok: true });
});

googleRouter.get("/events", async (req, res, next) => {
  try {
    const max = Math.min(20, Math.max(1, Number(req.query.max) || 10));
    res.json({ events: await googleTools.listEvents(max) });
  } catch (e) { next(e); }
});

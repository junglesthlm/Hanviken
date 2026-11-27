import { isAuthed } from "./_auth.js";
import { DAILY_LIMIT, quotaConfigured, used } from "./_quota.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!isAuthed(req)) return res.status(401).json({ error: "Logga in igen." });
  if (!quotaConfigured()) return res.status(503).json({ error: "Dagsgränsen är inte inställd. Koppla Upstash Redis i Vercel." });
  try {
    const u = await used();
    return res.status(200).json({ remaining: Math.max(0, DAILY_LIMIT - u), limit: DAILY_LIMIT });
  } catch (e) {
    console.error("Quota read failed", e);
    return res.status(503).json({ error: "Kunde inte läsa dagens gräns." });
  }
}

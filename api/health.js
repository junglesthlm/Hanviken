import { passwordConfigured, secretConfigured } from "./_auth.js";
import { quotaConfigured } from "./_quota.js";

// Visar bara om inställningarna finns, aldrig själva värdena.
export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json({
    SITE_PASSWORD: passwordConfigured(),
    SESSION_SECRET: secretConfigured(),
    GEMINI_API_KEY: Boolean(process.env.GEMINI_API_KEY),
    REDIS: quotaConfigured(),
  });
}

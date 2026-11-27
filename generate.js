import { isAuthed } from "./_auth.js";
import { CREST_B64 } from "./_crest.js";
import { quotaConfigured, reserve, release } from "./_quota.js";

export const config = { maxDuration: 60 };

const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash-image";
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
const MAX_B64 = 6_000_000;
const MIMES = ["image/jpeg", "image/png", "image/webp"];

const POS = { MV: "MÅLVAKT", B: "BACK", MF: "MITTFÄLT", A: "ANFALLARE" };

// Bara bokstäver, siffror, mellanslag och bindestreck, så att fälten inte kan bära instruktioner.
function clean(v, max) {
  return String(v ?? "").normalize("NFC").replace(/[^\p{L}\p{N} \-\/]/gu, "").replace(/\s+/g, " ").trim().slice(0, max);
}
const clamp = (n) => Math.max(1, Math.min(99, Math.round(Number(n) || 50)));

function readPlayer(p = {}) {
  const stats = (Array.isArray(p.stats) ? p.stats : []).slice(0, 4).map((s) => ({
    label: clean(s?.label, 12).toUpperCase() || "STAT",
    value: clamp(s?.value),
  }));
  while (stats.length < 4) stats.push({ label: "STAT", value: 50 });
  return {
    first: clean(p.first, 18) || "Spelare",
    last: clean(p.last, 20).toUpperCase() || "HANVIKEN",
    num: String(Math.max(0, Math.min(99, parseInt(p.num, 10) || 0))),
    pos: POS[p.pos] || "SPELARE",
    team: clean(p.team, 12),
    season: clean(p.season, 9),
    stats,
    overall: clamp(p.overall ?? stats.reduce((a, s) => a + s.value, 0) / stats.length),
  };
}

function prompt(pl) {
  const statLines = pl.stats.map((s) => `"${s.label}" with the value "${s.value}"`).join(", ");
  return [
    "Design a complete, premium football trading card as one finished vertical image, featuring the young player from Image 1. Super realistic, high-end, glossy, like a limited-edition collector card.",
    "IDENTITY: keep the face, facial features, hair, skin tone, body proportions and age exactly as in Image 1 in every depiction. It must clearly be the same child.",
    "KIT: Hanvikens SK home kit by adidas: red short-sleeve football shirt with the three white adidas stripes on the shoulders, white sleeve cuffs and white collar trim, a small adidas performance logo on the right chest, and the club crest from Image 2 reproduced accurately on the left chest. Red adidas shorts with white trim and three white stripes, white socks, football boots.",
    `NUMBER ON KIT: the shirt number "${pl.num}" in white on the front of the shirt below the chest, and small on the left leg of the shorts.`,
    "COMPOSITION: in the foreground and centre, the player in full colour, full body from head to boots, in a strong confident pose, sharply lit with a rim light. Behind the player, two large atmospheric portraits of the same child rendered in a dark red duotone, partly blending into the background: on the upper left a side profile with a passionate goal-celebration shout, on the right a focused, determined look into the camera. The portraits must clearly be the same child as Image 1.",
    "BACKGROUND: very dark, near-black with deep crimson tones and subtle patterns: fine diagonal pinstripes, halftone dots and rough painted brush textures, faint gold glitter sparkles, a soft spotlight glow behind the player.",
    "GRAPHIC ELEMENTS AND TEXT, spelled exactly as written inside the quotes and nothing else:",
    `Top left: a gold badge with the overall rating "${pl.overall}" large and "${pl.pos}" small below it.`,
    "Top right: the club crest from Image 2.",
    `Left side above the name: the shirt number "${pl.num}" as a large elegant outlined number graphic, with a thin white line under it.`,
    `Lower left: the first name "${pl.first}" in a refined serif, and below it the last name "${pl.last}" large and bold.`,
    `Bottom: a sleek dark glass stats bar with four stats in a row, each with a large number and a small label: ${statLines}.`,
    `Bottom edge, very small: "HANVIKENS SK" on the left${pl.team || pl.season ? ` and "${[pl.team, pl.season].filter(Boolean).join(" ")}" on the right` : ""}.`,
    "A thin gold foil border around the whole card with rounded corners. Keep about 6 percent margin on the left and right sides free of text, since the card may be trimmed slightly.",
    "Do not add any other text, letters, numbers, watermarks or logos than those listed. Wholesome and age-appropriate.",
  ].join(" ");
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Metoden stöds inte." });
  if (!isAuthed(req)) return res.status(401).json({ error: "Du har loggats ut. Logga in igen." });
  if (!process.env.GEMINI_API_KEY) return res.status(500).json({ error: "GEMINI_API_KEY saknas i Vercel." });

  const { photo, mime = "image/jpeg", player } = req.body || {};
  const pl = readPlayer(player);
  if (typeof photo !== "string" || !photo.length || photo.length > MAX_B64 || !MIMES.includes(mime)) {
    return res.status(400).json({ error: "Bilden saknas eller är för stor. Välj en JPG eller PNG under 4 MB." });
  }

  // Dagsgräns: stoppa innan något kostar pengar. Utan räknare skapas inga kort alls.
  if (!quotaConfigured()) return res.status(503).json({ error: "Dagsgränsen är inte inställd. Koppla Upstash Redis i Vercel." });
  let remaining;
  try { remaining = await reserve(); }
  catch (e) { console.error("Quota failed", e); return res.status(503).json({ error: "Kunde inte kontrollera dagens gräns. Försök igen om en stund." }); }
  if (remaining < 0) {
    return res.status(429).json({ error: "Dagens gräns är nådd. Nya kort kan skapas i morgon.", remaining: 0 });
  }
  const refund = async (status, payload) => {
    try { await release(); remaining += 1; } catch (e) { console.error("Release failed", e); }
    return res.status(status).json({ ...payload, remaining });
  };

  const body = {
    contents: [{
      role: "user",
      parts: [
        { text: prompt(pl) },
        { text: "Image 1, the player:" },
        { inlineData: { mimeType: mime, data: photo } },
        { text: "Image 2, the club crest:" },
        { inlineData: { mimeType: "image/png", data: CREST_B64 } },
      ],
    }],
    generationConfig: {
      responseModalities: ["IMAGE"],
      imageConfig: { aspectRatio: "3:4" },
    },
  };

  let r, data;
  try {
    r = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
      body: JSON.stringify(body),
    });
    data = await r.json().catch(() => ({}));
  } catch (e) {
    console.error("Gemini network error", e);
    return refund(502, { error: "AI-tjänsten gick inte att nå. Försök igen om en stund." });
  }

  if (!r.ok) {
    console.error("Gemini error", r.status, JSON.stringify(data).slice(0, 800));
    const msg = r.status === 429
      ? "Många kort skapas just nu. Vänta en minut och försök igen."
      : "AI-tjänsten svarade med ett fel. Försök igen om en stund.";
    return refund(502, { error: msg });
  }

  const cand = data?.candidates?.[0];
  const part = (cand?.content?.parts || []).find((p) => p.inlineData || p.inline_data);
  if (!part) {
    console.warn("No image", cand?.finishReason, data?.promptFeedback?.blockReason);
    return refund(422, {
      error: "AI:n kunde inte skapa en bild av det här fotot. Prova ett foto där hela spelaren syns tydligt.",
    });
  }
  const img = part.inlineData || part.inline_data;
  return res.status(200).json({ image: img.data, mime: img.mimeType || img.mime_type || "image/png", remaining });
}

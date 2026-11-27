import { isAuthed } from "./_auth.js";
import { CREST_B64 } from "./_crest.js";
import { quotaConfigured, reserve, release } from "./_quota.js";

export const config = { maxDuration: 120 };
// Namnet skickas aldrig till AI:n, sidan ritar det själv.
export const PROMPT_HAS_NAMES = false;

const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash-image";
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
const MAX_B64 = 8_000_000;
// Andra passet byter in det riktiga ansiktet i hela kortet. Stäng av med FACE_PASS=off.
const FACE_PASS = process.env.FACE_PASS !== "off";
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
  return [
    "Design a complete, premium football trading card as one finished vertical image, featuring the young player from Image 1. Super realistic, high-end, glossy, like a limited-edition collector card.",
    "IDENTITY IS THE MOST IMPORTANT RULE. Image 1 is a real photograph of the player and must be used as the exact reference for the person. Reproduce this exact child as faithfully as possible in every depiction on the card: the same face shape, eyes, eye colour, eyebrows, nose, mouth, teeth, ears, freckles or marks, skin tone, hair colour, hair length and hairstyle, and the same age and body build. Do not beautify, idealise, age up, slim down or change any facial feature, and do not replace the child with a generic or similar-looking person. Family and teammates must instantly recognise exactly who it is.",
    "KIT: Hanvikens SK home kit by adidas: red short-sleeve football shirt with the three white adidas stripes on the shoulders, white sleeve cuffs and white collar trim, a small adidas performance logo on the right chest, and the club crest from Image 2 reproduced accurately on the left chest. Red adidas shorts with white trim and three white stripes, white socks, football boots.",
    `NUMBER ON KIT: the shirt number "${pl.num}" in white on the front of the shirt below the chest, and small on the left leg of the shorts.`,
    "COMPOSITION: in the foreground and centre, the player in full colour, full body from head to boots, in a strong, confident pose with a positive feeling: a gentle, natural closed-mouth smile, friendly eyes, calm and proud, not a big grin, sharply lit with a rim light. The player is large: the top of the head at about 22 percent from the top edge and the boots at about 83 percent, so the full body fills about 61 percent of the image height. The face looks toward the camera and is clearly visible. Behind the player, two large atmospheric portraits of the same child rendered in a dark red duotone, partly blending into the background: on the left a side profile with a passionate goal-celebration shout, on the right a focused, determined look into the camera. The portraits are moderately sized, each head about 30 percent of the image width, and placed clearly lower on the card: the top of their heads at about 27 percent from the top edge, with their faces at the same height as the player's chest. Nothing of the portraits may reach into the top 24 percent of the image, which stays plain dark background. The portraits are large close-ups, so they are where the likeness shows the most: each must show exactly the face from Image 1, with the same face shape, eyes, eyebrows, nose, mouth, ears, freckles and hair, only with a different expression and the duotone colouring. They must look like portraits taken of the same child on the same day, not like a different or generic child.",
    "BACKGROUND: very dark, near-black with deep crimson tones and subtle patterns: fine diagonal pinstripes, halftone dots and rough painted brush textures, faint gold glitter sparkles, a soft spotlight glow behind the player.",
    "TOP CORNERS: the top-left and top-right corners, each about 26 percent of the width and 24 percent of the height, must be plain dark background with no faces, text or graphics, because a rating badge and the club crest are added there afterwards.",
    "LOWER LEFT: the area on the left side between 50 and 82 percent from the top, about 34 percent of the width, must be plain dark background with no text or graphics, because the number, position and name are added there afterwards.",
    "LOWER RIGHT: the area on the right side between 66 and 82 percent from the top, about 32 percent of the width, must be plain dark background with no text or graphics, because the team and season are added there afterwards.",
    "BOTTOM AREA: keep the bottom 17 percent of the image as a calm, dark, softly lit area with no text, no numbers and no graphics, because a stats bar will be placed there afterwards. The player's boots may stand just above this area.",
    "EDGES: no border, no frame and no rounded corners. The dark background must run all the way to every edge of the image, because an even gold frame is added afterwards. Keep about 7 percent margin on all four sides free of text and important details.",
    "NO TEXT: do not write any name, word, letter, number, rating, stat, label, watermark or logo anywhere in the image. The only exceptions are the crest, the adidas logos and the shirt number on the kit itself. All other text is added afterwards. Wholesome and age-appropriate.",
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

  const crestParts = [
    { text: "Image 2, the club crest:" },
    { inlineData: { mimeType: "image/png", data: CREST_B64 } },
  ];

  // Pass 1: hela kortet
  const first = await gemini([
    { text: "Image 1, a real photograph of the player. Use this exact person:" },
    { inlineData: { mimeType: mime, data: photo } },
    { text: "Copy the child's real face and hair from Image 1 exactly. Likeness matters more than anything else on the card." },
    ...crestParts,
    { text: prompt(pl) },
  ]);
  if (!first.ok) return refund(first.status, { error: first.error });

  let out = first.img;

  // Pass 2: ansiktet från fotot in i kortet, allt annat orört
  if (FACE_PASS) {
    const second = await gemini([
      { text: "Image A, the finished trading card:" },
      { inlineData: { mimeType: out.mimeType, data: out.data } },
      { text: "Image B, a real photograph of the child:" },
      { inlineData: { mimeType: mime, data: photo } },
      { text: FACE_PROMPT },
    ]);
    if (second.ok) out = second.img;
    else console.warn("Face pass failed, using first pass", second.status);
  }

  return res.status(200).json({ image: out.data, mime: out.mimeType, remaining });
}

const FACE_PROMPT = [
  "Edit Image A. Replace the face and hair of the child in every depiction on the card, the full-colour player and both large background portraits, with the exact real face and hair of the child in Image B.",
  "Match Image B precisely: face shape, jawline, cheeks, eyes and eye colour, eyelids, eyebrows, nose, lips, teeth, ears, skin tone and texture, freckles or marks, hair colour, hair texture, hair length, fringe and parting. Same age.",
  "Give the two large background portraits extra care, since they are the biggest faces on the card: they must be unmistakably the child from Image B. Adapt only the head angle, expression and lighting to each depiction so that it blends naturally: the background portraits keep their dark red duotone and their expressions, the shouting profile and the determined look.",
  "Do not beautify or idealise. Do not change anything else: keep the background, kit, crest, number, pose, body, all text and graphics, the layout and the image size exactly as in Image A.",
].join(" ");

async function gemini(parts) {
  const body = {
    contents: [{ role: "user", parts }],
    generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "3:4" } },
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
    return { ok: false, status: 502, error: "AI-tjänsten gick inte att nå. Försök igen om en stund." };
  }
  if (!r.ok) {
    console.error("Gemini error", r.status, JSON.stringify(data).slice(0, 800));
    return { ok: false, status: 502, error: r.status === 429
      ? "Många kort skapas just nu. Vänta en minut och försök igen."
      : "AI-tjänsten svarade med ett fel. Försök igen om en stund." };
  }
  const cand = data?.candidates?.[0];
  const part = (cand?.content?.parts || []).find((p) => p.inlineData || p.inline_data);
  if (!part) {
    console.warn("No image", cand?.finishReason, data?.promptFeedback?.blockReason);
    return { ok: false, status: 422, error: "AI:n kunde inte skapa en bild av det här fotot. Prova ett foto där ansiktet syns tydligt." };
  }
  const img = part.inlineData || part.inline_data;
  return { ok: true, img: { data: img.data, mimeType: img.mimeType || img.mime_type || "image/png" } };
}

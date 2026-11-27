import { isAuthed } from "./_auth.js";
import { CREST_B64 } from "./_crest.js";
import { quotaConfigured, reserve, release } from "./_quota.js";

export const config = { maxDuration: 60 };

const MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash-image";
const ENDPOINT = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`;
const MAX_B64 = 6_000_000;
const MIMES = ["image/jpeg", "image/png", "image/webp"];

const POSES = {
  stand: "a confident standing pose, hands on hips or arms relaxed, a natural slight smile, looking into the camera",
  action: "a dynamic dribbling action with a football at the feet, mid-stride, focused expression",
  celebrate: "a joyful goal celebration, arms spread wide, big smile",
};

const SCENES = {
  arena: "a floodlit football stadium at dusk, softly blurred stands, warm rim light from behind, a light haze in the air",
  studio: "a dark photo studio with deep red background light and a crisp red rim light on the player",
  pitch: "a green grass pitch on a bright day, softly blurred trees and goal in the background",
};

function prompt(pose, scene) {
  return [
    "Create a photorealistic, full-body sports trading-card photograph of the young football player shown in Image 1.",
    "Identity is the top priority: keep the face, facial features, hair, skin tone, body proportions and age exactly as in Image 1. It must clearly be the same child.",
    "Dress the player in the club home kit: a red short-sleeve football shirt with white trim on the sleeves and collar, the club crest from Image 2 small on the left chest, red shorts with white trim, white socks and football boots.",
    "If the player in Image 1 already wears this red kit, keep the clothing exactly as it is.",
    `Pose: ${POSES[pose] || POSES.stand}.`,
    `Setting: ${SCENES[scene] || SCENES.arena}.`,
    "Framing: the whole body is visible from the top of the head to the boots, player centred, a small margin above the head and below the feet, camera at hip height, shallow depth of field.",
    "Style: professional sports photography, natural skin texture, crisp fabric detail, realistic light and shadows.",
    "Wholesome and age-appropriate. No text, letters, numbers, watermarks, frames or other logos anywhere in the image.",
  ].join(" ");
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "Metoden stöds inte." });
  if (!isAuthed(req)) return res.status(401).json({ error: "Du har loggats ut. Logga in igen." });
  if (!process.env.GEMINI_API_KEY) return res.status(500).json({ error: "GEMINI_API_KEY saknas i Vercel." });

  const { photo, mime = "image/jpeg", pose = "stand", scene = "arena" } = req.body || {};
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
        { text: prompt(pose, scene) },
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

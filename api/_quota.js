// Daglig kostnadsgräns. Räknaren ligger i Upstash Redis (Vercel Marketplace),
// så den gäller över alla serverinstanser. Dagen följer svensk tid.

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

const BUDGET = Number(process.env.DAILY_BUDGET_SEK || 100);
// Ungefärligt pris per bild med Gemini Flash inklusive marginal. Justera vid behov.
const COST = Number(process.env.COST_PER_IMAGE_SEK || 0.5);
const PASSES = process.env.FACE_PASS === "off" ? 1 : 2;
export const DAILY_LIMIT = Math.max(0, Math.floor(BUDGET / (COST * PASSES)));

function today() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm" }).format(new Date());
}
const key = () => `hsk:cards:${today()}`;

export const quotaConfigured = () => Boolean(URL_ && TOKEN);

async function redis(commands) {
  const r = await fetch(`${URL_}/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(commands),
  });
  if (!r.ok) throw new Error(`Redis ${r.status}`);
  return (await r.json()).map((x) => x.result);
}

export async function used() {
  const [v] = await redis([["GET", key()]]);
  return Number(v || 0);
}

// Reserverar ett kort. Returnerar antal kvar efter reservationen, eller -1 om gränsen är nådd.
export async function reserve() {
  const k = key();
  const [n] = await redis([["INCR", k], ["EXPIRE", k, 172800]]);
  if (n > DAILY_LIMIT) {
    await redis([["DECR", k]]);
    return -1;
  }
  return DAILY_LIMIT - n;
}

// Lämnar tillbaka en reservation när ingen bild skapades.
export async function release() {
  await redis([["DECR", key()]]);
}

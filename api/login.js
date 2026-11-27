import { checkPassword, sessionCookie, clearCookie, passwordConfigured, secretConfigured } from "./_auth.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "DELETE") {
    res.setHeader("Set-Cookie", clearCookie());
    return res.status(200).json({ ok: true });
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Metoden stöds inte." });
  if (!passwordConfigured()) return res.status(500).json({ error: "SITE_PASSWORD saknas i Vercel. Lägg in den och gör Redeploy." });
  if (!secretConfigured()) return res.status(500).json({ error: "SESSION_SECRET saknas eller är kortare än 24 tecken i Vercel." });
  // Liten fördröjning gör det dyrare att gissa lösenord
  await new Promise((r) => setTimeout(r, 400));
  if (!checkPassword(req.body?.password)) {
    return res.status(401).json({ error: "Fel lösenord. Kontrollera stavningen och försök igen." });
  }
  res.setHeader("Set-Cookie", sessionCookie());
  return res.status(200).json({ ok: true });
}

import { checkPassword, sessionCookie, clearCookie } from "./_auth.js";

export default async function handler(req, res) {
  if (req.method === "DELETE") {
    res.setHeader("Set-Cookie", clearCookie());
    return res.status(200).json({ ok: true });
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Metoden stöds inte." });
  // Liten fördröjning gör det dyrare att gissa lösenord
  await new Promise((r) => setTimeout(r, 400));
  if (!checkPassword(req.body?.password)) {
    return res.status(401).json({ error: "Fel lösenord. Kontrollera stavningen och försök igen." });
  }
  res.setHeader("Set-Cookie", sessionCookie());
  return res.status(200).json({ ok: true });
}

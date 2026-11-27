import crypto from "node:crypto";

const COOKIE = "hsk_session";
const TTL_SECONDS = 60 * 60 * 12;

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 24) throw new Error("SESSION_SECRET saknas eller är för kort");
  return s;
}

function sign(value) {
  return crypto.createHmac("sha256", secret()).update(value).digest("base64url");
}

function safeEqual(a, b) {
  const ha = crypto.createHash("sha256").update(String(a)).digest();
  const hb = crypto.createHash("sha256").update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

export const passwordConfigured = () => Boolean((process.env.SITE_PASSWORD || "").trim());
export const secretConfigured = () => (process.env.SESSION_SECRET || "").length >= 24;

// Tål mellanslag före och efter, både i fältet och i Vercel
export function checkPassword(input) {
  const pw = (process.env.SITE_PASSWORD || "").trim();
  if (!pw) return false;
  return safeEqual(String(input || "").trim(), pw);
}

export function sessionCookie() {
  const exp = String(Math.floor(Date.now() / 1000) + TTL_SECONDS);
  const value = `${exp}.${sign(exp)}`;
  return `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${TTL_SECONDS}`;
}

export function clearCookie() {
  return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function isAuthed(req) {
  const raw = req.headers.cookie || "";
  const match = raw.split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  if (!match) return false;
  const [exp, sig] = match.slice(COOKIE.length + 1).split(".");
  if (!exp || !sig) return false;
  if (Number(exp) < Date.now() / 1000) return false;
  return safeEqual(sig, sign(exp));
}

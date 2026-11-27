import { isAuthed } from "./_auth.js";

export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  return isAuthed(req) ? res.status(200).json({ ok: true }) : res.status(401).json({ ok: false });
}

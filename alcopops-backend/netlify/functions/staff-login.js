import { staffStore, readJSON, json, checkPin, normUser, publicUser, getCaller } from "../lib/staff.js";
import { randomBytes } from "node:crypto";

// POST {user, pin} → {token, me}   ·   GET (con token o admin key) → {me}
const MAX_FAILS = 5, LOCK_MS = 15 * 60 * 1000, SESSION_MS = 45 * 24 * 3600 * 1000;

export default async (req) => {
  try {
    if (req.method === "GET") {
      const c = await getCaller(req);
      if (c.error) return c.error;
      return json(200, { me: c.me });
    }
    if (req.method === "DELETE") {
      const token = req.headers.get("x-staff-token") || "";
      if (/^[a-f0-9]{48}$/.test(token)) { try { await staffStore().delete("sess_" + token); } catch (e) {} }
      return json(200, { ok: true });
    }
    if (req.method !== "POST") return json(405, { error: "Método no permitido" });

    const body = await req.json().catch(() => ({}));
    const user = normUser(body.user);
    const pin = String(body.pin || "");
    if (!user || !pin) return json(400, { error: "Escribe tu usuario y PIN" });

    const store = staffStore();
    const failKey = "fail_" + user;
    const fail = await readJSON(store, failKey, null);
    const now = Date.now();
    if (fail && fail.count >= MAX_FAILS && now - fail.first < LOCK_MS) {
      const mins = Math.ceil((LOCK_MS - (now - fail.first)) / 60000);
      return json(429, { error: `Demasiados intentos. Espera ${mins} min.` });
    }

    const users = await readJSON(store, "_users", []);
    const u = users.find((x) => x.user === user && x.active !== false);
    if (!u || !checkPin(pin, u.salt, u.hash)) {
      const fresh = !fail || now - fail.first >= LOCK_MS;
      await store.setJSON(failKey, { count: fresh ? 1 : fail.count + 1, first: fresh ? now : fail.first });
      await new Promise((r) => setTimeout(r, 600));
      return json(401, { error: "Usuario o PIN incorrecto" });
    }
    if (fail) { try { await store.delete(failKey); } catch (e) {} }

    const token = randomBytes(24).toString("hex");
    await store.setJSON("sess_" + token, { uid: u.id, exp: now + SESSION_MS });
    return json(200, { token, me: publicUser(u) });
  } catch (err) {
    return json(500, { error: String((err && err.message) || err) });
  }
};

export const config = { path: "/api/staff-login" };

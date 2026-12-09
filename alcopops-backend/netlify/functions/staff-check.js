import { staffStore, readJSON, json, getCaller, mutateJSON, isAdmin } from "../lib/staff.js";

// Una vez palomeado, solo el admin puede desmarcar. Quien lo marcó tiene unos
// segundos para corregir un toque por error.
const UNDO_MS = 15000;

// GET ?id=...                          → palomitas actuales (la app consulta cada pocos segundos)
// POST {id, phase:"out"|"in", key, done, qty?}  → palomea / despalomea un artículo
export default async (req) => {
  try {
    const c = await getCaller(req);
    if (c.error) return c.error;
    const ss = staffStore();
    const url = new URL(req.url);

    if (req.method === "GET") {
      const id = url.searchParams.get("id");
      if (!id) return json(400, { error: "Falta el evento" });
      return json(200, await readJSON(ss, "chk_" + id, { out: {}, in: {} }));
    }
    if (req.method !== "POST") return json(405, { error: "Método no permitido" });

    const b = await req.json().catch(() => ({}));
    const id = String(b.id || "");
    const phase = b.phase === "in" ? "in" : "out";
    const key = String(b.key || "").slice(0, 60);
    if (!id || !key) return json(400, { error: "Datos incompletos" });

    let locked = false;
    const state = await mutateJSON(ss, "chk_" + id, { out: {}, in: {} }, (cur) => {
      cur[phase] = cur[phase] || {};
      locked = false;
      const prev = cur[phase][key];
      if (!b.done && prev && !isAdmin(c.me)) {
        const own = prev.by === c.me.id && Date.now() - Date.parse(prev.at) < UNDO_MS;
        if (!own) { locked = true; return; }
      }
      if (b.done) {
        if (prev) return; // ya estaba marcado: se respeta quién lo marcó primero
        const entry = { by: c.me.id, name: c.me.name, at: new Date().toISOString() };
        if (b.qty !== undefined && b.qty !== null && b.qty !== "") entry.qty = Math.max(0, +b.qty || 0);
        cur[phase][key] = entry;
      } else {
        delete cur[phase][key];
      }
    });
    if (locked) return json(403, { error: "Ya está marcado. Solo el admin puede desmarcar.", state });
    return json(200, state);
  } catch (err) {
    return json(500, { error: String((err && err.message) || err) });
  }
};

export const config = { path: "/api/staff-check" };

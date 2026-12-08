import { staffStore, readJSON, json, getCaller, mutateJSON } from "../lib/staff.js";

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

    const state = await mutateJSON(ss, "chk_" + id, { out: {}, in: {} }, (cur) => {
      cur[phase] = cur[phase] || {};
      if (b.done) {
        const entry = { by: c.me.id, name: c.me.name, at: new Date().toISOString() };
        if (b.qty !== undefined && b.qty !== null && b.qty !== "") entry.qty = Math.max(0, +b.qty || 0);
        cur[phase][key] = entry;
      } else {
        delete cur[phase][key];
      }
    });
    return json(200, state);
  } catch (err) {
    return json(500, { error: String((err && err.message) || err) });
  }
};

export const config = { path: "/api/staff-check" };

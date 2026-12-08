import { staffStore, json, getCaller, isAdmin, loadRules } from "../lib/staff.js";
import { defaultRules, DRIVERS, SERVICE_TYPES } from "../lib/checklist.js";

// GET → reglas actuales  ·  POST {rules} o {reset:true} (solo admin)
const clean = (rules) => {
  const out = { version: 1, params: {}, services: {} };
  for (const [k, v] of Object.entries(rules.params || {})) {
    const n = parseFloat(v);
    if (isFinite(n) && n >= 0) out.params[k] = n;
  }
  for (const type of Object.keys(SERVICE_TYPES)) {
    const list = (rules.services || {})[type];
    if (!Array.isArray(list)) continue;
    out.services[type] = list
      .filter((x) => x && x.id && x.name)
      .map((x) => ({
        id: String(x.id).slice(0, 40), cat: String(x.cat || "Otros").slice(0, 40),
        name: String(x.name).slice(0, 80), unit: String(x.unit || "").slice(0, 20),
        base: Math.max(0, +x.base || 0), amount: Math.max(0, +x.amount || 0),
        driver: DRIVERS.includes(x.driver) ? x.driver : "none",
        every: Math.max(0.01, +x.every || 1), min: Math.max(0, +x.min || 0),
        consumable: !!x.consumable
      }));
  }
  return out;
};

export default async (req) => {
  try {
    const c = await getCaller(req);
    if (c.error) return c.error;
    if (req.method === "GET") return json(200, { rules: await loadRules(), drivers: DRIVERS, types: SERVICE_TYPES });
    if (req.method !== "POST") return json(405, { error: "Método no permitido" });
    if (!isAdmin(c.me)) return json(403, { error: "Solo el admin puede editar las reglas" });
    const b = await req.json().catch(() => ({}));
    const store = staffStore();
    if (b.reset) {
      try { await store.delete("_rules"); } catch (e) {}
      return json(200, { ok: true, rules: defaultRules() });
    }
    if (!b.rules) return json(400, { error: "Faltan reglas" });
    await store.setJSON("_rules", clean(b.rules));
    return json(200, { ok: true, rules: await loadRules() });
  } catch (err) {
    return json(500, { error: String((err && err.message) || err) });
  }
};

export const config = { path: "/api/staff-rules" };

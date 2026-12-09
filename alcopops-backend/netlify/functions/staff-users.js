import { staffStore, readJSON, json, hashPin, normUser, publicUser, newId, getCaller, isAdmin } from "../lib/staff.js";

// GET  → lista del equipo (cualquier usuario con sesión: sirve para mostrar nombres)
// POST {action:"save", id?, name, user, pin?, role}  (solo admin)
// POST {action:"delete", id}                         (solo admin)
export default async (req) => {
  try {
    const c = await getCaller(req);
    if (c.error) return c.error;
    const store = staffStore();
    const users = await readJSON(store, "_users", []);
    const active = users.filter((u) => u.active !== false);

    if (req.method === "GET") return json(200, active.map(publicUser));
    if (req.method !== "POST") return json(405, { error: "Método no permitido" });
    if (!isAdmin(c.me)) return json(403, { error: "Solo el admin puede editar al equipo" });

    const b = await req.json().catch(() => ({}));
    if (b.action === "delete") {
      const u = users.find((x) => x.id === b.id);
      if (u) u.active = false; // baja lógica: el historial de palomitas conserva el nombre
      await store.setJSON("_users", users);
      return json(200, { ok: true });
    }

    if (b.action === "save") {
      const name = String(b.name || "").trim();
      const user = normUser(b.user || b.name);
      const role = ["staff", "lead"].includes(b.role) ? b.role : "staff";
      if (!name || !user) return json(400, { error: "Falta nombre o usuario" });
      const clash = users.find((x) => x.user === user && x.id !== b.id && x.active !== false);
      if (clash) return json(400, { error: "Ese usuario ya existe" });

      let u = b.id ? users.find((x) => x.id === b.id) : null;
      if (!u) {
        if (!/^\d{4,8}$/.test(String(b.pin || ""))) return json(400, { error: "El PIN debe ser de 4 a 8 números" });
        u = { id: newId("u"), active: true };
        users.push(u);
      }
      if (b.pin) {
        if (!/^\d{4,8}$/.test(String(b.pin))) return json(400, { error: "El PIN debe ser de 4 a 8 números" });
        Object.assign(u, hashPin(b.pin));
      }
      Object.assign(u, { name, user, role, fullCalendar: !!b.fullCalendar });
      await store.setJSON("_users", users);
      return json(200, { ok: true, user: publicUser(u) });
    }
    return json(400, { error: "Acción desconocida" });
  } catch (err) {
    return json(500, { error: String((err && err.message) || err) });
  }
};

export const config = { path: "/api/staff-users" };

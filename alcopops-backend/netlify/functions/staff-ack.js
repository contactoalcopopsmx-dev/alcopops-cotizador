import { staffStore, json, getCaller, loadEvent, mutateJSON, isLimited, staffWindow } from "../lib/staff.js";
import { notifyUser } from "../lib/push.js";

// POST {id, status:"ok"|"no"}  → la persona asignada confirma ("Enterado") o avisa que no puede ir.
// Si alguien no puede, al admin le llega un aviso al momento.
export default async (req) => {
  try {
    const c = await getCaller(req);
    if (c.error) return c.error;
    if (req.method !== "POST") return json(405, { error: "Método no permitido" });
    const b = await req.json().catch(() => ({}));
    const id = String(b.id || "");
    const status = b.status === "no" ? "no" : b.status === "ok" ? "ok" : null;
    if (!id || !status) return json(400, { error: "Datos incompletos" });

    const ev = await loadEvent(id);
    if (!ev) return json(404, { error: "Evento no encontrado" });
    if (!(ev.assigned || []).includes(c.me.id)) return json(403, { error: "No estás asignado a este evento" });
    if (isLimited(c.me)) {
      const w = staffWindow();
      if (ev.date < w.from || ev.date > w.to) return json(403, { error: "Este evento ya no está disponible" });
    }

    let prev = null;
    const acks = await mutateJSON(staffStore(), "ack_" + id, {}, (cur) => {
      prev = cur[c.me.id] ? cur[c.me.id].status : null;
      cur[c.me.id] = { status, name: c.me.name, at: new Date().toISOString() };
    });

    if (status === "no" && prev !== "no") {
      const d = new Date(ev.date + "T12:00:00Z");
      const day = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"][d.getUTCDay()] + " " + d.getUTCDate();
      await notifyUser("admin", {
        title: `✗ ${c.me.name} no puede ir`,
        body: `${ev.title} · ${day}. Busca reemplazo.`,
        url: "/staff/#event/" + encodeURIComponent(id)
      });
    }
    return json(200, { ok: true, acks });
  } catch (err) {
    return json(500, { error: String((err && err.message) || err) });
  }
};

export const config = { path: "/api/staff-ack" };

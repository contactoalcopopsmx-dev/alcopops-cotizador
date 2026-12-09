import {
  staffStore, readJSON, json, getCaller, canEditEvents, isAdmin,
  loadEvents, loadEvent, loadRules, newId, toISODate, staffWindow, isLimited
} from "../lib/staff.js";
import { buildChecklist, SERVICE_TYPES } from "../lib/checklist.js";
import { notionEnabled } from "../lib/notion.js";

// En eventos de Notion, lo demás se edita en Notion.
const NOTION_EDITABLE = ["arrival", "start", "notes", "services", "qtyOverrides", "extraItems"];

// GET ?date=YYYY-MM-DD[&days=N]  → eventos del día (o rango) con su avance
// GET ?id=...                    → evento + checklist + palomitas
// POST {action:"save", event}    → admin / encargado: guarda datos del evento
// POST {action:"delete", id}     → admin: borra un evento manual u oculta uno de cotización
const EDITABLE = ["title", "date", "place", "address", "arrival", "start", "contactName", "contactPhone",
  "notes", "services", "assigned", "qtyOverrides", "extraItems", "guests", "client", "eventType"];

const progress = (list, state) => {
  const done = list.filter((x) => state && state[x.key]).length;
  return [done, list.length];
};

const cleanServices = (arr) =>
  (Array.isArray(arr) ? arr : [])
    .filter((s) => s && SERVICE_TYPES[s.type])
    .map((s) => ({
      type: s.type,
      guests: Math.max(0, Math.round(+s.guests || 0)),
      hours: Math.max(0, +s.hours || 0),
      units: Math.max(0, Math.round(+s.units || 0))
    }));

export default async (req) => {
  try {
    const c = await getCaller(req);
    if (c.error) return c.error;
    const me = c.me;
    const url = new URL(req.url);
    const ss = staffStore();

    if (req.method === "GET") {
      const rules = await loadRules();
      const id = url.searchParams.get("id");
      if (id) {
        const ev = await loadEvent(id);
        if (!ev) return json(404, { error: "Evento no encontrado" });
        if (isLimited(me)) {
          const w = staffWindow();
          if (!ev.date || ev.date < w.from || ev.date > w.to) return json(403, { error: "Este evento ya no está disponible" });
        }
        const checklist = buildChecklist(ev, rules);
        const state = await readJSON(ss, "chk_" + id, { out: {}, in: {} });
        const acks = await readJSON(ss, "ack_" + id, {});
        return json(200, { event: ev, checklist, state, acks });
      }
      let date = toISODate(url.searchParams.get("date")) || new Date().toISOString().slice(0, 10);
      const days = Math.min(31, Math.max(1, parseInt(url.searchParams.get("days") || "1", 10)));
      const endD = new Date(date + "T12:00:00Z");
      endD.setUTCDate(endD.getUTCDate() + days - 1);
      let to = endD.toISOString().slice(0, 10);
      let limited = null;
      if (isLimited(me)) {
        // Bartenders: siempre su semana, nunca eventos pasados ni lejanos.
        limited = staffWindow();
        date = limited.from; to = limited.to;
      }
      const events = await loadEvents(date, to);
      const out = await Promise.all(events.map(async (ev) => {
        const cl = buildChecklist(ev, rules);
        const st = await readJSON(ss, "chk_" + ev.id, { out: {}, in: {} });
        const acks = (ev.assigned || []).length ? await readJSON(ss, "ack_" + ev.id, {}) : {};
        return {
          acks,
          ...ev, qtyOverrides: undefined, extraItems: undefined,
          staffNeeded: cl.staffNeeded,
          progress: { out: progress(cl.outbound, st.out), in: progress(cl.inbound, st.in) }
        };
      }));
      return json(200, { date, days, events: out, notion: notionEnabled(), warnings: events.warnings || [], window: limited });
    }

    if (req.method !== "POST") return json(405, { error: "Método no permitido" });
    if (!canEditEvents(me)) return json(403, { error: "Solo el admin o el encargado pueden editar eventos" });
    const b = await req.json().catch(() => ({}));

    if (b.action === "save") {
      const e = b.event || {};
      const patch = {};
      const allowed = String(e.id || "").startsWith("N-") ? NOTION_EDITABLE : EDITABLE;
      for (const k of allowed) if (k in e) patch[k] = e[k];
      if ("services" in patch) patch.services = cleanServices(patch.services);
      if ("date" in patch) patch.date = toISODate(patch.date);
      if ("assigned" in patch) patch.assigned = (patch.assigned || []).map(String).slice(0, 30);
      if ("extraItems" in patch) {
        patch.extraItems = (patch.extraItems || []).filter((x) => x && x.name).slice(0, 60)
          .map((x) => ({ id: x.id || newId(), name: String(x.name).slice(0, 80), qty: +x.qty || 1,
            unit: String(x.unit || "pzas").slice(0, 20), cat: String(x.cat || "Extras").slice(0, 40), returns: !!x.returns }));
      }

      let id = e.id;
      if (!id) {
        if (notionEnabled()) return json(400, { error: "Los eventos se agendan en Notion" });
        // Evento manual nuevo
        if (!patch.date) return json(400, { error: "Falta la fecha" });
        id = "M-" + newId();
        const doc = { id, title: "Evento", ...patch, createdBy: me.name, createdAt: new Date().toISOString() };
        await ss.setJSON("ev_" + id, doc);
        const idx = await readJSON(ss, "_manual", []);
        idx.push({ id, date: doc.date });
        await ss.setJSON("_manual", idx);
        return json(200, { ok: true, id });
      }

      const prev = await readJSON(ss, "ev_" + id, String(id).startsWith("M-") ? null : {});
      if (prev === null) return json(404, { error: "Evento no encontrado" });
      const doc = { ...prev, ...patch, id, updatedBy: me.name, updatedAt: new Date().toISOString() };
      await ss.setJSON("ev_" + id, doc);
      if (String(id).startsWith("M-") && "date" in patch) {
        const idx = await readJSON(ss, "_manual", []);
        const row = idx.find((x) => x.id === id);
        if (row) row.date = doc.date; else idx.push({ id, date: doc.date });
        await ss.setJSON("_manual", idx);
      }
      return json(200, { ok: true, id });
    }

    if (b.action === "delete") {
      if (!isAdmin(me)) return json(403, { error: "Solo el admin puede borrar eventos" });
      const id = String(b.id || "");
      if (id.startsWith("N-")) return json(400, { error: "Los eventos de Notion se borran en Notion" });
      if (id.startsWith("M-")) {
        try { await ss.delete("ev_" + id); } catch (e) {}
        const idx = (await readJSON(ss, "_manual", [])).filter((x) => x.id !== id);
        await ss.setJSON("_manual", idx);
      } else {
        const prev = await readJSON(ss, "ev_" + id, {});
        await ss.setJSON("ev_" + id, { ...prev, hidden: true });
      }
      return json(200, { ok: true });
    }
    return json(400, { error: "Acción desconocida" });
  } catch (err) {
    return json(500, { error: String((err && err.message) || err) });
  }
};

export const config = { path: "/api/staff-events" };

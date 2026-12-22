import { json, getCaller, canEditEvents, isLimited, staffWindow, staffStore, loadEvent } from "../lib/staff.js";
import { readDoc, mutateDoc, emptyDoc, cleanConfig, cleanItems, isUid, leftOf, lowAt, crossed, notifyTeam, newToken, tokKey, NEXT, BACK, isDone, total, flavorKey } from "../lib/comandas.js";

// Lo que usa el equipo (usuario + PIN, o la clave de admin).
// GET  ?id=evento[&v=versión]  → barra: pendientes, agotados, contador
// GET  ?id=evento&full=1       → admin / encargado: además configuración y todas las comandas (cierre)
// POST {id, action, ...}
//   todos:             bar {uid, items, done} (pedido directo de un invitado en la barra) · void {uid} (borra uno de esos)
//                      move {uid, from, to} · out {d, f, on} · watch {on}
//   admin / encargado: config {config} · open {on} · newqr · zero · extra {n} (autoriza bebidas de más)
const inWindow = (me, date) => {
  if (!isLimited(me)) return true;
  const w = staffWindow();
  return !!date && date >= w.from && date <= w.to;
};
const strip = ({ c, ...o }) => o;

function view(doc, me) {
  const live = doc.orders.filter((o) => o.st !== "Cancelada"), done = live.filter(isDone);
  return {
    v: doc.v, now: Date.now(), open: doc.open, title: doc.title, goal: doc.goal, extra: doc.extra || 0, block: doc.block, low: lowAt(doc), late: doc.late, menu: doc.menu, out: doc.out,
    served: total(done), way: total(live) - total(done),
    orders: live.filter((o) => !isDone(o)).map(strip),
    last: [...done].sort((a, b) => (b.e || b.r || b.t) - (a.e || a.r || a.t)).slice(0, 3).map(strip),
    watch: doc.watch[me.id] ?? doc.assigned.includes(me.id),
    manage: canEditEvents(me)
  };
}
const full = (doc, me) => ({
  ...view(doc, me), ready: true, token: doc.token, tray: doc.tray, waiters: doc.waiters, date: doc.date,
  all: doc.orders.filter((o) => o.st !== "Cancelada").map(strip)
});

export default async (req, context) => {
  try {
    const c = await getCaller(req);
    if (c.error) return c.error;
    const me = c.me, url = new URL(req.url);
    const b = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const id = String((req.method === "POST" ? b.id : url.searchParams.get("id")) || "").slice(0, 120);
    if (!id) return json(400, { error: "Falta el evento" });

    if (req.method === "GET") {
      const doc = await readDoc(id);
      if (url.searchParams.get("full")) {
        if (!canEditEvents(me)) return json(403, { error: "Solo el admin o el encargado pueden ver esto" });
        const ev = await loadEvent(id).catch((e) => { if (doc) return null; throw e; });
        if (!ev && !doc) return json(404, { error: "Evento no encontrado" });
        if (!inWindow(me, ev ? ev.date : doc.date)) return json(403, { error: "Este evento ya no está disponible" });
        if (doc) return json(200, full(doc, me));
        // Primera vez: propone la cantidad del servicio de Cóctel de Bienvenida
        const s = (ev.services || []).find((x) => x.type === "cocktail");
        return json(200, { ...full({ ...emptyDoc(), title: ev.title, date: ev.date, assigned: ev.assigned || [], goal: s ? s.units || 0 : 0 }, me), ready: false });
      }
      if (!doc) return json(404, { error: "Las comandas de este evento todavía no se configuran", unset: true, manage: canEditEvents(me) });
      if (!inWindow(me, doc.date)) return json(403, { error: "Este evento ya no está disponible" });
      if (url.searchParams.get("v") === String(doc.v)) return json(200, { same: true, now: Date.now() });
      return json(200, view(doc, me));
    }
    if (req.method !== "POST") return json(405, { error: "Método no permitido" });

    const manage = ["config", "open", "newqr", "zero", "extra"].includes(b.action);
    if (manage && !canEditEvents(me)) return json(403, { error: "Solo el admin o el encargado pueden hacer esto" });

    let ev = null;
    if (b.action === "config") {
      ev = await loadEvent(id);
      if (!ev) return json(404, { error: "Evento no encontrado" });
    }
    let oldToken = "", token = "";
    const r = await mutateDoc(id, async (doc, exists) => {
      if (!exists && b.action !== "config") return { abort: json(404, { error: "Primero guarda el menú del evento" }) };
      if (!inWindow(me, ev ? ev.date : doc.date)) return { abort: json(403, { error: "Este evento ya no está disponible" }) };
      const o = doc.orders.find((x) => x.uid === b.uid);
      oldToken = "";
      switch (b.action) {
        case "move": {
          if (!o) return { abort: json(404, { error: "Esa comanda ya no está", ...view(doc, me) }) };
          if (o.st === b.to) return { abort: json(200, view(doc, me)) };
          if (o.st !== b.from || (NEXT[b.from] !== b.to && BACK[b.from] !== b.to))
            return { abort: json(409, { error: o.st === "Cancelada" ? "El mesero la canceló" : "Alguien más ya la movió", ...view(doc, me) }) };
          const fwd = NEXT[b.from] === b.to;
          o.st = b.to; o.by = me.name;
          if (fwd && b.to === "Lista") o.r = o.e = Date.now();
          if (!fwd) { delete o.e; delete o.r; }
          return;
        }
        case "out": {
          const m = doc.menu.find((x) => x.d === b.d && x.f.includes(b.f));
          if (!m) return { abort: json(404, { error: "Ese sabor no está en el menú" }) };
          const k = flavorKey(b.d, b.f);
          doc.out = doc.out.filter((x) => x !== k);
          if (b.on) doc.out.push(k);
          return;
        }
        case "bar": {
          if (!isUid(b.uid)) return { abort: json(400, { error: "Datos incompletos" }) };
          if (o) return { abort: json(200, view(doc, me)) }; // ya había llegado: no se duplica
          const chk = cleanItems(doc, b.items);
          if (chk.error) return { abort: json(409, { error: chk.error, ...view(doc, me) }) };
          const t = Date.now(), before = leftOf(doc);
          doc.orders.push({ uid: b.uid, c: "", id: doc.n++, bar: true, who: me.name, by: me.name, place: "Barra", st: b.done ? "Lista" : "Nueva", t, ...(b.done ? { e: t } : {}), items: chk.items });
          return { alert: crossed(doc, before) }; // a la barra no se le bloquea: si ya se sirvió, tiene que quedar contado
        }
        case "void": {
          if (!o || !o.bar) return { abort: json(404, { error: "Solo se pueden borrar los pedidos de barra", ...view(doc, me) }) };
          if (o.st === "Cancelada") return { abort: json(200, view(doc, me)) };
          o.st = "Cancelada"; o.by = me.name;
          return;
        }
        case "watch": doc.watch[me.id] = !!b.on; return;
        case "config": {
          const cfg = cleanConfig(b.config || {});
          if (!cfg.menu.length) return { abort: json(400, { error: "Pon al menos una bebida" }) };
          Object.assign(doc, cfg, { title: ev.title, date: ev.date, assigned: ev.assigned || [] });
          doc.out = doc.out.filter((k) => cfg.menu.some((m) => m.f.some((f) => flavorKey(m.d, f) === k)));
          if (!doc.token) doc.token = token = token || newToken();
          if (!exists) doc.open = true;
          break;
        }
        case "open": doc.open = !!b.on; break;
        case "newqr": oldToken = doc.token; doc.token = token = token || newToken(); break;
        case "extra": doc.extra = Math.max(0, Math.min(99999, (doc.extra || 0) + (Math.floor(Number(b.n)) || 0))); break;
        case "zero": doc.extra = 0; doc.orders = []; doc.n = 1; doc.out = []; doc.epoch = newToken(); break;
        default: return { abort: json(400, { error: "Acción desconocida" }) };
      }
      if (token) await staffStore().setJSON(tokKey(token), { id });
    });
    if (r.abort) return r.abort;
    if (oldToken) { try { await staffStore().delete(tokKey(oldToken)); } catch (e) {} }
    if (r.alert) {
      const p = notifyTeam(id, r.doc, r.alert, true);
      if (context && context.waitUntil) context.waitUntil(p); else await p;
    }
    return json(200, manage ? full(r.doc, me) : view(r.doc, me));
  } catch (err) {
    return json(500, { error: String((err && err.message) || err) });
  }
};

export const config = { path: "/api/comandas" };

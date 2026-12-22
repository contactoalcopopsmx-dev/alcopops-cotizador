import { json, staffWindow } from "../lib/staff.js";
import { idFromToken, readDoc, mutateDoc, cleanItems, cleanOrder, isUid, flavorKey, leftOf, lowAt, crossed, notifyTeam } from "../lib/comandas.js";

// Lo que usa el mesero, que entra solo con el QR del evento (sin usuario).
// Nunca regresa comandas de otros, el contador, el cierre ni datos del cliente.
// GET  ?t=token&c=celular                        → menú disponible + sus comandas
// POST {t, c, action:"send", uid, who, place, items, ago}
// POST {t, c, action:"cancel", uid}
const CLOSED = { error: "Este evento ya cerró", closed: true };
const BAD = { error: "Este QR ya no sirve. Pide el nuevo en la barra.", closed: true };

// El QR también caduca solo al mediodía del día siguiente al evento.
const shut = (doc) => !doc.open || (doc.date && doc.date < staffWindow().from);

// call = recién lista: al mesero le sale el aviso de recogerla durante 5 minutos.
// Cuántas quedan, solo cuando ya son pocas (o ninguna); antes de eso el mesero no ve el contador.
const left = (doc) => { const n = leftOf(doc); return doc.block && n <= lowAt(doc) ? Math.max(0, n) : null; };
const view = (doc, c) => ({
  left: left(doc),
  title: doc.title, tray: doc.tray, waiters: doc.waiters, epoch: doc.epoch,
  menu: doc.menu.map((m) => ({ d: m.d, f: m.f.filter((f) => !doc.out.includes(flavorKey(m.d, f))) })),
  orders: doc.orders.filter((o) => o.c === c).map(({ uid, id, who, place, st, t, r, items }) => ({ uid, id, who, place, st: st === "Entregada" ? "Lista" : st, t, items, ...(st === "Lista" && Date.now() - r < 300000 ? { call: r } : {}) }))
});

const orderMsg = (order) => ({
  title: `Comanda #${order.id}: ${order.place || order.who}`,
  body: order.items.map((i) => `${i.q} ${[i.d, i.f].filter(Boolean).join(" ")}${i.a ? "" : " sin alcohol"}`).join(", ").slice(0, 300),
  tag: "cmd-" + order.uid
});

export default async (req, context) => {
  try {
    const url = new URL(req.url);
    const b = req.method === "POST" ? await req.json().catch(() => ({})) : {};
    const t = req.method === "POST" ? b.t : url.searchParams.get("t");
    const c = String((req.method === "POST" ? b.c : url.searchParams.get("c")) || "");
    const id = await idFromToken(t);
    if (!id) return json(404, BAD);
    if (!isUid(c)) return json(400, { error: "Datos incompletos" });

    if (req.method === "GET") {
      const doc = await readDoc(id);
      if (!doc || doc.token !== t) return json(404, BAD);
      if (shut(doc)) return json(410, CLOSED);
      return json(200, view(doc, c));
    }
    if (req.method !== "POST") return json(405, { error: "Método no permitido" });
    if (!isUid(b.uid)) return json(400, { error: "Datos incompletos" });

    const r = await mutateDoc(id, (doc) => {
      if (doc.token !== t) return { abort: json(404, BAD) };
      if (shut(doc)) return { abort: json(410, CLOSED) };
      const prev = doc.orders.find((o) => o.uid === b.uid);

      if (b.action === "cancel") {
        if (!prev || prev.c !== c) return { abort: json(404, { error: "No encontré esa comanda" }) };
        if (prev.st === "Cancelada") return { abort: json(200, view(doc, c)) };
        if (prev.st !== "Nueva") return { abort: json(409, { error: "La barra ya la está preparando", ...view(doc, c) }) };
        prev.st = "Cancelada";
        return;
      }
      if (b.action !== "send") return { abort: json(400, { error: "Datos incompletos" }) };
      if (prev) return { abort: json(200, view(doc, c)) }; // ya había llegado: no se duplica
      const { who, place } = cleanOrder(b);
      if (!who || (doc.waiters.length && !doc.waiters.includes(who))) return { abort: json(400, { error: "Elige tu nombre de la lista", who: true }) };
      if (doc.orders.filter((o) => o.c === c && (o.st === "Nueva" || o.st === "Preparando")).length >= 25 || doc.orders.length >= 3000)
        return { abort: json(429, { error: "Hay demasiadas comandas pendientes" }) };
      const chk = cleanItems(doc, b.items);
      if (chk.error) return { abort: json(409, { ...view(doc, c), error: chk.error, out: chk.out || [], reject: true }) };
      const before = leftOf(doc), want = chk.items.reduce((s, i) => s + i.q, 0);
      if (doc.block && want > before)
        return { abort: json(409, { ...view(doc, c), error: before > 0 ? `Solo queda${before === 1 ? " 1 bebida" : `n ${before} bebidas`} de lo contratado` : "Ya se pidió todo lo contratado; consulta en la barra", reject: true }) };
      // Si se mandó sin señal, cuenta desde que el mesero la pidió (máximo 1 h).
      const ago = Math.max(0, Math.min(3600000, Number(b.ago) || 0));
      const order = { uid: b.uid, c, id: doc.n++, who, place, st: "Nueva", t: Date.now() - ago, items: chk.items };
      doc.orders.push(order);
      return { order, alert: crossed(doc, before) };
    });
    if (r.abort) return r.abort;
    if (r.order) {
      const p = Promise.allSettled([notifyTeam(id, r.doc, orderMsg(r.order)), r.alert && notifyTeam(id, r.doc, r.alert, true)]);
      if (context && context.waitUntil) context.waitUntil(p); else await p;
    }
    return json(200, view(r.doc, c));
  } catch (err) {
    return json(500, { error: String((err && err.message) || err) });
  }
};

export const config = { path: "/api/comandas-mesero" };

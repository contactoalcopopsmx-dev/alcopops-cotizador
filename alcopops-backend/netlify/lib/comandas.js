import { randomBytes } from "node:crypto";
import { staffStore, readJSON } from "./staff.js";
import { notifyUser } from "./push.js";

// Comandas del Cóctel de Bienvenida. Todo lo de un evento vive en un registro:
//   cmd_<id del evento> → { open, token, title, date, assigned, goal, tray, late, waiters, menu, out, orders, n, epoch, v }
//   cmdt_<token del QR> → { id }   (para que el QR del mesero encuentre su evento)
export const cmdKey = (id) => "cmd_" + id;
export const tokKey = (t) => "cmdt_" + t;
export const newToken = () => randomBytes(12).toString("hex");
export const isToken = (t) => /^[a-f0-9]{24}$/.test(String(t || ""));
export const isUid = (t) => /^[a-z0-9]{12,40}$/.test(String(t || ""));

// "Lista" es el último paso y cuenta como servida. "Entregada" solo queda en comandas de versiones anteriores.
export const NEXT = { Nueva: "Preparando", Preparando: "Lista" };
export const BACK = { Preparando: "Nueva", Lista: "Preparando", Entregada: "Preparando" };
export const isDone = (o) => o.st === "Lista" || o.st === "Entregada";

const str = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const int = (x, a, b, d) => { const n = Math.floor(Number(x)); return Number.isFinite(n) ? Math.max(a, Math.min(b, n)) : d; };
const uniq = (l) => [...new Set(l)];
export const flavorKey = (d, f) => d + "|" + f;
export const total = (orders) => orders.reduce((s, o) => s + o.items.reduce((a, i) => a + i.q, 0), 0);

// Límite del evento = contratadas + extras autorizadas. Lo pedido cuenta desde que se manda, no hasta que sale.
export const limitOf = (doc) => (doc.goal > 0 ? doc.goal + (doc.extra || 0) : 0);
export const leftOf = (doc) => (limitOf(doc) ? limitOf(doc) - total(doc.orders.filter((o) => o.st !== "Cancelada")) : Infinity);
// "Quedan pocas": el último 15%, o una charola si es más (sin pasar de la mitad del evento).
export const lowAt = (doc) => Math.min(Math.ceil(limitOf(doc) / 2), Math.max(Math.ceil(limitOf(doc) * 0.15), doc.tray));
// ¿Este pedido cruzó una de las dos rayas? Regresa el aviso o null.
export function crossed(doc, before) {
  const now = leftOf(doc), lim = limitOf(doc);
  if (!lim) return null;
  if (before > 0 && now <= 0) return { title: "Se llegó al límite de bebidas", body: `${doc.title}: ya se pidieron ${lim - now} de ${lim}.${doc.block ? " Los meseros quedaron bloqueados." : ""}`, tag: "lim-full" };
  if (before > lowAt(doc) && now <= lowAt(doc)) return { title: `Quedan ${now} bebidas`, body: `${doc.title}: ya se pidieron ${lim - now} de ${lim}.`, tag: "lim-low" };
  return null;
}
// Avisa al equipo asignado y a quien lo activó; los avisos del límite también le llegan siempre al admin.
export async function notifyTeam(id, doc, msg, admin) {
  const uids = new Set([...(doc.assigned || []).filter((u) => doc.watch[u] !== false), ...Object.keys(doc.watch).filter((u) => doc.watch[u]), ...(admin ? ["admin"] : [])]);
  await Promise.allSettled([...uids].map((u) => notifyUser(u, { ...msg, url: "/staff/comandas.html#" + encodeURIComponent(id) })));
}

export const emptyDoc = () => ({
  open: false, token: "", title: "", date: "", assigned: [], watch: {}, goal: 0, extra: 0, block: true, tray: 12, late: 5,
  waiters: [], menu: [], out: [], orders: [], n: 1, epoch: newToken(), v: 0
});

// Limpia lo que manda la pantalla de configuración.
export function cleanConfig(c) {
  const menu = (Array.isArray(c.menu) ? c.menu : []).slice(0, 12)
    .map((m) => ({ d: str(m && m.d, 40), f: uniq((Array.isArray(m && m.f) ? m.f : []).map((x) => str(x, 40)).filter(Boolean)).slice(0, 30) }))
    .filter((m) => m.d)
    .map((m) => ({ d: m.d, f: m.f.length ? m.f : [""] })); // [""] = bebida sin sabores
  const seen = new Set();
  return {
    menu: menu.filter((m) => !seen.has(m.d) && seen.add(m.d)),
    waiters: uniq((Array.isArray(c.waiters) ? c.waiters : []).map((x) => str(x, 30)).filter(Boolean)).slice(0, 60),
    goal: int(c.goal, 0, 99999, 0), block: c.block !== false, tray: int(c.tray, 1, 60, 12), late: int(c.late, 1, 120, 5)
  };
}

// Revisa una comanda contra el menú. Regresa { items } o { error, out }.
export function cleanItems(doc, raw) {
  const items = [], out = [];
  for (const i of (Array.isArray(raw) ? raw : []).slice(0, 80)) {
    const d = str(i && i.d, 40), f = str(i && i.f, 40), a = i && i.a ? 1 : 0, q = int(i && i.q, 0, 200, 0);
    if (!q) continue;
    const m = doc.menu.find((x) => x.d === d && x.f.includes(f));
    if (!m || doc.out.includes(flavorKey(d, f))) { out.push([d, f].filter(Boolean).join(", ")); continue; }
    const e = items.find((x) => x.d === d && x.f === f && x.a === a);
    if (e) e.q += q; else items.push({ d, f, a, q });
  }
  if (out.length) return { error: "Ya no hay: " + uniq(out).join("; "), out };
  if (!items.length) return { error: "La comanda está vacía" };
  if (items.reduce((s, i) => s + i.q, 0) > 200) return { error: "Son demasiadas bebidas en una sola comanda" };
  return { items };
}

export const cleanOrder = (b) => ({ who: str(b.who, 30), place: str(b.place, 30) });

// Cambia el registro sin pisar a nadie: si otro celular guardó en medio, vuelve a leer y reintenta.
// fn puede regresar un objeto con { abort } para no guardar nada.
export async function mutateDoc(id, fn) {
  const store = staffStore(), key = cmdKey(id);
  for (let i = 0; i < 25; i++) {
    const r = await store.getWithMetadata(key, { type: "json" });
    const doc = r && r.data ? { ...emptyDoc(), ...r.data } : emptyDoc();
    const res = await fn(doc, !!(r && r.data));
    if (res && res.abort) return { doc, ...res };
    doc.v = (doc.v || 0) + 1;
    const w = await store.setJSON(key, doc, r ? (r.etag ? { onlyIfMatch: r.etag } : undefined) : { onlyIfNew: true });
    if (!w || w.modified !== false) return { doc, ...(res || {}) };
    await new Promise((ok) => setTimeout(ok, 40 + Math.random() * 60 * (i + 1)));
  }
  throw new Error("La barra está muy ocupada, intenta otra vez");
}

export const readDoc = async (id) => {
  const d = await staffStore().get(cmdKey(id), { type: "json" });
  return d ? { ...emptyDoc(), ...d } : null;
};
export const idFromToken = async (t) => {
  if (!isToken(t)) return null;
  const r = await readJSON(staffStore(), tokKey(t), null);
  return r ? r.id : null;
};

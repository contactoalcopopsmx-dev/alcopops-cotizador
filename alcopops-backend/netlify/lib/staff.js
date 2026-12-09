import { getStore } from "@netlify/blobs";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { requireAdmin } from "./auth.js";
import { serviceTypeFromName, defaultRules } from "./checklist.js";
import { notionEnabled, notionEventsInRange, notionPage, notionServices, notionTimes } from "./notion.js";

// Todo lo del staff vive en su propio store, separado de las cotizaciones.
// Lectura "fuerte": siempre trae lo último que se guardó (sin esto, Netlify puede
// regresar una versión de hace unos segundos y las palomitas "parpadean").
export const staffStore = () => getStore({ name: "staff", consistency: "strong" });
export const quoteStore = () => getStore({ name: "cotizaciones", consistency: "strong" });

export const json = (status, obj) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });

export async function readJSON(store, key, fallback) {
  try {
    const v = await store.get(key, { type: "json" });
    return v === null || v === undefined ? fallback : v;
  } catch (e) {
    return fallback;
  }
}

// ---------- PIN ----------
export function hashPin(pin, salt = randomBytes(12).toString("hex")) {
  const hash = scryptSync(String(pin), salt, 32).toString("hex");
  return { salt, hash };
}
export function checkPin(pin, salt, hash) {
  try {
    const a = Buffer.from(scryptSync(String(pin), salt, 32).toString("hex"));
    const b = Buffer.from(String(hash));
    return a.length === b.length && timingSafeEqual(a, b);
  } catch (e) {
    return false;
  }
}

export const newId = (p = "") => p + randomBytes(5).toString("hex");
export const normUser = (s) =>
  String(s || "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, ".");

export const publicUser = (u) => ({ id: u.id, name: u.name, user: u.user, role: u.role || "staff", fullCalendar: !!u.fullCalendar });

// ---------- Sesión ----------
// Devuelve { me } o { error: Response }.
// Admin: header x-admin-key (la misma ADMIN_KEY del cotizador).
// Empleado: header x-staff-token (sesión creada con usuario + PIN).
export async function getCaller(req) {
  if (req.headers.get("x-admin-key")) {
    const denied = await requireAdmin(req);
    if (denied) return { error: denied };
    return { me: { id: "admin", name: "Admin", role: "admin" } };
  }
  const token = req.headers.get("x-staff-token") || "";
  if (!/^[a-f0-9]{48}$/.test(token)) return { error: json(401, { error: "Inicia sesión" }) };
  const store = staffStore();
  const sess = await readJSON(store, "sess_" + token, null);
  if (!sess || sess.exp < Date.now()) return { error: json(401, { error: "Tu sesión expiró, vuelve a entrar" }) };
  const users = await readJSON(store, "_users", []);
  const u = users.find((x) => x.id === sess.uid && x.active !== false);
  if (!u) return { error: json(401, { error: "Usuario dado de baja" }) };
  return { me: publicUser(u) };
}

export const isAdmin = (me) => me && me.role === "admin";
export const canEditEvents = (me) => me && (me.role === "admin" || me.role === "lead");

// ---------- Fechas ----------
const MONTHS = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8,
  septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
  ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, sept: 9, oct: 10, nov: 11, dic: 12
};
const pad = (n) => String(n).padStart(2, "0");

export function toISODate(v) {
  if (!v) return "";
  const s = String(v).trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/);
  if (m) return `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
  m = s.match(/(\d{1,2})\s*(?:de\s+)?([a-z]+)\.?\s*(?:de\s+|del\s+)?(\d{4})/);
  if (m && MONTHS[m[2]]) return `${m[3]}-${pad(MONTHS[m[2]])}-${pad(m[1])}`;
  return "";
}

// ---------- Cotización → evento ----------
const numIn = (s, re) => {
  const m = String(s || "").match(re);
  return m ? parseFloat(m[1].replace(/,/g, "")) : null;
};

export function servicesFromQuote(q) {
  const guests = parseInt(String(q.guests || "").replace(/\D/g, ""), 10) || 0;
  const out = [];
  let review = false;
  const seenGroups = new Set();
  for (const s of q.services || []) {
    const type = serviceTypeFromName(s.name);
    if (!type) continue;
    if (s.group) {
      // Standard / Premium en el mismo grupo: el cliente elige uno solo.
      if (seenGroups.has(s.group)) { review = true; continue; }
      seenGroups.add(s.group);
    }
    const opts = s.options || [];
    if (opts.length > 1) review = true;
    const o = opts[0] || {};
    const txt = `${o.label || ""} ${o.detail || ""}`;
    const hours =
      numIn(txt, /(\d+(?:\.\d+)?)\s*(?:h\b|hr|hrs|hora)/i) ?? numIn(q.duration, /(\d+(?:\.\d+)?)/) ?? 5;
    const units =
      o.qty || o.quantity ||
      numIn(txt, /(\d[\d,]*)\s*(?:c[oó]ctel|coctel|cafe|café|pzas|piezas|bebidas)/i) || guests;
    out.push({ type, guests, hours: type.startsWith("openBar") ? hours : 0, units: type.startsWith("openBar") ? 0 : units });
  }
  return { services: out, needsReview: review };
}

export function eventFromQuote(q, ov) {
  const iso = q.eventDateISO || toISODate(q.eventDate);
  const derived = servicesFromQuote(q);
  const o = ov || {};
  return {
    id: q.folio,
    source: "quote",
    folio: q.folio,
    title: o.title || [q.client, q.eventType].filter(Boolean).join(" · ") || q.folio,
    client: q.client || "",
    eventType: q.eventType || "",
    date: o.date || iso,
    place: o.place ?? q.eventPlace ?? "",
    address: o.address || "",
    arrival: o.arrival || "",
    start: o.start || "",
    contactName: o.contactName ?? q.client ?? "",
    contactPhone: o.contactPhone || q.phone || q.clientPhone || "",
    notes: o.notes || "",
    guests: parseInt(String(q.guests || "").replace(/\D/g, ""), 10) || 0,
    services: o.services && o.services.length ? o.services : derived.services,
    needsReview: o.services && o.services.length ? false : derived.needsReview,
    assigned: o.assigned || [],
    qtyOverrides: o.qtyOverrides || {},
    extraItems: o.extraItems || [],
    paid: !!q.paid,
    hidden: !!o.hidden
  };
}

export function eventFromManual(m) {
  return {
    id: m.id, source: "manual", folio: "",
    title: m.title || "Evento", client: m.client || "", eventType: m.eventType || "",
    date: m.date || "", place: m.place || "", address: m.address || "",
    arrival: m.arrival || "", start: m.start || "",
    contactName: m.contactName || "", contactPhone: m.contactPhone || "", notes: m.notes || "",
    guests: m.guests || 0, services: m.services || [], needsReview: false,
    assigned: m.assigned || [], qtyOverrides: m.qtyOverrides || {}, extraItems: m.extraItems || [],
    paid: false, hidden: false
  };
}

const isActiveQuote = (x) => x && (x.confirmed || x.paid) && !x.archived && !x.deleted;

// ---------- Notion → evento ----------
const nkey = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
function matchUsers(names, users) {
  const ids = [];
  for (const n of names) {
    const k = nkey(n);
    const u = users.find((x) => x.active !== false && (nkey(x.name) === k || nkey(x.name).split(/\s+/)[0] === k || nkey(x.user) === k));
    if (u && !ids.includes(u.id)) ids.push(u.id);
  }
  return ids;
}

export function eventFromNotion(raw, ov, quote, users) {
  const o = ov || {};
  const ns = notionServices(raw);
  const base = quote ? eventFromQuote(quote, null) : null;
  const svcs = o.services && o.services.length ? o.services
    : ns.services.length ? ns.services
    : base ? base.services : [];
  const crew = [
    ...raw.leads.map((n) => ({ name: n, role: "Encargado" })),
    ...raw.bartenders.filter((n) => nkey(n) !== "bartender").map((n) => ({ name: n, role: "Bartender" }))
  ];
  const { start } = notionTimes(raw);
  return {
    id: "N-" + raw.id,
    source: "notion",
    notionUrl: raw.url,
    folio: raw.folio || "",
    title: raw.name || (base && base.title) || "Evento",
    client: raw.client || (base && base.client) || "",
    eventType: base ? base.eventType : "",
    date: raw.dateStart.slice(0, 10),
    place: raw.place || (base && base.place) || "",
    address: "",
    arrival: o.arrival || "",
    start: o.start || start,
    schedule: raw.schedule,
    contactName: raw.client || (base && base.contactName) || "",
    contactPhone: raw.phone || (base && base.contactPhone) || "",
    theme: raw.theme,
    notes: o.notes || "",
    guests: raw.guests || (base && base.guests) || 0,
    services: svcs,
    tags: raw.services,
    hoursAssumed: !(o.services && o.services.length) && ns.defaultHours,
    needsReview: !(o.services && o.services.length) && ns.needsReview,
    crew,
    assigned: matchUsers(crew.map((c) => c.name), users),
    qtyOverrides: o.qtyOverrides || {},
    extraItems: o.extraItems || [],
    paid: base ? base.paid : false,
    hidden: false
  };
}

// Junta los eventos de un rango de fechas:
// agenda de Notion + cotizaciones confirmadas/pagadas (las que no estén ya en Notion por folio) + manuales.
export async function loadEvents(from, to) {
  const qs = quoteStore();
  const ss = staffStore();
  const index = await readJSON(qs, "_index", []);
  const manual = await readJSON(ss, "_manual", []); // [{id, date}]
  const users = await readJSON(ss, "_users", []);
  const inRange = (d) => d && d >= from && d <= to;
  const events = [];
  const warnings = [];
  const linkedFolios = new Set();

  if (notionEnabled()) {
    const { raws, errors } = await notionEventsInRange(from, to);
    warnings.push(...errors);
    await Promise.all(raws.map(async (raw) => {
      const ov = await readJSON(ss, "ev_N-" + raw.id, null);
      let quote = null;
      if (raw.folio) {
        linkedFolios.add(raw.folio);
        quote = await readJSON(qs, raw.folio, null);
      }
      const ev = eventFromNotion(raw, ov, quote, users);
      if (inRange(ev.date)) events.push(ev);
    }));
  }

  const candidates = (Array.isArray(index) ? index : []).filter((x) => {
    if (!isActiveQuote(x) || linkedFolios.has(String(x.folio).toUpperCase())) return false;
    const d = x.eventDateISO || toISODate(x.eventDate);
    return !d || inRange(d); // sin fecha legible: se revisa el registro completo
  });

  await Promise.all(candidates.map(async (x) => {
    const q = await readJSON(qs, x.folio, null);
    if (!q || q.archived || q.deleted) return;
    const ov = await readJSON(ss, "ev_" + x.folio, null);
    const ev = eventFromQuote({ ...x, ...q }, ov);
    if (!ev.hidden && inRange(ev.date)) events.push(ev);
  }));

  await Promise.all(manual.filter((m) => inRange(m.date)).map(async (m) => {
    const doc = await readJSON(ss, "ev_" + m.id, null);
    if (doc) events.push(eventFromManual(doc));
  }));

  events.sort((a, b) => (a.date + (a.arrival || a.start || "99")).localeCompare(b.date + (b.arrival || b.start || "99")));
  events.warnings = warnings;
  return events;
}

export async function loadEvent(id) {
  const ss = staffStore();
  if (String(id).startsWith("M-")) {
    const doc = await readJSON(ss, "ev_" + id, null);
    return doc ? eventFromManual(doc) : null;
  }
  if (String(id).startsWith("N-")) {
    if (!notionEnabled()) return null;
    let raw;
    try { raw = await notionPage(id.slice(2)); } catch (e) { if (e.status === 404) return null; throw e; }
    if (raw.archived) return null;
    const ov = await readJSON(ss, "ev_" + id, null);
    const quote = raw.folio ? await readJSON(quoteStore(), raw.folio, null) : null;
    const users = await readJSON(ss, "_users", []);
    return eventFromNotion(raw, ov, quote, users);
  }
  const q = await readJSON(quoteStore(), id, null);
  if (!q) return null;
  const ov = await readJSON(ss, "ev_" + id, null);
  return eventFromQuote(q, ov);
}

// Reglas del checklist (las guardadas por el admin, completadas con las de fábrica).
export async function loadRules() {
  const r = await readJSON(staffStore(), "_rules", null);
  const d = defaultRules();
  if (!r || !r.services) return d;
  return { ...r, params: { ...d.params, ...(r.params || {}) }, services: { ...d.services, ...r.services } };
}

// Lectura-modificación-escritura con reintento (para que dos teléfonos palomeando
// al mismo tiempo no se pisen).
export async function mutateJSON(store, key, fallback, fn) {
  for (let i = 0; i < 6; i++) {
    let r = null;
    try { r = await store.getWithMetadata(key, { type: "json" }); } catch (e) { r = null; }
    const cur = (r && r.data) || structuredClone(fallback);
    fn(cur);
    let res;
    try {
      res = r && r.etag
        ? await store.setJSON(key, cur, { onlyIfMatch: r.etag })
        : await store.setJSON(key, cur, r ? undefined : { onlyIfNew: true });
    } catch (e) { res = null; }
    if (!res || res.modified !== false) return cur;
    await new Promise((ok) => setTimeout(ok, 80 + Math.random() * 120));
  }
  const cur = (await readJSON(store, key, null)) || structuredClone(fallback);
  fn(cur);
  await store.setJSON(key, cur);
  return cur;
}

// Ventana visible para bartenders: de "hoy" a 6 días después.
// "Hoy" cambia a las 12 del día siguiente (hora de Juárez), para que un evento
// que termina en la madrugada siga visible mientras se hace el regreso.
export function staffWindow() {
  const shifted = new Date(Date.now() - 12 * 3600 * 1000);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Ciudad_Juarez", year: "numeric", month: "2-digit", day: "2-digit" }).format(shifted);
  const end = new Date(today + "T12:00:00Z");
  end.setUTCDate(end.getUTCDate() + 6);
  return { from: today, to: end.toISOString().slice(0, 10) };
}
// Todos ven solo su semana, salvo el admin y quien tenga "acceso a todas las fechas".
export const isLimited = (me) => me && me.role !== "admin" && !me.fullCalendar;

// Lee la agenda de Alcopops desde Notion (Agenda 2026, Agenda 2027, …).
//
// Variables en Netlify:
//   NOTION_TOKEN      → el "Internal Integration Secret" de tu integración de Notion
//   NOTION_DATABASES  → links o IDs de las bases de agenda, separados por coma
//
// Cada base debe estar compartida con la integración (… → Conexiones → tu integración).

const API = "https://api.notion.com/v1";
const VERSION = "2022-06-28";

const cleanId = (s) => {
  const m = String(s || "").replace(/-/g, "").match(/[0-9a-f]{32}/i);
  return m ? m[0] : "";
};
export const notionDbIds = () => (process.env.NOTION_DATABASES || "").split(/[\s,]+/).map(cleanId).filter(Boolean);
export const notionEnabled = () => !!process.env.NOTION_TOKEN && notionDbIds().length > 0;

async function nfetch(path, body) {
  const r = await fetch(API + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + process.env.NOTION_TOKEN,
      "Notion-Version": VERSION,
      "Content-Type": "application/json"
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = data && data.message ? data.message : "Error " + r.status;
    const err = new Error("Notion: " + msg);
    err.status = r.status;
    throw err;
  }
  return data;
}

// ---------- lectura de propiedades ----------
const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");

function propValue(p) {
  if (!p) return null;
  switch (p.type) {
    case "title": case "rich_text":
      return (p[p.type] || []).map((t) => t.plain_text || "").join("").trim();
    case "number": return p.number;
    case "select": return p.select ? p.select.name : "";
    case "status": return p.status ? p.status.name : "";
    case "multi_select": return (p.multi_select || []).map((o) => o.name);
    case "date": return p.date;
    case "phone_number": return p.phone_number || "";
    case "email": return p.email || "";
    case "url": return p.url || "";
    case "checkbox": return !!p.checkbox;
    case "people": return (p.people || []).map((u) => u.name || "").filter(Boolean);
    case "formula": {
      const f = p.formula || {};
      return f[f.type] ?? null;
    }
    default: return null;
  }
}

function pick(props, names) {
  const byNorm = {};
  for (const [k, v] of Object.entries(props || {})) byNorm[norm(k)] = v;
  for (const n of names) {
    const v = byNorm[norm(n)];
    if (v) return propValue(v);
  }
  return null;
}
const asList = (v) => (Array.isArray(v) ? v : v ? [String(v)] : []);
const asText = (v) => (Array.isArray(v) ? v.join(", ") : v === null || v === undefined ? "" : String(v));

export function pageToRaw(page) {
  const P = page.properties || {};
  const titleProp = Object.values(P).find((p) => p && p.type === "title");
  const date = pick(P, ["Fecha", "Date", "Día", "Dia"]) || null;
  return {
    id: page.id,
    url: page.url || "",
    archived: !!(page.archived || page.in_trash),
    name: titleProp ? propValue(titleProp) : "",
    dateStart: date && date.start ? date.start : "",
    services: asList(pick(P, ["Servicio", "Servicios"])),
    guests: Number(pick(P, ["Cantidad", "Invitados", "Personas"])) || 0,
    client: asText(pick(P, ["Cliente"])),
    phone: asText(pick(P, ["Telefono", "Teléfono", "Celular", "WhatsApp"])),
    place: asText(pick(P, ["Ubicación", "Ubicacion", "Lugar", "Dirección", "Direccion"])),
    theme: asText(pick(P, ["Tema"])),
    schedule: asText(pick(P, ["horario", "Horario"])),
    serviceTime: asText(pick(P, ["Hora de servicio", "Hora servicio"])),
    folio: asText(pick(P, ["Folio"])).trim().toUpperCase(),
    bartenders: asList(pick(P, ["Bartenders", "Bartender"])),
    leads: asList(pick(P, ["Encargado", "Encargados"]))
  };
}

// ---------- consultas (con caché corto para no saturar a Notion) ----------
const cache = new Map();
const TTL = 30 * 1000;

const nextDay = (iso) => {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

export async function notionEventsInRange(from, to) {
  const key = from + "|" + to;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < TTL) return hit.v;

  const pages = [];
  const errors = [];
  await Promise.all(notionDbIds().map(async (db) => {
    let cursor;
    try {
      for (let i = 0; i < 10; i++) {
        const res = await nfetch(`/databases/${db}/query`, {
          filter: { and: [
            { property: "Fecha", date: { on_or_after: from } },
            { property: "Fecha", date: { before: nextDay(to) } }
          ] },
          page_size: 100,
          ...(cursor ? { start_cursor: cursor } : {})
        });
        pages.push(...(res.results || []));
        if (!res.has_more) break;
        cursor = res.next_cursor;
      }
    } catch (e) {
      errors.push(e.message);
    }
  }));
  const v = { raws: pages.map(pageToRaw).filter((r) => !r.archived && r.dateStart), errors };
  cache.set(key, { t: Date.now(), v });
  if (cache.size > 50) cache.delete(cache.keys().next().value);
  return v;
}

export async function notionPage(id) {
  const page = await nfetch("/pages/" + cleanId(id));
  return pageToRaw(page);
}

// ---------- traducción a lo que entiende la app ----------
function parseTime(s) {
  const m = String(s || "").toLowerCase().match(/(\d{1,2})(?::(\d{2}))?\s*(a\.?\s*m\.?|p\.?\s*m\.?|am|pm|hrs|h)?/);
  if (!m) return null;
  let h = +m[1];
  const min = +(m[2] || 0);
  const ap = (m[3] || "").replace(/[\s.]/g, "");
  if (ap.startsWith("p") && h < 12) h += 12;
  if (ap.startsWith("a") && h === 12) h = 0;
  if (h > 24 || min > 59) return null;
  return h * 60 + min;
}
const fmt = (mins) => `${String(Math.floor(mins / 60) % 24).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;

export function notionServices(raw) {
  const out = [];
  let review = false;
  const guests = raw.guests;
  for (const s of raw.services) {
    const n = norm(s);
    if (n.includes("openbar") || n.includes("barralibre")) {
      if (out.some((x) => x.type.startsWith("openBar"))) continue;
      const m = s.match(/(\d+(?:\.\d+)?)\s*h/i);
      const hours = m ? +m[1] : 5;
      out.push({ type: n.includes("premium") ? "openBarPremium" : "openBar", guests, hours, units: 0, defaultHours: !m });
    } else if (n.includes("bienvenida")) {
      out.push({ type: "cocktail", guests, hours: 0, units: guests });
    } else if (n.includes("coffee") || n.includes("cafeamericano")) {
      if (!out.some((x) => x.type === "coffee")) out.push({ type: "coffee", guests, hours: 0, units: guests });
    }
  }
  if (!guests && out.length) review = true;
  return { services: out.map(({ defaultHours, ...s }) => s), needsReview: review, defaultHours: out.some((s) => s.defaultHours) };
}

export function notionTimes(raw) {
  let start = "";
  if (raw.dateStart.length > 10) start = raw.dateStart.slice(11, 16);
  if (!start) { const t = parseTime(raw.serviceTime); if (t !== null) start = fmt(t); }
  return { start };
}

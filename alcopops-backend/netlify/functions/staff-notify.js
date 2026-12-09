import { staffStore, readJSON, loadEvents, loadRules } from "../lib/staff.js";
import { buildChecklist } from "../lib/checklist.js";
import { notifyUser } from "../lib/push.js";

// Corre cada hora (Netlify Scheduled Functions) y manda los avisos que tocan.
// Horario de Juárez:
//   · Lunes desde las 9 am   → cada persona recibe su semana (lun–dom)
//   · Diario desde las 6 pm  → recordatorio de los eventos de mañana
//   · A la hora de llegada   → al admin, si la carga no está completa
//   · Mediodía del día sig.  → al admin, si el regreso no está completo
//   · Cuando alguien queda asignado a un evento nuevo → aviso a esa persona
// Cada aviso se registra para no mandarlo dos veces.

const TZ = "America/Ciudad_Juarez";
const DAYS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

function nowLocal() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short"
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: +p.hour, minute: +p.minute, weekday: p.weekday };
}
const addDays = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const dayLabel = (iso) => { const d = new Date(iso + "T12:00:00Z"); return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()}`; };
const toMin = (hhmm) => { const m = /^(\d{1,2}):(\d{2})/.exec(hhmm || ""); return m ? +m[1] * 60 + +m[2] : null; };
const fmt12 = (hhmm) => {
  const m = toMin(hhmm); if (m === null) return "";
  let h = Math.floor(m / 60) % 24; const mm = String(m % 60).padStart(2, "0"); const ap = h >= 12 ? "pm" : "am";
  h = h % 12 || 12; return `${h}:${mm} ${ap}`;
};
// Llegada: la que se puso en la app, o 1 h antes del inicio del servicio.
const arrivalOf = (e) => e.arrival || (toMin(e.start) !== null ? (() => { const m = toMin(e.start) - 60; return `${String(Math.floor((m + 1440) % 1440 / 60)).padStart(2, "0")}:${String((m + 1440) % 60).padStart(2, "0")}`; })() : "");
const eventUrl = (e) => "/staff/#event/" + encodeURIComponent(e.id);

export async function runNotifications(now = nowLocal()) {
  const ss = staffStore();
  const sent = new Set(await readJSON(ss, "_notif_sent", []));
  const log = [];
  const send = async (key, uid, msg) => {
    if (sent.has(key)) return;
    sent.add(key);
    const n = await notifyUser(uid, msg);
    log.push(`${key} → ${n} disp.`);
  };

  const today = now.date;
  const nowMin = now.hour * 60 + now.minute;
  const users = (await readJSON(ss, "_users", [])).filter((u) => u.active !== false);
  const rules = await loadRules();
  const events = await loadEvents(addDays(today, -1), addDays(today, 30));

  // 1) Lunes: la semana de cada quien
  if (now.weekday === "Mon" && now.hour >= 9) {
    const end = addDays(today, 6);
    for (const u of users) {
      const mine = events.filter((e) => e.date >= today && e.date <= end && (e.assigned || []).includes(u.id));
      if (!mine.length) continue;
      const lines = mine.map((e) => `${dayLabel(e.date)} · ${e.title}`);
      await send(`week:${today}:${u.id}`, u.id, {
        title: `Tu semana: ${mine.length} evento${mine.length > 1 ? "s" : ""}`,
        body: lines.join("\n") + "\nToca para confirmar.",
        url: "/staff/"
      });
    }
  }

  // 2) Un día antes, desde las 6 pm
  if (now.hour >= 18) {
    const tomorrow = addDays(today, 1);
    for (const e of events.filter((x) => x.date === tomorrow)) {
      const arr = arrivalOf(e);
      const body = ([e.place, arr ? `llegada ${fmt12(arr)}` : ""].filter(Boolean).join(" · ") || "Revisa los detalles en la app") + ". Toca para confirmar.";
      for (const uid of e.assigned || []) {
        await send(`eve:${e.id}:${e.date}:${uid}`, uid, { title: `Mañana: ${e.title}`, body, url: eventUrl(e) });
      }
    }
  }

  // 3) Al admin: carga incompleta a la hora de llegada
  for (const e of events.filter((x) => x.date === today)) {
    const arr = toMin(arrivalOf(e));
    if (arr === null || nowMin < arr) continue;
    const cl = buildChecklist(e, rules);
    if (!cl.outbound.length) continue;
    const st = await readJSON(ss, "chk_" + e.id, { out: {}, in: {} });
    const done = cl.outbound.filter((x) => st.out && st.out[x.key]).length;
    if (done < cl.outbound.length) {
      await send(`out:${e.id}:${e.date}`, "admin", {
        title: `⚠ Carga incompleta: ${e.title}`,
        body: `Van ${done} de ${cl.outbound.length} artículos y ya es hora de llegada.`,
        url: eventUrl(e)
      });
    }
  }

  // 4) Al admin: regreso incompleto al mediodía del día siguiente
  if (now.hour >= 12) {
    for (const e of events.filter((x) => x.date === addDays(today, -1))) {
      const cl = buildChecklist(e, rules);
      if (!cl.inbound.length) continue;
      const st = await readJSON(ss, "chk_" + e.id, { out: {}, in: {} });
      const done = cl.inbound.filter((x) => st.in && st.in[x.key]).length;
      if (done < cl.inbound.length) {
        await send(`in:${e.id}:${e.date}`, "admin", {
          title: `⚠ Regreso incompleto: ${e.title}`,
          body: `Van ${done} de ${cl.inbound.length}. Revisa qué no ha regresado.`,
          url: eventUrl(e)
        });
      }
    }
  }

  // 5) Asignaciones nuevas (la primera vez solo se toma nota, para no mandar una avalancha)
  const known = await readJSON(ss, "_notif_assign", null);
  const next = {};
  for (const e of events.filter((x) => x.date >= today)) {
    next[e.id] = e.assigned || [];
    if (!known) continue;
    const before = known[e.id] || [];
    for (const uid of next[e.id]) {
      if (before.includes(uid)) continue;
      const arr = arrivalOf(e);
      await send(`asg:${e.id}:${uid}`, uid, {
        title: "Te asignaron a un evento",
        body: `${e.title} · ${dayLabel(e.date)}${arr ? " · llegada " + fmt12(arr) : ""}. Toca para confirmar.`,
        url: eventUrl(e)
      });
    }
  }
  await ss.setJSON("_notif_assign", next);

  // Registro de enviados: conservar solo lo reciente
  await ss.setJSON("_notif_sent", [...sent].slice(-3000));
  return log;
}

export default async () => {
  try {
    const log = await runNotifications();
    console.log("Avisos:", log.length ? log.join(" | ") : "ninguno");
  } catch (err) {
    console.error("Error en avisos:", err && err.message);
  }
  return new Response("ok");
};

export const config = { schedule: "@hourly" };

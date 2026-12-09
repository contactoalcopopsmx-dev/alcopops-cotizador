import { json, getCaller } from "../lib/staff.js";
import { vapidKeys, addSub, removeSub, listSubs, notifyUser } from "../lib/push.js";

// GET                                   → llave pública + cuántos dispositivos tiene activos esta persona
// POST {action:"subscribe", subscription}
// POST {action:"unsubscribe", endpoint}
// POST {action:"test"}                  → manda un aviso de prueba a mis dispositivos
export default async (req) => {
  try {
    const c = await getCaller(req);
    if (c.error) return c.error;
    const uid = c.me.id;

    if (req.method === "GET") {
      const keys = await vapidKeys();
      return json(200, { publicKey: keys.publicKey, devices: (await listSubs(uid)).length });
    }
    if (req.method !== "POST") return json(405, { error: "Método no permitido" });
    const b = await req.json().catch(() => ({}));

    if (b.action === "subscribe") {
      await addSub(uid, b.subscription);
      return json(200, { ok: true });
    }
    if (b.action === "unsubscribe") {
      await removeSub(uid, String(b.endpoint || ""));
      return json(200, { ok: true });
    }
    if (b.action === "test") {
      const sent = await notifyUser(uid, {
        title: "Alcopops Staff",
        body: `¡Listo, ${c.me.name.split(" ")[0]}! Así te van a llegar los avisos de tus eventos.`,
        url: "/staff/"
      });
      if (!sent) return json(400, { error: "No se pudo enviar. Vuelve a activar los avisos en este teléfono." });
      return json(200, { ok: true, sent });
    }
    return json(400, { error: "Acción desconocida" });
  } catch (err) {
    return json(500, { error: String((err && err.message) || err) });
  }
};

export const config = { path: "/api/staff-push" };

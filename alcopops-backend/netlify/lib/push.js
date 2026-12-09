// Notificaciones push (Web Push) sin librerías externas.
// - Las llaves VAPID se generan solas la primera vez y se guardan en Netlify Blobs.
// - El contenido va cifrado (aes128gcm, RFC 8291) como exige el estándar.
import crypto from "node:crypto";
import { staffStore, readJSON } from "./staff.js";

const b64u = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => Buffer.from(String(s).replace(/-/g, "+").replace(/_/g, "/"), "base64");

// ---------- llaves VAPID ----------
export async function vapidKeys() {
  const store = staffStore();
  let k = await readJSON(store, "_vapid", null);
  if (k && k.publicKey && k.privateKey) return k;
  const ecdh = crypto.createECDH("prime256v1");
  ecdh.generateKeys();
  k = { publicKey: b64u(ecdh.getPublicKey()), privateKey: b64u(ecdh.getPrivateKey()) };
  // onlyIfNew evita que dos funciones generen llaves distintas al mismo tiempo
  let res = null;
  try { res = await store.setJSON("_vapid", k, { onlyIfNew: true }); } catch (e) { res = null; }
  if (res && res.modified === false) return await readJSON(store, "_vapid", k);
  return k;
}

function privateKeyObject(keys) {
  const pub = unb64u(keys.publicKey);
  return crypto.createPrivateKey({
    key: { kty: "EC", crv: "P-256", d: keys.privateKey, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) },
    format: "jwk"
  });
}

function vapidHeader(endpoint, keys, subject) {
  const aud = new URL(endpoint).origin;
  const header = b64u(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const claims = b64u(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: subject }));
  const data = header + "." + claims;
  const sig = crypto.sign("sha256", Buffer.from(data), { key: privateKeyObject(keys), dsaEncoding: "ieee-p1363" });
  return `vapid t=${data}.${b64u(sig)}, k=${keys.publicKey}`;
}

// ---------- cifrado RFC 8291 ----------
const hkdf = (salt, ikm, info, len) => Buffer.from(crypto.hkdfSync("sha256", ikm, salt, info, len));

export function encrypt(payload, sub) {
  const uaPublic = unb64u(sub.keys.p256dh);
  const authSecret = unb64u(sub.keys.auth);
  const as = crypto.createECDH("prime256v1");
  as.generateKeys();
  const asPublic = as.getPublicKey();
  const shared = as.computeSecret(uaPublic);

  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic]);
  const ikm = hkdf(authSecret, shared, keyInfo, 32);
  const salt = crypto.randomBytes(16);
  const cek = hkdf(salt, ikm, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = hkdf(salt, ikm, Buffer.from("Content-Encoding: nonce\0"), 12);

  const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce);
  const plain = Buffer.concat([Buffer.from(payload), Buffer.from([2])]); // 0x02 = último registro
  const body = Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);

  const rs = Buffer.alloc(4); rs.writeUInt32BE(4096);
  return Buffer.concat([salt, rs, Buffer.from([asPublic.length]), asPublic, body]);
}

// Envía a una suscripción. Regresa "ok", "gone" (ya no existe: hay que borrarla) o "error".
export async function sendPush(sub, message, keys) {
  try {
    const body = encrypt(JSON.stringify(message), sub);
    const r = await fetch(sub.endpoint, {
      method: "POST",
      headers: {
        Authorization: vapidHeader(sub.endpoint, keys, "mailto:contacto@alcopopsmx.com"),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "86400",
        Urgency: "normal"
      },
      body
    });
    if (r.status === 404 || r.status === 410) return "gone";
    return r.ok ? "ok" : "error:" + r.status;
  } catch (e) {
    return "error:" + (e && e.message);
  }
}

// ---------- suscripciones por persona ----------
const subKey = (uid) => "push_" + uid;

export async function listSubs(uid) {
  return await readJSON(staffStore(), subKey(uid), []);
}

export async function addSub(uid, sub) {
  if (!sub || !sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) throw new Error("Suscripción inválida");
  const store = staffStore();
  const list = (await readJSON(store, subKey(uid), [])).filter((s) => s.endpoint !== sub.endpoint);
  list.push({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, at: new Date().toISOString() });
  await store.setJSON(subKey(uid), list.slice(-5)); // máximo 5 dispositivos por persona
}

export async function removeSub(uid, endpoint) {
  const store = staffStore();
  const list = (await readJSON(store, subKey(uid), [])).filter((s) => s.endpoint !== endpoint);
  await store.setJSON(subKey(uid), list);
}

// Manda un aviso a todos los dispositivos de una persona. Limpia los que ya no existen.
export async function notifyUser(uid, message) {
  const keys = await vapidKeys();
  const subs = await listSubs(uid);
  let sent = 0;
  for (const s of subs) {
    const r = await sendPush(s, message, keys);
    if (r === "ok") sent++;
    else if (r === "gone") await removeSub(uid, s.endpoint);
  }
  return sent;
}

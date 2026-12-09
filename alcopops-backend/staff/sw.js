// Service worker de Alcopops Staff: recibe y muestra los avisos.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { body: event.data && event.data.text() }; }
  const title = data.title || "Alcopops Staff";
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || "",
    icon: "/staff/icon.png",
    badge: "/staff/icon.png",
    data: { url: data.url || "/" },
    tag: data.tag || undefined
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of all) {
      if ("focus" in c) { try { await c.navigate(url); } catch (e) {} return c.focus(); }
    }
    return self.clients.openWindow(url);
  })());
});

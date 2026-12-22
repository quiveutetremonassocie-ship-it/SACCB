// 🔔 SACCB — alertes des admins sur leur téléphone (notification + chiffre rouge sur le logo de l'appli).
// Ce fichier ne fait RIEN d'autre : il ne met rien en cache et ne touche pas aux pages du site.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let m = {};
  try { m = event.data ? event.data.json() : {}; } catch (_) { m = {}; }
  const n = m.badge === undefined ? null : Number(m.badge) || 0; // null : nombre inconnu, le chiffre du logo reste
  event.waitUntil((async () => {
    try {
      if (n > 0 && self.navigator.setAppBadge) await self.navigator.setAppBadge(n);
      else if (n === 0 && self.navigator.clearAppBadge) await self.navigator.clearAppBadge();
    } catch (_) { /* chiffre sur le logo non pris en charge : la notification suffit */ }
    await self.registration.showNotification(m.titre || "SACCB", {
      body: m.corps || "",
      icon: "/logo.png",
      badge: "/favicon.png",
      tag: m.tag || "saccb-admin",
      renotify: true,
      ...(m.urgent ? { requireInteraction: true, vibrate: [400, 150, 400, 150, 400] } : {}), // 🚨 reste affichée jusqu'à ce qu'on la touche
      data: { url: m.url || "/admin/" },
    });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/admin/";
  event.waitUntil((async () => {
    const fenetres = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const f of fenetres) {
      if (new URL(f.url).pathname.startsWith("/admin")) { await f.focus(); return; }
    }
    await self.clients.openWindow(url);
  })());
});

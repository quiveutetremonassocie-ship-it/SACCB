// 🔔 SACCB — alertes des admins sur leur téléphone (notification + chiffre rouge sur le logo de l'appli).
// Ce fichier ne fait RIEN d'autre : il ne garde aucune page en cache et ne touche pas aux pages du site.
// (seule chose gardée : l'endroit où mène la notification qu'on vient de toucher, effacé dès que l'admin l'a lu)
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

// 🎯 Le « post-it » lu par src/lib/destinationAdmin.ts : certains iPhone ouvrent l'accueil au lieu de la page demandée
async function laisserPostIt(url) {
  try {
    const boite = await self.caches.open("saccb-alerte");
    await boite.put("/__alerte", new Response(JSON.stringify({ url, le: Date.now() }), { headers: { "Content-Type": "application/json" } }));
  } catch (_) { /* pas de place : le lien direct suffit */ }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const demande = String((event.notification.data && event.notification.data.url) || "");
  const url = /^\/admin\/(#|$)/.test(demande) ? demande : "/admin/"; // jamais ailleurs que dans l'admin
  event.waitUntil((async () => {
    const [fenetres] = await Promise.all([self.clients.matchAll({ type: "window", includeUncontrolled: true }), laisserPostIt(url)]);
    const admins = fenetres.filter((f) => new URL(f.url).pathname.startsWith("/admin"));
    const ouverte = admins.find((f) => f.focused) || admins.find((f) => f.visibilityState === "visible") || admins[0];
    if (ouverte) {
      // L'admin est déjà ouvert : on y va sans recharger la page (sinon il faudrait se reconnecter)
      ouverte.postMessage({ type: "saccb-aller" });
      try { await ouverte.focus(); return; } catch (_) { /* iPhone : refusé quand l'appli est en arrière-plan */ }
    }
    await self.clients.openWindow(url);
  })());
});

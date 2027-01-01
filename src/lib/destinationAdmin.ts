/**
 * 🎯 Notification touchée → le bon endroit de l'admin, même s'il faut se connecter avant.
 *
 * Le lien ressemble à « /admin/#aller=admin-membres&id=123 » (fabriqué par versAdmin() dans le serveur). Tout est après le # :
 * l'hébergeur ne le voit jamais. Il arrive de deux façons, pour les iPhone qui ouvrent l'accueil au lieu de la page demandée :
 *   1. l'adresse de la page ;
 *   2. un « post-it » que public/sw.js laisse sur l'appareil au moment du clic, lu par la page qui s'affiche, quelle qu'elle soit.
 * La destination est ensuite gardée 15 minutes sur l'appareil : le temps de se connecter et d'aller lire le code reçu par mail.
 */
export type Destination = { page: string; id?: string };

// (les deux mêmes noms que dans public/sw.js)
export const CACHE_ALERTE = "saccb-alerte";
export const ADRESSE_ALERTE = "/__alerte";
const CLE = "saccb_admin_destination";
const DUREE_MS = 15 * 60_000;
/** Prévient l'admin déjà ouvert qu'une destination l'attend */
export const SIGNAL_DESTINATION = "saccb-destination";

/** Nom affiché sur la page de connexion (mêmes mots que le menu de l'admin) */
const NOMS = new Map([
  ["admin-membres", "Adhérents"],
  ["admin-tshirts", "T-shirts"],
  ["admin-messages", "Messages reçus"],
  ["admin-faq", "FAQ adhérents"],
  ["admin-emailing", "Envoyer un mail"],
  ["admin-inscriptions", "Inscriptions aux tournois"],
  ["admin-interclubs", "Tournois inter-clubs"],
  ["admin-engagement-questions", "Questions au bureau"],
  ["admin-engagement-ag", "Assemblée générale"],
  ["admin-saison", "Paramètres saison"],
  ["admin-saison-securite", "Admins et sécurité"],
  ["admin-journal", "Journal"],
]);
export const nomDestination = (d: Destination): string | undefined => NOMS.get(d.page);

/** Lit un lien de notification. null : ce n'en est pas un (ou il est abîmé) */
export function lireLien(lien: string): Destination | null {
  const i = lien.indexOf("#");
  if (i < 0) return null;
  const p = new URLSearchParams(lien.slice(i + 1));
  const page = p.get("aller") || "", id = p.get("id") || "";
  if (!NOMS.has(page)) return null;
  return { page, ...(id && id.length <= 120 ? { id } : {}) };
}

let memoire: (Destination & { le: number }) | null = null; // si l'appareil refuse de garder quoi que ce soit
export function garderDestination(d: Destination): void {
  memoire = { ...d, le: Date.now() };
  try { localStorage.setItem(CLE, JSON.stringify(memoire)); } catch { /* stockage bloqué : la mémoire suffit tant que la page reste ouverte */ }
}
/** La destination en attente, sans l'effacer */
export function voirDestination(): Destination | null {
  let d = memoire;
  try { d = JSON.parse(localStorage.getItem(CLE) || "null") ?? d; } catch { /* illisible */ }
  if (!d || !NOMS.has(d.page) || !(Date.now() - d.le >= 0 && Date.now() - d.le < DUREE_MS)) return null;
  return { page: d.page, ...(typeof d.id === "string" ? { id: d.id } : {}) };
}
/** La destination en attente, une seule fois */
export function prendreDestination(): Destination | null {
  const d = voirDestination();
  memoire = null;
  try { localStorage.removeItem(CLE); } catch { /* ignore */ }
  return d;
}

/** Le « post-it » laissé par public/sw.js quand on touche une notification : lu une seule fois, et seulement s'il est récent */
export async function prendrePostIt(dureeMs = DUREE_MS): Promise<string | null> {
  try {
    if (typeof window === "undefined" || !("caches" in window) || !("serviceWorker" in navigator)) return null;
    if (!(await caches.has(CACHE_ALERTE))) return null;
    const boite = await caches.open(CACHE_ALERTE);
    const r = await boite.match(ADRESSE_ALERTE);
    if (!r) return null;
    const { url, le } = (await r.json()) as { url?: string; le?: number };
    const age = Date.now() - Number(le);
    if (!(age >= 0 && age < dureeMs)) { if (!(age < DUREE_MS)) await boite.delete(ADRESSE_ALERTE); return null; }
    // (effacé par un autre onglet entre-temps : c'est lui qui s'en occupe)
    return (await boite.delete(ADRESSE_ALERTE)) && typeof url === "string" ? url : null;
  } catch { return null; }
}

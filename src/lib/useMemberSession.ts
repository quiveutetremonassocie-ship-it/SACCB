// Gestion de la session membre dans localStorage avec rotation périodique :
// - 👑 Admin : 14 jours (compte sensible, on renouvelle le 2FA souvent)
// - 🏸 Membre normal : 60 jours (pas la peine de les embêter trop souvent)

const STORAGE_KEY = "saccb_member_session";
const ADMIN_SESSION_MS = 14 * 24 * 60 * 60 * 1000;
const MEMBER_SESSION_MS = 60 * 24 * 60 * 60 * 1000;
export function sessionDurationMs(isAdmin: boolean): number {
  return isAdmin ? ADMIN_SESSION_MS : MEMBER_SESSION_MS;
}

/** 🔒 Contenu réservé (binômes, résultats, covoiturages, palmarès, actus réservées) : adhérent À JOUR ou admin.
 *  Un ancien adhérent qui n'a pas renouvelé reste connecté mais ne le voit plus (le serveur ne le lui envoie pas). */
export const accesReserve = (s?: MemberSession | null): boolean => !!s && (s.paid === true || s.isAdmin === true);

export type MemberSession = {
  membreId: string;
  nom: string;
  type: string;
  email: string;
  expiry: number;
  jeton?: string; // 🎫 jeton de session signé par le serveur (remplace email + identifiant pour se faire reconnaître)
  paid?: boolean; // false = adhésion non renouvelée pour la saison en cours
  isAdmin?: boolean; // true = accès au panneau admin
  adminCode?: string; // (sessions d'avant le 29/12/2026 seulement, échangé contre une clé : voir rendreMotDePasse dans db.ts)
  // 🗝️ Clé de session donnée par le serveur (« s1.… »), PAS le mot de passe : elle ouvre l'espace adhérent (actus réservées, FAQ,
  // t-shirt…) depuis n'importe quel onglet, jamais l'administration, et ne vaut plus rien si le mot de passe change.
  memberCode?: string;
  newsOptIn?: boolean; // préférence news de l’association
  // 🔕 Ids des tournois pour lesquels le membre a coché "pas intéressé(e)"
  tournoisIgnored?: string[];
  // 🚪 Saison "y1-y2" pour laquelle le membre ne souhaite pas renouveler
  renewalSkippedFor?: string;
};

export function getMemberSession(): MemberSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const session: MemberSession = JSON.parse(raw);
    if (Date.now() > session.expiry) {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

export function setMemberSession(
  membre: Omit<MemberSession, "expiry">
): void {
  // 🎫 Une mise à jour (statut payé, nom…) faite avec une copie plus ancienne de la session ne doit pas perdre le jeton
  const avant = getMemberSession();
  const meme = avant && avant.email.toLowerCase() === membre.email.toLowerCase() ? avant : null;
  const jeton = membre.jeton ?? meme?.jeton;
  const session: MemberSession = {
    ...membre,
    // 🗝️ … ni remettre un mot de passe : seule une clé peut être rangée ici, sinon on garde ce que l'appareil a déjà
    memberCode: estCleSession(membre.memberCode) ? membre.memberCode : meme?.memberCode,
    adminCode: meme?.adminCode,
    ...(jeton ? { jeton } : {}),
    expiry: Date.now() + sessionDurationMs(membre.isAdmin === true),
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}

/** 🎫 Jeton de la session enregistrée (si elle est bien celle de cet email) */
export function jetonSession(email: string): string | undefined {
  const s = getMemberSession();
  return s && s.email.toLowerCase().trim() === email.toLowerCase().trim() ? s.jeton : undefined;
}

/** 👥 Personne de la session enregistrée (plusieurs personnes peuvent partager le même mail et le même mot de passe) */
export function ficheSession(email: string): string | undefined {
  const s = getMemberSession();
  return s && s.email.toLowerCase().trim() === email.toLowerCase().trim() ? s.membreId : undefined;
}

/** 🎫 Le serveur a donné un jeton (ancienne session mise à niveau) : on le range sans changer la durée de la session */
export function enregistrerJetonSession(email: string, jeton: unknown): void {
  if (typeof window === "undefined" || typeof jeton !== "string" || !jeton) return;
  const s = getMemberSession();
  if (!s || s.email.toLowerCase().trim() !== email.toLowerCase().trim()) return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...s, jeton }));
}

/** 🗝️ Clé de session (et non un mot de passe) ? */
export const estCleSession = (code?: string | null): boolean => !!code && /^s1\.[0-9a-z]{5,8}\.(?:[\w-]{12}){1,8}\.[\w-]{32}$/.test(code);
/** La même clé, le temps de l'onglet */
export const CLE_ONGLET = "saccb_member_code";
export function garderCleOnglet(cle?: string): void {
  try { if (cle) sessionStorage.setItem(CLE_ONGLET, cle); else sessionStorage.removeItem(CLE_ONGLET); } catch { /* ignore */ }
}
/** Remplace le mot de passe gardé par une ancienne version du site, sans changer la durée de la session */
export function remplacerMotDePasseGarde(email: string, cle?: string): MemberSession | null {
  const s = getMemberSession();
  if (!s || s.email.toLowerCase().trim() !== email.toLowerCase().trim()) return null;
  const neuve: MemberSession = { ...s, adminCode: undefined, memberCode: estCleSession(cle) ? cle : undefined };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(neuve));
  garderCleOnglet(cle);
  return neuve;
}

/** 📴 Modifications de l'admin faites hors connexion, pas encore envoyées (copie de la base : effacée à la déconnexion) */
export const CLE_ADMIN_EN_ATTENTE = "saccb_admin_en_attente";
/** Au-delà, une copie restée sur l'appareil est effacée (ordinateur partagé : club, mairie…) */
export const ADMIN_EN_ATTENTE_MAX_MS = 72 * 3600_000;

/** ☎️ Le numéro d'astreinte reste sur l'appareil (jusqu'à la déconnexion) : dans une salle sans réseau internet, on peut quand même appeler */
export type Astreinte = { tel: string; note?: string };
const CLE_ASTREINTE = "saccb_astreinte";
export function astreinteGardee(): Astreinte | undefined {
  try { const a = JSON.parse(localStorage.getItem(CLE_ASTREINTE) || "null"); return a && typeof a.tel === "string" ? a : undefined; } catch { return undefined; }
}
export function garderAstreinte(a?: Astreinte): void {
  try { if (a) localStorage.setItem(CLE_ASTREINTE, JSON.stringify(a)); else localStorage.removeItem(CLE_ASTREINTE); } catch { /* ignore */ }
}

export function clearMemberSession(): void {
  localStorage.removeItem(STORAGE_KEY);
  garderAstreinte(undefined);
  try { localStorage.removeItem(CLE_ADMIN_EN_ATTENTE); } catch { /* ignore */ } // jamais de copie de la base après une déconnexion
}

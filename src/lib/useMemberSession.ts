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
  adminCode?: string; // code admin stocké dans la session (évite une clé localStorage séparée)
  // 🔑 Code personnel du membre, persistant en localStorage. Permet d'accéder aux
  // ressources protégées (actus privées, FAQ, etc.) depuis n'importe quel onglet/page.
  // Note : c'est le même niveau de sensibilité que la session elle-même, qui contient
  // déjà email + membreId. Le code étant déjà nécessaire pour ces actions, le stocker
  // ici avec la session a le même profil de sécurité.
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
  const jeton = membre.jeton ?? (avant && avant.email.toLowerCase() === membre.email.toLowerCase() ? avant.jeton : undefined);
  const session: MemberSession = {
    ...membre,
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

/** 📴 Modifications de l'admin faites hors connexion, pas encore envoyées (copie de la base : effacée à la déconnexion) */
export const CLE_ADMIN_EN_ATTENTE = "saccb_admin_en_attente";
/** Au-delà, une copie restée sur l'appareil est effacée (ordinateur partagé : club, mairie…) */
export const ADMIN_EN_ATTENTE_MAX_MS = 72 * 3600_000;

export function clearMemberSession(): void {
  localStorage.removeItem(STORAGE_KEY);
  try { localStorage.removeItem(CLE_ADMIN_EN_ATTENTE); } catch { /* ignore */ } // jamais de copie de la base après une déconnexion
}

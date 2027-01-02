import { SUPA_URL, SUPA_KEY, EDGE_FUNCTION_URL } from "./supabase";
import { Assemblee, DB, SeasonArchive, inscritsAvecNoms } from "./types";
import { aReessayer } from "./interclubPage";
import { jetonSession, enregistrerJetonSession, ficheSession, estCleSession, getMemberSession, remplacerMotDePasseGarde, CLE_ONGLET, type MemberSession } from "./useMemberSession";

export const emptyDB = (): DB => ({
  membres: [],
  factures: [],
  inscrits_tournoi: [],
  config_tournois: [],
  actualites: [],
  y1: 2024,
  y2: 2025,
  insc_open: true,
});

/** Appareil connecté avant les jetons : sa clé de session le fait reconnaître (le serveur lui donne alors un jeton) */
const cleSiSansJeton = (email: string): string | undefined => {
  const s = getMemberSession();
  return s && !s.jeton && s.email.toLowerCase().trim() === email.toLowerCase().trim() && estCleSession(s.memberCode) ? s.memberCode : undefined;
};

// ─── Données publiques (via Edge Function sécurisée) ───
/** Données du site. Avec un adhérent connecté (`lecteur`), le serveur ajoute ce qui lui est réservé
 *  (noms des binômes, covoiturages, sondages, questions AG, comptes-rendus) ; sinon, seulement des nombres. */
export async function fetchPublicDB(lecteur?: { email: string; membreId: string; code?: string } | null): Promise<Partial<DB> & { membresCount: number; membreNoms?: string[]; nbEngagementReserve?: number; sondageSemaine?: SondageSemaine | null; assembleesAG?: AssembleeAdherent[] }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande(lecteur?.email
      ? { action: "fetch_public", email: lecteur.email.toLowerCase().trim(), membreId: lecteur.membreId, code: lecteur.code || cleSiSansJeton(lecteur.email), jeton: jetonSession(lecteur.email) }
      : { action: "fetch_public" }),
  });
  // Serveur occupé ou en panne : une erreur, jamais des valeurs par défaut (« aucun tournoi », « inscriptions ouvertes »)
  if (!res.ok) throw new Error("fetch_public " + res.status);
  const d = await res.json();
  return {
    insc_open: d.insc_open ?? true,
    validationInscriptions: d.validationInscriptions !== false,
    y1: d.y1 ?? 2024,
    y2: d.y2 ?? 2025,
    quota: d.quota ?? 65,
    config_tournois: d.config_tournois ?? [],
    inscrits_tournoi: inscritsAvecNoms(d.inscrits_tournoi),
    cherchePartenaire: d.cherchePartenaire ?? [],
    attenteTournois: d.attenteTournois ?? [],
    actualites: d.actualites ?? [],
    archives: (d.archives ?? []).map((a: SeasonArchive) => ({ ...a, inscrits_tournoi: inscritsAvecNoms(a.inscrits_tournoi) })),
    whatsappEnabled: d.whatsappEnabled === true,
    membresCount: d.membresCount ?? 0,
    polls: d.polls ?? [],
    agItems: d.agItems ?? [],
    reunionReports: d.reunionReports ?? [],
    pollsOpen: d.pollsOpen === true,
    agOpen: d.agOpen === true,
    reportsOpen: d.reportsOpen === true,
    membreNoms: d.membreNoms ?? [],
    clubRules: d.clubRules ?? "",
    clubRulesPdfUrl: d.clubRulesPdfUrl ?? undefined,
    clubRulesPdfName: d.clubRulesPdfName ?? undefined,
    bureauMembers: d.bureauMembers ?? [],
    presidentName: d.presidentName ?? undefined,
    presentationMode: d.presentationMode === true,
    maintenanceMode: d.maintenanceMode === true,
    sectionsVisible: d.sectionsVisible ?? {},
    classementBwf: d.classementBwf ?? null,
    clubConfig: d.clubConfig ?? undefined,
    tshirtOpen: d.tshirtOpen === true,
    tshirtDateLimite: typeof d.tshirtDateLimite === "string" ? d.tshirtDateLimite : undefined,
    faqOpen: d.faqOpen === true,
    faqItems: Array.isArray(d.faqItems) ? d.faqItems : [],
    emailSignature: typeof d.emailSignature === "string" ? d.emailSignature : "",
    officialDocsOpen: d.officialDocsOpen === true,
    officialDocs: Array.isArray(d.officialDocs) ? d.officialDocs : [],
    smashUrl: typeof d.smashUrl === "string" && d.smashUrl ? d.smashUrl : undefined,
    sondageSemaine: Array.isArray(d.sondageSemaine?.seances) ? d.sondageSemaine : null,
    assembleesAG: Array.isArray(d.assemblees) ? d.assemblees : [],
    nbEngagementReserve: typeof d.nbEngagementReserve === "number" ? d.nbEngagementReserve : undefined,
  };
}

// 📑 [ADMIN] Crée ou met à jour un document officiel
export async function adminOfficialDocSave(args: {
  adminEmail: string;
  adminCode: string;
  docId?: string;
  title: string;
  type: "rapport_financier" | "charte" | "rapport_moral" | "autre";
  content?: string;
  pdfUrl?: string;
  pdfPath?: string;
  pdfName?: string;
}): Promise<{ ok: boolean; docId?: string; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "admin_official_doc_save", ...args }),
  });
  return res.json();
}

// 📑 [ADMIN] Supprime un document officiel
export async function adminOfficialDocDelete(adminEmail: string, adminCode: string, docId: string): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "admin_official_doc_delete", adminEmail, adminCode, docId }),
  });
  return res.json();
}

// 📑 [ADMIN] Réordonne un document (déplace en haut ou en bas)
export async function adminOfficialDocReorder(adminEmail: string, adminCode: string, docId: string, direction: "up" | "down"): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "admin_official_doc_reorder", adminEmail, adminCode, docId, direction }),
  });
  return res.json();
}

// 👕 Récupère ma commande t-shirt
export async function memberGetMyTshirtOrder(email: string, code: string, membreId: string): Promise<{ ok: boolean; order?: import("./types").TshirtOrder | null; open?: boolean; price?: number | null; sizes?: string[]; colors?: string[]; catalogue?: { url: string; name: string } | null; paymentUrl?: string | null; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "tshirt_my_order", email, code, membreId }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Connexion impossible." }; // pas de réseau
  }
}

// 👕 Soumet/met à jour ma commande t-shirt
export async function memberSubmitTshirtOrder(args: {
  email: string;
  code: string;
  membreId: string;
  nom: string;
  prenom: string;
  taille: string; // une des TSHIRT_SIZES_ALL
  sexe?: "H" | "F"; // 👤 utilisé si pas renseigné sur la fiche membre
  couleur?: string;
  nomFloque?: string;
}): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "tshirt_order", ...args }),
  });
  return res.json();
}

// (réseau coupé : une réponse normale, sinon le bouton « Enregistrer » restait bloqué sans rien dire)
const SANS_RESEAU = { ok: false, reason: "pas de connexion. Réessaie dans un instant." };

// 📝 [ADMIN] Liste les brouillons d'emails
export async function adminDraftsList(adminEmail: string, adminCode: string): Promise<{ ok: boolean; drafts?: import("./types").EmailDraft[]; reason?: string }> {
  return fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "admin_drafts_list", adminEmail, adminCode }),
  }).then((r) => r.json()).catch(() => SANS_RESEAU);
}

// 📝 [ADMIN] Crée ou met à jour un brouillon (draftId vide = création)
export async function adminDraftSave(args: {
  adminEmail: string;
  adminCode: string;
  draftId?: string;
  subject: string;
  body: string;
  targetMode: string;
  customMembreIds?: string[];
  extraEmails?: string[];
  variant?: string;
  scheduledAt?: string;
}): Promise<{ ok: boolean; draftId?: string; reason?: string }> {
  return fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "admin_draft_save", ...args }),
  }).then((r) => r.json()).catch(() => SANS_RESEAU);
}

// 📝 [ADMIN] Supprime un brouillon
export async function adminDraftDelete(adminEmail: string, adminCode: string, draftId: string): Promise<{ ok: boolean; reason?: string }> {
  return fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "admin_draft_delete", adminEmail, adminCode, draftId }),
  }).then((r) => r.json()).catch(() => SANS_RESEAU);
}

// 🚪 Membre indique qu'il ne souhaite pas renouveler sa cotisation pour la saison
// (ou annule cette décision). Désactive les rappels de cotisation.
export async function memberToggleRenewalSkip(
  email: string,
  code: string,
  membreId: string,
  skip: boolean
): Promise<{ ok: boolean; renewalSkippedFor?: string | null; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "member_toggle_renewal_skip", email, code, membreId, skip }),
  });
  return res.json();
}

// 🔕 Membre marque un tournoi comme "pas intéressé(e)" (ou réactive les rappels)
// → utilisé pour ne plus recevoir le rappel de ce tournoi
export async function memberToggleTournoiIgnored(
  email: string,
  code: string,
  membreId: string,
  tournoiId: string,
  ignored: boolean
): Promise<{ ok: boolean; tournoisIgnored?: string[]; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "member_toggle_tournoi_ignored", email, code, membreId, tournoiId, ignored }),
  });
  return res.json();
}

// ❓ Membre pose une nouvelle question pour la FAQ
export async function memberAskFaqQuestion(email: string, code: string, membreId: string, question: string): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "faq_ask_question", email, code, membreId, question }),
  });
  return res.json();
}

// ❓ [ADMIN] Lister les questions FAQ en attente de réponse
export async function adminFaqPendingList(adminEmail: string, adminCode: string): Promise<{ ok: boolean; pending?: import("./types").FaqPendingQuestion[]; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "admin_faq_pending_list", adminEmail, adminCode }),
  });
  return res.json();
}

// ❓ [ADMIN] Répondre à une question en attente (la déplace dans la FAQ publique)
export async function adminFaqAnswer(adminEmail: string, adminCode: string, pendingId: string, answer: string, category?: string, notify: boolean = true): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "admin_faq_answer", adminEmail, adminCode, pendingId, answer, category: category || "", notify }),
  });
  return res.json();
}

// ❓ [ADMIN] Rejeter / supprimer une question en attente sans publication
export async function adminFaqReject(adminEmail: string, adminCode: string, pendingId: string): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "admin_faq_reject", adminEmail, adminCode, pendingId }),
  });
  return res.json();
}

// 👕 [ADMIN] Ouvre/ferme les commandes t-shirt et/ou change le prix (price: null = retirer le prix)
// sizesH / sizesF : tailles proposées respectivement aux hommes et aux femmes (nouveau découpage).
export async function adminSetTshirt(
  adminEmail: string,
  adminCode: string,
  changes: {
    open?: boolean;
    price?: number | null;
    notify?: boolean;
    sizes?: string[];
    sizesH?: string[];
    sizesF?: string[];
    paymentUrl?: string | null;
    dateLimite?: string | null;
    lieuRetrait?: string;
  },
): Promise<{ ok: boolean; open?: boolean; price?: number | null; sizes?: string[]; sizesH?: string[]; sizesF?: string[]; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "admin_set_tshirt", adminEmail, adminCode, ...changes }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Erreur réseau" };
  }
}

// 📎 [ADMIN] Envoie un fichier (PDF/image) dans un bucket via le serveur
export async function adminUploadFile(args: { adminEmail: string; adminCode: string; file: File; bucket: string; pathPrefix?: string }): Promise<{ ok: boolean; path?: string; url?: string; reason?: string }> {
  try {
    const bytes = new Uint8Array(await args.file.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 8192)));
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({
        action: "upload_image",
        email: args.adminEmail,
        code: args.adminCode,
        fileData: btoa(binary),
        fileName: args.file.name.replace(/[^a-zA-Z0-9._-]/g, "_"),
        contentType: args.file.type || "application/pdf",
        bucket: args.bucket,
        pathPrefix: args.pathPrefix,
      }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Erreur réseau (fichier trop gros ?)" };
  }
}

// 🎓 Envoi du justificatif de scolarité par l'adhérent (à l'inscription ou depuis son espace)
export async function publicUploadJustificatif(args: { email: string; code: string; membreId: string; file: File }): Promise<{ ok: boolean; reason?: string }> {
  try {
    const bytes = new Uint8Array(await args.file.arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 8192)));
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({
        action: "upload_justificatif",
        email: args.email.toLowerCase().trim(),
        code: args.code,
        membreId: args.membreId,
        fileData: btoa(binary),
        fileName: args.file.name,
        contentType: args.file.type,
      }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Erreur réseau (fichier trop lourd ?)" };
  }
}

// 🧾 [ADMIN] Fichier privé (facture ou justificatif étudiant) : lien temporaire (op "url") ou suppression (op "delete")
export async function adminFactureFile(adminEmail: string, adminCode: string, op: "url" | "delete", path: string, bucket: "factures" | "justificatifs" = "factures"): Promise<{ ok: boolean; url?: string; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "admin_facture_file", adminEmail, adminCode, op, path, bucket }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Erreur réseau" };
  }
}

// 💳 [ADMIN] Marque une commande t-shirt payée / non payée
export async function adminTshirtPaid(adminEmail: string, adminCode: string, orderId: string, paid: boolean, notify = false): Promise<{ ok: boolean; mailEnvoye?: boolean; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "admin_tshirt_paid", adminEmail, adminCode, orderId, paid, notify }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Erreur réseau" };
  }
}

// 📨 [ADMIN] Relance par email les commandes non payées (toutes si orderIds absent)
export async function adminTshirtRelance(adminEmail: string, adminCode: string, orderIds?: string[]): Promise<{ ok: boolean; sent?: number; total?: number; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "admin_tshirt_relance", adminEmail, adminCode, orderIds }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Erreur réseau" };
  }
}

// 🔔 [ADMIN] Alertes sur le téléphone (notifications + chiffre sur le logo de l'appli)
async function appelServeur<T>(corps: Record<string, unknown>): Promise<T & { ok: boolean; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande(corps),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Erreur réseau" } as T & { ok: boolean; reason?: string };
  }
}
export const adminAlertesCle = (adminEmail: string, adminCode: string) =>
  appelServeur<{ cle?: string }>({ action: "admin_alertes_cle", adminEmail, adminCode });
export const adminAlertesAbonner = (adminEmail: string, adminCode: string, abonnement: unknown, appareil: string) =>
  appelServeur<{ essai?: number }>({ action: "admin_alertes_abonner", adminEmail, adminCode, abonnement, appareil });
export const adminAlertesDesabonner = (adminEmail: string, adminCode: string, endpoint: string) =>
  appelServeur<object>({ action: "admin_alertes_desabonner", adminEmail, adminCode, endpoint });
export const adminAlertesEtat = (adminEmail: string, adminCode: string, endpoint: string) =>
  appelServeur<{ actif?: boolean; coupees?: string[] }>({ action: "admin_alertes_etat", adminEmail, adminCode, endpoint });
/** Familles d'alertes coupées sur cet appareil (propriétaire du site) */
export const adminAlertesChoix = (adminEmail: string, adminCode: string, endpoint: string, coupees: string[]) =>
  appelServeur<{ coupees?: string[] }>({ action: "admin_alertes_choix", adminEmail, adminCode, endpoint, coupees });

// 🚪 Demandes d'inscription et réouverture
export const publicPrevenirReouverture = (email: string, website: string) =>
  appelServeur<{ ouvertes?: boolean }>({ action: "prevenir_reouverture", email, website });
export const adminInscriptionDecision = (adminEmail: string, adminCode: string, ids: string[], accepter: boolean, refus: { notify: boolean; message: string }) =>
  appelServeur<{ mailEnvoye?: boolean; dejaInscrit?: boolean }>({ action: "admin_inscription_decision", adminEmail, adminCode, ids, accepter, ...refus });
export const adminPrevenirReouverture = (adminEmail: string, adminCode: string, op: "envoyer" | "retirer", id?: string) =>
  appelServeur<{ envoyes?: number; reste?: number }>({ action: "admin_prevenir_reouverture", adminEmail, adminCode, op, id });

// 🎄 Mails de fête
export type MailFeteAdmin = { id: string; nom: string; emoji: string; date: string; quand?: string; programme?: boolean; objet: string; html: string; actif: boolean; mot: string };
export const adminMailsFetes = (adminEmail: string, adminCode: string, op: "voir" | "regler" | "essai", id = "", plus: { actif?: boolean; mot?: string } = {}) =>
  appelServeur<{ destinataires?: number; mails?: MailFeteAdmin[] }>({ action: "admin_mails_fetes", adminEmail, adminCode, op, id, ...plus });

// 🏸 Sondage de la semaine (« Qui vient jouer ? »)
export type SeanceSondage = { id: string; date: string; heure: string; nb: number; passee: boolean; moi: boolean; noms?: string[]; fermee?: boolean; ajout?: boolean };
export type SondageSemaine = { question: string; seances: SeanceSondage[] };
export type SondageSemaineAdmin = SondageSemaine & { actif: boolean; jour: number; heure: number; plusTard?: { id: string; date: string; heure: string }[]; passees: { id: string; date: string; nb: number }[] };
export const memberRepondreSondage = (moi: { email: string; membreId: string }, seance: string, oui: boolean) =>
  appelServeur<{ sondage?: SondageSemaine | null }>({ action: "sondage_repondre", email: moi.email.toLowerCase().trim(), membreId: moi.membreId, jeton: jetonSession(moi.email), seance, oui });
export const adminSondageSemaine = (adminEmail: string, adminCode: string, op: "voir" | "regler" | "ajouter" | "enlever", plus: { actif?: boolean; question?: string; jour?: number; heure?: number; date?: string; ferme?: boolean; horaire?: string; id?: string } = {}) =>
  appelServeur<SondageSemaineAdmin>({ action: "admin_sondage_semaine", adminEmail, adminCode, op, ...plus });

// 🏛️ Assemblée générale : la convocation, ma réponse, et la page du bureau
export type ChoixAG = "viens" | "pouvoir" | "absent" | "";
/** Ce que reçoit un adhérent convoqué. perdu : pourquoi son pouvoir ne compte plus ("" : il compte) */
export type AssembleeAdherent = Pick<Assemblee, "id" | "genre" | "date" | "heure" | "lieu" | "saison"> & (
  | { annulee: true }
  | { annulee?: undefined; ordre: string[]; mot: string; maxPouvoirs: number; ouverte: boolean; choix: ChoixAG; a?: string; perdu?: string; recus: string[]; possibles: string[] });
export type LigneAG = { nom: string; choix: ChoixAG; a?: string; perdu?: string };
export type AssembleeAdmin = Assemblee & {
  passee: boolean; rangee: boolean; lignes: LigneAG[]; mails: number; aRelancer: number;
  envoi?: { le: string; partis: number; rates: string[]; reste: number; corrigee: boolean; modifiee: boolean; rappel?: { le: string; partis: number; rates: string[]; fini: boolean } };
};
export type PageAG = { assemblees: AssembleeAdmin[]; lieuHabituel: string; aJour: number; nonPayes: number; id?: string; reste?: number };
export const memberRepondreAG = (moi: { email: string; membreId: string }, ag: string, choix: ChoixAG, a = "") =>
  appelServeur<{ assemblees?: AssembleeAdherent[] }>({ action: "ag_repondre", email: moi.email.toLowerCase().trim(), membreId: moi.membreId, jeton: jetonSession(moi.email), ag, choix, a });
export const adminVoirAG = (adminEmail: string, adminCode: string) => appelServeur<PageAG>({ action: "admin_ag_voir", adminEmail, adminCode });
export const adminConvocationAG = (adminEmail: string, adminCode: string, op: "enregistrer" | "annuler" | "remettre" | "essai" | "envoyer" | "relancer",
  plus: { id?: string; ag?: Omit<Assemblee, "id" | "saison" | "creeLe" | "annulee">; pdf?: string; debut?: boolean; reessayer?: boolean }) =>
  appelServeur<PageAG>({ action: "admin_convocation_ag", adminEmail, adminCode, op, ...plus });

// 🤝 « Je cherche un partenaire » et ⏳ liste d'attente d'un tournoi complet
export type ListesTournois = Pick<DB, "cherchePartenaire" | "attenteTournois">;
type Moi = { email: string; membreId: string };
export const memberChercherPartenaire = (moi: Moi, tournoiId: string, op: "chercher" | "retirer", plus: { contact?: string; mot?: string } = {}) =>
  appelServeur<ListesTournois>({ action: "tournoi_partenaire", email: moi.email.toLowerCase().trim(), membreId: moi.membreId, jeton: jetonSession(moi.email), tournoiId, op, ...plus });
export const memberListeAttente = (moi: Moi, tournoiId: string, op: "inscrire" | "quitter" | "prendre", joueurs: { p1?: string; p2?: string } = {}) =>
  appelServeur<ListesTournois>({ action: "tournoi_attente", email: moi.email.toLowerCase().trim(), membreId: moi.membreId, jeton: jetonSession(moi.email), tournoiId, op, ...joueurs });

/** 👥 Personnes du même compte, et passage de l'une à l'autre */
export type ProfilCompte = { id: string; nom: string };
export const memberChangerProfil = (moi: Moi, vers: string, code: string) =>
  appelServeur<{ paid?: boolean; jeton?: string; membre?: { id: string; nom: string; type: string; email: string; newsOptIn?: boolean; tournoisIgnored?: string[]; renewalSkippedFor?: string } }>(
    { action: "changer_profil", email: moi.email.toLowerCase().trim(), membreId: moi.membreId, jeton: jetonSession(moi.email), vers, code });

/** ↩️ Retirer mon binôme d'un tournoi */
export const memberRetirerBinome = (moi: Moi, inscritId: string) =>
  appelServeur<{ partenairePrevenu?: boolean }>({ action: "tournoi_retrait", email: moi.email.toLowerCase().trim(), membreId: moi.membreId, jeton: jetonSession(moi.email), inscritId });

// 🎫 Mon bon de retrait en PDF (le même que dans les mails)
export const memberBonRetrait = (email: string, code: string, membreId: string) =>
  appelServeur<{ fichier?: string; base64?: string }>({ action: "tshirt_bon", email, code, membreId });

// 🔕 Désinscription des nouvelles du club (page saccb.fr/desabonnement, jeton reçu dans le mail)
export async function desabonnerNouvelles(t: string): Promise<{ ok: boolean; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "desabonner", t }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Erreur réseau" };
  }
}

// 📦 [ADMIN] Prévient par mail que les t-shirts payés sont arrivés au magasin (sans orderIds : les payés pas encore prévenus)
export async function adminTshirtArrivee(adminEmail: string, adminCode: string, orderIds?: string[]): Promise<{ ok: boolean; sent?: number; total?: number; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "admin_tshirt_arrivee", adminEmail, adminCode, orderIds }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Erreur réseau" };
  }
}

// 🙋 L'adhérent demande un changement sur sa commande payée
export async function memberDemandeChangementTshirt(email: string, code: string, membreId: string, message: string): Promise<{ ok: boolean; demande?: import("./types").TshirtOrder["demande"]; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "tshirt_demande_changement", email, code, membreId, message }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Erreur réseau" };
  }
}

// ➕ [ADMIN] Ajoute une commande t-shirt pour un adhérent (aucun mail envoyé)
export async function adminTshirtAjouter(
  adminEmail: string,
  adminCode: string,
  commande: { membreId: string; taille: string; sexe?: "H" | "F"; couleur?: string; nomFloque?: string; paid?: boolean },
): Promise<{ ok: boolean; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "admin_tshirt_ajouter", adminEmail, adminCode, ...commande }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Erreur réseau" };
  }
}

// ✏️ [ADMIN] Modifie une commande t-shirt (même payée) et/ou répond à la demande de changement
export async function adminTshirtModifier(
  adminEmail: string,
  adminCode: string,
  orderId: string,
  changes: { taille?: string; sexe?: "H" | "F"; couleur?: string; nomFloque?: string; statut?: "acceptee" | "refusee"; reponse?: string },
): Promise<{ ok: boolean; change?: boolean; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "admin_tshirt_modifier", adminEmail, adminCode, orderId, ...changes }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Erreur réseau" };
  }
}

// 👕 [ADMIN] Supprime une commande t-shirt
export async function adminDeleteTshirtOrder(adminEmail: string, adminCode: string, orderId: string): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "admin_delete_tshirt_order", orderId, adminEmail, adminCode }),
  });
  return res.json();
}

// ─── Analytics : ping léger pour compter une page vue (best-effort, sans bloquer) ───
export async function trackView(path: string, referrer: string): Promise<void> {
  try {
    await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "track_view", path, referrer }),
      keepalive: true,
    });
  } catch {
    // best-effort : on ne fait rien si ça échoue (analytics non critique)
  }
}

// 🔒 L'ancienne lecture/écriture directe de la base (connexion Supabase Auth) a été supprimée :
// l'admin passe uniquement par le serveur (fetchAdminDBByMember / saveDBByMember).

// ─── Inscription publique (via Edge Function sécurisée) ───
export async function publicAddMembre(membre: {
  nom: string;
  email: string;
  tel: string;
  type: "Adulte" | "Etudiant";
  paymentMethod?: "online" | "virement";
  code?: string;
  newsOptIn?: boolean;
  photoConsent?: boolean;
  conditionsAcceptees?: boolean; // 📜 case « J'accepte les conditions » (CGU, CGV, confidentialité) : obligatoire
  sexe?: "F" | "H";
  grouped?: boolean; // true = inscription groupée, ne pas écraser les autres membres du même email
  remiseDemandee?: boolean; // 💶 demande de tarif adulte remisé (accord du bureau)
  groupe?: { nom: string; email: string }[]; // toutes les personnes inscrites ensemble (un seul paiement)
  website?: string; // honeypot anti-bot (doit rester vide)
}): Promise<{ ok: boolean; reason?: string; membreId?: string; demande?: boolean; renewed?: boolean; connexion?: boolean }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "add_membre", ...membre }),
  });
  return res.json();
}

// ─── Inscription tournoi (via Edge Function sécurisée — auth membre + payé requis) ───
export async function publicRegisterTournoi(tournoiId: string, p1: string, p2: string, email: string, code: string): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "register_tournoi", tournoiId, p1, p2, email: email.toLowerCase().trim(), membreId: ficheSession(email), code }),
  });
  return res.json();
}

// ─── Vérification membre (connexion espace membre) ───
// 🛡️ Trust token 2FA : émis par le serveur après un 2FA réussi, permet de
// skipper le 2FA pour ce compte pendant 14 jours (re-auth /admin → juste mdp).
// Stocké séparément par email pour gérer plusieurs comptes sur le même navigateur.
const TRUST_TOKEN_KEY = "saccb_tfa_trust";
export function getTrustToken(email: string): string {
  if (typeof window === "undefined") return "";
  try {
    const raw = localStorage.getItem(TRUST_TOKEN_KEY);
    if (!raw) return "";
    const map = JSON.parse(raw) as Record<string, string>;
    return map[email.toLowerCase().trim()] || "";
  } catch { return ""; }
}
export function setTrustToken(email: string, token: string): void {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(TRUST_TOKEN_KEY);
    const map = (raw ? JSON.parse(raw) : {}) as Record<string, string>;
    map[email.toLowerCase().trim()] = token;
    localStorage.setItem(TRUST_TOKEN_KEY, JSON.stringify(map));
  } catch {}
}
export function clearTrustToken(email?: string): void {
  if (typeof window === "undefined") return;
  if (!email) { localStorage.removeItem(TRUST_TOKEN_KEY); return; }
  try {
    const raw = localStorage.getItem(TRUST_TOKEN_KEY);
    if (!raw) return;
    const map = JSON.parse(raw) as Record<string, string>;
    delete map[email.toLowerCase().trim()];
    localStorage.setItem(TRUST_TOKEN_KEY, JSON.stringify(map));
  } catch {}
}

// 📱 Téléphone de confiance du propriétaire : la preuve reste dans ce téléphone. Elle n'ouvre rien, elle évite juste un mail à chaque connexion.
const CLE_TEL = "saccb_tel_confiance";
export function telDeConfianceIci(): { email: string; id: string; preuve: string } | null {
  try { const t = JSON.parse(localStorage.getItem(CLE_TEL) || "null"); return t?.preuve ? t : null; } catch { return null; }
}
export function garderTelDeConfiance(t: { email: string; id: string; preuve: string } | null): boolean {
  try { if (t) localStorage.setItem(CLE_TEL, JSON.stringify(t)); else localStorage.removeItem(CLE_TEL); return true; } catch { return false; }
}

/** Corps d'une demande au serveur. Si cet appareil a passé la double vérification avec ce compte, sa preuve est jointe :
 *  le serveur l'exige pour TOUTE action admin (le mot de passe seul ne suffit pas). */
export function corpsDemande(demande: object): string {
  const { adminEmail, email } = demande as { adminEmail?: string; email?: string };
  const trustToken = getTrustToken(String(adminEmail || email || ""));
  return JSON.stringify(trustToken ? { trustToken, ...demande } : demande);
}

export async function verifyMembre(
  email: string,
  code: string,
  code2fa?: string,
  resend2FA?: boolean
): Promise<{ ok: boolean; paid?: boolean; isAdmin?: boolean; adminVerrouille?: boolean; verrouAdmin?: boolean; codeJustReset?: boolean; requires2FA?: boolean; trustToken?: string; jeton?: string; cle?: string; membre?: { id: string; nom: string; type: string; email: string; newsOptIn?: boolean }; reason?: string }> {
  const normalizedEmail = email.toLowerCase().trim();
  const trustToken = getTrustToken(normalizedEmail);
  const tel = telDeConfianceIci();
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "verify_membre", email: normalizedEmail, code, code2fa: code2fa || "", resend2FA: resend2FA === true, trustToken, ...(tel?.email === normalizedEmail ? { telConfiance: tel.preuve } : {}) }),
  });
  const result = await res.json();
  // Si le serveur renvoie un trust token (frais après 2FA), on le stocke
  if (result.ok && result.trustToken) {
    setTrustToken(normalizedEmail, result.trustToken);
  }
  return result;
}

/** 📅 Agenda réservé aux adhérents (renvoyé avec la session) */
export type AgendaAdherent = {
  lien?: string; // 📲 abonnement à l'agenda du club depuis le téléphone (lien personnel)
  events: import("./types").AgendaEvent[];
  masques?: string[];
  tournois: { id: string; name: string; date: string; interne?: boolean; salleNom?: string; salleAdresse?: string }[];
};

/** ❓ Question au bureau telle que l'adhérent la voit (les siennes + celles « pour tous » répondues, sans nom) */
export type QuestionAdherent = { id: string; texte: string; publique: boolean; createdAt: string; reponse?: string; reponseDate?: string; traitee?: boolean; mienne: boolean };

// ❓ [ADHÉRENT] Poser une question au bureau
export async function membreQuestionPoser(email: string, code: string, membreId: string, texte: string, publique: boolean): Promise<{ ok: boolean; question?: QuestionAdherent; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "membre_question_poser", email: email.toLowerCase().trim(), code, membreId, texte, publique }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Erreur réseau, réessaie." };
  }
}

// ❓ [ADMIN] Répondre à une question au bureau (mail = l'envoyer aussi à l'adhérent)
export async function adminQuestionRepondre(adminEmail: string, adminCode: string, itemId: string, reponse: string, mail: boolean): Promise<{ ok: boolean; question?: import("./types").QuestionBureau; mailEnvoye?: boolean; sansAdresse?: boolean; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "admin_question_repondre", adminEmail, adminCode, itemId, reponse, mail }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Erreur réseau, réessaie." };
  }
}

// ─── 📜 Accepter CGU / CGV / règlement en un clic depuis l'espace adhérent ───
export async function accepterConditions(email: string, membreId: string): Promise<{ ok: boolean; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "accepter_conditions", email: email.toLowerCase().trim(), membreId, jeton: jetonSession(email), conditionsAcceptees: true }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Erreur réseau, réessayez." };
  }
}

// ─── Vérification session membre (existe encore en DB ? statut payé à jour ?) ───
export async function checkMemberSession(email: string, membreId: string, code?: string): Promise<{ valid: boolean; profils?: ProfilCompte[]; paid?: boolean; whatsappLink?: string; astreinte?: { tel: string; note?: string }; justificatifManquant?: boolean; justificatif?: { fourni: boolean; date?: string; nom?: string }; adherent?: { id?: string; nom: string; type: "Adulte" | "Etudiant"; montantPaye?: number; ok: boolean; remise?: "demandee" | "acceptee" | "refusee"; lienRemise?: string; infosConfirmees?: boolean; conditionsAFaire?: boolean }; agenda?: AgendaAdherent; membreNoms?: string[]; questions?: QuestionAdherent[] }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "check_session", email: email.toLowerCase().trim(), membreId, code: code || cleSiSansJeton(email), jeton: jetonSession(email) }),
    });
    const data = await res.json();
    if (data.ok === true) enregistrerJetonSession(email, data.jeton);
    return { valid: data.ok === true, profils: Array.isArray(data.profils) ? data.profils : undefined, paid: data.paid, whatsappLink: typeof data.whatsappLink === "string" ? data.whatsappLink : undefined, astreinte: typeof data.astreinte?.tel === "string" ? data.astreinte : undefined, justificatifManquant: data.justificatifManquant === true, justificatif: data.justificatif, adherent: data.adherent, agenda: data.agenda, membreNoms: Array.isArray(data.membreNoms) ? data.membreNoms : undefined, questions: Array.isArray(data.questions) ? data.questions : undefined };
  } catch {
    return { valid: true }; // En cas d'erreur réseau, on laisse passer pour ne pas bloquer l'accès
  }
}

// ─── Notifier les adhérents par email (via Edge Function) — AUTH ADMIN REQUISE ───
export async function notifyMembres(
  tournoiId: string,
  tournoiName: string,
  adminEmail: string,
  adminCode: string
): Promise<{ ok: boolean; sent?: number; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "notify_membres", tournoiId, tournoiName, adminEmail, adminCode }),
  });
  return res.json();
}

// ─── Notifier les adhérents qu'un nouveau sondage est disponible — AUTH ADMIN ───
export async function adminNotifyNewPoll(
  adminEmail: string,
  adminCode: string,
  pollId: string
): Promise<{ ok: boolean; sent?: number; total?: number; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "notify_new_poll", adminEmail, adminCode, pollId }),
  });
  return res.json();
}

// ─── Notifier les adhérents que la section Sondages & AG est ouverte — AUTH ADMIN ───
export async function adminNotifyEngagementOpen(
  adminEmail: string,
  adminCode: string,
  includePolls: boolean,
  includeAG: boolean,
  includeReports: boolean = false
): Promise<{ ok: boolean; sent?: number; total?: number; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "notify_engagement_open", adminEmail, adminCode, includePolls, includeAG, includeReports }),
  });
  return res.json();
}

// ─── Envoyer un compte-rendu spécifique à tous les adhérents payés+news — AUTH ADMIN REQUISE ───
export async function adminSendReport(
  reportId: string,
  adminEmail: string,
  adminCode: string
): Promise<{ ok: boolean; sent?: number; total?: number; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "send_report_to_members", reportId, adminEmail, adminCode }),
  });
  return res.json();
}

// ─── Notifier tous les anciens adhérents du début de nouvelle saison — AUTH ADMIN REQUISE ───
export async function adminNotifyNewSeason(adminEmail: string, adminCode: string): Promise<{ ok: boolean; sent?: number; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "notify_new_season", adminEmail, adminCode }),
  });
  return res.json();
}

// ─── Code oublié — envoyer le code par email ───
export async function publicForgotCode(email: string): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "forgot_code", email: email.toLowerCase().trim() }),
  });
  return res.json();
}

// ─── Choisir un nouveau code via le lien « Code oublié ? » reçu par email ───
export async function publicResetCodeWithToken(email: string, token: string, newCode: string): Promise<{ ok: boolean; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "reset_code_token", email: email.toLowerCase().trim(), token, newCode }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Erreur réseau." };
  }
}

// ─── 🗝️ Clé de session à la place du mot de passe (le navigateur ne garde jamais le mot de passe lui-même) ───
export async function cleContreMotDePasse(email: string, code: string): Promise<{ ok: boolean; attendre?: boolean; cle?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "echanger_code", email: email.toLowerCase().trim(), code }),
    });
    const r = await res.json();
    // (serveur occupé, action inconnue… : on garde comme avant et on réessaiera)
    return typeof r?.ok === "boolean" ? r : { ok: false, attendre: true };
  } catch {
    return { ok: false, attendre: true };
  }
}
/** Appareil connecté avec une ancienne version du site : le mot de passe gardé est remplacé par une clé, sans rien demander */
export async function rendreMotDePasse(): Promise<MemberSession | null> {
  const s = getMemberSession();
  let garde = s?.memberCode || s?.adminCode || "";
  try { garde = garde || sessionStorage.getItem(CLE_ONGLET) || ""; } catch { /* ignore */ }
  if (!s || !garde || (estCleSession(garde) && !s.adminCode)) return null;
  if (estCleSession(garde)) return remplacerMotDePasseGarde(s.email, garde);
  const r = await cleContreMotDePasse(s.email, garde);
  return r.attendre ? null : remplacerMotDePasseGarde(s.email, r.ok ? r.cle : undefined);
}

// ─── Changer le code personnel d'un membre ───
export async function memberChangeCode(
  email: string,
  oldCode: string,
  newCode: string
): Promise<{ ok: boolean; reason?: string; jeton?: string; cle?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "change_code", email, membreId: ficheSession(email), oldCode, newCode }),
  });
  return res.json();
}

// ─── Exporter la DB complète en JSON (sauvegarde) — AUTH ADMIN REQUISE ───
export async function adminExportBackup(
  adminEmail: string,
  adminCode: string
): Promise<{ ok: boolean; data?: Record<string, unknown>; exportedAt?: string; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "admin_export_backup", adminEmail, adminCode }),
  });
  return res.json();
}

// 💾 Garder une copie de la base sur le serveur (récupérée chaque nuit par la sauvegarde du PC du propriétaire)
export async function adminCopieServeur(
  adminEmail: string,
  adminCode: string,
  motif: "nouvelle-saison" | "reinitialisation"
): Promise<{ ok: boolean; chemin?: string; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "admin_copie_serveur", adminEmail, adminCode, motif }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Serveur injoignable." };
  }
}

// ─── Restaurer la DB depuis un JSON de sauvegarde — AUTH ADMIN REQUISE ───
export async function adminImportBackup(
  backupData: Record<string, unknown>,
  adminEmail: string,
  adminCode: string,
  sansCopie = false
): Promise<{ ok: boolean; copieImpossible?: boolean; restoredAt?: string; stats?: { membres: number; tournois: number; actualites: number }; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({
      action: "admin_import_backup",
      backupData,
      confirmRestore: true,
      ...(sansCopie ? { sansCopie: true } : {}),
      adminEmail,
      adminCode,
    }),
  });
  return res.json();
}

// ─── Boîte de réception partagée : marquer un message comme répondu / archiver / supprimer ───
export async function adminMarkMessageResponded(
  messageId: string,
  adminEmail: string,
  adminCode: string,
  unmark = false
): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "admin_mark_message_responded", messageId, adminEmail, adminCode, unmark }),
  });
  return res.json();
}

export async function adminArchiveMessage(
  messageId: string,
  adminEmail: string,
  adminCode: string,
  opts: { delete?: boolean; archived?: boolean } = { archived: true }
): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "admin_archive_message", messageId, adminEmail, adminCode, ...opts }),
  });
  return res.json();
}

// ─── Envoyer un rappel de paiement individuel à un adhérent — AUTH ADMIN REQUISE ───
export async function adminSendPaymentReminder(
  membreId: string,
  adminEmail: string,
  adminCode: string
): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "admin_send_payment_reminder", membreId, adminEmail, adminCode }),
  });
  return res.json();
}

// 💳 Envoi du mail "rappel virement" avec le RIB en PJ. Réservé aux adhérents
// non-payés ayant choisi paymentMethod="virement".
export async function adminSendVirementReminder(
  membreId: string,
  adminEmail: string,
  adminCode: string
): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "admin_send_virement_reminder", membreId, adminEmail, adminCode }),
  });
  return res.json();
}

// ─── Réinitialiser le code d'un adhérent (depuis l'admin) — AUTH ADMIN REQUISE ───
// Génère un nouveau code aléatoire et l'envoie par email à l'adhérent
export async function adminResetMemberCode(
  membreId: string,
  adminEmail: string,
  adminCode: string
): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "admin_reset_code", membreId, adminEmail, adminCode }),
  });
  return res.json();
}

// 🔓 Déblocage manuel d'un compte verrouillé après 5 échecs
export async function adminUnlockAccount(
  targetEmail: string,
  adminEmail: string,
  adminCode: string
): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "admin_unlock_account", targetEmail, adminEmail, adminCode }),
  });
  return res.json();
}

// 🔍 Liste des comptes actuellement bloqués
export async function adminListLockedAccounts(
  adminEmail: string,
  adminCode: string
): Promise<{ ok: boolean; locked?: { email: string; minutesLeft: number }[]; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "admin_list_locked_accounts", adminEmail, adminCode }),
  });
  return res.json();
}

// ─── Envoyer email de confirmation (virement validé par admin) — AUTH ADMIN REQUISE ───
export async function adminSendConfirmation(membreId: string, adminEmail: string, adminCode: string): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "send_confirmation", membreId, adminEmail, adminCode }),
  });
  return res.json();
}

// ─── Admin via espace membre (email+code comme credentials) ───
// (au bout d'une minute sans réponse on abandonne : un wifi qui « pend » bloquerait tous les enregistrements suivants)
const UNE_MINUTE = () => (typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(60_000) : undefined);
export async function fetchAdminDBByMember(email: string, code: string): Promise<{ db: DB; readOnly: boolean; permissions?: string[] } | null> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    signal: UNE_MINUTE(),
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "admin_fetch", email: email.toLowerCase().trim(), code }),
  });
  const r = await res.json();
  if (!r.ok || !r.data) return null;
  return {
    db: { ...r.data, factures: r.data.factures ?? [], actualites: r.data.actualites ?? [], insc_open: r.data.insc_open ?? true },
    readOnly: r.readOnly === true,
    permissions: Array.isArray(r.permissions) ? r.permissions : undefined,
  };
}

// base = la base telle que l'admin l'a chargée → le serveur n'applique que la différence
// aReessayer: true = réseau coupé ou serveur débordé → l'admin garde la modification sur l'appareil et la renvoie
export async function saveDBByMember(email: string, code: string, db: DB, base?: DB): Promise<{ ok: boolean; reason?: string; aReessayer?: boolean }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      signal: UNE_MINUTE(),
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "admin_save", email: email.toLowerCase().trim(), code, data: db, base }),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.error("[saveDBByMember] HTTP", res.status, text);
      let motif = "";
      try { motif = String(JSON.parse(text).reason || ""); } catch { /* pas du JSON */ }
      return { ok: false, reason: motif || `Erreur serveur (${res.status})`, aReessayer: aReessayer(res.status) };
    }
    const json = await res.json().catch(() => ({}));
    if (!json.ok) {
      console.error("[saveDBByMember] API error:", json);
      return { ok: false, reason: json.reason || "Erreur de sauvegarde" };
    }
    return { ok: true };
  } catch (e) {
    console.error("[saveDBByMember] Network error:", e);
    return { ok: false, reason: "Erreur réseau", aReessayer: true };
  }
}

// ─── Formulaire de contact public ───
export async function publicContact(name: string, email: string, message: string, hp: string = ""): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "contact", name, email, message, website: hp }),
  });
  return res.json();
}

// ─── Envoyer email de bienvenue (ajout manuel par admin) — AUTH ADMIN REQUISE ───
export async function adminSendWelcome(membreId: string, adminEmail: string, adminCode: string): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "send_welcome", membreId, adminEmail, adminCode }),
  });
  return res.json();
}

// ─── Actualités privées (membres authentifiés) ───
export async function fetchPrivateActualites(
  email: string,
  code: string,
  membreId: string
): Promise<import("./types").Actualite[]> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "fetch_private_actualites", email: email.toLowerCase().trim(), code, membreId }),
    });
    const data = await res.json();
    if (!data.ok) return [];
    return data.actualites ?? [];
  } catch {
    return [];
  }
}

// ─── 💶 Le bureau accepte ou refuse une demande de tarif adulte remisé (mail à l'adhérent) ───
export async function adminRemiseDecision(adminEmail: string, adminCode: string, membreId: string, accepter: boolean): Promise<{ ok: boolean; mailEnvoye?: boolean; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "admin_remise_decision", adminEmail, adminCode, membreId, accepter }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Erreur réseau." };
  }
}

// ─── 🎓 Au renouvellement : l'adhérent indique s'il est adulte ou étudiant cette saison ───
export async function memberSetType(
  email: string,
  code: string,
  membreId: string,
  type: "Adulte" | "Etudiant" | "AdulteRemise"
): Promise<{ ok: boolean; type?: "Adulte" | "Etudiant"; remise?: "demandee" | "acceptee" | "refusee"; inchange?: boolean; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "member_set_type", email: email.toLowerCase().trim(), code, membreId, type }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Erreur réseau." };
  }
}

// ─── ✏️ Coordonnées de l'adhérent (email, téléphone) : lecture sans newEmail/newTel, sinon changement ───
export async function memberContact(
  email: string,
  code: string,
  membreId: string,
  changes?: { newEmail?: string; newTel?: string; newNom?: string; confirmer?: boolean; conditionsAcceptees?: boolean }
): Promise<{ ok: boolean; nom?: string; email?: string; tel?: string; infosConfirmees?: boolean; inchange?: boolean; nbFiches?: number; jeton?: string; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "member_contact", email: email.toLowerCase().trim(), code, membreId, ...(changes || {}) }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Erreur réseau." };
  }
}

// ─── Mettre à jour la préférence news d'un membre ───
export async function memberUpdateNewsOptIn(
  email: string,
  code: string,
  membreId: string,
  newsOptIn: boolean
): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "update_news_optin", email: email.toLowerCase().trim(), code, membreId, newsOptIn }),
  });
  return res.json();
}

// ─── Historique des emails envoyés : suppression d'une entrée ou vidage ───
export async function adminDeleteEmailLog(adminEmail: string, adminCode: string, logId: string): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "delete_email_log", adminEmail, adminCode, logId }),
  });
  return res.json();
}

export async function adminClearEmailHistory(adminEmail: string, adminCode: string): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "clear_email_history", adminEmail, adminCode }),
  });
  return res.json();
}

// ─── Engagement adhérents : votes sondages, questions AG ───

export async function memberVotePoll(
  email: string,
  code: string,
  membreId: string,
  pollId: string,
  optionIdx: number
): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "vote_poll", email: email.toLowerCase().trim(), code, membreId, pollId, optionIdx }),
  });
  return res.json();
}

export async function memberSubmitAGItem(
  email: string,
  code: string,
  membreId: string,
  text: string,
  type: "question" | "amelioration",
  anonymous: boolean
): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "submit_ag_item", email: email.toLowerCase().trim(), code, membreId, text, type, anonymous }),
  });
  return res.json();
}

export async function fetchMyVotes(
  email: string,
  code: string,
  membreId: string
): Promise<Record<string, number[]>> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "fetch_my_votes", email: email.toLowerCase().trim(), code, membreId }),
    });
    const j = await res.json();
    return j.ok ? j.myVotes ?? {} : {};
  } catch {
    return {};
  }
}

// ─── Envoi d'un email personnalisé aux adhérents (avec pièces jointes) — AUTH ADMIN ───
export type EmailVariant = "urgent" | "annonce" | "bonne_nouvelle" | "info" | "default";

export async function adminSendEmail(args: {
  adminEmail: string;
  adminCode: string;
  subject: string;
  htmlBody: string;
  targetMode: "all" | "paid" | "unpaid" | "news" | "custom";
  customEmails?: string[];
  extraEmails?: string[];
  attachments?: { filename: string; content: string; contentType?: string }[];
  variant?: EmailVariant;
  draftId?: string; // si fourni, le brouillon sera supprimé après envoi réussi
}): Promise<{ ok: boolean; sent?: number; total?: number; reason?: string; errors?: string[] }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({
      action: "admin_send_email",
      adminEmail: args.adminEmail,
      adminCode: args.adminCode,
      subject: args.subject,
      htmlBody: args.htmlBody,
      targetMode: args.targetMode,
      customEmails: args.customEmails ?? [],
      extraEmails: args.extraEmails ?? [],
      attachments: args.attachments ?? [],
      variant: args.variant ?? "default",
      draftId: args.draftId,
    }),
  });
  return res.json();
}

// ─── Envoyer une sauvegarde par email — AUTH ADMIN REQUISE ───
export async function adminSendBackupEmail(
  adminEmail: string,
  adminCode: string
): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "send_backup_email", adminEmail, adminCode }),
  });
  return res.json();
}

// ─── Toggle mode présentation (code secret) ───
export async function togglePresentationMode(
  secret: string
): Promise<{ ok: boolean; presentationMode?: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "toggle_presentation", secret }),
  });
  return res.json();
}

// ─── Inscription tournoi avec covoiturage (via Edge Function) ───
export async function publicRegisterTournoiWithCovoiturage(
  tournoiId: string,
  p1: string,
  p2: string,
  email: string,
  code: string,
  covoiturage?: { seats: number; depart?: string; contact?: string } | null
): Promise<{ ok: boolean; reason?: string }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "register_tournoi", tournoiId, p1, p2, email: email.toLowerCase().trim(), membreId: ficheSession(email), code, covoiturage: covoiturage || undefined }),
  });
  return res.json();
}

// ─── Marquer payé (via Edge Function sécurisée) ───
export async function publicMarkPaid(membreId: string): Promise<{ ok: boolean; paid?: boolean }> {
  const res = await fetch(EDGE_FUNCTION_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    body: corpsDemande({ action: "mark_paid", membreId }),
  });
  return res.json();
}

// ─── 🏆 Tournois en direct ───
/**
 * Demande faite pendant un tournoi. Le wifi d'un gymnase est souvent mauvais : au bout de 15 s sans réponse on abandonne (sinon
 * l'actualisation resterait bloquée), et un serveur débordé compte comme une coupure (reseau: true) → on réessaie, rien n'est perdu.
 */
async function demandeTournoi<T extends { ok: boolean; reason?: string }>(corps: object): Promise<T & { reseau?: boolean }> {
  const arret = new AbortController();
  const minuteur = setTimeout(() => arret.abort(), 15_000);
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande(corps),
      signal: arret.signal,
    });
    if (aReessayer(res.status)) return { ok: false, reseau: true, reason: "Le serveur ne répond pas pour le moment. Réessayez dans un instant." } as T & { reseau?: boolean };
    return await res.json();
  } catch {
    return { ok: false, reseau: true, reason: "Connexion impossible. Vérifiez votre réseau et réessayez." } as T & { reseau?: boolean };
  } finally {
    clearTimeout(minuteur);
  }
}

// ─── 🏆 Tournoi inter-clubs : page d'inscription d'un club (lien unique) ───
export type InterclubPage = {
  ok: boolean;
  reason?: string;
  needCode?: boolean; // le club doit saisir son code d'accès
  reseau?: boolean; // 📴 pas de réponse (réseau coupé, serveur débordé) : à réessayer
  rev?: number; // numéro de version : une vieille réponse arrivée en retard est ignorée
  ouvert?: boolean;
  tournoi?: {
    name: string; date: string; type: string; niveaux: string[]; dateLimit: string; deroulement: string;
    salleNom: string; salleAdresse: string; sallePhotoUrl: string;
    programme?: import("./types").PhaseProgramme[];
  };
  club?: { id?: string; nom: string; quota: number; binomes: { id: string; joueur1: string; joueur2: string; niveau: string }[]; updatedAt: string };
  autres?: { nom: string; equipes: number }[];
  live?: LiveVue;
};

export async function interclubCall(
  token: string,
  code: string,
  binomes?: { id?: string; joueur1: string; joueur2: string; niveau: string }[],
  connus?: string[] // binômes que cette page avait sous les yeux : ceux ajoutés entre-temps par quelqu'un du club sont gardés
): Promise<InterclubPage> {
  return demandeTournoi(binomes ? { action: "interclub_save", token, code, binomes, connus } : { action: "interclub_get", token, code });
}

// ─── 🏁 Jour J : vue « en direct » d'un tournoi inter-clubs ───
export type LiveVue = {
  phases: import("./types").LivePhase[];
  termine: boolean;
  equipes: Record<string, { joueur1: string; joueur2: string; niveau: string; club: string; mine: boolean }>;
  clubs: Record<string, string>; // id du club → nom (pour « saisi par »)
};

/** Saisie d'un score par un club (lien + code du club) */
export async function interclubScore(token: string, code: string, matchId: string, sa: number[], sb: number[]): Promise<InterclubPage> {
  return demandeTournoi({ action: "interclub_score", token, code, matchId, sa, sb });
}

/** Écran géant (lecture seule) */
export async function interclubLive(liveToken: string): Promise<{ ok: boolean; reason?: string; rev?: number; tournoi?: { name: string; date: string; type: string; salleNom: string; interne?: boolean }; live?: LiveVue }> {
  return demandeTournoi({ action: "interclub_live", liveToken });
}

/** ❓ Contester la correction de l'adversaire : la table de marque vient au terrain */
export async function interclubContester(token: string, code: string, matchId: string): Promise<InterclubPage> {
  return demandeTournoi({ action: "interclub_score", token, code, matchId, contester: true });
}

/** Effacer un score saisi par erreur (seulement par le club qui l'a entré, avant validation) */
export async function interclubEffacerScore(token: string, code: string, matchId: string): Promise<InterclubPage> {
  return demandeTournoi({ action: "interclub_score", token, code, matchId, effacer: true });
}

// ─── 🏠 Tournois internes (entre adhérents) : vue, inscription, retrait, scores ───
export type TournoiInterneVue = {
  id: string; name: string; date: string; type: string; niveaux: string[]; dateLimit: string;
  deroulement: string; salleNom: string; salleAdresse: string;
  programme: import("./types").PhaseProgramme[];
  ouvert: boolean; quota: number; nbBinomes: number;
  inscrits?: { joueur1: string; joueur2: string; niveau: string }[];
  monBinome: { id: string; joueur1: string; joueur2: string; niveau: string } | null;
  auTirage?: boolean; // 🎲 je suis dans la liste du tirage au sort
  nbTirage?: number; // personnes qui attendent le tirage (leurs places sont gardées)
  live?: LiveVue;
};
export type MembreInterneReponse = {
  ok: boolean; reason?: string; needCode?: boolean; reseau?: boolean; rev?: number;
  membreId?: string;
  adherents?: { id: string; nom: string }[];
  tournois?: TournoiInterneVue[];
};

export async function membreInterne(
  action: "membre_interne" | "membre_interne_inscription" | "membre_interne_retrait" | "membre_interne_score",
  email: string,
  code: string,
  extra: Record<string, unknown> = {}
): Promise<MembreInterneReponse> {
  return demandeTournoi({ action, email: email.toLowerCase().trim(), membreId: ficheSession(email), code, ...extra });
}

/** 📣 Prévenir les adhérents par mail qu'un tournoi interne est ouvert (admin) */
/** 💾 Envoie au propriétaire du site le PDF « Tous les scores » d'un tournoi en cours */
export async function interclubSauvegardeMail(email: string, code: string, tournoiId: string, pdf: string): Promise<{ ok: boolean; ignore?: boolean; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "admin_interclub_sauvegarde_mail", email, code, tournoiId, pdf }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Connexion impossible." };
  }
}

/** ↩️ Annule une action du journal admin (propriétaire du site uniquement) */
/** 📁 Remet un fichier d'une sauvegarde complète (n'écrase jamais un fichier déjà présent) */
export async function adminRestaurerFichier(adminEmail: string, adminCode: string, f: { bucket: string; path: string; type: string; base64: string }): Promise<{ ok: boolean; deja?: boolean; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "admin_restaurer_fichier", adminEmail, adminCode, ...f }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Connexion impossible." };
  }
}

/** 🧹 Libérer de l'espace : analyse, compression d'une photo, suppression des fichiers inutilisés */
export type AnalyseEspace = { ok: boolean; reason?: string; orphelins?: { bucket: string; path: string; taille: number; cree: string }[]; photos?: { path: string; taille: number; type: string }[] };
async function appelEspace<T>(corps: Record<string, unknown>): Promise<T> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande(corps),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Connexion impossible." } as T;
  }
}
export const adminEspaceAnalyse = (adminEmail: string, adminCode: string) =>
  appelEspace<AnalyseEspace>({ action: "admin_espace_analyse", adminEmail, adminCode });
export const adminEspaceCompresser = (adminEmail: string, adminCode: string, path: string, type: string, base64: string) =>
  appelEspace<{ ok: boolean; reason?: string; ignore?: boolean; avant?: number; apres?: number }>({ action: "admin_espace_compresser", adminEmail, adminCode, path, type, base64 });
export const adminEspaceSupprimer = (adminEmail: string, adminCode: string, fichiers: { bucket: string; path: string }[]) =>
  appelEspace<{ ok: boolean; reason?: string; supprimes?: number; octets?: number; ignores?: number }>({ action: "admin_espace_supprimer", adminEmail, adminCode, fichiers });

/** 📊 Place utilisée sur le serveur (propriétaire uniquement) */
export type EspaceServeur = { ok: boolean; reason?: string; base?: number; dossiers?: Record<string, { nombre: number; octets: number }>; limites?: { base: number; fichiers: number } };
export async function adminEspace(adminEmail: string, adminCode: string): Promise<EspaceServeur> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "admin_espace", adminEmail, adminCode }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Connexion impossible." };
  }
}

// 🚨 [PROPRIÉTAIRE] Active / retire le verrou d'urgence de l'administration
// 🌍 [ADMIN] Relit tout de suite le classement mondial et les tournois (même travail que la tâche quotidienne)
export async function adminClassementBwfMaj(email: string, code: string): Promise<{ ok: boolean; change?: boolean; disciplines?: number; tournois?: number; photos?: number; rapport?: string[]; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "admin_classement_bwf_maj", email, code }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Connexion impossible." };
  }
}

export async function adminVerrouAdmin(email: string, code: string, actif: boolean): Promise<{ ok: boolean; actif?: boolean; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "admin_verrou_admin", email, code, actif }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Connexion impossible." };
  }
}

/** 🔑 Clé du PC de sauvegarde : en créer une (montrée une seule fois) ou la supprimer */
export const adminClePC = (email: string, code: string, op: "creer" | "supprimer") =>
  appelServeur<{ cle?: string }>({ action: "admin_cle_pc", email, code, op });

export const adminTelConfiance = (email: string, code: string, op: "demander" | "valider" | "enlever", codeMail?: string) =>
  appelServeur<{ preuve?: string; tel?: { id: string; nom: string; depuis: string } }>({ action: "admin_tel_confiance", email, code, op, codeMail });

export async function adminJournalAnnuler(email: string, code: string, at: string): Promise<{ ok: boolean; gardes?: number; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "admin_journal_annuler", email, code, at }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Connexion impossible." };
  }
}

export async function adminInterneNotifier(email: string, code: string, tournoiId: string): Promise<{ ok: boolean; sent?: number; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "admin_interne_notifier", email, code, tournoiId }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Connexion impossible." };
  }
}

// 🫥 [ADMIN] Floutage d'une photo d'actualité (voir action serveur admin_photo_floue)
export async function adminPhotoFloue(
  adminEmail: string,
  adminCode: string,
  params: { op: "envoyer" | "lien_original" | "restaurer" | "nettoyer"; actuId?: string; path: string; fileData?: string; bucket?: "actualities" | "factures" }
): Promise<{ ok: boolean; url?: string; path?: string; originalPath?: string; reason?: string }> {
  try {
    const res = await fetch(EDGE_FUNCTION_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
      body: corpsDemande({ action: "admin_photo_floue", adminEmail, adminCode, ...params }),
    });
    return await res.json();
  } catch {
    return { ok: false, reason: "Erreur réseau (photo trop lourde ?)" };
  }
}

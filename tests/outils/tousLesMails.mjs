// 📬 Déclenche TOUS les mails du site, avec des personnes inventées (rien ne part : voir fauxServeur.mjs).
// Sert au test « mails propres » (mails.test.mjs) et aux aperçus. Nouveau mail sur le site = nouveau cas ici.
import { appeler, etat, mailsIntercepte } from "./fauxServeur.mjs";
import { ADMIN, baseDeTest, chiffrer, jourParis as jour } from "./donnees.mjs";

const PROPRIO = { email: "gabin.binay@gmail.com", code: "CodeProprio" };
const ADM = { adminEmail: ADMIN.email, adminCode: ADMIN.code };
const CRON = { secret: "secret-taches-test" };
const PDF = Buffer.from("%PDF-1.4 essai").toString("base64");

/** Base inventée : le bureau n'est pas abonné aux nouvelles, donc chaque mail groupé part en un seul exemplaire (à Camille) */
function base() {
  const b = baseDeTest();
  const fiche = { sexe: "F", type: "Adulte", date: "2026-09-02" };
  b.membres = [
    { id: "m-admin", nom: "Alex Admin", email: ADMIN.email, tel: "0600000001", code: chiffrer(ADMIN.code), ...fiche, ok: true, newsOptIn: false },
    { id: "m-camille", nom: "Camille Test", email: "camille@exemple.fr", tel: "0611223344", code: chiffrer("CodeCamille"), ...fiche, ok: true },
    { id: "m-sacha", nom: "Sacha Essai", email: "sacha@exemple.fr", tel: "0622334455", code: chiffrer("CodeSacha"), ...fiche, ok: false, paymentMethod: "virement" },
  ];
  b.adminEmails = [ADMIN.email, PROPRIO.email];
  b.adminCredentials = [{ email: PROPRIO.email, code: PROPRIO.code }];
  b.ribPdfUrl = "https://saccb.fr/exemple/rib.pdf";
  b.insc_close_date = jour(40);
  b.config_tournois = [{ id: "t1", name: "Tournoi de Noël", date: jour(20), dateLimit: jour(5), type: "Mixte" }];
  b.interclubs = [{ id: "int1", interne: true, visible: true, name: "Tournoi des Rois", date: jour(20), dateLimit: jour(12), type: "Libre", live: { termine: false } }];
  b.polls = [{ id: "p1", question: "Quel jour pour la soirée des Rois ?", options: ["Vendredi", "Samedi"], votes: [] }];
  b.reunionReports = [{ id: "r1", title: "Réunion du bureau", date: "2026-12-10", content: "Le bureau a parlé des créneaux.\nLa salle ferme pendant les vacances.", pdfUrl: "https://saccb.fr/exemple/cr.pdf", pdfName: "compte-rendu.pdf" }];
  b.questionsBureau = [{ id: "q1", membreId: "m-camille", auteurNom: "Camille Test", texte: "Y a-t-il un créneau libre le jeudi ?", publique: true }];
  b.faqPending = [{ id: "fp1", question: "Faut-il venir avec ses volants ?", membreEmail: "camille@exemple.fr", membreNom: "Camille Test", createdAt: "2026-12-01T10:00:00Z" }];
  b.tshirtLieuRetrait = "Intersport Montivilliers";
  b.tshirtOrders = [
    { id: "ts1", membreId: "m-camille", prenom: "Camille", nom: "Test", taille: "M", sexe: "F", couleur: "Noir", nomFloque: "CAMILLE", createdAt: "2026-11-20T10:00:00Z", paid: true, paidAt: "2026-12-02T10:00:00Z" },
    { id: "ts2", membreId: "m-sacha", prenom: "Sacha", nom: "Essai", taille: "L", sexe: "F", couleur: "Blanc", createdAt: "2026-11-21T10:00:00Z" },
  ];
  b.tshirtPrice = 15;
  return b;
}

const camille = { email: "camille@exemple.fr", code: "CodeCamille", membreId: "m-camille" };
const mailBureau = (variant, targetMode = "news") => ({
  action: "admin_send_email", ...ADM, variant, targetMode, customEmails: ["camille@exemple.fr"], subject: "Changement de salle jeudi",
  htmlBody: "Bonjour à tous,\n\nJeudi, on joue au <strong>gymnase du bas</strong>.\nPlus d'infos : <a href=\"https://saccb.fr/#planning\">le planning</a>\n\nLe bureau",
});

const demande = (plus = {}) => (b) => { b.demandesInscription = [{ id: "d-lou", nom: "Lou Nouveau", email: "lou@exemple.fr", tel: "0644556677", type: "Adulte", paymentMethod: "online", code: chiffrer("CodeLou12"), demandeLe: "2026-12-01T10:00:00Z", ...plus }]; };
const sansAccord = (b) => { b.validationInscriptions = false; }; // les nouveaux s'inscrivent directement

// groupe : envoyé à tous les adhérents (« nouvelles du club ») → en-tête ET lien visible de désinscription
// bureau : reçu seulement par le bureau
const CAS = [
  { nom: "inscription", avant: sansAccord, action: { action: "add_membre", conditionsAcceptees: true, nom: "Lou Nouveau", email: "lou@exemple.fr", tel: "0644556677", type: "Adulte", paymentMethod: "online", code: "CodeLou12", remiseDemandee: true } },
  { nom: "demande d'inscription", action: { action: "add_membre", conditionsAcceptees: true, nom: "Lou Nouveau", email: "lou@exemple.fr", tel: "0644556677", type: "Adulte", paymentMethod: "online", code: "CodeLou12" } },
  { nom: "demande acceptée", avant: demande(), action: { action: "admin_inscription_decision", ...ADM, ids: ["d-lou"], accepter: true } },
  { nom: "demande acceptée (virement)", avant: demande({ paymentMethod: "virement" }), action: { action: "admin_inscription_decision", ...ADM, ids: ["d-lou"], accepter: true } },
  { nom: "demande refusée", avant: demande(), action: { action: "admin_inscription_decision", ...ADM, ids: ["d-lou"], accepter: false, message: "Le club est complet cette saison." } },
  { nom: "place libérée (liste d'attente)", avant: (b) => { b.config_tournois[0].quota = 1; b.inscrits_tournoi = [{ id: "i1", tournoiId: "t1", joueurs: "Alex Admin / Lou Nouveau" }]; b.attenteTournois = [{ id: "a1", tournoiId: "t1", membreId: "m-camille", joueurs: "Camille Test / Max Exemple", le: "2026-12-01T10:00:00Z" }]; }, action: async () => {
    const vue = (await appeler({ action: "admin_fetch", email: ADMIN.email, code: ADMIN.code })).json.data;
    return appeler({ action: "admin_save", email: ADMIN.email, code: ADMIN.code, data: { ...structuredClone(vue), config_tournois: [{ ...vue.config_tournois[0], quota: 2 }] }, base: vue });
  } },
  { nom: "binôme désinscrit par l'autre joueur", avant: (b) => { b.membres[2].ok = true; b.inscrits_tournoi = [{ id: "i1", tournoiId: "t1", joueurs: "Sacha Essai / Camille Test" }]; }, action: async () => {
    const { jeton } = (await appeler({ action: "verify_membre", email: "sacha@exemple.fr", code: "CodeSacha" })).json;
    return appeler({ action: "tournoi_retrait", email: "sacha@exemple.fr", membreId: "m-sacha", jeton, inscritId: "i1" });
  } },
  { nom: "réouverture des inscriptions", avant: (b) => { b.attenteReouverture = [{ id: "r1", email: "lou@exemple.fr", le: "2026-12-01T10:00:00Z" }]; }, action: { action: "admin_prevenir_reouverture", ...ADM, op: "envoyer" } },
  { nom: "inscription (virement)", avant: sansAccord, action: { action: "add_membre", conditionsAcceptees: true, nom: "Max Virement", email: "max@exemple.fr", tel: "0644556678", type: "Etudiant", paymentMethod: "virement", code: "CodeMax12" } },
  { nom: "renouvellement", action: { action: "add_membre", conditionsAcceptees: true, nom: "Sacha Essai", email: "sacha@exemple.fr", tel: "0622334455", type: "Adulte", paymentMethod: "virement", code: "CodeSacha" } },
  { nom: "paiement confirmé (HelloAsso)", action: { eventType: "Order", data: { payer: { email: "sacha@exemple.fr" }, amount: { total: 5000 }, formSlug: "adulte" } }, entetes: { "x-helloasso-secret": "secret-helloasso-test" } },
  { nom: "paiement confirmé (bureau)", action: { action: "send_confirmation", ...ADM, membreId: "m-camille" } },
  { nom: "bienvenue", action: { action: "send_welcome", ...ADM, membreId: "m-camille" } },
  { nom: "RIB", action: { action: "admin_send_virement_reminder", ...ADM, membreId: "m-sacha" } },
  { nom: "relance cotisation (bouton)", action: { action: "admin_send_payment_reminder", ...ADM, membreId: "m-sacha" } },
  ...[10, 1].map((n) => ({ nom: `rappel cotisation J-${n}`, avant: (b) => { b.insc_close_date = jour(n); b.config_tournois = []; }, action: { action: "check_reminders", heure: 10, ...CRON } })),
  { nom: "tarif remisé accepté", avant: (b) => { b.membres[2].remise = { saison: "2026-2027", statut: "demandee", demandeLe: "2026-12-01T10:00:00Z", origine: "inscription" }; }, action: { action: "admin_remise_decision", ...ADM, membreId: "m-sacha", accepter: true } },
  { nom: "tarif remisé refusé", avant: (b) => { b.membres[2].remise = { saison: "2026-2027", statut: "demandee", demandeLe: "2026-12-01T10:00:00Z", origine: "inscription" }; }, action: { action: "admin_remise_decision", ...ADM, membreId: "m-sacha", accepter: false } },
  { nom: "code oublié", action: { action: "forgot_code", email: "camille@exemple.fr" } },
  { nom: "code réinitialisé (bureau)", action: { action: "admin_reset_code", ...ADM, membreId: "m-camille" } },
  { nom: "code de connexion", avant: (b) => { b.require2FA = true; }, action: { action: "verify_membre", email: ADMIN.email, code: ADMIN.code } },
  { nom: "réponse à une question", action: { action: "admin_question_repondre", ...ADM, itemId: "q1", reponse: "Oui, de 20h à 22h.\nÀ jeudi !", mail: true } },
  { nom: "réponse FAQ", action: { action: "admin_faq_answer", ...ADM, pendingId: "fp1", answer: "Le club les fournit." } },
  { nom: "t-shirt payé (bon de retrait)", action: { action: "admin_tshirt_paid", ...ADM, orderId: "ts2", paid: true, notify: true } },
  { nom: "t-shirt : rappel de paiement", action: { action: "admin_tshirt_relance", ...ADM } },
  { nom: "t-shirt arrivé", action: { action: "admin_tshirt_arrivee", ...ADM } },
  { nom: "mail du bureau à une personne", action: mailBureau("default", "custom") },

  { nom: "t-shirts ouverts", groupe: true, avant: (b) => { b.tshirtDateLimite = jour(15); b.tshirtPaymentUrl = "https://www.helloasso.com/exemple"; }, action: { action: "admin_set_tshirt", ...ADM, open: true, notify: true } },
  { nom: "nouveau tournoi", groupe: true, action: { action: "notify_membres", ...ADM, tournoiId: "t1", tournoiName: "Tournoi de Noël" } },
  { nom: "rappel tournoi", groupe: true, action: { action: "check_reminders", heure: 10, ...CRON } },
  { nom: "tournoi du club", groupe: true, action: { action: "admin_interne_notifier", ...ADM, tournoiId: "int1" } },
  ...[["convocation", "envoyer"], ["convocation corrigée", "envoyer", { contenu: "avant", partis: [], rates: [] }], ["rappel", "relancer", { contenu: "avant", partis: [], rates: [] }]].map(([nom, op, envoi]) => ({
    nom: `assemblée générale : ${nom}`,
    avant: (b) => {
      b.assemblees = [{ id: "ag1", genre: "ordinaire", date: jour(20), heure: "19:30", lieu: "Salle Paul Vatine, 30bis Rue Georges Boissaye du Bocage, 76310 Sainte-Adresse", ordre: ["Bilan de la saison (rapport moral et d'activité)", "Comptes de la saison (rapport financier)", "Cotisations de la saison prochaine", "Élection du bureau", "Questions des adhérents"], mot: "Un verre de l'amitié sera servi après l'assemblée.", maxPouvoirs: 2, quorum: 0, tous: false, saison: "2026-2027", creeLe: "2026-12-01T10:00:00Z" }];
      if (envoi) b.envoisAG = { ag1: { le: "2026-12-01T10:00:00Z", ...envoi } };
    },
    action: { action: "admin_convocation_ag", ...ADM, op, id: "ag1", debut: true, pdf: Buffer.from("%PDF-1.3 test").toString("base64") },
  })),
  ...["noel", "nouvelan"].map((id) => ({ nom: `fête : ${id}`, avant: (b) => { b.config_tournois = []; b.mailsFetes = { [id]: { actif: true } }; }, action: { action: "check_reminders", heure: 10, fete: id, ...CRON } })),
  { nom: "nouvelle saison", groupe: true, action: { action: "notify_new_season", ...ADM } },
  { nom: "sondage", groupe: true, action: { action: "notify_new_poll", ...ADM, pollId: "p1" } },
  { nom: "sondages + AG + comptes-rendus", groupe: true, action: { action: "notify_engagement_open", ...ADM, includePolls: true, includeAG: true, includeReports: true } },
  { nom: "sondages seuls", groupe: true, action: { action: "notify_engagement_open", ...ADM, includePolls: true } },
  { nom: "AG seule", groupe: true, action: { action: "notify_engagement_open", ...ADM, includeAG: true } },
  { nom: "comptes-rendus seuls", groupe: true, action: { action: "notify_engagement_open", ...ADM, includeReports: true } },
  { nom: "compte-rendu", groupe: true, action: { action: "send_report_to_members", ...ADM, reportId: "r1" } },
  ...["default", "urgent", "annonce", "bonne_nouvelle", "info"].map((v) => ({ nom: `mail du bureau à tous (${v})`, groupe: true, action: mailBureau(v) })),

  { nom: "question FAQ reçue", bureau: true, action: { action: "faq_ask_question", ...camille, question: "Peut-on inviter un ami ?" } },
  { nom: "message du site", bureau: true, action: { action: "contact", name: "Visiteur Test", email: "visiteur@exemple.fr", message: "Bonjour,\nJe voudrais essayer." } },
  { nom: "connexion admin", bureau: true, action: { action: "verify_membre", email: PROPRIO.email, code: PROPRIO.code } },
  { nom: "suppression par un admin", bureau: true, action: async () => {
    const vue = (await appeler({ action: "admin_fetch", email: ADMIN.email, code: ADMIN.code })).json.data;
    return appeler({ action: "admin_save", email: ADMIN.email, code: ADMIN.code, data: { ...structuredClone(vue), config_tournois: [] }, base: vue });
  } },
  { nom: "nettoyage automatique", bureau: true, avant: (b) => { b.insc_close_date = jour(-2); }, action: { action: "cleanup_expired", ...CRON } },
  { nom: "sauvegarde du tournoi", bureau: true, action: { action: "admin_interclub_sauvegarde_mail", ...ADM, tournoiId: "int1", pdf: PDF } },
  { nom: "sauvegarde (bouton)", bureau: true, action: { action: "send_backup_email", ...ADM } },
  { nom: "sauvegarde de secours (PC en panne)", bureau: true, avant: (b) => { b.sauvegardePC = new Date(Date.now() - 40 * 3_600_000).toISOString(); }, action: { action: "check_backup_email", heure: 10, ...CRON } },
  { nom: "problème du site", bureau: true, action: { action: "signaler_probleme", quoi: "site", ...CRON } },
  { nom: "sauvegarde automatique", bureau: true, avant: (b) => { b.backupEmailConfig = { enabled: true, email: ADMIN.email }; }, action: { action: "check_backup_email", ...CRON } },
];

const BUREAU = [ADMIN.email, PROPRIO.email, "hernancm68@hotmail.com"];

/** Renvoie [{ nom, groupe, bureau, reponse, sujet, a, html, texte, entetes, pieces }], un élément par mail */
export async function tousLesMails(seulement = null) {
  const vraieAttente = globalThis.setTimeout;
  // Le serveur laisse 0,6 s entre deux mails : inutile ici
  globalThis.setTimeout = (f, ms, ...reste) => vraieAttente(f, Math.min(ms ?? 0, 2), ...reste);
  const resultats = [];
  try {
    for (const cas of CAS.filter((c) => !seulement || seulement.test(c.nom))) {
      etat.base = base();
      cas.avant?.(etat.base);
      etat.appelsExterieurs = [];
      etat.fichiers = {};
      etat.mailsReussis = true;
      etat.externe = (url) => (url.startsWith("https://saccb.fr/exemple/") ? new Response(Buffer.from("%PDF-1.4 essai"), { status: 200 }) : null);
      let reponse;
      try {
        reponse = typeof cas.action === "function" ? await cas.action() : await appeler(cas.action, undefined, cas.entetes);
      } catch (e) {
        reponse = { json: { ok: false, reason: "plantage : " + e } }; // le serveur a planté (le test le signale)
      }
      // Certains envois continuent après la réponse : on attend qu'il n'y ait plus de nouveau mail
      for (let calme = 0, vus = -1; calme < 12;) {
        await new Promise((r) => vraieAttente(r, 4));
        const n = mailsIntercepte().length;
        calme = n === vus ? calme + 1 : 0;
        vus = n;
      }
      for (const brut of mailsIntercepte()) {
        const m = typeof brut === "string" ? JSON.parse(brut) : brut;
        const a = m.to.map((d) => d.email ?? d); // Brevo : objets ; Resend : adresses
        const bureau = !!cas.bureau || a.every((x) => BUREAU.includes(x)) && cas.nom !== "nouvelle saison" && cas.nom !== "code de connexion";
        resultats.push({ nom: cas.nom, groupe: !!cas.groupe, bureau, reponse, sujet: m.subject, a, html: m.htmlContent ?? m.html, texte: m.textContent ?? m.text, parResend: !m.htmlContent, entetes: m.headers || {}, pieces: (m.attachment ?? m.attachments ?? []).map((p) => ({ filename: p.name ?? p.filename, content: p.content })) });
      }
      if (!resultats.some((r) => r.nom === cas.nom)) resultats.push({ nom: cas.nom, manquant: true, reponse });
    }
  } finally {
    globalThis.setTimeout = vraieAttente;
    etat.externe = null;
    etat.mailsReussis = false;
  }
  return resultats;
}

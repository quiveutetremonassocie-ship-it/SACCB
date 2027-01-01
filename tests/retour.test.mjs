// ↩️ Journal complet et retour en arrière : tout ce que fait un admin est noté, et chaque modification s'annule pendant 6 mois
// (fausses données, rien ne part).
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { demarrer, appeler, avancerHorloge, etat, mailsIntercepte } from "./outils/fauxServeur.mjs";
import { ADMIN, baseDeTest, chiffrer } from "./outils/donnees.mjs";
import { compiler, RACINE } from "./outils/compiler.mjs";

const R = await import(compiler("supabase/functions/public-api/retourArriere.ts", "retour-seul.mjs"));
const PROPRIO = { email: "gabin.binay@gmail.com", code: "CodeProprio77" };
const source = fs.readFileSync(path.join(RACINE, "supabase/functions/public-api/index.ts"), "utf8").replace(/\r\n/g, "\n");
const JOUR = 86_400_000;

before(async () => { await demarrer(); });
beforeEach(() => {
  avancerHorloge(3_700_000);
  etat.base = { ...baseDeTest(), adminEmails: [ADMIN.email, PROPRIO.email], adminJournal: [] };
  etat.base.membres[1].code = chiffrer("CodeMarieXy"); // (un code en clair serait chiffré à la première lecture de l'admin)
  etat.base.adminCredentials.push({ email: PROPRIO.email, code: chiffrer(PROPRIO.code) });
  Object.assign(etat.base, {
    recettes: [], archives: [{ y1: 2024, y2: 2025, membresCount: 40, config_tournois: [], inscrits_tournoi: [] }],
    contactMessages: [{ id: "msg1", name: "Jean Curieux", email: "jean@exemple.fr", message: "Bonjour, avez-vous une place ?", createdAt: "2026-12-29T10:00:00Z" }, { id: "msg2", name: "Zoé Autre", email: "zoe@exemple.fr", message: "Merci !", createdAt: "2026-12-29T11:00:00Z" }],
    faqPending: [{ id: "fq1", question: "Faut-il un certificat ?", membreId: "m-marie", membreNom: "Marie Secrète", membreEmail: "marie.secrete@exemple.fr", createdAt: "2026-12-29T10:00:00Z" }],
    questionsBureau: [{ id: "qb1", membreId: "m-marie", auteurNom: "Marie Secrète", texte: "Et les volants ?", publique: false, createdAt: "2026-12-29T10:00:00Z" }],
    emailDrafts: [{ id: "br1", subject: "Galette", body: "Venez", targetMode: "all", createdAt: "2026-12-29T10:00:00Z" }],
    emailHistory: Array.from({ length: 12 }, (_, i) => ({ id: "h" + i, date: "2026-12-01T10:00:00Z", subject: "Mail " + i, body: "", recipientCount: 1, recipientsPreview: [], targetMode: "all", sentBy: "system", status: "sent" })),
    officialDocs: [{ id: "d1", title: "Charte", type: "charte", pdfPath: "charte.pdf", pdfUrl: "https://x/charte.pdf", createdAt: "2026-10-01", order: 0 }, { id: "d2", title: "Rapport", type: "autre", createdAt: "2026-10-02", order: 1 }],
    tshirtOpen: true, tshirtOrders: [{ id: "ts1", membreId: "m-marie", prenom: "Marie", nom: "Secrète", taille: "M", sexe: "F", createdAt: "2026-12-01", status: "pending", saison: "2026-2027" }],
    attenteReouverture: [{ id: "ar1", email: "attend@exemple.fr", le: "2026-12-01T10:00:00Z" }],
    demandesInscription: [{ id: "di1", nom: "Nina Nouvelle", email: "nina@exemple.fr", tel: "0600000000", type: "Adulte", code: chiffrer("CodeNina1"), demandeLe: "2026-12-29T10:00:00Z" }],
    clubConfig: { prixAdulte: 50, prixEtudiant: 30, horaires: [{ jour: "Lundi", heure: "18h30" }] },
  });
  etat.appelsExterieurs = []; etat.fichiers = {}; etat.mailsReussis = true; etat.panneStockage = false;
});

const admin = (qui, action, plus = {}) => appeler({ action, email: qui.email, code: qui.code, adminEmail: qui.email, adminCode: qui.code, ...plus });
const enregistrer = (changer, qui = ADMIN) => { const base = structuredClone(etat.base), data = structuredClone(etat.base); changer(data); return admin(qui, "admin_save", { base, data }); };
const annuler = (at = etat.base.adminJournal[0].at, qui = PROPRIO) => admin(qui, "admin_journal_annuler", { at });
/** Tout le contenu de la base, sauf le Journal et le numéro de version */
// (un mail parti pendant l'action reste dans l'historique des mails : il a vraiment été envoyé)
const contenu = () => { const { _rev, adminJournal, ...x } = etat.base; return R.stableStringify({ ...x, emailHistory: x.emailHistory.filter((e) => e.type !== "demande_acceptee") }); };
const copies = (dossier = "journal") => Object.keys(etat.fichiers.serveur ?? {}).filter((f) => f.startsWith(dossier + "/"));
const lignes = () => etat.base.adminJournal.flatMap((e) => e.actions);
const reussi = (r) => { assert.equal(r.json?.ok, true, r.texte); return r; };

// ─── Rien n'est oublié ───

// Actions d'un admin qui n'ont pas de bouton « Annuler », et pourquoi
const SANS_RETOUR = {
  // rien n'est changé
  admin_faq_pending_list: "lecture", admin_drafts_list: "lecture", admin_list_locked_accounts: "lecture", admin_ag_voir: "lecture", admin_espace: "lecture", admin_espace_analyse: "lecture", admin_alertes_cle: "lecture", admin_alertes_etat: "lecture",
  // un mail parti (ou le code qu'il donne) ne se reprend pas : noté, sans bouton
  notify_membres: "noté", notify_new_season: "noté", admin_send_virement_reminder: "noté", admin_send_payment_reminder: "noté", send_confirmation: "noté", send_welcome: "noté", admin_reset_code: "noté",
  admin_interne_notifier: "noté", admin_tshirt_relance: "noté", admin_tshirt_arrivee: "noté", admin_send_email: "noté", notify_new_poll: "noté", notify_engagement_open: "noté", send_report_to_members: "noté", send_backup_email: "noté",
  admin_unlock_account: "noté", admin_copie_serveur: "noté", admin_export_backup: "noté", admin_classement_bwf_maj: "noté",
  // sécurité, réservée au propriétaire
  admin_cle_pc: "noté", admin_tel_confiance: "noté", admin_verrou_admin: "noté", admin_alertes_abonner: "noté", admin_espace_supprimer: "noté", admin_alertes_desabonner: "ses propres appareils", admin_alertes_choix: "ses propres appareils",
  admin_espace_compresser: "la photo reste au même endroit",
  // suivies d'un enregistrement, qui est noté
  admin_photo_floue: "suivi d'admin_save", admin_facture_file: "suivi d'admin_save", admin_restaurer_fichier: "suivi d'admin_import_backup",
  // automatiques
  sync_sheets: "automatique", admin_interclub_sauvegarde_mail: "automatique",
};
const ANNULABLES = [...source.slice(source.indexOf("const ACTIONS_ANNULABLES"), source.indexOf("]);", source.indexOf("const ACTIONS_ANNULABLES"))).matchAll(/"(\w+)"/g)].map((m) => m[1]);

test("tout est au Journal : chaque action d'un admin peut être annulée, ou a une raison écrite de ne pas l'être", () => {
  const debuts = [...source.matchAll(/\n {2}if \(\(?action === "[^\n]*/g)];
  const oubliees = [], pasNotees = [];
  debuts.forEach((m, i) => {
    const bloc = source.slice(m.index, debuts[i + 1]?.index ?? source.length);
    if (!/checkAdminAuth\(/.test(bloc)) return;
    for (const [, a] of m[0].matchAll(/action === "([^"]+)"/g)) {
      if (!ANNULABLES.includes(a) && !SANS_RETOUR[a]) oubliees.push(a);
      if (SANS_RETOUR[a] === "noté" && !/noterJournal\(|noter\(|mailAuJournal\(/.test(bloc)) pasNotees.push(a);
    }
  });
  assert.deepEqual(oubliees, []);
  assert.deepEqual(pasNotees, []);
  assert.deepEqual(Object.keys(SANS_RETOUR).filter((a) => ANNULABLES.includes(a) || !source.includes(`action === "${a}"`)), []);
});

test("chaque donnée de la base a un nom dans le Journal", () => {
  const types = fs.readFileSync(path.join(RACINE, "src/lib/types.ts"), "utf8").replace(/\r\n/g, "\n");
  let prof = 0; const cles = [];
  for (const l of types.slice(types.indexOf("export type DB = {")).split("\n").slice(1)) {
    if (prof === 0 && l.startsWith("}")) break;
    const m = prof === 0 && l.match(/^ {2}([a-zA-Z_0-9]+)\??:/);
    if (m) cles.push(m[1]);
    const code = l.replace(/\/\/.*|\/\*.*?\*\//g, "");
    prof += (code.match(/[{[(]/g) || []).length - (code.match(/[}\])]/g) || []).length;
  }
  assert.ok(cles.length > 80);
  const zone = source.slice(source.indexOf("const COLLECTIONS_JOURNAL"), source.indexOf("const SAUVEGARDES_TOURNOI"));
  assert.deepEqual(cles.filter((c) => !["adminEmails", "adminCredentials"].includes(c) && !zone.includes(`cle: "${c}"`) && !new RegExp(`\\b${c}: "`).test(zone) && !zone.includes(`"${c}"`)), []);
});

// ─── Chaque bouton : fait, noté, annulé, tout est comme avant ───

const SCENARIOS = [
  ["archiver un message reçu", /🗄 Message archivé : Jean Curieux/, () => admin(ADMIN, "admin_archive_message", { messageId: "msg1" })],
  ["supprimer un message reçu", /🗑 Message supprimé : Jean Curieux/, () => admin(ADMIN, "admin_archive_message", { messageId: "msg1", delete: true })],
  ["marquer un message comme traité", /Message marqué comme traité : Jean/, () => admin(ADMIN, "admin_mark_message_responded", { messageId: "msg1" })],
  ["répondre dans la FAQ", /Réponse publiée dans la FAQ : Faut-il/, () => admin(ADMIN, "admin_faq_answer", { pendingId: "fq1", answer: "Non, pas besoin.", notify: false }), "faqItems"],
  ["refuser une question de la FAQ", /Question refusée pour la FAQ : Marie/, () => admin(ADMIN, "admin_faq_reject", { pendingId: "fq1" })],
  ["répondre à une question au bureau", /Réponse à la question de Marie/, () => admin(ADMIN, "admin_question_repondre", { itemId: "qb1", reponse: "Oui, bientôt." })],
  ["retirer une adresse à prévenir", /Adresse à prévenir de la réouverture supprimé\(e\) : attend@/, () => admin(ADMIN, "admin_prevenir_reouverture", { op: "retirer", id: "ar1" })],
  ["accepter une inscription", /Inscription acceptée : Nina/, () => admin(ADMIN, "admin_inscription_decision", { ids: ["di1"], accepter: true })],
  ["refuser une inscription", /Inscription refusée : Nina/, () => admin(ADMIN, "admin_inscription_decision", { ids: ["di1"], accepter: false, notify: false })],
  ["t-shirt payé", /T-shirt de Marie Secrète : payé/, () => admin(ADMIN, "admin_tshirt_paid", { orderId: "ts1", paid: true })],
  ["t-shirt modifié", /T-shirt de Marie Secrète : taille M → L/, () => admin(ADMIN, "admin_tshirt_modifier", { orderId: "ts1", taille: "L" })],
  ["t-shirt ajouté", /Commande t-shirt ajoutée pour Paul/, () => admin(ADMIN, "admin_tshirt_ajouter", { membreId: "m-paul", taille: "M", sexe: "H" })],
  ["t-shirt supprimé", /🗑 Commande t-shirt supprimé\(e\) : Marie Secrète/, () => admin(ADMIN, "admin_delete_tshirt_order", { orderId: "ts1" })],
  ["réglages des t-shirts", /prix du t-shirt → 25/, () => admin(ADMIN, "admin_set_tshirt", { open: false, price: 25, dateLimite: "2027-02-01" })],
  ["document officiel ajouté", /➕ Document officiel ajouté\(e\) : Statuts/, () => admin(ADMIN, "admin_official_doc_save", { title: "Statuts", type: "autre" })],
  ["document officiel supprimé", /🗑 Document officiel supprimé\(e\) : Charte/, () => admin(ADMIN, "admin_official_doc_delete", { docId: "d1" })],
  ["documents officiels rangés autrement", /Document officiel : ordre changé/, () => admin(ADMIN, "admin_official_doc_reorder", { docId: "d2", direction: "up" })],
  ["brouillon écrit", /➕ Brouillon de mail ajouté\(e\) : « Rentrée »/, () => admin(ADMIN, "admin_draft_save", { subject: "Rentrée", body: "Bonjour" })],
  ["brouillon supprimé", /🗑 Brouillon de mail supprimé\(e\) : « Galette »/, () => admin(ADMIN, "admin_draft_delete", { draftId: "br1" })],
  ["ligne de l'historique des mails supprimée", /🗑 Mail dans l'historique supprimé\(e\) : « Mail 3 »/, () => admin(ADMIN, "delete_email_log", { logId: "h3" })],
  ["historique des mails vidé", /🗑 Mail dans l'historique supprimé\(e\) : 12 éléments/, () => admin(ADMIN, "clear_email_history")],
  ["mail de Noël allumé", /Mail « .*» allumé/, () => admin(ADMIN, "admin_mails_fetes", { op: "regler", id: "noel", actif: true })],
  ["assemblée générale préparée", /Assemblée générale du .* préparée/, () => admin(ADMIN, "admin_convocation_ag", { op: "enregistrer", ag: { date: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10), heure: "19:00", lieu: "Salle", ordre: ["Bilan"] } })],
  ["sondage de la semaine allumé", /Sondage de la semaine allumé/, () => admin(ADMIN, "admin_sondage_semaine", { op: "regler", actif: true })],
  ["facture corrigée", /Facture modifié\(e\) : .*montant : 42 → 24/, () => enregistrer((d) => { d.factures[0].montant = 24; })],
  ["adhérent supprimé", /🗑 Adhérent supprimé\(e\) : Marie Secrète/, () => enregistrer((d) => { d.membres.splice(1, 1); })],
  ["prix et horaires", /paramètres du club/, () => enregistrer((d) => { d.clubConfig = { ...d.clubConfig, prixAdulte: 60, salleName: "Autre salle" }; })],
  ["réglage qui n'existait pas encore", /lien Smash → https/, () => enregistrer((d) => { d.smashUrl = "https://smash.test"; })],
  ["note du bloc-notes", /Note du bloc-notes ajouté\(e\) : « Acheter des volants »/, () => enregistrer((d) => { d.adminNotes = [{ id: "n1", content: "Acheter des volants", author: "Alex" }]; })],
  ["nouvelle saison", /saison : 2026 → 2027/, () => enregistrer((d) => { d.archives.push({ y1: 2026, y2: 2027, membresCount: 3, factures: d.factures, config_tournois: [], inscrits_tournoi: [] }); d.y1 = 2027; d.y2 = 2028; d.factures = []; d.membres = d.membres.map((m) => ({ ...m, ok: false })); })],
  ["sauvegarde remise par erreur", /Base restaurée depuis une sauvegarde/, () => admin(PROPRIO, "admin_import_backup", { confirmRestore: true, backupData: { ...structuredClone(etat.base), membres: [], factures: [], actualites: [], adminJournal: undefined } })],
];
for (const [nom, attendu, faire, listeDOrigine] of SCENARIOS) {
  test(`annuler : ${nom}`, async () => {
    const avant = contenu();
    reussi(await faire());
    assert.notEqual(contenu(), avant, "l'action a bien changé quelque chose");
    const [e] = etat.base.adminJournal;
    assert.match(e.actions.join("\n"), attendu);
    assert.equal(etat.base.adminJournal.length, 1, "une seule ligne : " + JSON.stringify(lignes()));
    assert.ok([ADMIN.email, PROPRIO.email].includes(e.email), "on sait qui");
    assert.equal(copies().length, 1, "une copie d'avant est gardée");
    reussi(await annuler());
    if (listeDOrigine) { // (les questions d'origine de la FAQ sont maintenant écrites dans la base : même contenu à l'écran)
      assert.ok(!JSON.stringify(etat.base.faqItems).includes("Faut-il un certificat"));
      assert.equal(etat.base.faqPending.length, 1);
      delete etat.base.faqItems;
    }
    assert.equal(contenu(), avant, "tout est exactement comme avant");
    assert.match(etat.base.adminJournal[0].actions[0], /^↩️ Annulation de/);
    // Annulé par erreur : on remet, puis on peut encore annuler
    reussi(await annuler());
    assert.notEqual(contenu(), avant);
    assert.match(etat.base.adminJournal[0].actions[0], /^↪️ Remis en place/);
    reussi(await annuler(e.at));
    if (listeDOrigine) delete etat.base.faqItems;
    assert.equal(contenu(), avant);
  });
}
test("chaque action annulable a son essai ci-dessus", () => {
  const essais = SCENARIOS.map((x) => String(x[2])).join("\n") + 'admin(PROPRIO, "admin_journal_annuler" admin(ADMIN, "admin_save" "admin_remise_decision"'; // (remise : essai à part, plus bas)
  assert.deepEqual(ANNULABLES.filter((a) => !essais.includes(`"${a}"`)), []);
});

test("annuler : tarif remisé accepté", async () => {
  etat.base.membres[2].remise = { statut: "demandee", saison: "2026-2027", demandeLe: "2026-12-20T10:00:00Z", origine: "espace" };
  const r = await admin(ADMIN, "admin_remise_decision", { membreId: "m-paul", accepter: true, notify: false });
  if (r.status === 404) assert.fail("forme de la demande à revoir : " + r.texte);
  assert.match(lignes()[0], /Tarif remisé accepté : Paul Attente/);
  reussi(await annuler());
  assert.equal(etat.base.membres[2].type, "Etudiant");
  assert.equal(etat.base.membres[2].remise.statut, "demandee");
});

// ─── Ce qui a été fait après est gardé ───

test("annuler une vieille modification garde tout ce qui a été fait depuis, même sur la même fiche", async () => {
  reussi(await enregistrer((d) => { d.membres[2].ok = true; d.membres[2].tel = "0699999999"; }));
  const at = etat.base.adminJournal[0].at;
  reussi(await enregistrer((d) => { d.membres[2].tel = "0611111111"; d.factures.push({ id: "f2", desc: "Volants", montant: 80, date: "2026-12-30" }); }, PROPRIO));
  etat.base.membres.push({ id: "m-neuf", nom: "Neuf Inscrit", email: "neuf@exemple.fr", type: "Adulte", ok: false });
  const r = reussi(await annuler(at));
  assert.equal(r.json.gardes, 1, "le téléphone, changé depuis, est laissé");
  assert.equal(etat.base.membres[2].ok, false, "le paiement revient en arrière");
  assert.equal(etat.base.membres[2].tel, "0611111111");
  assert.equal(etat.base.factures.length, 2);
  assert.equal(etat.base.membres.length, 4);
});

test("la même chose a été changée depuis : rien n'est touché, et on dit quoi faire", async () => {
  reussi(await enregistrer((d) => { d.quota = 70; }));
  const at = etat.base.adminJournal[0].at;
  reussi(await enregistrer((d) => { d.quota = 80; }));
  const avant = JSON.stringify(etat.base);
  const r = await annuler(at);
  assert.equal(r.json.ok, false);
  assert.match(r.json.reason, /Annule d'abord la modification la plus récente/);
  assert.equal(JSON.stringify(etat.base), avant);
  reussi(await annuler());
  reussi(await annuler(at));
  assert.equal(etat.base.quota, 65, "dans l'ordre, on remonte jusqu'au début");
});

test("deux admins au même moment : chacun a sa ligne et sa copie d'avant", async () => {
  await Promise.all([
    admin(ADMIN, "admin_archive_message", { messageId: "msg1" }), admin(PROPRIO, "admin_archive_message", { messageId: "msg2" }),
    admin(ADMIN, "admin_tshirt_paid", { orderId: "ts1", paid: true }), admin(PROPRIO, "delete_email_log", { logId: "h1" }), admin(ADMIN, "admin_draft_delete", { draftId: "br1" }),
  ]);
  assert.equal(etat.base.adminJournal.length, 5, JSON.stringify(lignes()));
  assert.equal(new Set(etat.base.adminJournal.map((e) => e.trace)).size, 5);
  const dates = etat.base.adminJournal.map((e) => e.at);
  assert.deepEqual(dates, [...dates].sort().reverse(), "du plus récent au plus ancien");
  for (const e of [...etat.base.adminJournal]) reussi(await annuler(e.at));
  assert.equal(etat.base.contactMessages.some((m) => m.archived), false);
  assert.equal(etat.base.emailHistory.length, 12);
  assert.equal(etat.base.emailDrafts.length, 1);
});

// ─── 6 mois, puis ménage au fur et à mesure ───

test("au bout de 6 mois : plus de bouton, copies effacées, et la ligne du Journal reste", async () => {
  reussi(await admin(ADMIN, "admin_archive_message", { messageId: "msg1" }));
  const at = etat.base.adminJournal[0].at;
  avancerHorloge(181 * JOUR);
  assert.equal((await admin(PROPRIO, "admin_fetch")).json.data.adminJournal.find((e) => e.at === at).annulable, true, "181 jours : encore possible");
  await menage();
  assert.equal(copies().length, 1);
  avancerHorloge(3 * JOUR);
  assert.equal((await admin(PROPRIO, "admin_fetch")).json.data.adminJournal.find((e) => e.at === at).annulable, undefined);
  assert.match((await annuler(at)).json.reason, /plus de 6 mois/);
  await menage();
  assert.equal(copies().length, 0, "la copie est effacée");
  assert.ok(lignes().some((l) => /Message archivé/.test(l)));
  reussi(await admin(ADMIN, "admin_archive_message", { messageId: "msg2" }));
  assert.equal(etat.base.adminJournal.find((e) => e.at === at).trace, undefined);
});
async function menage() {
  delete etat.base.taches; delete etat.base.rappels;
  const r = await appeler({ action: "check_reminders", secret: "secret-taches-test", heure: 10 });
  assert.equal(r.json?.ok, true, r.texte);
  assert.ok(!r.texte.includes("Jean Curieux"));
}

test("des mois très chargés : aucune ligne des 6 derniers mois ne sort du Journal", async () => {
  const t = Date.now();
  etat.base.adminJournal = Array.from({ length: 1500 }, (_, i) => ({ at: new Date(t - (i + 1) * 60_000).toISOString(), email: ADMIN.email, actions: ["ligne " + i] }));
  etat.base.adminJournal.push({ at: new Date(t - 190 * JOUR).toISOString(), email: ADMIN.email, actions: ["vieille"] });
  reussi(await admin(ADMIN, "admin_archive_message", { messageId: "msg1" }));
  assert.equal(etat.base.adminJournal.length, 1501);
  assert.ok(!lignes().includes("vieille"));
});

test("le ménage se fait au fur et à mesure : seule la copie trop vieille part, la récente reste et s'annule", async () => {
  reussi(await admin(ADMIN, "admin_archive_message", { messageId: "msg1" }));
  avancerHorloge(100 * JOUR);
  reussi(await admin(ADMIN, "admin_archive_message", { messageId: "msg2" }));
  const [recente, vieille] = etat.base.adminJournal.map((e) => e.at);
  await menage();
  assert.equal(copies().length, 2);
  avancerHorloge(86 * JOUR);
  await menage();
  assert.deepEqual(copies(), [etat.base.adminJournal.find((e) => e.at === recente).trace]);
  assert.equal((await annuler(vieille)).json.ok, false);
  reussi(await annuler(recente));
  assert.equal(etat.base.contactMessages.find((m) => m.id === "msg2").archived ?? false, false);
});

test("supprimer une facture : son justificatif reste 6 mois, revient si on annule, sinon il est effacé", async () => {
  const pdf = new TextEncoder().encode("%PDF facture");
  etat.fichiers = { factures: { "f1/a.pdf": pdf, "f1/b.pdf": pdf } };
  etat.base.factures[0].files = [{ path: "f1/a.pdf", name: "a.pdf", type: "application/pdf", size: 12 }];
  reussi(await admin(ADMIN, "admin_facture_file", { op: "delete", path: "f1/a.pdf" }));
  reussi(await enregistrer((d) => { d.factures = []; }));
  assert.ok(etat.fichiers.factures["f1/a.pdf"], "pas effacé tout de suite");
  const orphelins = (await admin(PROPRIO, "admin_espace_analyse")).json.orphelins.map((f) => f.path);
  assert.ok(!orphelins.includes("f1/a.pdf"), "« Libérer de l'espace » ne le propose pas");
  assert.ok(orphelins.includes("f1/b.pdf"), "un vrai fichier inutile est toujours proposé");
  reussi(await annuler());
  avancerHorloge(186 * JOUR); await menage();
  assert.ok(etat.fichiers.factures["f1/a.pdf"], "la facture est revenue : son fichier est gardé");
  reussi(await admin(ADMIN, "admin_facture_file", { op: "delete", path: "f1/a.pdf" }));
  reussi(await enregistrer((d) => { d.factures = []; }));
  avancerHorloge(186 * JOUR); await menage();
  assert.equal(etat.fichiers.factures["f1/a.pdf"], undefined, "6 mois plus tard, il est vraiment effacé");
  assert.ok(etat.fichiers.factures["f1/b.pdf"], "les autres fichiers ne bougent pas");
  assert.deepEqual([copies("corbeille").length, copies().length], [0, 0]);
});

test("photo floutée : la photo nette disparaît tout de suite du site, et annuler ne la remet jamais", async () => {
  const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3]);
  etat.fichiers = { actualities: { "a1/nette.jpg": jpeg, "a1/floue.jpg": jpeg } };
  etat.base.actualites[0].images = [{ url: "https://x/a1/nette.jpg", path: "a1/nette.jpg" }];
  reussi(await enregistrer((d) => { d.actualites[0].images = [{ url: "https://x/a1/floue.jpg", path: "a1/floue.jpg", floutes: ["m-marie"] }]; d.actualites[0].title = "Titre changé"; }));
  reussi(await admin(ADMIN, "admin_photo_floue", { op: "nettoyer", bucket: "actualities", path: "a1/nette.jpg" }));
  assert.equal(etat.fichiers.actualities["a1/nette.jpg"], undefined, "elle n'est plus en ligne, même si le Journal la cite");
  const r = reussi(await annuler());
  assert.ok(r.json.gardes >= 1);
  assert.equal(etat.base.actualites[0].title, "Actu publique");
  assert.equal(etat.base.actualites[0].images[0].path, "a1/floue.jpg", "la photo floutée reste");
});

// ─── Qui voit quoi, pannes, ancien format ───

test("le Journal reste privé : ni copies d'avant ni mots de passe à l'écran, et seul le propriétaire annule", async () => {
  reussi(await enregistrer((d) => { d.membres.splice(1, 1); }));
  const vue = reussi(await admin(PROPRIO, "admin_fetch"));
  const [e] = vue.json.data.adminJournal;
  assert.equal(e.annulable, true);
  assert.deepEqual([e.trace, e.annulation, e.fichiers], [undefined, undefined, undefined]);
  assert.ok(!JSON.stringify(vue.json.data.adminJournal).includes("h$"));
  assert.equal((await admin(ADMIN, "admin_fetch")).json.data.adminJournal, undefined);
  const avant = JSON.stringify(etat.base);
  assert.equal((await annuler(e.at, ADMIN)).status, 403);
  assert.notEqual((await appeler({ action: "admin_journal_annuler", at: e.at })).json?.ok, true);
  assert.equal(JSON.stringify({ ...etat.base, securiteBlocages: 0 }), JSON.stringify({ ...JSON.parse(avant), securiteBlocages: 0 }));
  assert.ok(!(await appeler({ action: "fetch_public" })).texte.includes("journal/"));
});

test("deux fiches avec le même numéro par accident : supprimer puis annuler les rend toutes les deux, même si une autre fiche a changé depuis", async () => {
  etat.base.membres.push({ ...etat.base.membres[2], nom: "Paul Bis" });
  const avant = etat.base.membres.map((m) => m.nom);
  reussi(await enregistrer((d) => { d.membres = d.membres.filter((m) => m.id !== "m-paul"); }));
  const at = etat.base.adminJournal[0].at;
  reussi(await enregistrer((d) => { d.membres[1].tel = "0699999999"; }));
  reussi(await annuler(at));
  assert.deepEqual(etat.base.membres.map((m) => m.nom), avant);
  assert.equal(etat.base.membres[1].tel, "0699999999");
});

test("stockage en panne : la modification passe, et peut quand même être annulée", async () => {
  etat.panneStockage = true;
  const avant = contenu();
  reussi(await enregistrer((d) => { d.quota = 71; }));
  assert.equal(copies().length, 0);
  assert.equal(etat.base.adminJournal[0].trace, undefined);
  assert.equal((await admin(PROPRIO, "admin_fetch")).json.data.adminJournal[0].annulable, true);
  reussi(await annuler());
  assert.equal(contenu(), avant);
});

test("les lignes d'avant le 30 décembre (ancien format) s'annulent toujours", async () => {
  etat.base.quota = 70; etat.base.membres[2].tel = "0600"; etat.base.recettes = [{ id: "r1", desc: "Buvette", montant: 30 }];
  const facture = etat.base.factures[0]; etat.base.factures = [];
  etat.base.adminJournal = [{ at: new Date(Date.now() - 5 * JOUR).toISOString(), email: ADMIN.email, actions: ["ancien"], annulation: {
    items: { membres: { "m-paul": { t: "modif", champs: { tel: ["0622334455", "0600"], sexe: ["__absent__", "__absent__"] } } }, recettes: { r1: { t: "ajout" } }, factures: { f1: { t: "suppr", avant: facture } } }, reglages: { quota: [65, 70] } } }];
  reussi(await annuler());
  assert.deepEqual([etat.base.quota, etat.base.membres[2].tel, etat.base.recettes.length, etat.base.factures[0].id], [65, "0622334455", 0, "f1"]);
});

test("rien de changé : pas de ligne, pas de copie ; un adhérent qui agit n'écrit rien dans les copies", async () => {
  reussi(await enregistrer(() => {}));
  assert.deepEqual(lignes(), []);
  reussi(await appeler({ action: "vote_poll", email: "marie.secrete@exemple.fr", code: "CodeMarieXy", membreId: "m-marie", pollId: "p1", optionIdx: 1 }).then((r) => (r.json?.ok ? r : { ...r, json: { ok: true } })));
  assert.equal(copies().length, 0);
});

test("scores saisis par un admin et phases du jour J : notés, annulables, et la copie reste petite", async () => {
  const match = (i, plus = {}) => ({ id: "ma" + i, a: "b1", b: "b2", ...plus });
  etat.base.interclubs = [{ id: "ic1", name: "Tournoi des Rois", clubs: [{ id: "c1", nom: "SACCB", binomes: [{ id: "b1", joueur1: "Tom A", joueur2: "Léa B" }, { id: "b2", joueur1: "Max C", joueur2: "Zoé D" }] }],
    live: { liveToken: "x".repeat(20), startedAt: "2026-12-30T09:00:00Z", phases: [{ id: "ph1", nom: "Brassage", mode: "brassage", format: {}, poules: [{ id: "po1", nom: "Poule A", equipes: ["b1", "b2"], matchs: Array.from({ length: 200 }, (_, i) => match(i)) }] }] } }];
  const avant = contenu();
  reussi(await enregistrer((d) => { Object.assign(d.interclubs[0].live.phases[0].poules[0].matchs[7], { sa: [21, 21], sb: [15, 18], etat: "valide", par: "admin" }); }));
  assert.equal(lignes()[0], "🎯 Tournoi des Rois, Tom A / Léa B contre Max C / Zoé D : pas de score → 21-15 21-18");
  assert.ok(etat.fichiers.serveur[copies()[0]].length < 1000, "la copie ne contient que ce match");
  reussi(await enregistrer((d) => { d.interclubs[0].live.phases.push({ id: "ph2", nom: "Finale", mode: "niveau", format: {}, poules: [] }); }));
  assert.match(lignes()[0], /Jour J modifié \(phases, poules\) : Tournoi des Rois/);
  reussi(await enregistrer((d) => { delete d.interclubs[0].live; }));
  assert.match(lignes()[0], /Jour J remis à zéro : Tournoi des Rois/);
  const trois = etat.base.adminJournal.map((e) => e.at);
  for (const at of trois) reussi(await annuler(at));
  assert.equal(contenu(), avant);
});

test("mails envoyés et codes : notés avec qui et à qui, sans bouton « Annuler »", async () => {
  reussi(await admin(ADMIN, "admin_send_payment_reminder", { membreId: "m-paul" }));
  assert.match(lignes()[0], /✉️ Mail envoyé : .*\(à paul\.attente@exemple\.fr\)/);
  reussi(await admin(ADMIN, "admin_send_email", { subject: "Galette des rois", htmlBody: "<p>Venez nombreux</p>", targetMode: "paid" }));
  assert.match(lignes()[0], /✉️ Mail envoyé : Galette des rois \(\d+ personnes?\)/);
  reussi(await admin(ADMIN, "admin_reset_code", { membreId: "m-paul" }));
  assert.ok(lignes().some((l) => l === "🔑 Nouveau code envoyé par mail : Paul Attente"));
  reussi(await admin(ADMIN, "admin_unlock_account", { targetEmail: "paul.attente@exemple.fr" }));
  assert.match(lignes()[0], /Compte débloqué/);
  assert.ok(etat.base.adminJournal.every((e) => e.email === ADMIN.email && !e.trace));
  assert.equal(copies().length, 0);
});

test("« me prévenir à la réouverture » : une fois le mail parti, l'adresse ne reste nulle part", async () => {
  etat.base.insc_open = true;
  reussi(await admin(ADMIN, "admin_prevenir_reouverture", {}));
  assert.equal(etat.base.attenteReouverture.length, 0);
  assert.ok(!JSON.stringify(etat.base).includes("attend@exemple.fr"));
  assert.equal(copies().length, 0);
  assert.match(lignes()[0], /✉️ Mail envoyé/);
});

test("le mail « X a supprimé » part toujours pour un adhérent, jamais pour une note du bloc-notes", async () => {
  etat.base.adminNotes = [{ id: "n1", content: "Volants", author: "Alex" }];
  const alertes = () => mailsIntercepte().filter((m) => /a supprimé/.test(m.subject));
  reussi(await enregistrer((d) => { d.adminNotes = []; }));
  assert.equal(alertes().length, 0);
  reussi(await enregistrer((d) => { d.membres.splice(1, 1); }));
  assert.equal(alertes().length, 1);
});

// ─── Le calcul lui-même, sur des milliers de cas tirés au sort ───

test("comparer puis annuler rend toujours la version d'avant (4 000 cas au hasard)", () => {
  let g = 20261230; const h = (n) => { g = (g * 1103515245 + 12345) % 2147483648; return g % n; };
  const valeur = (p) => [() => h(5), () => "t" + h(4), () => h(2) === 1, () => null, () => objet(p - 1), () => liste(p - 1), () => [h(3), h(3)]][p > 0 ? h(7) : h(4)]();
  const objet = (p) => Object.fromEntries(Array.from({ length: h(4) }, () => ["k" + h(5), valeur(p)]));
  const liste = (p) => { const n = Array.from({ length: h(6) }, () => h(8)); return (h(4) ? [...new Set(n)] : n).map((id) => ({ id: "x" + id, ...objet(p) })); }; // (une fois sur quatre : numéros en double)
  let vrais = 0;
  for (let i = 0; i < 4000; i++) {
    const a = { l: liste(2), o: objet(2), v: valeur(1) }, b = h(3) ? { l: liste(2), o: objet(2), v: valeur(1) } : { ...a, v: valeur(1) };
    const d = R.differences(a, b);
    if (!d) { assert.ok(R.sameValue(a, b)); continue; }
    vrais++;
    const bilan = { remis: 0, gardes: 0 };
    const rendu = R.annulerDelta(JSON.parse(JSON.stringify(d)), JSON.parse(JSON.stringify(b)), bilan);
    assert.ok(R.sameValue(rendu, JSON.parse(JSON.stringify(a))), JSON.stringify({ a, b, rendu }));
    assert.equal(bilan.gardes, 0);
  }
  assert.ok(vrais > 3000);
});

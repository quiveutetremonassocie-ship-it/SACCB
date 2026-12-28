// 🧪 Tests du serveur (sécurité, sauvegarde des données, mails) — avec une fausse base, rien ne sort.
import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { demarrer, appeler, appelerAdresse, etat, mailsIntercepte } from "./outils/fauxServeur.mjs";
import { RACINE, compiler } from "./outils/compiler.mjs";
import { b64u, dechiffrerAlerte, deB64u, fauxTelephone, lireMessage } from "./outils/fauxTelephone.mjs";
import { ADMIN, SECRETS, baseDeTest, chiffrer, jourParis } from "./outils/donnees.mjs";

let serveur;
before(async () => { serveur = await demarrer(); });
beforeEach(() => { etat.base = baseDeTest(); etat.ecritures = 0; etat.ecrituresMembres = 0; etat.appelsExterieurs = []; etat.fichiers = {}; etat.mailsReussis = false; });
// Garantie globale : aucun appel n'est jamais parti vers un vrai service
after(() => { assert.ok(globalThis.fetch.name === "fauxFetch", "le réseau doit rester intercepté"); });

const source = fs.readFileSync(path.join(RACINE, "supabase/functions/public-api/index.ts"), "utf8");
const actionsAdmin = [...new Set([...source.matchAll(/action === "(admin_[a-z_]+)"/g)].map((m) => m[1]))];
// Actions sans « admin_ » dans le nom mais qui doivent être réservées (bureau, tâches automatiques, paiement)
const actionsReservees = [
  "check_reminders", "cleanup_expired", "cron_send_scheduled_drafts", "send_backup_email", "check_backup_email",
  "notify_membres", "notify_new_season", "notify_new_poll", "notify_engagement_open", "send_report_to_members",
  "cron_classement_bwf", "signaler_probleme", "sync_sheets", "mark_paid", "toggle_presentation", "clear_email_history", "delete_email_log", "interclub_save",
];

function sansSecret(texte, contexte) {
  for (const s of SECRETS) assert.ok(!texte.includes(s), `${contexte} : « ${s} » ne doit pas apparaître`);
}

// ─── Partie publique ───

test("le site public ne montre aucune donnée privée (emails, téléphones, codes, factures, journal, lien WhatsApp)", async () => {
  const r = await appeler({ action: "fetch_public" });
  assert.equal(r.status, 200);
  sansSecret(r.texte, "fetch_public");
  assert.equal(r.json.membresCount, 3);
  assert.equal(r.json.whatsappEnabled, true);
  assert.deepEqual(r.json.actualites.map((a) => a.id), ["a1"], "les actus réservées aux adhérents et les actus masquées ne sont pas publiques");
  assert.equal(r.json.actualitesReservees, 1, "on annonce seulement le nombre d'actus réservées (hors masquées)");
  assert.ok(!r.texte.includes("Réservé aux adhérents"), "le contenu des actus réservées n'est pas public");
  // Sondages et questions AG : le site ne les montre qu'aux adhérents connectés → rien pour un visiteur
  assert.deepEqual(r.json.polls, [], "le visiteur ne reçoit pas les sondages");
  assert.deepEqual(r.json.agItems, [], "le visiteur ne reçoit pas les questions AG");
  assert.equal(r.json.nbEngagementReserve, 2, "seulement le nombre (pour afficher « réservé aux adhérents »)");
  assert.ok(!r.texte.includes("Marie Secrète"), "aucun nom d'adhérent pour un visiteur");
  // Adhérente connectée : elle les reçoit, sans les votes de chacun ni les identifiants
  const m = await appeler({ action: "fetch_public", email: "marie.secrete@exemple.fr", membreId: "m-marie" });
  sansSecret(m.texte, "fetch_public adhérent");
  assert.equal(m.json.polls[0].votes, undefined, "on ne voit pas qui a voté quoi");
  assert.equal(m.json.polls[0].totalVotes, 1);
  assert.equal(m.json.agItems[0].authorMembreId, null, "aucun identifiant d'adhérent");
  assert.equal(m.json.agItems[0].authorNom, "Marie Secrète", "le nom reste affiché aux adhérents");
});

// ─── Accès admin ───

test(`les ${actionsAdmin.length} actions admin refusent quelqu'un qui n'est pas connecté`, async () => {
  assert.ok(actionsAdmin.length > 20, "liste des actions admin introuvable");
  for (const action of actionsAdmin) {
    const r = await appeler({ action });
    assert.notEqual(r.json?.ok, true, `${action} a répondu ok sans connexion`);
    sansSecret(r.texte, action);
  }
  assert.equal(etat.ecrituresMembres, 0, "aucune action non connectée ne doit modifier la base");
  assert.deepEqual(mailsIntercepte(), [], "aucun mail ne doit être préparé");
});

test("les actions admin refusent un faux code", async () => {
  for (const action of actionsAdmin) {
    const r = await appeler({ action, email: "intrus@exemple.fr", code: "mauvais", adminEmail: "intrus@exemple.fr", adminCode: "mauvais", data: { membres: [] } });
    assert.notEqual(r.json?.ok, true, `${action} a accepté un faux code`);
    sansSecret(r.texte, action);
  }
  // Seule écriture permise : la note « requête bloquée » du Journal (le compte de l'intrus est bloqué)
  const { _rev: _a, securiteBlocages: _b, ...apres } = etat.base;
  const { _rev: _c, securiteBlocages: _d, ...avant } = baseDeTest();
  assert.deepEqual(apres, avant, "les données du club n'ont pas changé");
  assert.deepEqual(mailsIntercepte(), []);
});

test("les actions réservées (tâches automatiques, envois groupés, paiements) refusent sans secret", async () => {
  for (const action of actionsReservees) {
    const r = await appeler({ action, secret: "mauvais", email: "intrus@exemple.fr", code: "mauvais" });
    sansSecret(r.texte, action);
  }
  assert.equal(etat.ecrituresMembres, 0, "la base n'a pas été modifiée");
  assert.deepEqual(mailsIntercepte(), [], "aucun mail n'a été préparé");
});

test("un admin avec le bon code accède à l'admin, sans voir les codes chiffrés ni le journal du propriétaire", async () => {
  const r = await appeler({ action: "admin_fetch", email: ADMIN.email, code: ADMIN.code });
  assert.equal(r.json?.ok, true, r.texte);
  const admin = r.json.data.membres.find((m) => m.id === "m-admin");
  assert.equal(admin.code, "", "le code chiffré est masqué");
  assert.equal(r.json.data.adminJournal, undefined, "le journal est réservé au propriétaire");
  assert.equal(r.json.data.securiteBlocages, undefined, "les requêtes bloquées sont réservées au propriétaire");
});

// ─── Ne rien perdre ───

test("enregistrer depuis l'admin garde les codes, le journal et les requêtes bloquées", async () => {
  const { json } = await appeler({ action: "admin_fetch", email: ADMIN.email, code: ADMIN.code });
  const vue = json.data;
  const modifiee = { ...structuredClone(vue), quota: 70, adminJournal: [], securiteBlocages: [] };
  const r = await appeler({ action: "admin_save", email: ADMIN.email, code: ADMIN.code, data: modifiee, base: vue });
  assert.equal(r.json?.ok, true, r.texte);
  const b = etat.base;
  assert.equal(b.quota, 70);
  assert.equal(b.membres.length, 3, "aucun adhérent perdu");
  for (const m of b.membres) assert.ok(String(m.code).length > 10, `code de ${m.nom} conservé et chiffré`);
  assert.ok(JSON.stringify(b.securiteBlocages).includes("BLOCAGE-SECRET"), "le client ne peut pas effacer les blocages");
  assert.ok(JSON.stringify(b.adminJournal).includes("JOURNAL-SECRET"), "l'ancien journal est gardé");
  assert.ok(b.adminJournal.length >= 2, "la modification est notée dans le journal");
  assert.equal(b.factures.length, 1);
});

test("deux admins qui enregistrent en même temps : aucune modification n'efface l'autre", async () => {
  const { json } = await appeler({ action: "admin_fetch", email: ADMIN.email, code: ADMIN.code });
  const vue = json.data;
  const nouveau = (id, nom) => ({ id, nom, email: id + "@exemple.fr", tel: "0600000000", code: "Code" + id, type: "Adulte", ok: true, date: "2026-10-10" });
  const a = { ...structuredClone(vue), membres: [...structuredClone(vue.membres), nouveau("m-lea", "Léa")] };
  const b = { ...structuredClone(vue), membres: [...structuredClone(vue.membres), nouveau("m-tom", "Tom")], quota: 80 };
  const [ra, rb] = await Promise.all([
    appeler({ action: "admin_save", email: ADMIN.email, code: ADMIN.code, data: a, base: vue }),
    appeler({ action: "admin_save", email: ADMIN.email, code: ADMIN.code, data: b, base: vue }),
  ]);
  assert.equal(ra.json?.ok, true, ra.texte);
  assert.equal(rb.json?.ok, true, rb.texte);
  const ids = etat.base.membres.map((m) => m.id).sort();
  assert.deepEqual(ids, ["m-admin", "m-lea", "m-marie", "m-paul", "m-tom"]);
  assert.equal(etat.base.quota, 80);
});

test("fusion des modifications : ajouts et suppressions des deux côtés conservés", () => {
  const base = { membres: [{ id: "1", nom: "A" }, { id: "2", nom: "B" }], quota: 65, titre: "x" };
  const moi = { membres: [{ id: "1", nom: "A modifié" }, { id: "2", nom: "B" }, { id: "3", nom: "C" }], quota: 65, titre: "x" };
  const eux = { membres: [{ id: "1", nom: "A" }, { id: "4", nom: "D" }], quota: 70, titre: "x" }; // 2 supprimé, 4 ajouté
  const r = serveur.merge3(base, moi, eux);
  assert.deepEqual(r.membres.map((m) => m.id).sort(), ["1", "3", "4"]);
  assert.equal(r.membres.find((m) => m.id === "1").nom, "A modifié");
  assert.equal(r.quota, 70);
});

// ─── Inscriptions et mails ───

test("une inscription enregistre l'adhérent avec un code chiffré, et le mail est préparé pour lui seul (jamais envoyé)", async () => {
  etat.base.validationInscriptions = false;
  const r = await appeler({ action: "add_membre", conditionsAcceptees: true, nom: "Nina Nouvelle", email: "nina@exemple.fr", tel: "0633445566", type: "Adulte", paymentMethod: "virement", code: "CodeNina1" });
  assert.equal(r.json?.ok, true, r.texte);
  const nina = etat.base.membres.find((m) => m.email === "nina@exemple.fr");
  assert.ok(nina, "adhérente ajoutée");
  assert.equal(nina.ok, false, "en attente de paiement");
  assert.ok(!JSON.stringify(nina).includes("CodeNina1"), "le code n'est jamais stocké en clair");
  assert.equal(etat.base.membres.length, 4, "les autres adhérents sont toujours là");
  for (const mail of mailsIntercepte()) {
    const dest = JSON.stringify(mail.to ?? mail);
    assert.ok(dest.includes("nina@exemple.fr") || !dest.includes("@exemple.fr"), "le mail ne part qu'à la nouvelle adhérente");
    sansSecret(JSON.stringify(mail), "mail d'inscription");
  }
});

test("on ne peut pas réinscrire par-dessus un adhérent déjà à jour", async () => {
  const r = await appeler({ action: "add_membre", conditionsAcceptees: true, nom: "Faux Marie", email: "marie.secrete@exemple.fr", tel: "0600000000", type: "Adulte", code: "Pirate123" });
  assert.notEqual(r.json?.ok, true);
  assert.equal(etat.base.membres.find((m) => m.id === "m-marie").code, "CodeMarieXy", "le code de Marie n'a pas changé");
});

// ─── Protection contre les rafales de requêtes ───

test("trop de requêtes depuis la même adresse sont bloquées", async () => {
  const statuts = [];
  for (let i = 0; i < 130; i++) statuts.push((await appeler({ action: "check_session" }, "203.0.113.9")).status);
  assert.ok(statuts.includes(429), "le blocage doit se déclencher");
  assert.ok(statuts.slice(0, 100).every((s) => s !== 429), "une utilisation normale n'est pas bloquée");
});

test("adresse du visiteur : celle de Cloudflare compte, un X-Forwarded-For inventé ou changeant ne permet pas d'échapper au blocage", async () => {
  // Même visiteur (cf-connecting-ip), X-Forwarded-For différent à chaque fois : il doit quand même être bloqué
  const statuts = [];
  for (let i = 0; i < 130; i++) statuts.push((await appeler({ action: "check_session" }, `198.51.${i}.1, 198.51.${i}.2`, { "cf-connecting-ip": "203.0.113.77" })).status);
  assert.ok(statuts.includes(429), "blocage malgré l'adresse inventée");
  // Deux visiteurs différents derrière la même passerelle (dernier élément commun) ne se bloquent pas l'un l'autre
  const autre = await appeler({ action: "check_session" }, "198.51.200.9, 35.34.105.20", { "cf-connecting-ip": "203.0.113.78" });
  assert.notEqual(autre.status, 429, "un autre visiteur n'est pas bloqué");
  const src = fs.readFileSync(path.join(RACINE, "supabase/functions/public-api/index.ts"), "utf8").split(/\r?\n/).filter((l) => !/^\s*\/\//.test(l)).join("\n");
  assert.equal((src.match(/headers\.get\("x-forwarded-for"\)/g) || []).length, 1, "l'adresse n'est lue qu'à un seul endroit (ipClient)");
  assert.ok(!/true-client-ip|headers\.get\("forwarded"\)/i.test(src), "jamais d'en-tête que le visiteur peut inventer");
});

test("CORS : seul saccb.fr (et l'ordinateur de développement) peut lire les réponses depuis un navigateur", async () => {
  const origine = async (o) => (await appeler({ action: "fetch_public" }, undefined, o ? { origin: o } : {})).entetes.get("access-control-allow-origin");
  assert.equal(await origine("https://saccb.fr"), "https://saccb.fr");
  assert.equal(await origine("https://www.saccb.fr"), "https://www.saccb.fr");
  assert.equal(await origine("http://localhost:3000"), "http://localhost:3000");
  assert.equal(await origine("https://site-pirate.example"), "https://saccb.fr", "un autre site ne peut pas lire la réponse");
  assert.equal(await origine("https://saccb.fr.pirate.example"), "https://saccb.fr");
  assert.equal(await origine(null), "https://saccb.fr", "appel sans navigateur : réponse normale");
  const r = await appeler({ action: "fetch_public" }, undefined, { origin: "https://site-pirate.example" });
  assert.equal(r.status, 200, "les appels sans navigateur (tâches, sauvegarde) marchent toujours");
});

// ─── ✏️ Coordonnées changées par l'adhérent ───

test("un adhérent change son mail et son téléphone : c'est noté sur sa fiche, rien d'autre ne bouge, aucun mail", async () => {
  const lu = await appeler({ action: "member_contact", email: "marie.secrete@exemple.fr", code: "CodeMarieXy", membreId: "m-marie" });
  assert.equal(lu.json?.ok, true, lu.texte);
  assert.equal(lu.json.tel, "0611223344");
  const r = await appeler({ action: "member_contact", email: "marie.secrete@exemple.fr", code: "CodeMarieXy", membreId: "m-marie", newEmail: "marie.nouvelle@exemple.fr", newTel: "0699887766" });
  assert.equal(r.json?.ok, true, r.texte);
  const marie = etat.base.membres.find((m) => m.id === "m-marie");
  assert.equal(marie.email, "marie.nouvelle@exemple.fr");
  assert.equal(marie.tel, "0699887766");
  assert.deepEqual(marie.coordonneesModifiees.map((c) => [c.champ, c.avant, c.apres]).sort(), [["email", "marie.secrete@exemple.fr", "marie.nouvelle@exemple.fr"], ["tel", "0611223344", "0699887766"]]);
  assert.equal(etat.base.membres.length, 3);
  assert.equal(etat.base.membres.find((m) => m.id === "m-paul").email, "paul.attente@exemple.fr");
  assert.deepEqual(mailsIntercepte(), []);
  // Elle se connecte ensuite avec sa nouvelle adresse
  const actusAdh = await appeler({ action: "fetch_private_actualites", email: "marie.nouvelle@exemple.fr", code: "CodeMarieXy", membreId: "m-marie" });
  assert.deepEqual(actusAdh.json.actualites.map((a) => a.id), ["a2"], "un adhérent ne voit pas les actus masquées");
  const apres = await appeler({ action: "member_contact", email: "marie.nouvelle@exemple.fr", code: "CodeMarieXy", membreId: "m-marie" });
  assert.equal(apres.json?.ok, true, apres.texte);
});

test("changer les coordonnées est refusé avec un faux code, vers l'adresse d'un autre adhérent, ou pour une adresse admin", async () => {
  const faux = await appeler({ action: "member_contact", email: "paul.attente@exemple.fr", code: "mauvais", newTel: "0600000009" });
  assert.notEqual(faux.json?.ok, true);
  const pris = await appeler({ action: "member_contact", email: "marie.secrete@exemple.fr", code: "CodeMarieXy", membreId: "m-marie", newEmail: "paul.attente@exemple.fr" });
  assert.notEqual(pris.json?.ok, true);
  const admin = await appeler({ action: "member_contact", email: ADMIN.email, code: ADMIN.code, membreId: "m-admin", newEmail: "autre@exemple.fr" });
  assert.notEqual(admin.json?.ok, true);
  const invalide = await appeler({ action: "member_contact", email: "marie.secrete@exemple.fr", code: "CodeMarieXy", membreId: "m-marie", newTel: "abc" });
  assert.notEqual(invalide.json?.ok, true);
  assert.equal(etat.ecrituresMembres, 0, "rien n'a été enregistré");
});

// ─── 👀 Dernière visite (propriétaire seul) ───

test("la visite d'un adhérent est notée (le jour seulement), visible par le propriétaire seul et impossible à effacer", async () => {
  const r = await appeler({ action: "check_session", email: "marie.secrete@exemple.fr", membreId: "m-marie" });
  assert.equal(r.json?.ok, true, r.texte);
  const jour = etat.base.membres.find((m) => m.id === "m-marie").vuLe;
  assert.match(jour, /^\d{4}-\d{2}-\d{2}$/, "seulement le jour, sans heure");
  const ecritures = etat.ecrituresMembres;
  await appeler({ action: "check_session", email: "marie.secrete@exemple.fr", membreId: "m-marie" });
  assert.equal(etat.ecrituresMembres, ecritures, "une seule écriture par jour");
  // Un admin qui n'est pas le propriétaire ne voit pas les visites
  const vue = (await appeler({ action: "admin_fetch", email: ADMIN.email, code: ADMIN.code })).json.data;
  assert.ok(!JSON.stringify(vue).includes('"vuLe"'), "visites cachées aux autres admins");
  // … et en enregistrant, il ne les efface pas
  const s = await appeler({ action: "admin_save", email: ADMIN.email, code: ADMIN.code, data: { ...structuredClone(vue), quota: 66 }, base: vue });
  assert.equal(s.json?.ok, true, s.texte);
  assert.equal(etat.base.membres.find((m) => m.id === "m-marie").vuLe, jour);
  // Le propriétaire, lui, les voit
  etat.base.adminEmails.push("gabin.binay@gmail.com");
  etat.base.adminCredentials.push({ email: "gabin.binay@gmail.com", code: "CodeProprio" });
  const proprio = (await appeler({ action: "admin_fetch", email: "gabin.binay@gmail.com", code: "CodeProprio" })).json;
  assert.equal(proprio?.ok, true);
  assert.equal(proprio.data.membres.find((m) => m.id === "m-marie").vuLe, jour);
});

// ─── 🎓 Adulte / étudiant au renouvellement ───

test("au renouvellement, un adhérent pas encore payé peut passer d'étudiant à adulte (noté pour le bureau) ; impossible une fois payé", async () => {
  const r = await appeler({ action: "member_set_type", email: "paul.attente@exemple.fr", code: "CodePaul", membreId: "m-paul", type: "Adulte" });
  assert.equal(r.json?.ok, true, r.texte);
  const paul = etat.base.membres.find((m) => m.id === "m-paul");
  assert.equal(paul.type, "Adulte");
  assert.deepEqual([paul.coordonneesModifiees[0].champ, paul.coordonneesModifiees[0].avant, paul.coordonneesModifiees[0].apres], ["type", "Etudiant", "Adulte"]);
  const ecritures = etat.ecrituresMembres;
  const paye = await appeler({ action: "member_set_type", email: "marie.secrete@exemple.fr", code: "CodeMarieXy", membreId: "m-marie", type: "Etudiant" });
  assert.notEqual(paye.json?.ok, true, "déjà payé : on ne change plus de tarif soi-même");
  const faux = await appeler({ action: "member_set_type", email: "paul.attente@exemple.fr", code: "mauvais", membreId: "m-paul", type: "Etudiant" });
  assert.notEqual(faux.json?.ok, true);
  assert.equal(etat.ecrituresMembres, ecritures);
  assert.equal(etat.base.membres.find((m) => m.id === "m-marie").type, "Adulte");
});

// ─── 💶 Tarif adulte remisé (demande → accord ou refus du bureau) ───

const sujets = () => mailsIntercepte().map((m) => `${m.subject} → ${JSON.stringify(m.to)} :: ${m.htmlContent || m.html || ""}`);

test("inscription avec demande de tarif remisé : en attente, le bureau est prévenu, puis l'accord envoie le lien pour payer", async () => {
  etat.base.validationInscriptions = false;
  const r = await appeler({ action: "add_membre", conditionsAcceptees: true, nom: "Rémi Remise", email: "remi@exemple.fr", tel: "0644556677", type: "Adulte", paymentMethod: "online", code: "CodeRemi1", remiseDemandee: true });
  assert.equal(r.json?.ok, true, r.texte);
  const remi = etat.base.membres.find((m) => m.email === "remi@exemple.fr");
  assert.equal(remi.type, "Adulte");
  assert.equal(remi.remise.statut, "demandee");
  assert.equal(remi.remise.saison, "2026-2027");
  assert.ok(sujets().some((s) => s.includes("Demande de tarif adulte remisé") && !s.includes("remi@exemple.fr\"]")), "le bureau reçoit la demande");
  // Le bureau accepte
  etat.appelsExterieurs = [];
  const d = await appeler({ action: "admin_remise_decision", adminEmail: ADMIN.email, adminCode: ADMIN.code, membreId: remi.id, accepter: true });
  assert.equal(d.json?.ok, true, d.texte);
  assert.equal(etat.base.membres.find((m) => m.id === remi.id).remise.statut, "acceptee");
  const mail = sujets().find((s) => s.includes("remi@exemple.fr") && s.startsWith("🎉 Tarif adulte remisé accepté"));
  assert.ok(mail && mail.includes("accepté par le bureau du SACCB") && mail.includes("tarif-etudiant"), "mail vert avec le lien de paiement");
  // Son espace affiche le tarif remisé et le bon lien
  const s = await appeler({ action: "check_session", email: "remi@exemple.fr", membreId: remi.id });
  assert.equal(s.json.adherent.remise, "acceptee");
  assert.equal(s.json.adherent.montantPaye, 30);
  assert.match(s.json.adherent.lienRemise, /tarif-etudiant/);
});

test("refus du tarif remisé : un nouvel inscrit doit refaire son inscription, un ancien adhérent choisit dans son espace", async () => {
  etat.base.validationInscriptions = false;
  await appeler({ action: "add_membre", conditionsAcceptees: true, nom: "Nouveau Refus", email: "nouveau@exemple.fr", tel: "0655667788", type: "Adulte", code: "CodeNouv1", remiseDemandee: true });
  const nouveau = etat.base.membres.find((m) => m.email === "nouveau@exemple.fr");
  etat.appelsExterieurs = [];
  await appeler({ action: "admin_remise_decision", adminEmail: ADMIN.email, adminCode: ADMIN.code, membreId: nouveau.id, accepter: false });
  const m1 = sujets().find((s) => s.includes("nouveau@exemple.fr") && s.startsWith("Tarif adulte remisé refusé"));
  assert.ok(m1 && m1.includes("refusé par le bureau du SACCB") && m1.includes("refaire ton inscription"), m1);
  // Ancien adhérent (Paul) au renouvellement
  const r = await appeler({ action: "member_set_type", email: "paul.attente@exemple.fr", code: "CodePaul", membreId: "m-paul", type: "AdulteRemise" });
  assert.equal(r.json?.remise, "demandee", r.texte);
  assert.equal(etat.base.membres.find((m) => m.id === "m-paul").type, "Adulte");
  etat.appelsExterieurs = [];
  await appeler({ action: "admin_remise_decision", adminEmail: ADMIN.email, adminCode: ADMIN.code, membreId: "m-paul", accepter: false });
  const m2 = sujets().find((s) => s.includes("paul.attente@exemple.fr") && s.startsWith("Tarif adulte remisé refusé"));
  assert.ok(m2 && m2.includes("refusé") && m2.includes("espace adhérent"), m2);
  assert.equal(etat.base.membres.find((m) => m.id === "m-paul").remise.statut, "refusee");
});

// ─── 📜 CGU + CGV + confidentialité : acceptées et prouvées ───

test("inscription : refusée sans accepter CGU, CGV et confidentialité ; sinon la date est notée pour la saison", async () => {
  etat.base.validationInscriptions = false;
  const fiche = { action: "add_membre", nom: "Nina Nouvelle", email: "nina@exemple.fr", tel: "0633445566", type: "Adulte", paymentMethod: "virement", code: "CodeNina1" };
  const avant = etat.base.membres.length;
  for (const v of [undefined, false, "oui"]) {
    const refus = await appeler({ ...fiche, conditionsAcceptees: v });
    assert.equal(refus.json?.ok, false, String(v));
    assert.match(refus.json.reason, /CGV/);
  }
  assert.equal(etat.base.membres.length, avant, "rien n'est créé sans acceptation");
  const r = await appeler({ ...fiche, conditionsAcceptees: true });
  assert.equal(r.json?.ok, true, r.texte);
  const c = etat.base.membres.find((m) => m.email === "nina@exemple.fr").conditionsAcceptees;
  assert.equal(c.saison, "2026-2027");
  assert.equal(c.origine, "inscription");
  assert.match(c.textes, /CGU, CGV/);
  // Règlement intérieur publié : cité dans la preuve, avec l'adresse du PDF accepté
  etat.base.clubRulesPdfUrl = "https://stockage.exemple/reglement-2026.pdf";
  await appeler({ ...fiche, nom: "Léo Nouveau", email: "leo.nouveau@exemple.fr", conditionsAcceptees: true });
  const l = etat.base.membres.find((m) => m.email === "leo.nouveau@exemple.fr").conditionsAcceptees;
  assert.match(l.textes, /règlement intérieur/);
  assert.equal(l.reglement, "https://stockage.exemple/reglement-2026.pdf");
  assert.ok(Math.abs(Date.now() - new Date(c.le).getTime()) < 60_000, "date du serveur");
});

test("renouvellement : pas de confirmation sans accepter les conditions ; une acceptation d'une autre saison ne compte pas", async () => {
  const paul = () => etat.base.membres.find((m) => m.id === "m-paul");
  const base = { action: "member_contact", email: "paul.attente@exemple.fr", code: "CodePaul", membreId: "m-paul" };
  const refus = await appeler({ ...base, confirmer: true });
  assert.equal(refus.json?.ok, false);
  assert.match(refus.json.reason, /CGV/);
  assert.equal(paul().infosConfirmees, undefined);
  // infos déjà confirmées avant la mise en place de la case, ou conditions d'une saison passée : on redemande
  paul().infosConfirmees = { saison: "2026-2027", le: "2026-09-01T10:00:00Z" };
  assert.equal((await appeler(base)).json.infosConfirmees, false);
  paul().conditionsAcceptees = { saison: "2025-2026", le: "2025-09-01T10:00:00Z", origine: "inscription", textes: "CGU, CGV" };
  assert.equal((await appeler(base)).json.infosConfirmees, false);
  const r = await appeler({ ...base, confirmer: true, conditionsAcceptees: true });
  assert.equal(r.json?.infosConfirmees, true, r.texte);
  assert.equal(paul().conditionsAcceptees.saison, "2026-2027");
  assert.equal(paul().conditionsAcceptees.origine, "renouvellement");
});

test("preuve d'acceptation des CGV : un enregistrement admin ne peut ni l'effacer ni l'inventer", async () => {
  const marie = etat.base.membres.find((m) => m.id === "m-marie");
  marie.conditionsAcceptees = { saison: "2026-2027", le: "2026-09-02T10:00:00Z", origine: "inscription", textes: "CGU, CGV" };
  const lu = (await appeler({ action: "admin_fetch", email: ADMIN.email, code: ADMIN.code })).json;
  const db = structuredClone(lu.data);
  delete db.membres.find((m) => m.id === "m-marie").conditionsAcceptees;
  db.membres.find((m) => m.id === "m-paul").conditionsAcceptees = { saison: "2026-2027", le: "2026-01-01T00:00:00Z" };
  const r = await appeler({ action: "admin_save", email: ADMIN.email, code: ADMIN.code, data: db, base: lu.data });
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal(etat.base.membres.find((m) => m.id === "m-marie").conditionsAcceptees.le, "2026-09-02T10:00:00Z");
  assert.equal(etat.base.membres.find((m) => m.id === "m-paul").conditionsAcceptees, undefined);
});

test("bandeau de l'espace adhérent : visible si payé sans acceptation, un clic suffit, seulement pour sa propre fiche", async () => {
  const session = { email: "marie.secrete@exemple.fr", membreId: "m-marie", code: "CodeMarieXy" };
  const marie = () => etat.base.membres.find((m) => m.id === "m-marie");
  const bandeau = async (s) => (await appeler({ action: "check_session", ...s })).json.adherent?.conditionsAFaire;
  assert.equal(await bandeau(session), true);
  assert.equal(await bandeau({ email: "paul.attente@exemple.fr", membreId: "m-paul" }), false, "pas payé : case du renouvellement");

  assert.equal((await appeler({ action: "accepter_conditions", ...session })).json.ok, false, "sans accepter");
  assert.equal((await appeler({ action: "accepter_conditions", ...session, membreId: "m-paul", conditionsAcceptees: true })).json.ok, false, "fiche d'un autre");
  assert.equal((await appeler({ action: "accepter_conditions", ...session, jeton: "faux.jeton", conditionsAcceptees: true })).json.ok, false, "faux jeton");
  assert.equal(marie().conditionsAcceptees, undefined);
  assert.equal(etat.base.membres.find((m) => m.id === "m-paul").conditionsAcceptees, undefined);

  const mails = mailsIntercepte().length;
  assert.equal((await appeler({ action: "accepter_conditions", ...session, conditionsAcceptees: true })).json.ok, true);
  assert.equal(marie().conditionsAcceptees.saison, "2026-2027");
  assert.equal(marie().conditionsAcceptees.origine, "espace");
  assert.equal(mailsIntercepte().length, mails, "aucun mail");
  assert.equal(await bandeau(session), false, "ne revient plus");

  marie().conditionsAcceptees.le = "2026-12-20T10:00:00Z";
  await appeler({ action: "accepter_conditions", ...session, conditionsAcceptees: true });
  assert.equal(marie().conditionsAcceptees.le, "2026-12-20T10:00:00Z", "la première date est gardée");
  marie().conditionsAcceptees.saison = "2025-2026";
  assert.equal(await bandeau(session), true, "nouvelle saison : on redemande");
});

// ─── ✅ Confirmation des informations au renouvellement ───

test("au renouvellement, l'adhérent revoit ses informations, peut corriger son nom, et sa confirmation est notée pour la saison", async () => {
  const lu = await appeler({ action: "member_contact", email: "paul.attente@exemple.fr", code: "CodePaul", membreId: "m-paul" });
  assert.equal(lu.json?.nom, "Paul Attente");
  assert.equal(lu.json?.infosConfirmees, false);
  const r = await appeler({ action: "member_contact", email: "paul.attente@exemple.fr", code: "CodePaul", membreId: "m-paul", newNom: "Paul Attente-Martin", newEmail: "paul.attente@exemple.fr", newTel: "0622334455", confirmer: true, conditionsAcceptees: true });
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal(r.json.infosConfirmees, true);
  const paul = etat.base.membres.find((m) => m.id === "m-paul");
  assert.equal(paul.nom, "Paul Attente-Martin");
  assert.equal(paul.infosConfirmees.saison, "2026-2027");
  assert.deepEqual(paul.coordonneesModifiees.map((c) => c.champ), ["nom"], "seul le nom a changé (le mail et le téléphone identiques ne sont pas notés)");
  const s = await appeler({ action: "check_session", email: "paul.attente@exemple.fr", membreId: "m-paul" });
  assert.equal(s.json.adherent.infosConfirmees, true);
  assert.deepEqual(mailsIntercepte(), []);
});

// ─── 🏆 Rappel tournoi : un seul, 5 jours avant la fin des inscriptions ───

test("rappels tournois : un seul mail, 5 jours avant la date limite (rien à 30, 15 ou 1 jour)", async () => {
  const dans = jourParis;
  etat.base.membres.find((m) => m.id === "m-marie").newsOptIn = true;
  etat.base.config_tournois = [30, 15, 5, 1].map((n) => ({ id: "t" + n, name: "Tournoi J-" + n, dateLimit: dans(n) }));
  const r = await appeler({ action: "check_reminders", heure: 10, secret: "secret-taches-test" });
  assert.notEqual(r.status, 401, r.texte);
  const sujetsT = [...new Set(mailsIntercepte().map((m) => String(m.subject)).filter((s) => s.includes("Tournoi J-")))];
  assert.deepEqual([...new Set(sujetsT.map((s) => s.match(/Tournoi J-\d+/)[0]))], ["Tournoi J-5"], sujetsT.join(" | "));
});

// ─── 🗃️ Tournois passés rangés dans les archives 3 jours après leur date ───

const enFrancais = (iso) => iso.split("-").reverse().join("/");
const tacheDuJour = () => appeler({ action: "cleanup_expired", secret: "secret-taches-test" });

test("archivage automatique : 3 jours après la date, avec binômes et résultats, sans rien perdre ni envoyer de mail", async () => {
  etat.base.config_tournois = [
    { id: "t3", name: "Passé 3 jours", date: enFrancais(jourParis(-3)), dateLimit: jourParis(-10) },
    { id: "t9", name: "Passé 9 jours", date: jourParis(-9) },
    { id: "t2", name: "Passé 2 jours", date: jourParis(-2) },
    { id: "t0", name: "Aujourd'hui", date: jourParis(0) },
    { id: "tf", name: "À venir", date: enFrancais(jourParis(20)) },
    { id: "tx", name: "Date illisible", date: "un samedi de mars" },
    { id: "tr", name: "Remis par le bureau", date: jourParis(-40), archiveAuto: false },
  ];
  etat.base.inscrits_tournoi = etat.base.config_tournois.map((t) => ({ id: "i-" + t.id, tournoiId: t.id, joueurs: "Marie Secrète / Alex Admin", resultat: "2/12" }));
  etat.base.archives = [
    { y1: 2025, y2: 2026, membresCount: 40, config_tournois: [{ id: "vieux", name: "Vieux" }], inscrits_tournoi: [] },
    { y1: 2026, y2: 2027, membresCount: 2, config_tournois: [{ id: "main", name: "Archivé à la main" }], inscrits_tournoi: [{ id: "i-main", tournoiId: "main", joueurs: "A / B" }], factures: [{ id: "gardee" }] },
  ];
  const r = await tacheDuJour();
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal(r.json.tournoisArchives, 2);
  assert.deepEqual(etat.base.config_tournois.map((t) => t.id), ["t2", "t0", "tf", "tx", "tr"]);
  assert.deepEqual(etat.base.inscrits_tournoi.map((i) => i.id), ["i-t2", "i-t0", "i-tf", "i-tx", "i-tr"]);
  const [ancienne, saison] = etat.base.archives;
  assert.equal(etat.base.archives.length, 2);
  assert.deepEqual(ancienne.config_tournois.map((t) => t.id), ["vieux"], "les autres saisons ne bougent pas");
  assert.deepEqual(saison.config_tournois.map((t) => t.id), ["main", "t3", "t9"]);
  assert.deepEqual(saison.inscrits_tournoi.map((i) => i.id), ["i-main", "i-t3", "i-t9"]);
  assert.equal(saison.inscrits_tournoi[1].resultat, "2/12", "les résultats suivent");
  assert.deepEqual(saison.factures, [{ id: "gardee" }], "le reste de l'archive est gardé");
  assert.ok(JSON.stringify(etat.base.adminJournal[0]).includes("Passé 3 jours"), "noté au journal");
  assert.equal(etat.base.membres.length, 3, "aucun adhérent touché");
  assert.deepEqual(mailsIntercepte(), [], "aucun mail");
  // Le lendemain : plus rien à faire, rien en double
  const avant = JSON.stringify(etat.base.archives);
  assert.equal((await tacheDuJour()).json.tournoisArchives, 0);
  assert.equal(JSON.stringify(etat.base.archives), avant);
});

test("archivage automatique : crée l'archive de la saison si elle n'existe pas, et remplace un tournoi corrigé après coup", async () => {
  const tournoi = { id: "ic-1", name: "Interne", date: jourParis(-5) };
  etat.base.config_tournois = [tournoi];
  etat.base.inscrits_tournoi = [{ id: "ic-1-a", tournoiId: "ic-1", joueurs: "A / B", resultat: "2/4" }];
  delete etat.base.archives;
  await tacheDuJour();
  assert.equal(etat.base.archives.length, 1);
  assert.deepEqual([etat.base.archives[0].y1, etat.base.archives[0].y2, etat.base.archives[0].membresCount], [2026, 2027, 2]);
  etat.base.config_tournois = [tournoi];
  etat.base.inscrits_tournoi = [{ id: "ic-1-a", tournoiId: "ic-1", joueurs: "A / B", resultat: "1/4" }];
  await tacheDuJour();
  assert.equal(etat.base.archives[0].config_tournois.length, 1, "pas de doublon");
  assert.deepEqual(etat.base.archives[0].inscrits_tournoi.map((i) => i.resultat), ["1/4"], "le résultat corrigé gagne");
});

test("archivage automatique : impossible à lancer sans le secret", async () => {
  etat.base.config_tournois = [{ id: "t9", name: "Passé", date: jourParis(-9) }];
  for (const secret of [undefined, "", "faux"]) assert.equal((await appeler({ action: "cleanup_expired", secret })).status, 401);
  assert.equal(etat.base.config_tournois.length, 1);
});

test("un admin qui modifie une archive pendant l'archivage automatique ne fait perdre aucun tournoi", async () => {
  etat.base.config_tournois = [{ id: "t9", name: "Passé", date: jourParis(-9) }];
  etat.base.inscrits_tournoi = [{ id: "i9", tournoiId: "t9", joueurs: "A / B", resultat: "1/8" }];
  etat.base.archives = [{ y1: 2026, y2: 2027, membresCount: 2, config_tournois: [{ id: "main", name: "Ancien nom" }], inscrits_tournoi: [] }];
  const vue = (await appeler({ action: "admin_fetch", email: ADMIN.email, code: ADMIN.code })).json.data; // page ouverte avant
  assert.equal((await tacheDuJour()).json.tournoisArchives, 1);
  const modif = structuredClone(vue);
  modif.archives[0].config_tournois[0].name = "Nom corrigé";
  const r = await appeler({ action: "admin_save", email: ADMIN.email, code: ADMIN.code, data: modif, base: vue });
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal(etat.base.archives.length, 1);
  assert.deepEqual(etat.base.archives[0].config_tournois.map((t) => t.name).sort(), ["Nom corrigé", "Passé"]);
  assert.deepEqual(etat.base.archives[0].inscrits_tournoi.map((i) => i.id), ["i9"]);
  assert.deepEqual(etat.base.config_tournois, []);
});

// ─── 🔒 Sécurité renforcée (audit du 2026-11-07) ───

test("deviner un code est bloqué : après 5 codes faux, même sur des actions différentes, le compte est verrouillé", async () => {
  etat.base.membres.push({ id: "m-lea", nom: "Léa Verrou", email: "lea.verrou@exemple.fr", tel: "0677889900", code: "CodeLea9", type: "Adulte", ok: true, date: "2026-09-04" });
  const faux = { email: "lea.verrou@exemple.fr", code: "0000", membreId: "m-lea" };
  for (const action of ["fetch_my_votes", "vote_poll", "update_news_optin", "member_contact", "fetch_private_actualites"]) {
    const r = await appeler({ action, ...faux, pollId: "p1", optionIdx: 0, newsOptIn: true });
    assert.notEqual(r.json?.ok, true, action);
  }
  const bon = await appeler({ action: "member_contact", email: "lea.verrou@exemple.fr", code: "CodeLea9", membreId: "m-lea" });
  assert.notEqual(bon.json?.ok, true, "même le bon code est refusé pendant le blocage");
});

test("les codes trop faciles sont refusés à l'inscription", async () => {
  for (const code of ["1234", "0000", "azerty", "abcd", "nina"]) {
    const r = await appeler({ action: "add_membre", conditionsAcceptees: true, nom: "Nina Test", email: "nina@exemple.fr", tel: "0633445566", type: "Adulte", code });
    assert.notEqual(r.json?.ok, true, code);
  }
  assert.equal(etat.base.membres.length, 3);
});

test("paiement HelloAsso : un montant trop faible ou un autre formulaire valide l'adhésion mais lève une alerte pour le bureau", async () => {
  const paul = etat.base.membres.find((m) => m.id === "m-paul");
  paul.type = "Adulte";
  const h = { "x-helloasso-secret": "secret-helloasso-test" };
  const r = await appeler({ eventType: "Order", data: { payer: { email: "paul.attente@exemple.fr" }, amount: { total: 3000 }, formSlug: "tarif-etudiant" } }, undefined, h);
  assert.equal(r.json?.ok, true, r.texte);
  const p = etat.base.membres.find((m) => m.id === "m-paul");
  assert.equal(p.ok, true, "adhésion validée (on ne bloque pas l'adhérent)");
  assert.equal(p.paiementAlerte.motif, "montant");
  assert.equal(p.paiementAlerte.recu, 30);
  assert.equal(p.paiementAlerte.attendu, 50);
  assert.equal(p.montantPaye, 30, "la compta voit le vrai montant");
  // Faux webhook (mauvais secret) : rien ne bouge
  etat.base = baseDeTest();
  const pirate = await appeler({ eventType: "Order", data: { payer: { email: "paul.attente@exemple.fr" }, amount: { total: 5000 } } }, undefined, { "x-helloasso-secret": "pirate" });
  assert.notEqual(pirate.json?.ok, true);
  assert.equal(etat.base.membres.find((m) => m.id === "m-paul").ok, false);
  // Bon montant mais formulaire inconnu (don…) : alerte « formulaire »
  await appeler({ eventType: "Order", data: { payer: { email: "paul.attente@exemple.fr" }, amount: { total: 3000 }, formSlug: "don-libre" } }, undefined, h);
  assert.equal(etat.base.membres.find((m) => m.id === "m-paul").paiementAlerte?.motif, "formulaire");
});

test("statistiques de visite : un robot ne peut pas remplir la base de pages inventées", async () => {
  for (let i = 0; i < 90; i++) await appeler({ action: "track_view", path: "/page-inventee-" + i + "-" + "x".repeat(20), referrer: "https://site" + i + ".exemple" });
  const jour = etat.base.analyticsDaily.at(-1);
  assert.ok(Object.keys(jour.paths).length <= 61, "pages plafonnées");
  assert.ok(Object.keys(jour.refs).length <= 41, "sites d'origine plafonnés");
  await appeler({ action: "track_view", path: "/<script>alert(1)</script>" });
  assert.ok(!JSON.stringify(etat.base.analyticsDaily).includes("<script>"));
});

test("les anciens codes en clair sont chiffrés à l'ouverture de l'admin, et l'adhérent se connecte toujours", async () => {
  const a = await appeler({ action: "admin_fetch", email: ADMIN.email, code: ADMIN.code });
  assert.equal(a.json?.ok, true, a.texte);
  const marie = etat.base.membres.find((m) => m.id === "m-marie");
  assert.match(marie.code, /^p2\$/, "code chiffré");
  const login = await appeler({ action: "member_contact", email: "marie.secrete@exemple.fr", code: "CodeMarieXy", membreId: "m-marie" });
  assert.equal(login.json?.ok, true, "Marie se connecte toujours avec son code");
});

// ─── T-shirts : tailles séparées Homme / Femme ───

test("t-shirts : un adhérent ne voit que les tailles de son sexe (si connu) et ne peut pas commander une taille réservée à l'autre", async () => {
  // Marie est une adhérente à jour → on la marque "F" dans la base
  etat.base.membres.find((m) => m.id === "m-marie").sexe = "F";
  etat.base.tshirtOpen = true;
  etat.base.tshirtSizesH = ["M", "L", "XL", "XXL"];
  etat.base.tshirtSizesF = ["XS", "S", "M"];

  // Le serveur renvoie les deux listes + le sexe de la fiche
  const vue = await appeler({ action: "tshirt_my_order", email: "marie.secrete@exemple.fr", code: "CodeMarieXy", membreId: "m-marie" });
  assert.equal(vue.json?.ok, true, vue.texte);
  assert.equal(vue.json.membreSexe, "F");
  assert.deepEqual(vue.json.sizesH, ["M", "L", "XL", "XXL"]);
  assert.deepEqual(vue.json.sizesF, ["XS", "S", "M"]);

  // Elle peut commander une taille femme (XS)
  const ok = await appeler({ action: "tshirt_order", email: "marie.secrete@exemple.fr", code: "CodeMarieXy", membreId: "m-marie", taille: "XS" });
  assert.equal(ok.json?.ok, true, ok.texte);
  const commande = etat.base.tshirtOrders.find((o) => o.membreId === "m-marie");
  assert.equal(commande.taille, "XS");
  assert.equal(commande.sexe, "F", "le sexe est enregistré sur la commande, à partir de la fiche");

  // Elle ne peut PAS commander une taille réservée aux hommes (XXL)
  const refuse = await appeler({ action: "tshirt_order", email: "marie.secrete@exemple.fr", code: "CodeMarieXy", membreId: "m-marie", taille: "XXL" });
  assert.notEqual(refuse.json?.ok, true, "une taille réservée aux hommes ne doit pas être acceptée pour une adhérente");
});

test("t-shirts : si le sexe n'est pas connu sur la fiche, on le demande au moment de la commande et il est validé contre les tailles", async () => {
  // Paul n'a pas de sexe sur sa fiche (et n'est pas à jour → on le passe à jour pour le test)
  const paul = etat.base.membres.find((m) => m.id === "m-paul");
  paul.sexe = undefined;
  paul.ok = true;
  etat.base.tshirtOpen = true;
  etat.base.tshirtSizesH = ["M", "L", "XL"];
  etat.base.tshirtSizesF = ["XS", "S"];

  // Côté serveur : membreSexe est bien null et l'union des tailles est renvoyée
  const vue = await appeler({ action: "tshirt_my_order", email: "paul.attente@exemple.fr", code: "CodePaul", membreId: "m-paul" });
  assert.equal(vue.json?.ok, true, vue.texte);
  assert.equal(vue.json.membreSexe, null);
  assert.deepEqual(vue.json.sizesAll, ["XS", "S", "M", "L", "XL"]);

  // Sans sexe envoyé par le client, une taille femme est refusée pour Paul (l'union ne suffit pas, le serveur attend un sexe)
  const sansSexe = await appeler({ action: "tshirt_order", email: "paul.attente@exemple.fr", code: "CodePaul", membreId: "m-paul", taille: "L" });
  // L sans sexe : la liste de secours est "l'union" mais la validation côté client est sur une taille valide. Ici L est dans les 2 unions → accepté sans sexe, l'ordre est créé sans sexe.
  // → On vérifie plutôt le cas où Paul envoie sexe: "H" et choisit XS (taille femme uniquement) → refusé.
  assert.equal(sansSexe.json?.ok, true, "L est dans l'union H+F, donc accepté sans sexe (compat ascendante)");

  const hAvecTailleF = await appeler({ action: "tshirt_order", email: "paul.attente@exemple.fr", code: "CodePaul", membreId: "m-paul", taille: "XS", sexe: "H" });
  assert.notEqual(hAvecTailleF.json?.ok, true, "XS n'est que pour les femmes : refusé quand Paul se déclare Homme");

  const hAvecTailleH = await appeler({ action: "tshirt_order", email: "paul.attente@exemple.fr", code: "CodePaul", membreId: "m-paul", taille: "M", sexe: "H" });
  assert.equal(hAvecTailleH.json?.ok, true, "M est bien dans les tailles hommes");
  const commande = etat.base.tshirtOrders.find((o) => o.membreId === "m-paul");
  assert.equal(commande.sexe, "H", "le sexe envoyé par le client est bien enregistré");
});

test("t-shirts : la fiche membre fait foi sur le sexe — un adhérent ne peut pas se faire passer pour l'autre sexe via le client", async () => {
  // Marie est "F" sur sa fiche : même si elle envoie sexe: "H" dans la commande, c'est "F" qui compte
  etat.base.membres.find((m) => m.id === "m-marie").sexe = "F";
  etat.base.tshirtOpen = true;
  etat.base.tshirtSizesH = ["XXL"];
  etat.base.tshirtSizesF = ["XS", "S"];

  const r = await appeler({ action: "tshirt_order", email: "marie.secrete@exemple.fr", code: "CodeMarieXy", membreId: "m-marie", taille: "XXL", sexe: "H" });
  assert.notEqual(r.json?.ok, true, "le sexe envoyé par le client ne doit pas court-circuiter le sexe de la fiche");
});

test("t-shirts : une commande payée ne peut plus être modifiée par l'adhérent, il envoie une demande au bureau", async () => {
  const marie = { email: "marie.secrete@exemple.fr", code: "CodeMarieXy", membreId: "m-marie" };
  etat.base.membres.find((m) => m.id === "m-marie").sexe = "F";
  etat.base.tshirtOpen = true;
  etat.base.tshirtSizesF = ["XS", "S", "M"];
  const cree = await appeler({ action: "tshirt_order", ...marie, taille: "S" });
  assert.equal(cree.json?.ok, true, cree.texte);
  const cmd = () => etat.base.tshirtOrders.find((x) => x.membreId === "m-marie");
  // tant qu'elle n'est pas payée, elle peut la changer
  assert.equal((await appeler({ action: "tshirt_order", ...marie, taille: "M" })).json?.ok, true);
  cmd().paid = true;
  const bloque = await appeler({ action: "tshirt_order", ...marie, taille: "XS" });
  assert.equal(bloque.status, 403);
  assert.equal(cmd().taille, "M", "la taille ne change pas une fois payée");
  assert.equal(cmd().paid, true);
  // demande de changement
  assert.notEqual((await appeler({ action: "tshirt_demande_changement", ...marie, message: "" })).json?.ok, true, "message vide refusé");
  assert.notEqual((await appeler({ action: "tshirt_demande_changement", ...marie, code: "mauvais", message: "taille XS svp" })).json?.ok, true, "faux code refusé");
  const d = await appeler({ action: "tshirt_demande_changement", ...marie, message: "Je voudrais un XS" });
  assert.equal(d.json?.ok, true, d.texte);
  assert.equal(cmd().demande.statut, "en_attente");
  assert.equal(cmd().demande.texte, "Je voudrais un XS");
  const vue = await appeler({ action: "tshirt_my_order", ...marie });
  assert.equal(vue.json.order.demande.statut, "en_attente", "elle voit sa demande");
});

test("t-shirts : le bureau ajoute une commande pour un adhérent, même commandes fermées ; pas de doublon, pas de mail, lecture seule et intrus refusés", async () => {
  etat.base.tshirtOpen = false;
  etat.base.tshirtColors = ["Bleu", "Blanc"];
  etat.base.tshirtOrders = [{ id: "ts0", membreId: "m-admin", prenom: "Alex", nom: "Admin", taille: "L", sexe: "H", createdAt: "2026-11-01T00:00:00Z", paid: true }];
  etat.base.membres.find((m) => m.id === "m-marie").sexe = "F";
  etat.base.adminEmails = [ADMIN.email, { email: "lecteur@exemple.fr", readOnly: true }];
  etat.base.adminCredentials = [...(etat.base.adminCredentials ?? []), { email: "lecteur@exemple.fr", code: "CodeLecteur7", readOnly: true }];
  const ajouter = (x, qui = ADMIN.email, code = ADMIN.code) => appeler({ action: "admin_tshirt_ajouter", adminEmail: qui, adminCode: code, membreId: "m-marie", taille: "S", couleur: "Bleu", ...x });
  for (const [quoi, r] of [
    ["intrus", await ajouter({}, "intrus@exemple.fr", "x")],
    ["lecture seule", await ajouter({}, "lecteur@exemple.fr", "CodeLecteur7")],
    ["adhérent inconnu", await ajouter({ membreId: "m-inconnu" })],
    ["taille inconnue", await ajouter({ taille: "XXXXL" })],
    ["couleur absente", await ajouter({ couleur: "" })],
    ["coupe inconnue", await ajouter({ membreId: "m-paul" })],
    ["déjà une commande", await ajouter({ membreId: "m-admin", sexe: "H" })],
  ]) assert.notEqual(r.json?.ok, true, quoi);
  assert.equal(etat.base.tshirtOrders.length, 1, "rien n'a été ajouté");
  const ok = await ajouter({ sexe: "H", nomFloque: "MARIE-CHRISTINE", paid: true });
  assert.equal(ok.json?.ok, true, ok.texte);
  assert.equal((await ajouter({})).json?.ok, false, "pas deux commandes pour la même personne");
  const [ancienne, o] = etat.base.tshirtOrders;
  assert.equal(etat.base.tshirtOrders.length, 2);
  assert.equal(ancienne.id, "ts0", "les autres commandes ne bougent pas");
  assert.deepEqual([o.membreId, o.prenom, o.nom, o.taille, o.sexe, o.couleur, o.nomFloque, o.paid, o.saison], ["m-marie", "Marie", "Secrète", "S", "F", "Bleu", "MARIE-CHRIST", true, "2026-2027"], "la fiche fait foi pour la coupe");
  assert.equal((await ajouter({ membreId: "m-paul", sexe: "H" })).json?.ok, true);
  assert.equal(etat.base.tshirtOrders[2].paid, undefined, "non payée par défaut");
  assert.ok(etat.base.adminJournal.some((j) => j.actions.some((a) => /ajoutée pour Marie/.test(a))), "noté au journal");
  // L'adhérente retrouve sa commande dans son espace
  const vue = await appeler({ action: "tshirt_my_order", email: "marie.secrete@exemple.fr", code: "CodeMarieXy", membreId: "m-marie" });
  assert.equal(vue.json?.order?.taille, "S");
  assert.deepEqual(mailsIntercepte(), [], "aucun mail");
});

test("t-shirts : le bureau modifie une commande payée et répond à la demande ; lecture seule et intrus refusés", async () => {
  etat.base.tshirtOrders = [{ id: "ts1", membreId: "m-marie", prenom: "Marie", nom: "Secrète", taille: "M", sexe: "F", createdAt: "2026-11-01T00:00:00Z", paid: true,
    demande: { texte: "XS svp", le: "2026-12-01T00:00:00Z", statut: "en_attente" } }];
  const intrus = await appeler({ action: "admin_tshirt_modifier", adminEmail: "intrus@exemple.fr", adminCode: "x", orderId: "ts1", taille: "XS" });
  assert.notEqual(intrus.json?.ok, true);
  etat.base.adminEmails = [ADMIN.email, { email: "lecteur@exemple.fr", readOnly: true }];
  etat.base.adminCredentials = [...(etat.base.adminCredentials ?? []), { email: "lecteur@exemple.fr", code: "CodeLecteur7", readOnly: true }];
  const lecteur = await appeler({ action: "admin_tshirt_modifier", adminEmail: "lecteur@exemple.fr", adminCode: "CodeLecteur7", orderId: "ts1", taille: "XS" });
  assert.notEqual(lecteur.json?.ok, true);
  assert.equal(etat.base.tshirtOrders[0].taille, "M");
  const ok = await appeler({ action: "admin_tshirt_modifier", adminEmail: ADMIN.email, adminCode: ADMIN.code, orderId: "ts1", taille: "XS", statut: "acceptee", reponse: "C'est fait" });
  assert.equal(ok.json?.ok, true, ok.texte);
  const o = etat.base.tshirtOrders[0];
  assert.equal(o.taille, "XS");
  assert.equal(o.paid, true, "le paiement est conservé");
  assert.equal(o.demande.statut, "acceptee");
  assert.equal(o.demande.reponse, "C'est fait");
  assert.ok(etat.base.adminJournal.some((j) => j.actions.some((a) => /T-shirt de Marie/.test(a))), "noté dans le journal");
  const tailleInconnue = await appeler({ action: "admin_tshirt_modifier", adminEmail: ADMIN.email, adminCode: ADMIN.code, orderId: "ts1", taille: "XXXXL" });
  assert.notEqual(tailleInconnue.json?.ok, true);
  assert.deepEqual(mailsIntercepte(), [], "aucun mail envoyé");
});


// ─── 💾 Sauvegarde complète (base + fichiers), envoyée au fil de l'eau ───

test("sauvegarde complète : tous les fichiers sont copiés à l'octet près, la base est entière, et la sauvegarde est notée au journal", async () => {
  const octets = (n, graine) => Uint8Array.from({ length: n }, (_, i) => (i * 31 + graine) % 256);
  etat.fichiers = {
    actualities: { "1775/photo-a.jpg": octets(300_001, 1), "1776/photo-b.jpg": octets(98_305, 2) },
    reports: { "reglement.pdf": octets(1, 3), "tshirt/catalogue.pdf": octets(250_000, 4) },
    factures: { "f1/facture.pdf": octets(12_345, 5) },
  };
  const r = await appeler({ action: "admin_export_backup", adminEmail: ADMIN.email, adminCode: ADMIN.code });
  assert.equal(r.status, 200);
  assert.equal(r.json?.ok, true, r.texte.slice(0, 300));
  const d = r.json.data;
  assert.equal(d.membres.length, 3, "la base est entière");
  assert.equal(d._fichiers.nombre, 5);
  assert.deepEqual(d._fichiers.nonCopies, []);
  for (const f of d._fichiers.fichiers) {
    const attendu = etat.fichiers[f.bucket][f.path];
    const recu = Uint8Array.from(Buffer.from(f.base64, "base64"));
    assert.equal(recu.length, attendu.length, f.path);
    assert.ok(recu.every((v, i) => v === attendu[i]), `contenu identique : ${f.path}`);
  }
  assert.ok(etat.base.lastBackupExport, "sauvegarde notée (date dans le Journal)");
  // Sans fichiers : réponse classique
  const s = await appeler({ action: "admin_export_backup", adminEmail: ADMIN.email, adminCode: ADMIN.code, sansFichiers: true });
  assert.equal(s.json?.ok, true);
  assert.equal(s.json.data._fichiers, undefined);
});

// ─── 🔒 Droits des admins vérifiés par le serveur (lecture seule, sections) ───

test("un admin en lecture seule peut consulter mais rien modifier, même en appelant le serveur directement", async () => {
  etat.base.adminEmails = [ADMIN.email, { email: "lecteur@exemple.fr", readOnly: true }];
  etat.base.adminCredentials.push({ email: "lecteur@exemple.fr", code: "CodeLecteur7", readOnly: true });
  const vue = await appeler({ action: "admin_fetch", email: "lecteur@exemple.fr", code: "CodeLecteur7" });
  assert.equal(vue.json?.ok, true, vue.texte);
  assert.equal(vue.json.readOnly, true);
  const s = await appeler({ action: "admin_save", email: "lecteur@exemple.fr", code: "CodeLecteur7", data: { ...vue.json.data, quota: 1 }, base: vue.json.data });
  assert.notEqual(s.json?.ok, true, "enregistrement refusé");
  const t = await appeler({ action: "admin_set_tshirt", adminEmail: "lecteur@exemple.fr", adminCode: "CodeLecteur7", open: true });
  assert.notEqual(t.json?.ok, true, "action d'écriture refusée");
  assert.notEqual(etat.base.tshirtOpen, true, "commandes t-shirts pas ouvertes");
  assert.equal(etat.base.quota, 65);
});

test("un admin limité à certaines sections ne peut pas toucher aux adhérents ni aux paramètres, mais peut modifier sa section", async () => {
  etat.base.adminEmails = [ADMIN.email, { email: "redac@exemple.fr", readOnly: false, permissions: ["actualites"] }];
  etat.base.adminCredentials.push({ email: "redac@exemple.fr", code: "CodeRedac7" });
  const vue = (await appeler({ action: "admin_fetch", email: "redac@exemple.fr", code: "CodeRedac7" })).json.data;
  const ok = await appeler({ action: "admin_save", email: "redac@exemple.fr", code: "CodeRedac7", data: { ...structuredClone(vue), actualites: [...vue.actualites, { id: "a3", title: "Nouvelle", description: "x" }] }, base: vue });
  assert.equal(ok.json?.ok, true, ok.texte);
  assert.equal(etat.base.actualites.length, 5);
  const vue2 = (await appeler({ action: "admin_fetch", email: "redac@exemple.fr", code: "CodeRedac7" })).json.data;
  const k = await appeler({ action: "admin_save", email: "redac@exemple.fr", code: "CodeRedac7", data: { ...structuredClone(vue2), membres: vue2.membres.slice(1), quota: 2 }, base: vue2 });
  assert.notEqual(k.json?.ok, true, "suppression d'adhérent et quota refusés");
  assert.equal(etat.base.membres.length, 3);
  assert.equal(etat.base.quota, 65);
});

test("autres recettes : réservées aux admins qui ont la comptabilité, et jamais montrées au public", async () => {
  etat.base.adminEmails = [ADMIN.email, { email: "redac@exemple.fr", readOnly: false, permissions: ["actualites"] }];
  etat.base.adminCredentials.push({ email: "redac@exemple.fr", code: "CodeRedac7" });
  const recette = { id: "r1", date: "21/12/2026", desc: "RECETTE-SECRETE", montant: 30 };
  const vue = (await appeler({ action: "admin_fetch", email: "redac@exemple.fr", code: "CodeRedac7" })).json.data;
  const k = await appeler({ action: "admin_save", email: "redac@exemple.fr", code: "CodeRedac7", data: { ...structuredClone(vue), recettes: [recette] }, base: vue });
  assert.notEqual(k.json?.ok, true, "refusé sans la comptabilité");
  assert.equal(etat.base.recettes, undefined);
  const vueAdmin = (await appeler({ action: "admin_fetch", email: ADMIN.email, code: ADMIN.code })).json.data;
  const ok = await appeler({ action: "admin_save", email: ADMIN.email, code: ADMIN.code, data: { ...structuredClone(vueAdmin), recettes: [recette] }, base: vueAdmin });
  assert.equal(ok.json?.ok, true, ok.texte);
  assert.deepEqual(etat.base.recettes, [recette]);
  assert.ok(JSON.stringify(etat.base.adminJournal[0]).includes("RECETTE-SECRETE"), "notée au journal");
  etat.base.archives = [{ y1: 2025, y2: 2026, membresCount: 1, config_tournois: [], inscrits_tournoi: [], recettes: [recette] }];
  for (const q of [{ action: "fetch_public" }, { action: "fetch_public", email: "marie.secrete@exemple.fr", membreId: "m-marie" }]) {
    assert.ok(!(await appeler(q)).texte.includes("RECETTE-SECRETE"), "jamais sur le site");
  }
});

test("la sauvegarde complète est refusée aux admins en lecture seule ou limités à certaines sections", async () => {
  etat.base.adminEmails = [ADMIN.email, { email: "lecteur@exemple.fr", readOnly: true }, { email: "redac@exemple.fr", permissions: ["actualites"] }];
  etat.base.adminCredentials.push({ email: "lecteur@exemple.fr", code: "CodeLecteur7", readOnly: true }, { email: "redac@exemple.fr", code: "CodeRedac7" });
  for (const [e, c] of [["lecteur@exemple.fr", "CodeLecteur7"], ["redac@exemple.fr", "CodeRedac7"]]) {
    const r = await appeler({ action: "admin_export_backup", adminEmail: e, adminCode: c, sansFichiers: true });
    assert.notEqual(r.json?.ok, true, e);
    assert.ok(!r.texte.includes("h$seltest$"), "aucun code chiffré ne sort");
  }
  const ok = await appeler({ action: "admin_export_backup", adminEmail: ADMIN.email, adminCode: ADMIN.code, sansFichiers: true });
  assert.equal(ok.json?.ok, true, "l'admin complet (script de nuit) garde sa sauvegarde");
});

// ─── 🚨 Verrou d'urgence de l'administration ───

const PROPRIO = { email: "gabin.binay@gmail.com", code: "CodeProprio" };
function ajouterProprietaire() {
  etat.base.adminEmails.push(PROPRIO.email);
  etat.base.adminCredentials.push({ email: PROPRIO.email, code: PROPRIO.code });
}

test("verrou d'urgence : seul le propriétaire peut le poser, et il est noté dans le journal", async () => {
  ajouterProprietaire();
  const refuse = await appeler({ action: "admin_verrou_admin", email: ADMIN.email, code: ADMIN.code, actif: true });
  assert.notEqual(refuse.json?.ok, true, "un autre admin ne peut pas verrouiller");
  assert.equal(etat.base.verrouAdmin, undefined);
  const inconnu = await appeler({ action: "admin_verrou_admin", email: "intrus@exemple.fr", code: "mauvais", actif: true });
  assert.notEqual(inconnu.json?.ok, true);
  assert.equal(etat.base.verrouAdmin, undefined);

  const ok = await appeler({ action: "admin_verrou_admin", email: PROPRIO.email, code: PROPRIO.code, actif: true });
  assert.equal(ok.json?.ok, true, ok.texte);
  assert.equal(etat.base.verrouAdmin.actif, true);
  assert.equal(etat.base.verrouAdmin.par, PROPRIO.email);
  assert.ok(etat.base.adminJournal[0].actions[0].includes("Verrou d'urgence ACTIVÉ"));
  assert.deepEqual(mailsIntercepte(), [], "aucun mail n'est préparé");
});

test("verrou d'urgence actif : les autres admins sont coupés partout (lecture, écriture, actions, connexion), le propriétaire et le public non", async () => {
  ajouterProprietaire();
  etat.base.require2FA = true;
  etat.base.tfaTrusted = [{ email: PROPRIO.email, token: "appareil-du-proprietaire", expires: Date.now() + 86_400_000 * 5 }];
  await appeler({ action: "admin_verrou_admin", email: PROPRIO.email, code: PROPRIO.code, actif: true, trustToken: "appareil-du-proprietaire" });
  assert.equal(etat.base.verrouAdmin.actif, true);
  const ecritures = etat.ecrituresMembres;
  const membresAvant = JSON.stringify(etat.base.membres);

  // Lecture, écriture et actions admin : refusées avec le motif « verrou »
  const lecture = await appeler({ action: "admin_fetch", email: ADMIN.email, code: ADMIN.code });
  assert.equal(lecture.status, 403);
  assert.equal(lecture.json?.verrouAdmin, true);
  sansSecret(lecture.texte, "admin_fetch verrouillé");
  const ecriture = await appeler({ action: "admin_save", email: ADMIN.email, code: ADMIN.code, data: { ...structuredClone(etat.base), quota: 99 } });
  assert.equal(ecriture.json?.verrouAdmin, true);
  assert.notEqual(etat.base.quota, 99);
  for (const action of ["admin_drafts_list", "admin_list_locked_accounts", "admin_export_backup"]) {
    const r = await appeler({ action, email: ADMIN.email, code: ADMIN.code, adminEmail: ADMIN.email, adminCode: ADMIN.code });
    assert.equal(r.json?.verrouAdmin, true, `${action} doit être refusée pendant le verrou`);
  }
  // Un compte admin sans fiche adhérent ne se connecte plus (et aucun code de connexion n'est envoyé)
  const sansFiche = await appeler({ action: "verify_membre", email: "bureau.secret@exemple.fr", code: "CodeBureau" });
  assert.notEqual(sansFiche.json?.ok, true);
  assert.equal(sansFiche.json?.verrouAdmin, true);
  // Un inconnu avec un faux code n'apprend pas que le verrou existe
  const inconnu = await appeler({ action: "admin_fetch", email: "intrus@exemple.fr", code: "mauvais" });
  assert.equal(inconnu.json?.verrouAdmin, undefined);
  assert.equal(etat.ecrituresMembres, ecritures, "rien n'a été modifié pendant les refus");
  assert.equal(JSON.stringify(etat.base.membres), membresAvant);
  // Un adhérent qui est aussi admin entre comme simple adhérent
  // (placé après le contrôle « rien n'a changé » : toute connexion re-chiffre un ancien code, c'est normal)
  const aussiAdherent = await appeler({ action: "verify_membre", email: ADMIN.email, code: ADMIN.code });
  assert.equal(aussiAdherent.json?.ok, true, aussiAdherent.texte);
  assert.equal(aussiAdherent.json.isAdmin, false);
  assert.equal(aussiAdherent.json.adminVerrouille, true);
  assert.deepEqual(mailsIntercepte(), [], "pas de code de connexion envoyé pendant le verrou");

  // Le propriétaire garde l'accès
  const proprio = await appeler({ action: "admin_fetch", email: PROPRIO.email, code: PROPRIO.code, trustToken: "appareil-du-proprietaire" });
  assert.equal(proprio.json?.ok, true, proprio.texte);
  assert.equal(proprio.json.data.verrouAdmin.actif, true);
  // Le site public et l'espace adhérent continuent de marcher
  const pub = await appeler({ action: "fetch_public" });
  assert.equal(pub.status, 200);
  assert.ok(!pub.texte.includes("verrouAdmin"), "le verrou n'apparaît pas sur la partie publique");
  const adherent = await appeler({ action: "member_contact", email: "marie.secrete@exemple.fr", code: "CodeMarieXy", membreId: "m-marie" });
  assert.equal(adherent.json?.ok, true);
});

test("verrou d'urgence : ni une sauvegarde d'écran ni une restauration ne peuvent le retirer ; seul le propriétaire le lève", async () => {
  ajouterProprietaire();
  await appeler({ action: "admin_verrou_admin", email: PROPRIO.email, code: PROPRIO.code, actif: true });
  // Le propriétaire enregistre une copie de la base sans le verrou : il reste en place
  const vue = (await appeler({ action: "admin_fetch", email: PROPRIO.email, code: PROPRIO.code })).json.data;
  const sansVerrou = { ...structuredClone(vue), quota: 70 };
  delete sansVerrou.verrouAdmin;
  const s = await appeler({ action: "admin_save", email: PROPRIO.email, code: PROPRIO.code, data: sansVerrou, base: vue });
  assert.equal(s.json?.ok, true, s.texte);
  assert.equal(etat.base.quota, 70, "ses autres changements passent");
  assert.equal(etat.base.verrouAdmin?.actif, true, "le verrou reste actif");
  // Une restauration depuis une vieille sauvegarde (sans verrou) ne le retire pas non plus
  const vieille = structuredClone(etat.base);
  delete vieille.verrouAdmin;
  const rest = await appeler({ action: "admin_import_backup", email: PROPRIO.email, code: PROPRIO.code, backupData: vieille, confirmRestore: true });
  assert.equal(rest.json?.ok, true, rest.texte);
  assert.equal(etat.base.verrouAdmin?.actif, true, "le verrou survit à une restauration");
  // Un autre admin ne peut pas le lever
  const tentative = await appeler({ action: "admin_verrou_admin", email: ADMIN.email, code: ADMIN.code, actif: false });
  assert.notEqual(tentative.json?.ok, true);
  assert.equal(etat.base.verrouAdmin?.actif, true);
  // Le propriétaire le lève : les autres admins reviennent
  const leve = await appeler({ action: "admin_verrou_admin", email: PROPRIO.email, code: PROPRIO.code, actif: false });
  assert.equal(leve.json?.ok, true, leve.texte);
  assert.equal(etat.base.verrouAdmin, undefined);
  const retour = await appeler({ action: "admin_fetch", email: ADMIN.email, code: ADMIN.code });
  assert.equal(retour.json?.ok, true, "l'admin peut de nouveau se connecter");
});

// ─── 🔔 Alerte de connexion sur le compte du propriétaire ───

test("alerte de connexion : le propriétaire reçoit un mail (à lui seul) à chaque connexion admin sur son compte ; rien pour les autres ni pour un code faux ; l'adresse est masquée", async () => {
  ajouterProprietaire();
  etat.base.membres.push({ id: "m-proprio", nom: "Gabin Proprio", email: PROPRIO.email, tel: "0600000009", code: chiffrer("CodeMembreProprio"), type: "Adulte", ok: true, date: "2026-09-01" });
  const alertes = () => mailsIntercepte().filter((m) => JSON.stringify(m).includes("Connexion à ton compte admin"));

  // Code faux sur son compte : aucune alerte
  await appeler({ action: "verify_membre", email: PROPRIO.email, code: "mauvais" });
  assert.equal(alertes().length, 0, "pas d'alerte pour un code faux");
  // Un autre admin se connecte : aucune alerte
  const autre = await appeler({ action: "verify_membre", email: ADMIN.email, code: ADMIN.code });
  assert.equal(autre.json?.isAdmin, true, autre.texte);
  assert.equal(alertes().length, 0, "la connexion d'un autre admin ne déclenche pas d'alerte");

  // Connexion du propriétaire (compte admin) : une alerte, à lui seul, adresse masquée, aucun code dedans
  const co = await appeler({ action: "verify_membre", email: PROPRIO.email, code: PROPRIO.code }, "203.0.113.45");
  assert.equal(co.json?.isAdmin, true, co.texte);
  const recues = alertes();
  assert.ok(recues.length > 0, "une alerte est préparée");
  const texte = JSON.stringify(recues);
  assert.ok(texte.includes(PROPRIO.email), "elle part au propriétaire");
  assert.ok(!texte.includes("intrus@") && !texte.includes(ADMIN.email), "elle ne part à personne d'autre");
  assert.ok(texte.includes("203.0.113.x"), "l'adresse est partielle");
  assert.ok(!texte.includes("203.0.113.45"), "l'adresse complète n'apparaît pas");
  assert.ok(!texte.includes(PROPRIO.code) && !texte.includes("CodeMembreProprio"), "aucun code dans le mail");

  // Même alerte par l'autre chemin de connexion (son code d'adhérent)
  etat.appelsExterieurs = [];
  const parFiche = await appeler({ action: "verify_membre", email: PROPRIO.email, code: "CodeMembreProprio" });
  assert.equal(parFiche.json?.isAdmin, true, parFiche.texte);
  assert.ok(alertes().length > 0, "alerte aussi quand il entre avec son code d'adhérent");

  // Ses heures de connexion ne se retrouvent pas dans l'historique des mails visible par les autres admins
  assert.ok(!JSON.stringify(etat.base).includes("Connexion à ton compte admin"), "pas enregistrée dans l'historique des mails");
});

test("alerte de connexion : pas de nouveau mail dans les 5 minutes du même appareil ; un autre appareil ou une autre adresse prévient tout de suite", async () => {
  ajouterProprietaire();
  etat.base.membres.push({ id: "m-proprio", nom: "Gabin Proprio", email: PROPRIO.email, tel: "0600000009", code: chiffrer("CodeMembreProprio"), type: "Adulte", ok: true, date: "2026-09-01" });
  const co = async (ip, appareil, code = PROPRIO.code) => {
    etat.appelsExterieurs = [];
    const r = await appeler({ action: "verify_membre", email: PROPRIO.email, code }, ip, { "user-agent": appareil });
    assert.equal(r.json?.isAdmin, true, r.texte);
    return mailsIntercepte().filter((m) => JSON.stringify(m).includes("Connexion à ton compte admin")).length;
  };
  etat.mailsReussis = false;
  assert.ok(await co("203.0.113.45", "iPhone") > 0);
  assert.ok(await co("203.0.113.45", "iPhone") > 0, "mail pas parti (panne) : la connexion suivante réessaie");
  etat.mailsReussis = true;
  assert.equal(await co("203.0.113.45", "iPhone"), 1);
  assert.equal(await co("203.0.113.45", "iPhone"), 0, "reconnecté tout de suite");
  assert.equal(await co("203.0.113.45", "iPhone", "CodeMembreProprio"), 0, "par l'autre chemin aussi");
  assert.equal(await co("203.0.113.45", "Ordinateur"), 1, "autre appareil");
  assert.equal(await co("203.0.113.46", "iPhone"), 1, "autre adresse");
  assert.equal(await co("203.0.113.45", "iPhone"), 0, "le premier appareil reste connu");
  assert.equal(etat.base.adminLoginLog.filter((x) => x.email === PROPRIO.email).length, 8, "le journal garde toutes les connexions");
  // Les cinq minutes comptent depuis le mail, pas depuis la dernière connexion
  for (const x of etat.base.alertesConnexion) x.at = new Date(Date.parse(x.at) - 5 * 60_000).toISOString();
  assert.equal(await co("203.0.113.45", "iPhone"), 1, "cinq minutes plus tard");
  assert.equal(etat.base.alertesConnexion.length, 1, "les vieilles marques s'effacent");
  // Personne ne voit ces marques, et un admin ne peut pas en fabriquer pour rester discret
  const vue = (await appeler({ action: "admin_fetch", email: ADMIN.email, code: ADMIN.code })).json.data;
  assert.equal(vue.alertesConnexion, undefined);
  await appeler({ action: "admin_save", email: ADMIN.email, code: ADMIN.code, base: vue, data: { ...structuredClone(vue), quota: 71, alertesConnexion: [{ empreinte: "x", at: new Date().toISOString() }] } });
  assert.equal(etat.base.quota, 71);
  assert.ok(!JSON.stringify(etat.base.alertesConnexion).includes('"x"'));
  etat.mailsReussis = false;
});

// ─── 🔗 Liens suspects et 🚫 expéditeurs bloqués du formulaire de contact ───

const POURRIEL = { name: "Alexis Felten", email: "alexis.felten2391@probox.my.id", message: "Quels tarifs d'inscription ? Voir https://unpartage.online/fr/asso/saccb" };
const contact = (extra = {}) => appeler({ action: "contact", ...POURRIEL, ...extra });
async function bloquerViaAdmin(liste, qui = ADMIN) {
  const vue = (await appeler({ action: "admin_fetch", email: qui.email, code: qui.code })).json.data;
  return appeler({ action: "admin_save", email: qui.email, code: qui.code, data: { ...structuredClone(vue), contactBloques: liste }, base: vue });
}

test("contact : un message avec un lien est gardé tel quel, marqué suspect, et le lien est désactivé dans le mail d'alerte", async () => {
  etat.mailsReussis = true;
  const r = await contact();
  assert.equal(r.json?.ok, true, r.texte);
  const stocke = etat.base.contactMessages.at(-1);
  assert.equal(stocke.lienSuspect, true, "le message est marqué suspect");
  assert.ok(stocke.message.includes("https://unpartage.online/fr/asso/saccb"), "rien n'est perdu : le message d'origine est intact");
  const mails = JSON.stringify(mailsIntercepte());
  assert.ok(mails.includes("Message suspect (lien)"), "le sujet du mail prévient");
  assert.ok(mails.includes("hxxps://unpartage[.]online/fr/asso/saccb"), "le lien est désactivé dans le mail");
  assert.ok(!mails.includes("https://unpartage.online"), "aucun lien cliquable dans le mail");
  // Un lien écrit sans « http » est repéré aussi
  etat.appelsExterieurs = [];
  await contact({ message: "Bonjour, regardez unpartage.online/fr ce week-end" });
  assert.ok(etat.base.contactMessages.at(-1).lienSuspect, "domaine sans http repéré");
  assert.ok(!JSON.stringify(mailsIntercepte()).includes("unpartage.online/fr"));
});

test("contact : un message normal reste normal (ni badge, ni sujet d'alerte)", async () => {
  etat.mailsReussis = true;
  const r = await contact({ message: "Bonjour, à quelle heure commence l'entraînement du mardi ? Merci, Léa (saccb.fr)" });
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal(etat.base.contactMessages.at(-1).lienSuspect, undefined);
  const mails = JSON.stringify(mailsIntercepte());
  assert.ok(mails.includes("Message de Alexis Felten via saccb.fr"));
  assert.ok(!mails.includes("suspect"));
});

test("contact : une adresse bloquée est ignorée (rien d'enregistré, aucun mail), les autres passent, et on peut débloquer", async () => {
  etat.mailsReussis = true;
  const b = await bloquerViaAdmin([POURRIEL.email.toUpperCase()]);
  assert.equal(b.json?.ok, true, b.texte);
  assert.deepEqual(etat.base.contactBloques, [POURRIEL.email], "adresse enregistrée en minuscules");
  const avant = etat.base.contactMessages?.length ?? 0;
  const r = await contact();
  assert.equal(r.json?.ok, true, "le robot croit que ça a marché");
  assert.equal(etat.base.contactMessages?.length ?? 0, avant, "rien n'est enregistré");
  assert.deepEqual(mailsIntercepte(), [], "aucun mail n'est envoyé");
  // Une autre adresse du même domaine passe encore (seule l'adresse exacte est bloquée)
  const autre = await contact({ email: "alexis.felten9892@probox.my.id" });
  assert.equal(autre.json?.ok, true);
  assert.equal(etat.base.contactMessages.at(-1).email, "alexis.felten9892@probox.my.id");
  // Débloquer : le message est de nouveau reçu
  await bloquerViaAdmin([]);
  const apres = etat.base.contactMessages.length;
  await contact();
  assert.equal(etat.base.contactMessages.length, apres + 1);
});

test("contact : bloquer un domaine coupe toutes ses adresses, mais jamais un domaine de messagerie répandu (gmail…)", async () => {
  etat.mailsReussis = true;
  const b = await bloquerViaAdmin(["@probox.my.id", "@gmail.com", "pas une adresse", "@orange.fr"]);
  assert.equal(b.json?.ok, true, b.texte);
  assert.deepEqual(etat.base.contactBloques, ["@probox.my.id"], "gmail, orange et les entrées invalides sont refusés par le serveur");
  const avant = etat.base.contactMessages?.length ?? 0;
  await contact();
  await contact({ email: "autre.numero7777@probox.my.id" });
  assert.equal(etat.base.contactMessages?.length ?? 0, avant, "toutes les adresses du domaine sont ignorées");
  // Un adhérent avec un compte gmail écrit normalement
  const g = await contact({ name: "Léa Martin", email: "lea.martin@gmail.com", message: "Bonjour, une question sur les horaires." });
  assert.equal(g.json?.ok, true);
  assert.equal(etat.base.contactMessages.at(-1).email, "lea.martin@gmail.com");
});

test("contact : seuls les admins du courrier peuvent bloquer un expéditeur", async () => {
  etat.base.adminEmails = [ADMIN.email, { email: "redac@exemple.fr", permissions: ["actualites"] }, { email: "courrier@exemple.fr", permissions: ["emailing"] }];
  etat.base.adminCredentials.push({ email: "redac@exemple.fr", code: "CodeRedac7" }, { email: "courrier@exemple.fr", code: "CodeCourrier7" });
  const refuse = await bloquerViaAdmin([POURRIEL.email], { email: "redac@exemple.fr", code: "CodeRedac7" });
  assert.notEqual(refuse.json?.ok, true, "un rédacteur d'actus ne peut pas bloquer");
  assert.equal(etat.base.contactBloques, undefined);
  const ok = await bloquerViaAdmin([POURRIEL.email], { email: "courrier@exemple.fr", code: "CodeCourrier7" });
  assert.equal(ok.json?.ok, true, ok.texte);
  assert.deepEqual(etat.base.contactBloques, [POURRIEL.email]);
  assert.ok(JSON.stringify(etat.base.adminJournal).includes("expéditeurs bloqués"), "le blocage est noté dans le Journal");
  // La liste n'est jamais visible sur la partie publique
  const pub = await appeler({ action: "fetch_public" });
  assert.ok(!pub.texte.includes("probox"), "liste des bloqués absente du site public");
});

// ─── 🫥 Floutage des photos d'actualités ───

test("floutage : l'original part dans le stockage privé, seule la photo floutée est publique, et rien n'est supprimé tant que c'est utilisé", async () => {
  const jpeg = (graine) => Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, ...Array.from({ length: 500 }, (_, i) => (i + graine) % 256)]);
  etat.fichiers = { actualities: { "a1/photo.jpg": jpeg(1) } };
  etat.base.actualites[0].images = [{ url: "https://x/a1/photo.jpg", path: "a1/photo.jpg", people: ["m-marie"] }];
  const adm = { action: "admin_photo_floue", adminEmail: ADMIN.email, adminCode: ADMIN.code, actuId: "a1" };

  // Sans identifiants : refusé
  const sans = await appeler({ action: "admin_photo_floue", op: "envoyer", actuId: "a1", path: "a1/photo.jpg", fileData: Buffer.from(jpeg(2)).toString("base64") });
  assert.notEqual(sans.json?.ok, true);
  // Pas un JPEG : refusé
  const pasJpeg = await appeler({ ...adm, op: "envoyer", path: "a1/photo.jpg", fileData: Buffer.from("<script>").toString("base64") });
  assert.notEqual(pasJpeg.json?.ok, true);

  const r = await appeler({ ...adm, op: "envoyer", path: "a1/photo.jpg", fileData: Buffer.from(jpeg(2)).toString("base64") });
  assert.equal(r.json?.ok, true, r.texte);
  assert.match(r.json.originalPath, /^photos-originales[/]a1[/][0-9]+-original[.]jpg$/);
  assert.deepEqual([...etat.fichiers.factures[r.json.originalPath]], [...jpeg(1)], "l'original est copié à l'octet près dans le stockage privé");
  assert.deepEqual([...etat.fichiers.actualities[r.json.path]], [...jpeg(2)], "la version floutée est publique");

  // Tant que la base pointe encore sur l'ancienne photo, on ne peut pas la supprimer
  const tropTot = await appeler({ ...adm, op: "nettoyer", bucket: "actualities", path: "a1/photo.jpg" });
  assert.notEqual(tropTot.json?.ok, true);
  assert.ok(etat.fichiers.actualities["a1/photo.jpg"]);

  // L'admin enregistre la fiche → l'ancienne photo n'est plus utilisée → suppression possible
  etat.base.actualites[0].images = [{ url: r.json.url, path: r.json.path, people: ["m-marie"], floutes: ["m-marie"], original: { path: r.json.originalPath } }];
  const ok = await appeler({ ...adm, op: "nettoyer", bucket: "actualities", path: "a1/photo.jpg" });
  assert.equal(ok.json?.ok, true, ok.texte);
  assert.equal(etat.fichiers.actualities["a1/photo.jpg"], undefined);
  // On ne peut pas supprimer n'importe quoi dans le stockage privé
  const facture = await appeler({ ...adm, op: "nettoyer", bucket: "factures", path: "f1/facture.pdf" });
  assert.notEqual(facture.json?.ok, true);

  // Le site public ne montre ni l'original, ni les personnes, ni les zones
  const pub = await appeler({ action: "fetch_public" });
  assert.ok(!pub.texte.includes("photos-originales"), "le chemin de l'original n'est jamais public");
  assert.ok(!pub.texte.includes("m-marie"));

  // Lien temporaire vers l'original, puis restauration
  const lien = await appeler({ ...adm, op: "lien_original", path: r.json.path });
  assert.equal(lien.json?.ok, true, lien.texte);
  const rest = await appeler({ ...adm, op: "restaurer", path: r.json.path });
  assert.equal(rest.json?.ok, true, rest.texte);
  assert.deepEqual([...etat.fichiers.actualities[rest.json.path]], [...jpeg(1)], "l'original revient tel quel");
});

test("t-shirts : le mail d'ouverture part seulement si demandé, avec désinscription en un clic et sans promettre d'annuler", async () => {
  etat.mailsReussis = true;
  const sansMail = await appeler({ action: "admin_set_tshirt", adminEmail: ADMIN.email, adminCode: ADMIN.code, open: true });
  assert.equal(sansMail.json?.ok, true, sansMail.texte);
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(mailsIntercepte(), [], "pas de mail sans confirmation de l'admin");
  etat.base.tshirtOpen = false;
  const avecMail = await appeler({ action: "admin_set_tshirt", adminEmail: ADMIN.email, adminCode: ADMIN.code, open: true, notify: true });
  assert.equal(avecMail.json?.ok, true);
  for (let i = 0; i < 40 && mailsIntercepte().length === 0; i++) await new Promise((r) => setTimeout(r, 100));
  const mails = mailsIntercepte().map((c) => (typeof c === "string" ? JSON.parse(c) : c));
  assert.ok(mails.length > 0, "au moins un adhérent reçoit le mail");
  const m = mails[0];
  assert.match(m.subject, /t-shirts du club/);
  assert.equal(m.headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
  assert.ok(!/annuler/.test(m.textContent) && !/annuler/.test(m.htmlContent), "on ne promet plus d'annuler à tout moment");
  assert.match(m.textContent, /tant que tu n'as pas payé/);
});

test("t-shirts : date limite — on commande jusqu'au jour J inclus, ensuite c'est fermé partout (serveur, site, espace adhérent)", async () => {
  const jour = (decalage) => new Date(Date.now() + decalage * 86400000).toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  const marie = { email: "marie.secrete@exemple.fr", code: "CodeMarieXy", membreId: "m-marie" };
  etat.base.membres.find((m) => m.id === "m-marie").sexe = "F";
  etat.base.tshirtOpen = true;
  etat.base.tshirtSizesF = ["S", "M"];
  // date invalide refusée
  const invalide = await appeler({ action: "admin_set_tshirt", adminEmail: ADMIN.email, adminCode: ADMIN.code, dateLimite: "31/12/2026" });
  assert.notEqual(invalide.json?.ok, true);
  // aujourd'hui = encore ouvert
  const reglage = await appeler({ action: "admin_set_tshirt", adminEmail: ADMIN.email, adminCode: ADMIN.code, dateLimite: jour(0) });
  assert.equal(reglage.json?.ok, true, reglage.texte);
  assert.equal(etat.base.tshirtDateLimite, jour(0));
  assert.equal((await appeler({ action: "tshirt_order", ...marie, taille: "S" })).json?.ok, true, "le jour J, on peut encore commander");
  const vue = await appeler({ action: "tshirt_my_order", ...marie });
  assert.equal(vue.json.open, true);
  assert.equal(vue.json.dateLimite, jour(0));
  // date passée = fermé, même si l'interrupteur est encore sur « ouvert »
  etat.base.tshirtDateLimite = jour(-1);
  const refus = await appeler({ action: "tshirt_order", ...marie, taille: "M" });
  assert.equal(refus.status, 403);
  assert.equal(etat.base.tshirtOrders.find((o) => o.membreId === "m-marie").taille, "S");
  assert.equal((await appeler({ action: "tshirt_my_order", ...marie })).json.open, false);
  assert.equal((await appeler({ action: "fetch_public" })).json.tshirtOpen, false, "le site public voit les commandes fermées");
  // retirer la date rouvre
  await appeler({ action: "admin_set_tshirt", adminEmail: ADMIN.email, adminCode: ADMIN.code, dateLimite: null });
  assert.equal(etat.base.tshirtDateLimite, undefined);
  assert.equal((await appeler({ action: "tshirt_order", ...marie, taille: "M" })).json?.ok, true);
});

test("t-shirts : le mail d'ouverture annonce la date limite", async () => {
  etat.mailsReussis = true;
  etat.base.tshirtDateLimite = "2099-01-15";
  etat.base.tshirtPaymentUrl = "https://www.helloasso.com/exemple";
  await appeler({ action: "admin_set_tshirt", adminEmail: ADMIN.email, adminCode: ADMIN.code, open: true, notify: true });
  for (let i = 0; i < 40 && mailsIntercepte().length === 0; i++) await new Promise((r) => setTimeout(r, 100));
  const m = mailsIntercepte().map((c) => (typeof c === "string" ? JSON.parse(c) : c))[0];
  assert.ok(m, "un mail est parti");
  assert.match(m.textContent, /jusqu'au jeudi 15 janvier inclus/);
  assert.match(m.htmlContent, /15 janvier/);
  assert.match(m.textContent, /seules les commandes payées avant le jeudi 15 janvier au soir seront prises en compte/, "payer = réserver");
});

test("t-shirts : « arrivés au magasin » ne prévient que les commandes payées, une seule fois, et c'est noté au journal", async () => {
  etat.mailsReussis = true;
  etat.base.tshirtLieuRetrait = "Intersport Montivilliers";
  etat.base.tshirtOrders = [
    { id: "tsA", membreId: "m-marie", prenom: "Marie", nom: "Secrète", taille: "S", createdAt: "2026-11-01T00:00:00Z", paid: true },
    { id: "tsB", membreId: "m-paul", prenom: "Paul", nom: "Attente", taille: "L", createdAt: "2026-11-01T00:00:00Z" },
  ];
  etat.base.adminEmails = [ADMIN.email, { email: "lecteur@exemple.fr", readOnly: true }];
  etat.base.adminCredentials = [...(etat.base.adminCredentials ?? []), { email: "lecteur@exemple.fr", code: "CodeLecteur7", readOnly: true }];
  const lecteur = await appeler({ action: "admin_tshirt_arrivee", adminEmail: "lecteur@exemple.fr", adminCode: "CodeLecteur7" });
  assert.notEqual(lecteur.json?.ok, true);
  assert.deepEqual(mailsIntercepte(), []);
  const r = await appeler({ action: "admin_tshirt_arrivee", adminEmail: ADMIN.email, adminCode: ADMIN.code });
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal(r.json.sent, 1);
  // (filtre sur l’objet : les mails en tâche de fond d’un test précédent peuvent encore arriver)
  const mails = mailsIntercepte().map((c) => (typeof c === "string" ? JSON.parse(c) : c)).filter((m) => /ton t-shirt t'attend$/.test(m.subject));
  assert.equal(mails.length, 1, "seule la commande payée est prévenue");
  assert.equal(mails[0].to[0].email, "marie.secrete@exemple.fr");
  assert.match(mails[0].textContent, /t'attend chez Intersport Montivilliers/);
  assert.ok(etat.base.tshirtOrders[0].arriveeNotifieeLe);
  assert.equal(etat.base.tshirtOrders[1].arriveeNotifieeLe, undefined);
  assert.ok(etat.base.adminJournal.some((j) => j.actions.some((a) => /T-shirts arrivés/.test(a))));
  const encore = await appeler({ action: "admin_tshirt_arrivee", adminEmail: ADMIN.email, adminCode: ADMIN.code });
  assert.equal(encore.json.total, 0, "personne n'est prévenu deux fois");
});

test("t-shirts : le mail « paiement confirmé » porte le bon de retrait en PDF, sans montant", async () => {
  etat.mailsReussis = true;
  etat.base.tshirtPrice = 15;
  etat.base.tshirtOrders = [{ id: "tshirt-123-abc9xz", membreId: "m-marie", prenom: "Marie", nom: "Secrète", taille: "M", sexe: "F", couleur: "Bleu", nomFloque: "MARIE", createdAt: "2026-11-01T00:00:00Z" }];
  const r = await appeler({ action: "admin_tshirt_paid", adminEmail: ADMIN.email, adminCode: ADMIN.code, orderId: "tshirt-123-abc9xz", paid: true, notify: true });
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal(r.json.mailEnvoye, true);
  const m = mailsIntercepte().map((c) => (typeof c === "string" ? JSON.parse(c) : c)).find((x) => /paiement de ton t-shirt/.test(x.subject));
  assert.match(m.textContent, /bon de retrait joint à ce mail[\s\S]*chez Intersport/);
  assert.ok(!/15 €|15€/.test(m.textContent + m.htmlContent), "pas de montant sur le bon de retrait");
  assert.equal(m.attachment?.[0]?.name, "bon-de-retrait-tshirt-saccb.pdf", "le bon est joint en PDF");
});

test("désinscription : chaque mail groupé porte SON lien signé (bouton « Se désabonner » de Gmail), qui coupe seulement les nouvelles et est noté au journal", async () => {
  etat.mailsReussis = true;
  etat.base.membres.find((m) => m.id === "m-paul").ok = true;
  await appeler({ action: "admin_set_tshirt", adminEmail: ADMIN.email, adminCode: ADMIN.code, open: true, notify: true });
  const lus = () => mailsIntercepte().map((c) => (typeof c === "string" ? JSON.parse(c) : c)).filter((m) => /t-shirts du club/.test(m.subject));
  const deux = () => ["marie.secrete@exemple.fr", "paul.attente@exemple.fr"].every((a) => lus().some((x) => x.to[0].email === a));
  for (let i = 0; i < 80 && !deux(); i++) await new Promise((r) => setTimeout(r, 100));
  const m = lus().find((x) => x.to[0].email === "marie.secrete@exemple.fr");
  const p = lus().find((x) => x.to[0].email === "paul.attente@exemple.fr");
  assert.ok(m && p, "les deux adhérents reçoivent le mail");
  const entete = m.headers["List-Unsubscribe"];
  assert.match(entete, /^<http:\/\/fausse-base\.test\/functions\/v1\/public-api\?desabonner=[A-Za-z0-9_-]{32}>, <mailto:contact@saccb\.fr\?subject=unsubscribe>$/);
  assert.equal(m.headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
  assert.ok(!/marie|secrete/i.test(entete), "l'adresse n'apparaît jamais dans le lien");
  assert.notEqual(p.headers["List-Unsubscribe"], entete, "chacun a son propre lien");
  const jeton = entete.match(/desabonner=([A-Za-z0-9_-]+)/)[1];
  assert.ok(m.htmlContent.includes(`https://saccb.fr/desabonnement/?t=${jeton}`), "lien visible dans le mail");
  assert.ok(m.textContent.includes(`https://saccb.fr/desabonnement/?t=${jeton}`));
  assert.ok(!m.htmlContent.includes("{{lien_desabonnement}}") && !m.textContent.includes("{{lien_desabonnement}}"));
  // Ouvrir le lien (navigateur, antivirus de la messagerie) ne désinscrit pas : page de confirmation
  const ouvert = await appelerAdresse(`?desabonner=${jeton}`, "GET");
  assert.equal(ouvert.status, 302);
  assert.equal(ouvert.location, `https://saccb.fr/desabonnement/?t=${jeton}`);
  assert.notEqual(etat.base.membres.find((x) => x.id === "m-marie").newsOptIn, false);
  // Gmail « Se désabonner » : POST en un clic
  const clic = await appelerAdresse(`?desabonner=${jeton}`, "POST", "List-Unsubscribe=One-Click");
  assert.equal(clic.status, 200, clic.texte);
  const marie = etat.base.membres.find((x) => x.id === "m-marie");
  assert.equal(marie.newsOptIn, false);
  assert.equal(marie.ok, true, "rien d'autre ne bouge sur sa fiche");
  assert.equal(marie.email, "marie.secrete@exemple.fr");
  assert.notEqual(etat.base.membres.find((x) => x.id === "m-paul").newsOptIn, false, "seule Marie est désinscrite");
  assert.ok(etat.base.adminJournal.some((j) => j.actions.some((a) => /🔕 Marie Secrète s'est désabonné/.test(a))));
});

test("désinscription depuis la page du site : le bouton désinscrit, un deuxième clic ne réécrit rien, un faux lien est refusé", async () => {
  const jeton = await serveur.jetonDesabonnement(" Marie.Secrete@exemple.fr");
  assert.equal(jeton, await serveur.jetonDesabonnement("marie.secrete@exemple.fr"), "majuscules et espaces ignorés");
  assert.equal((await appeler({ action: "desabonner", t: "n'importe quoi" })).status, 400);
  assert.equal((await appeler({ action: "desabonner", t: "A".repeat(32) })).status, 404, "aucun adhérent pour un jeton inventé");
  assert.equal((await appelerAdresse("?desabonner=abc", "POST", "List-Unsubscribe=One-Click")).status, 400);
  assert.equal(etat.ecritures, 0, "rien n'a été écrit");
  const r = await appeler({ action: "desabonner", t: jeton });
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal(etat.base.membres.find((x) => x.id === "m-marie").newsOptIn, false);
  const avant = etat.ecritures;
  assert.equal((await appeler({ action: "desabonner", t: jeton })).json?.ok, true);
  assert.equal(etat.ecritures, avant, "déjà désinscrite : pas de nouvelle écriture ni de ligne au journal");
});

test("questions AG : la question d'un adhérent arrive « à traiter » dans l'admin, et ne l'est plus une fois répondue", async () => {
  etat.base.agOpen = true;
  etat.base.agItems = [];
  const r = await appeler({ action: "submit_ag_item", email: "marie.secrete@exemple.fr", code: "CodeMarieXy", membreId: "m-marie", text: "Peut-on avoir un créneau le samedi ?", type: "question" });
  assert.equal(r.json?.ok, true, r.texte);
  const { json } = await appeler({ action: "admin_fetch", email: ADMIN.email, code: ADMIN.code });
  const q = json.data.agItems.find((i) => /samedi/.test(i.text));
  assert.ok(q, "la question est visible dans l'admin");
  assert.equal(q.resolved, false, "elle arrive « à traiter » (pastille rouge)");
  assert.equal(q.authorNom, "Marie Secrète");
  // Le bureau répond depuis l'admin : elle passe « traitée »
  const vue = json.data;
  const modifiee = { ...structuredClone(vue), agItems: vue.agItems.map((i) => (i.id === q.id ? { ...i, reponse: "Oui, à partir de janvier.", reponseDate: new Date().toISOString(), resolved: true } : i)) };
  const s = await appeler({ action: "admin_save", email: ADMIN.email, code: ADMIN.code, data: modifiee, base: vue });
  assert.equal(s.json?.ok, true, s.texte);
  assert.equal(etat.base.agItems.find((i) => i.id === q.id).resolved, true);
});

// ─── 🔔 Alertes sur le téléphone des admins (Web Push) ───

test("alertes : le déchiffrement du test suit bien la norme (exemple officiel de la RFC 8291)", async () => {
  const uaPub = deB64u("BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4");
  const uaPriv = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", d: "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94", x: b64u(uaPub.slice(1, 33)), y: b64u(uaPub.slice(33, 65)) }, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  const corps = deB64u("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
  assert.equal(await dechiffrerAlerte(corps, uaPriv, uaPub, deB64u("BTBZMqHH6r4Tts7J_aSIgg")), "When I grow up, I want to be a watermelon");
});

test("alertes : activer refuse un intrus et les fausses adresses, range l'appareil HORS de la base, et l'alerte de bienvenue est chiffrée et signée", async () => {
  const appels = [];
  etat.externe = (url, init) => (url.startsWith("https://fcm.googleapis.com/") ? (appels.push({ url, headers: init.headers, body: init.body }), new Response("", { status: 201 })) : null);
  try {
    const tel = await fauxTelephone("https://fcm.googleapis.com/fcm/send/tel-gabin-123");
    const admin = { adminEmail: ADMIN.email, adminCode: ADMIN.code };
    assert.equal((await appeler({ action: "admin_alertes_abonner", abonnement: tel.abonnement })).status, 401, "sans être connecté : refusé");
    for (const endpoint of ["https://pirate.exemple.com/x", "http://fcm.googleapis.com/fcm/send/x", "https://fcm.googleapis.com:8443/x", "https://169.254.169.254/latest"]) {
      const r = await appeler({ action: "admin_alertes_abonner", ...admin, abonnement: { ...tel.abonnement, endpoint } });
      assert.equal(r.status, 400, `adresse refusée : ${endpoint}`);
    }
    assert.equal(appels.length, 0);
    const cle = await appeler({ action: "admin_alertes_cle", ...admin });
    assert.equal(cle.json?.ok, true, cle.texte);
    const r = await appeler({ action: "admin_alertes_abonner", ...admin, abonnement: tel.abonnement, appareil: "iPhone" });
    assert.equal(r.json?.ok, true, r.texte);
    assert.equal(r.json.essai, 201, "l'alerte de bienvenue est partie");
    // Rangé dans le stockage privé, jamais dans la base (donc jamais dans l'admin, les sauvegardes ou Google Sheets)
    const enregistres = JSON.parse(new TextDecoder().decode(etat.fichiers.serveur["alertes/abonnements.json"]));
    assert.equal(enregistres.length, 1);
    assert.equal(enregistres[0].email, ADMIN.email);
    assert.ok(etat.fichiers.serveur["alertes/cles-vapid.json"], "clés rangées à part");
    const base = JSON.stringify(etat.base);
    assert.ok(!base.includes("fcm.googleapis.com") && !base.includes("jwk"), "rien dans la base");
    assert.ok(etat.base.adminJournal.some((j) => j.actions.some((a) => /🔔 Alertes activées sur un appareil \(iPhone\)/.test(a))), "noté au journal");
    const vue = await appeler({ action: "admin_fetch", email: ADMIN.email, code: ADMIN.code });
    assert.ok(!vue.texte.includes("fcm.googleapis.com") && !vue.texte.includes("jwk"));
    assert.ok(!(await appeler({ action: "fetch_public" })).texte.includes("fcm.googleapis.com"));
    // Signature VAPID valide, pour le bon service
    const a = appels[0];
    const m = String(a.headers.Authorization).match(/^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/);
    assert.ok(m, a.headers.Authorization);
    assert.equal(m[4], cle.json.cle, "la clé annoncée est celle donnée au téléphone");
    const cleVerif = await crypto.subtle.importKey("raw", deB64u(m[4]), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    assert.ok(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, cleVerif, deB64u(m[3]), new TextEncoder().encode(`${m[1]}.${m[2]}`)), "signature valide");
    const jwt = JSON.parse(Buffer.from(m[2], "base64url").toString());
    assert.equal(jwt.aud, "https://fcm.googleapis.com");
    assert.ok(jwt.exp > Date.now() / 1000 && jwt.exp < Date.now() / 1000 + 24 * 3600);
    assert.equal(a.headers["Content-Encoding"], "aes128gcm");
    // Seul le téléphone peut lire le message
    const msg = await lireMessage(tel, a);
    assert.equal(msg.titre, "✅ Alertes activées");
    assert.equal(msg.url, "/admin/");
    assert.equal(typeof msg.badge, "number");
    // État puis désactivation
    assert.equal((await appeler({ action: "admin_alertes_etat", ...admin, endpoint: tel.abonnement.endpoint })).json.actif, true);
    assert.equal((await appeler({ action: "admin_alertes_desabonner", ...admin, endpoint: tel.abonnement.endpoint })).json?.ok, true);
    assert.equal((await appeler({ action: "admin_alertes_etat", ...admin, endpoint: tel.abonnement.endpoint })).json.actif, false);
  } finally { etat.externe = null; }
});

test("alertes : une question AG prévient seulement les admins qui voient « Sondages & AG », avec le bon chiffre ; un téléphone disparu est retiré", async () => {
  const appels = [];
  etat.externe = (url, init) => {
    if (!url.startsWith("https://fcm.googleapis.com/")) return null;
    appels.push({ url, headers: init.headers, body: init.body });
    return new Response("", { status: url.endsWith("/disparu") ? 410 : 201 });
  };
  try {
    etat.base.adminEmails = [ADMIN.email, { email: "limite@exemple.fr", permissions: ["tournois"] }];
    etat.base.agOpen = true;
    const telAdmin = await fauxTelephone("https://fcm.googleapis.com/fcm/send/admin");
    const telLimite = await fauxTelephone("https://fcm.googleapis.com/fcm/send/limite");
    const telAncien = await fauxTelephone("https://fcm.googleapis.com/fcm/send/ancien-admin");
    const telDisparu = await fauxTelephone("https://fcm.googleapis.com/fcm/send/disparu");
    const ab = (email, tel) => ({ email, endpoint: tel.abonnement.endpoint, p256dh: tel.abonnement.keys.p256dh, auth: tel.abonnement.keys.auth, le: "2026-12-09T00:00:00Z" });
    etat.fichiers.serveur = { "alertes/abonnements.json": new TextEncoder().encode(JSON.stringify([
      ab(ADMIN.email, telAdmin), ab("limite@exemple.fr", telLimite), ab("plus.admin@exemple.fr", telAncien), ab(ADMIN.email, telDisparu),
    ])) };
    const r = await appeler({ action: "submit_ag_item", email: "marie.secrete@exemple.fr", code: "CodeMarieXy", membreId: "m-marie", text: "Peut-on avoir un créneau le samedi ?", type: "question" });
    assert.equal(r.json?.ok, true, r.texte);
    await serveur.derniereAlerte;
    const urls = appels.map((a) => a.url).sort();
    assert.deepEqual(urls, ["https://fcm.googleapis.com/fcm/send/admin", "https://fcm.googleapis.com/fcm/send/disparu"], "ni l'admin limité aux tournois, ni un ancien admin");
    const msg = await lireMessage(telAdmin, appels.find((a) => a.url.endsWith("/admin")));
    assert.equal(msg.titre, "🙋 Nouvelle question pour l'AG");
    assert.match(msg.corps, /^Marie : Peut-on avoir un créneau le samedi \?$/);
    const attendu = etat.base.agItems.filter((i) => i.resolved !== true).length
      + (etat.base.tshirtOrders ?? []).filter((o) => o.demande?.statut === "en_attente").length
      + (etat.base.contactMessages ?? []).filter((x) => !x.archived && !x.respondedBy).length;
    assert.equal(msg.badge, attendu, "le chiffre du logo = ce qui reste à traiter pour cet admin");
    const restants = JSON.parse(new TextDecoder().decode(etat.fichiers.serveur["alertes/abonnements.json"])).map((x) => x.endpoint);
    assert.ok(!restants.includes("https://fcm.googleapis.com/fcm/send/disparu"), "le téléphone disparu (410) est retiré");
    assert.equal(restants.length, 3);
  } finally { etat.externe = null; }
});

test("alertes : un message du formulaire de contact prévient l'admin ; un message suspect (lien) ne réveille personne", async () => {
  const appels = [];
  etat.mailsReussis = true;
  etat.externe = (url, init) => (url.startsWith("https://fcm.googleapis.com/") ? (appels.push({ url, headers: init.headers, body: init.body }), new Response("", { status: 201 })) : null);
  try {
    const tel = await fauxTelephone("https://fcm.googleapis.com/fcm/send/admin-contact");
    etat.fichiers.serveur = { "alertes/abonnements.json": new TextEncoder().encode(JSON.stringify([
      { email: ADMIN.email, endpoint: tel.abonnement.endpoint, p256dh: tel.abonnement.keys.p256dh, auth: tel.abonnement.keys.auth, le: "2026-12-09T00:00:00Z" },
    ])) };
    assert.equal((await contact({ message: "Bonjour, je voudrais essayer une séance avant de m'inscrire." })).json?.ok, true);
    await serveur.derniereAlerte;
    assert.equal(appels.length, 1);
    const msg = await lireMessage(tel, appels[0]);
    assert.equal(msg.titre, "✉️ Nouveau message reçu");
    assert.match(msg.corps, /je voudrais essayer une séance/);
    appels.length = 0;
    assert.equal((await contact()).json?.ok, true); // message avec un lien (suspect)
    await serveur.derniereAlerte;
    assert.equal(appels.length, 0, "pas d'alerte pour un message suspect (il reste visible dans l'admin)");
  } finally { etat.externe = null; }
});

// ─── 📅 Agenda du club dans le téléphone des adhérents ───

function agendaDeTest() {
  const dans = (j) => new Date(Date.now() + j * 86400000).toISOString().slice(0, 10);
  etat.base.config_tournois = [{ id: "tg", name: "Tournoi de Gonneville", date: dans(10), description: "Double mixte, salle municipale" }];
  etat.base.interclubs = [
    { id: "ic1", name: "Rencontre contre Montivilliers", date: dans(20), salleNom: "Gymnase Paul Vatine", salleAdresse: "30bis rue Georges Boissaye du Bocage, Sainte-Adresse" },
    { id: "int1", name: "Tournoi interne en préparation", date: dans(25), interne: true, visible: false },
    { id: "int2", name: "Tournoi interne de Noël", date: dans(30), interne: true, visible: true },
    { id: "demo1", name: "DÉMO — Tournoi SACCB (à supprimer)", date: dans(14) },
    { id: "demo2", name: "Demo du jour J", date: dans(15) },
  ];
  etat.base.agendaEvents = [
    { id: "ev1", titre: "🎉 Repas du club ; apéro, jeux", date: dans(5), heureDebut: "19:30", heureFin: "23:00", lieu: "Salle des fêtes", description: "Chacun apporte un plat.\nInscription auprès du bureau." },
    { id: "ev-cache", titre: "Événement retiré", date: dans(6) },
    { id: "ev-vieux", titre: "Vieil événement", date: dans(-400) },
  ];
  etat.base.agendaMasques = ["ev-cache"];
}

test("agenda : chaque adhérent a son lien personnel (sans son adresse), qui donne les mêmes dates que l'agenda du site", async () => {
  agendaDeTest();
  const session = await appeler({ action: "check_session", email: "marie.secrete@exemple.fr", membreId: "m-marie", code: "CodeMarieXy" });
  const lien = session.json?.agenda?.lien;
  assert.match(lien || "", /^http:\/\/fausse-base\.test\/functions\/v1\/public-api\?agenda=[A-Za-z0-9_-]{32}$/, session.texte);
  assert.ok(!/marie|secrete/i.test(lien), "l'adresse n'apparaît jamais dans le lien");
  const jeton = lien.split("agenda=")[1];
  assert.notEqual(jeton, await serveur.jetonDesabonnement("marie.secrete@exemple.fr"), "différent du lien de désinscription");
  const r = await appelerAdresse(`?agenda=${jeton}`, "GET");
  assert.equal(r.status, 200);
  assert.match(r.type, /^text\/calendar/);
  const ics = r.texte;
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n") && ics.trimEnd().endsWith("END:VCALENDAR"));
  assert.match(ics, /X-WR-CALNAME:SACCB/);
  assert.ok(ics.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75), "lignes de 75 octets au plus");
  assert.ok(!/\r?\n(?!\s)[^\r]*\n/.test(ics.replace(/\r\n/g, "")), "fins de ligne CRLF");
  // 🧪 Un tournoi de démonstration (équipes inventées) n'est jamais montré aux adhérents
  assert.ok(!/DÉMO|Demo du jour J/.test(r.texte), "pas dans l'agenda du téléphone");
  assert.ok(!/DÉMO|Demo du jour J/.test(session.texte), "pas dans l'espace adhérent");
  // Mêmes événements que l'agenda affiché dans l'espace adhérent (sauf le très vieux)
  const A = await import(compiler("src/lib/agenda.ts", "agenda-test.mjs"));
  const ag = session.json.agenda;
  const site = A.evenementsAgenda({ config_tournois: etat.base.config_tournois, agendaEvents: ag.events, agendaTournois: ag.tournois, agendaMasques: ag.masques })
    .filter((e) => e.id !== "ev-vieux").map((e) => e.id).sort();
  const uids = [...ics.matchAll(/UID:([^@]+)@saccb\.fr/g)].map((m) => m[1]).sort();
  assert.deepEqual(uids, site);
  assert.deepEqual(uids, ["ev1", "ic-ic1", "ic-int2", "t-tg"], "ni l'événement retiré, ni le tournoi interne en préparation");
  // Contenu d'un événement avec heures, lieu et texte à protéger
  const plat = ics.replace(/\r\n /g, "");
  assert.ok(plat.includes("SUMMARY:Repas du club \\; apéro\\, jeux\r\n"), "titre sans emoji, ; et , protégés");
  assert.match(plat, /DTSTART;TZID=Europe\/Paris:\d{8}T193000/);
  assert.match(plat, /DTEND;TZID=Europe\/Paris:\d{8}T230000/);
  assert.ok(plat.includes("DESCRIPTION:Chacun apporte un plat.\\nInscription auprès du bureau.\\n\\nhttps://saccb.fr"), "retours à la ligne protégés");
  assert.ok(plat.includes("LOCATION:Gymnase Paul Vatine\\, 30bis rue Georges Boissaye du Bocage\\, Sainte-Adresse"));
  assert.match(plat, /UID:t-tg@saccb\.fr\r\nDTSTAMP:\d{8}T\d{6}Z\r\nDTSTART;VALUE=DATE:\d{8}\r\nDTEND;VALUE=DATE:\d{8}/, "tournoi sur la journée");
  assert.ok(!/@exemple\.fr|0611223344/.test(ics), "aucune donnée personnelle");
});

test("agenda : un faux lien ne montre rien, un lien mal formé est refusé, et si le bureau masque l'agenda il se vide", async () => {
  agendaDeTest();
  const invente = await appelerAdresse(`?agenda=${"A".repeat(32)}`, "GET");
  assert.equal(invente.status, 200, "calendrier valide mais vide (rien n'est révélé)");
  assert.ok(!invente.texte.includes("BEGIN:VEVENT"));
  assert.equal((await appelerAdresse("?agenda=abc", "GET")).status, 404);
  const jeton = (await appeler({ action: "check_session", email: "marie.secrete@exemple.fr", membreId: "m-marie", code: "CodeMarieXy" })).json.agenda.lien.split("agenda=")[1];
  etat.ecritures = 0; // (la connexion note la visite du jour ; on ne compte que la lecture de l'agenda)
  assert.ok((await appelerAdresse(`?agenda=${jeton}`, "GET")).texte.includes("BEGIN:VEVENT"));
  etat.base.sectionsVisible = { ...(etat.base.sectionsVisible || {}), agenda: false };
  assert.ok(!(await appelerAdresse(`?agenda=${jeton}`, "GET")).texte.includes("BEGIN:VEVENT"), "rubrique masquée : agenda vide");
  etat.base.sectionsVisible.agenda = true;
  etat.base.membres = etat.base.membres.filter((m) => m.id !== "m-marie");
  assert.ok(!(await appelerAdresse(`?agenda=${jeton}`, "GET")).texte.includes("BEGIN:VEVENT"), "adhérente supprimée : son agenda se vide");
  assert.equal(etat.ecritures, 0, "lire l'agenda n'écrit rien dans la base");
});

// ─── ❓ Questions au bureau (espace adhérent, toute l'année) ───

const LEA = { email: "lea.voisine@exemple.fr", membreId: "m-lea", code: "CodeLeaVoisine9" };
const MARIE = { email: "marie.secrete@exemple.fr", membreId: "m-marie", code: "CodeMarieXy" };
function ajouterLea() {
  etat.base.membres.push({ id: LEA.membreId, nom: "Léa Voisine", email: LEA.email, tel: "0633445566", code: LEA.code, type: "Adulte", ok: true, date: "2026-09-04" });
}
const poser = (qui, texte, publique) => appeler({ action: "membre_question_poser", ...qui, texte, publique });
const vueDe = async (qui) => (await appeler({ action: "check_session", email: qui.email, membreId: qui.membreId, code: qui.code })).json?.questions;

test("questions au bureau : seul un adhérent à jour pose une question ; il choisit perso ou pour tous ; 5 en attente au plus", async () => {
  assert.equal((await poser({ email: MARIE.email, membreId: MARIE.membreId }, "Une question ?", false)).status, 401, "sans code");
  assert.equal((await poser({ ...MARIE, code: "MauvaisCode1" }, "Une question ?", false)).status, 403, "mauvais code");
  assert.equal((await poser({ ...MARIE, membreId: "m-paul" }, "Une question ?", false)).status, 403, "pas la fiche de quelqu'un d'autre");
  assert.equal((await poser({ email: "paul.attente@exemple.fr", membreId: "m-paul", code: "CodePaul" }, "Une question ?", false)).status, 403, "adhésion pas validée");
  assert.equal((await poser(MARIE, "abc", false)).status, 400, "trop court");
  assert.equal(etat.ecritures, 0);
  const perso = await poser(MARIE, "Mon certificat médical est-il bien arrivé ?", false);
  assert.equal(perso.json?.ok, true, perso.texte);
  assert.deepEqual({ ...perso.json.question, id: "x", createdAt: "x" }, { id: "x", texte: "Mon certificat médical est-il bien arrivé ?", publique: false, createdAt: "x", mienne: true });
  const pourTous = await poser(MARIE, "Peut-on venir essayer avec un ami ?", true);
  assert.equal(pourTous.json?.ok, true);
  const enBase = etat.base.questionsBureau;
  assert.equal(enBase.length, 2);
  assert.deepEqual(enBase.map((q) => [q.membreId, q.auteurNom, q.publique]), [["m-marie", "Marie Secrète", false], ["m-marie", "Marie Secrète", true]]);
  for (let i = 0; i < 3; i++) assert.equal((await poser(MARIE, `Encore une question n°${i}`, false)).json?.ok, true);
  const trop = await poser(MARIE, "Une sixième question", false);
  assert.equal(trop.status, 429, "5 questions en attente au plus");
  assert.equal(etat.base.questionsBureau.length, 5);
});

test("questions au bureau : chacun voit les siennes ; les « pour tous » n'apparaissent aux autres qu'avec la réponse, sans nom ; jamais les perso des autres", async () => {
  ajouterLea();
  etat.base.questionsBureau = [
    { id: "qb-perso", membreId: "m-marie", auteurNom: "Marie Secrète", texte: "Question perso de Marie", publique: false, createdAt: "2026-12-01T10:00:00Z", reponse: "Réponse perso", reponseDate: "2026-12-02T10:00:00Z", traitee: true },
    { id: "qb-tous-repondue", membreId: "m-marie", auteurNom: "Marie Secrète", texte: "Question pour tous : créneau du samedi ?", publique: true, createdAt: "2026-12-03T10:00:00Z", reponse: "Oui, le samedi", reponseDate: "2026-12-04T10:00:00Z", traitee: true },
    { id: "qb-tous-attente", membreId: "m-marie", auteurNom: "Marie Secrète", texte: "Pour tous sans réponse", publique: true, createdAt: "2026-12-05T10:00:00Z" },
  ];
  const marie = await vueDe(MARIE);
  assert.deepEqual(marie.map((q) => q.id), ["qb-tous-attente", "qb-tous-repondue", "qb-perso"], "Marie voit toutes les siennes (récentes d'abord)");
  assert.ok(marie.every((q) => q.mienne === true));
  const lea = await vueDe(LEA);
  assert.deepEqual(lea.map((q) => q.id), ["qb-tous-repondue"], "Léa ne voit que la question pour tous qui a une réponse");
  assert.equal(lea[0].mienne, false);
  assert.equal(lea[0].reponse, "Oui, le samedi");
  const brut = JSON.stringify(lea);
  assert.ok(!/Marie|m-marie|perso de Marie|sans réponse/.test(brut), "ni nom, ni identifiant, ni autres questions : " + brut);
  // Inscrit mais adhésion pas encore validée (Paul) : rien n'est envoyé
  assert.equal(await vueDe({ email: "paul.attente@exemple.fr", membreId: "m-paul", code: "CodePaul" }), undefined, "réservé aux adhérents à jour");
  // Visiteur sans compte : pas de session, donc rien non plus
  assert.equal(await vueDe({ email: "inconnu@exemple.fr", membreId: "m-inconnu", code: "Xyz" }), undefined);
  // Rubrique masquée par le bureau : rien n'est envoyé et on ne peut plus poser de question
  etat.base.sectionsVisible = { questions: false };
  assert.equal(await vueDe(MARIE), undefined);
  assert.equal((await poser(MARIE, "Question rubrique fermée", false)).status, 403);
});

test("questions au bureau : seul un admin qui gère la rubrique répond ; la réponse part par mail à l'auteur seulement (si demandé), notée au journal", async () => {
  etat.mailsReussis = true;
  etat.base.questionsBureau = [
    { id: "qb1", membreId: "m-marie", auteurNom: "Marie Secrète", texte: "Peut-on venir essayer <b>avec</b> un ami ?", publique: true, createdAt: "2026-12-09T10:00:00Z" },
    { id: "qb2", membreId: "m-marie", auteurNom: "Marie Secrète", texte: "Question perso", publique: false, createdAt: "2026-12-09T11:00:00Z" },
  ];
  etat.base.adminEmails = [ADMIN.email, { email: "lecteur@exemple.fr", readOnly: true }, { email: "tournois@exemple.fr", permissions: ["tournois"] }];
  etat.base.adminCredentials = [...(etat.base.adminCredentials ?? []), { email: "lecteur@exemple.fr", code: "CodeLecteur7", readOnly: true }, { email: "tournois@exemple.fr", code: "CodeTournois7", permissions: ["tournois"] }];
  const repondre = (qui, itemId, reponse, mail) => appeler({ action: "admin_question_repondre", ...qui, itemId, reponse, mail });
  const admin = { adminEmail: ADMIN.email, adminCode: ADMIN.code };
  assert.equal((await repondre({}, "qb1", "Oui", true)).status, 401, "pas connecté");
  assert.notEqual((await repondre({ adminEmail: "lecteur@exemple.fr", adminCode: "CodeLecteur7" }, "qb1", "Oui", true)).json?.ok, true, "lecture seule");
  assert.equal((await repondre({ adminEmail: "tournois@exemple.fr", adminCode: "CodeTournois7" }, "qb1", "Oui", true)).status, 403, "sans accès à la rubrique");
  assert.equal((await repondre(admin, "inconnue", "Oui", true)).status, 404);
  assert.equal((await repondre(admin, "qb1", " ", true)).status, 400, "réponse vide");
  assert.ok(!etat.base.questionsBureau[0].reponse);
  const r = await repondre(admin, "qb1", "Oui, avec plaisir <i>!</i>\nPréviens le bureau.", true);
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal(r.json.mailEnvoye, true);
  const q = etat.base.questionsBureau[0];
  assert.equal(q.reponse, "Oui, avec plaisir <i>!</i>\nPréviens le bureau.");
  assert.equal(q.traitee, true);
  assert.equal(q.reponduPar, ADMIN.email);
  assert.ok(q.reponseDate && q.reponseEnvoyeeLe);
  const mails = mailsIntercepte().filter((m) => m.subject === "Le bureau a répondu à ta question — SACCB");
  assert.equal(mails.length, 1);
  assert.deepEqual(mails[0].to.map((t) => t.email), ["marie.secrete@exemple.fr"], "à l'auteur seulement");
  assert.match(mails[0].textContent, /Bonjour Marie/);
  assert.match(mails[0].htmlContent, /Peut-on venir essayer &lt;b&gt;avec&lt;\/b&gt; un ami \?/, "question échappée");
  assert.match(mails[0].htmlContent, /Oui, avec plaisir &lt;i&gt;!&lt;\/i&gt;/, "réponse échappée");
  assert.match(mails[0].textContent, /visibles par les adhérents \(sans ton nom\)/, "question pour tous : le mail le dit");
  assert.ok(etat.base.adminJournal.some((j) => j.actions.some((a) => a === "❓ Réponse à la question de Marie Secrète (envoyée par mail)")));
  // Sans mail : la réponse est enregistrée, aucun mail ne part
  const r2 = await repondre(admin, "qb2", "Vu avec toi à l'entraînement.", false);
  assert.equal(r2.json?.ok, true);
  assert.equal(r2.json.mailEnvoye, false);
  assert.ok(!etat.base.questionsBureau[1].reponseEnvoyeeLe);
  assert.equal(mailsIntercepte().filter((m) => m.subject === "Le bureau a répondu à ta question — SACCB").length, 1, "toujours un seul mail");
  // La question « pour tous » répondue apparaît maintenant pour les autres adhérents
  ajouterLea();
  assert.deepEqual((await vueDe(LEA)).map((x) => x.id), ["qb1"]);
});

// ─── 🔒 Ce que le site réserve aux adhérents n'est envoyé qu'à eux ───
// (avant : caché à l'écran mais présent dans les données envoyées à tout le monde)
function baseReservee() {
  etat.base.config_tournois = [{ id: "t1", name: "Tournoi de Rouen", date: "2027-01-10", quota: 10 }];
  etat.base.inscrits_tournoi = [{ id: "i1", tournoiId: "t1", joueurs: "Marie Secrète / Léa Durand", covoiturage: { seats: 2, depart: "Le Havre centre", contact: "06 11 22 33 44" } }];
  etat.base.reunionReports = [
    { id: "r1", title: "Rapport financier 2026", content: "Solde du compte 1234", visible: true },
    { id: "r2", title: "Brouillon caché", content: "Pas encore validé", visible: false },
  ];
  etat.base.archives = [{
    y1: 2025, y2: 2026, membresCount: 40, config_tournois: [{ id: "t0", name: "Ancien tournoi" }],
    inscrits_tournoi: [{ id: "i0", tournoiId: "t0", joueurs: "Paul Attente / Marie Secrète", resultat: "1/8" }],
    reunionReports: [{ id: "r0", title: "AG 2025", content: "Compte-rendu AG 2025" }],
    factures: [{ id: "f0", fournisseur: "Magasin de volants", montant: 312 }],
  }];
}
const RESERVE = ["Marie Secrète", "Léa Durand", "06 11 22 33 44", "Le Havre centre", "Solde du compte", "Compte-rendu AG 2025", "Paul Attente", "Budget ?", "Soirée ?"];

test("site public : un visiteur ne reçoit ni les noms des binômes, ni les covoiturages, ni sondages / questions AG / comptes-rendus, ni la compta archivée", async () => {
  baseReservee();
  // (une adresse inconnue : même réponse qu'un visiteur, sans passer par la mémoire commune)
  for (const corps of [{ action: "fetch_public", email: "inconnu@exemple.fr", membreId: "m-marie" }, { action: "fetch_public", email: "marie.secrete@exemple.fr", membreId: "m-paul" }, { action: "fetch_public", email: "marie.secrete@exemple.fr" }, { action: "fetch_public", email: ADMIN.email, code: "MauvaisCode1" }, { action: "fetch_public", email: "paul.attente@exemple.fr", membreId: "m-paul" }]) {
    const v = await appeler(corps);
    assert.ok(["visiteur", "inscrit"].includes(v.json.__vue), JSON.stringify(corps)); // (« inscrit » : connecté mais pas à jour, même contenu qu'un visiteur sauf les documents du club)
    for (const x of [...RESERVE, "Brouillon caché", "Magasin de volants"]) assert.ok(!v.texte.includes(x), `visiteur (${JSON.stringify(corps)}) : « ${x} » ne doit pas être envoyé`);
    assert.deepEqual(v.json.inscrits_tournoi, [{ id: "i1", tournoiId: "t1" }], "le visiteur peut seulement compter les places prises");
    assert.deepEqual(v.json.archives[0].inscrits_tournoi, [{ id: "i0", tournoiId: "t0" }]);
    assert.equal(v.json.archives[0].config_tournois[0].name, "Ancien tournoi", "les tournois eux-mêmes restent publics");
    assert.equal(v.json.nbEngagementReserve, 3, "1 sondage + 1 question AG + 1 compte-rendu visible");
  }
});

test("site public : un adhérent connecté À JOUR (ou un admin avec son code) reçoit binômes, covoiturages et comptes-rendus visibles — jamais la compta ni les comptes-rendus masqués", async () => {
  baseReservee();
  for (const corps of [{ action: "fetch_public", email: "Marie.Secrete@exemple.fr", membreId: "m-marie" }, { action: "fetch_public", email: "bureau.secret@exemple.fr", code: "CodeBureau" }]) {
    const a = await appeler(corps);
    assert.equal(a.json.__vue, "adherent", JSON.stringify(corps));
    for (const x of RESERVE) assert.ok(a.texte.includes(x), `adhérent (${JSON.stringify(corps)}) : « ${x} » attendu`);
    assert.equal(a.json.inscrits_tournoi[0].covoiturage.contact, "06 11 22 33 44");
    assert.deepEqual(a.json.reunionReports.map((r) => r.id), ["r1"], "le compte-rendu masqué n'est envoyé à personne");
    assert.deepEqual(a.json.archives[0].reunionReports.map((r) => r.id), ["r0"]);
    assert.equal(a.json.archives[0].factures, undefined, "la compta archivée n'est jamais publique");
    assert.ok(!a.texte.includes("Magasin de volants") && !a.texte.includes("Brouillon caché"));
    assert.equal(a.json.nbEngagementReserve, undefined);
  }
  // Mode présentation : le bureau a choisi de tout montrer… sauf la compta et le masqué
  etat.base.presentationMode = true;
  const p = await appeler({ action: "fetch_public", email: "inconnu@exemple.fr" });
  assert.equal(p.json.__vue, "adherent");
  assert.ok(p.texte.includes("Léa Durand"));
  assert.ok(!p.texte.includes("Magasin de volants") && !p.texte.includes("Brouillon caché"));
});

test("site public : seule la version visiteur est gardée en mémoire commune (jamais celle d'un adhérent)", () => {
  assert.match(source, /action === "fetch_public" && !avecIdentite && cachePublic/, "une demande d'adhérent ne lit pas la mémoire commune");
  assert.ok(source.includes(`if (rev && j.__vue === "visiteur") cachePublic =`), "seule la version visiteur y est écrite");
});

test("ancien adhérent qui n'a pas renouvelé : traité comme un visiteur (binômes, résultats, comptes-rendus) et pas d'actus réservées", async () => {
  baseReservee();
  etat.base.actualites = [{ id: "a1", title: "Actu publique", content: "Pour tous", date: "2026-11-01" }, { id: "a2", title: "Actu du club", content: "Code du vestiaire 4321", date: "2026-11-02", private: true }];
  const v = await appeler({ action: "fetch_public", email: "paul.attente@exemple.fr", membreId: "m-paul" });
  assert.equal(v.json.__vue, "inscrit"); // (jamais gardé en mémoire commune)
  assert.ok(!v.texte.includes("Code du vestiaire"));
  const refus = await appeler({ action: "fetch_private_actualites", email: "paul.attente@exemple.fr", code: "CodePaul", membreId: "m-paul" });
  assert.equal(refus.status, 403);
  assert.match(refus.json.reason, /à jour/);
  assert.ok(!refus.texte.includes("Code du vestiaire"));
  // Dès que son adhésion est validée, il retrouve tout
  etat.base.membres.find((m) => m.id === "m-paul").ok = true;
  const apres = await appeler({ action: "fetch_public", email: "paul.attente@exemple.fr", membreId: "m-paul" });
  assert.equal(apres.json.__vue, "adherent");
});

test("site : l'écran suit la même règle (binômes, résultats, covoiturages, palmarès réservés aux adhérents à jour)", () => {
  const lire = (f) => fs.readFileSync(path.join(RACINE, f), "utf8");
  assert.match(lire("src/lib/useMemberSession.ts"), /accesReserve = \(s\?: MemberSession \| null\): boolean => !!s && \(s\.paid === true \|\| s\.isAdmin === true\)/);
  const tournois = lire("src/components/Tournois.tsx");
  assert.equal((tournois.match(/accesReserve\(memberSession\)/g) ?? []).length, 5, "saisons passées, résultats, covoiturages, binômes inscrits, partenaires et liste d'attente");
  assert.ok(lire("src/components/Palmares.tsx").includes("!accesReserve(memberSession)"));
});

test("tests : la page publique gardée 5 s en mémoire ne fait plus échouer un test au hasard quand la base change à la main", async () => {
  const a = await appeler({ action: "fetch_public" });
  assert.equal(a.status, 200);
  etat.base.quota = 4242; // changement fait à la main, sans passer par le serveur
  const b = await appeler({ action: "fetch_public" });
  assert.equal(b.json.quota, 4242, "la nouvelle version tout de suite, pas celle d'avant");
});

test("Paramètres saison : « Réinitialiser les adhérents » demande de taper SUPPRIMER, télécharge une sauvegarde avant, et est rangé dans une zone repliée", () => {
  const src = fs.readFileSync(path.join(RACINE, "src/components/admin/SeasonSettings.tsx"), "utf8");
  const reset = src.slice(src.indexOf("async function reset()"), src.indexOf("async function restoreFromArchive"));
  assert.match(reset, /!== "SUPPRIMER"/);
  assert.ok(reset.indexOf("sauvegardeAvant(") < reset.indexOf("membres: []"), "la sauvegarde part AVANT de vider la liste");
  const zone = src.slice(src.indexOf("Zone dangereuse") - 200, src.indexOf("Zone dangereuse") + 600);
  assert.ok(zone.includes("<details") && zone.includes("onClick={reset}"), "le bouton est dans une zone repliée");
  assert.ok(!src.slice(src.indexOf("onClick={newSeason}"), src.indexOf("Zone dangereuse")).includes("onClick={reset}"), "plus collé à « Démarrer une nouvelle saison »");
});

// ─── 🎫 Jeton de session adhérent (remplace email + identifiant de fiche, devinable) ───
const connexionPaul = async () => {
  const r = await appeler({ action: "verify_membre", email: "paul.attente@exemple.fr", code: "CodePaul" });
  assert.equal(r.json.ok, true, JSON.stringify(r.json));
  return r.json;
};

test("jeton : donné à la connexion, il suffit pour être reconnu (même avec un identifiant de fiche faux)", async () => {
  const c = await connexionPaul();
  assert.equal(typeof c.jeton, "string");
  const s = await appeler({ action: "check_session", email: "paul.attente@exemple.fr", membreId: "n-importe-quoi", jeton: c.jeton });
  assert.equal(s.json.ok, true);
  etat.base.membres.find((m) => m.id === "m-paul").ok = true;
  const p = await appeler({ action: "fetch_public", email: "paul.attente@exemple.fr", membreId: "x", jeton: c.jeton });
  assert.equal(p.json.__vue, "adherent");
});

test("jeton : un jeton modifié, d'un autre adhérent ou après changement de mot de passe ne marche plus", async () => {
  const c = await connexionPaul();
  const [corps, sig] = c.jeton.split(".");
  const faux = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(corps, "base64url").toString()), i: "m-marie", e: "marie.secrete@exemple.fr" })).toString("base64url") + "." + sig;
  for (const [email, jeton] of [["marie.secrete@exemple.fr", faux], ["marie.secrete@exemple.fr", c.jeton], ["paul.attente@exemple.fr", c.jeton + "x"]]) {
    const s = await appeler({ action: "check_session", email, membreId: "m-marie", jeton });
    assert.equal(s.json.ok, false, `${email} / jeton refusé`);
  }
  const ch = await appeler({ action: "change_code", email: "paul.attente@exemple.fr", oldCode: "CodePaul", newCode: "NouveauPaul#77" });
  assert.equal(ch.json.ok, true, JSON.stringify(ch.json));
  assert.equal((await appeler({ action: "check_session", email: "paul.attente@exemple.fr", membreId: "m-paul", jeton: c.jeton })).json.ok, false, "ancien jeton : plus valable");
  assert.equal((await appeler({ action: "check_session", email: "paul.attente@exemple.fr", membreId: "m-paul", jeton: ch.json.jeton })).json.ok, true, "nouveau jeton : valable");
});

test("jeton : changer son adresse mail garde le même mot de passe et donne un nouveau jeton (on reste connecté)", async () => {
  const c = await connexionPaul();
  const r = await appeler({ action: "member_contact", email: "paul.attente@exemple.fr", code: "CodePaul", membreId: "m-paul", newEmail: "paul.nouveau@exemple.fr" });
  assert.equal(r.json.ok, true, JSON.stringify(r.json));
  assert.equal(r.json.email, "paul.nouveau@exemple.fr");
  assert.equal((await appeler({ action: "check_session", email: "paul.nouveau@exemple.fr", membreId: "m-paul", jeton: r.json.jeton })).json.ok, true);
  assert.equal((await appeler({ action: "check_session", email: "paul.attente@exemple.fr", membreId: "m-paul", jeton: c.jeton })).json.ok, false, "l'ancien jeton (ancienne adresse) ne marche plus");
  const re = await appeler({ action: "verify_membre", email: "paul.nouveau@exemple.fr", code: "CodePaul" });
  assert.equal(re.json.ok, true, "même mot de passe avec la nouvelle adresse");
});

test("jeton : transition — une ancienne session reçoit son jeton ; après la date de fin, email + identifiant ne suffisent plus", async () => {
  await connexionPaul(); // (code re-chiffré au format actuel)
  const ancienne = await appeler({ action: "check_session", email: "paul.attente@exemple.fr", membreId: "m-paul" });
  assert.equal(ancienne.json.ok, true);
  assert.equal(typeof ancienne.json.jeton, "string", "l'ancienne session est mise à niveau toute seule");
  const { ENV } = await import("./outils/fauxServeur.mjs");
  const avant = ENV.FIN_ANCIENNES_SESSIONS;
  ENV.FIN_ANCIENNES_SESSIONS = "2020-01-01T00:00:00Z";
  try {
    assert.equal((await appeler({ action: "check_session", email: "paul.attente@exemple.fr", membreId: "m-paul" })).json.ok, false);
    etat.base.membres.find((m) => m.id === "m-paul").ok = true;
    assert.equal((await appeler({ action: "fetch_public", email: "paul.attente@exemple.fr", membreId: "m-paul" })).json.__vue, "visiteur");
    assert.equal((await appeler({ action: "check_session", email: "paul.attente@exemple.fr", membreId: "m-paul", jeton: ancienne.json.jeton })).json.ok, true, "avec le jeton : toujours connecté");
  } finally { ENV.FIN_ANCIENNES_SESSIONS = avant; }
});

test("jeton : deviner l'identifiant de fiche — après 30 essais ratés depuis la même adresse, même le bon est refusé", async () => {
  const ip = "10.99.99.99";
  for (let i = 0; i < 30; i++) await appeler({ action: "check_session", email: "marie.secrete@exemple.fr", membreId: String(1700000000000 + i) }, ip);
  assert.equal((await appeler({ action: "check_session", email: "marie.secrete@exemple.fr", membreId: "m-marie" }, ip)).json.ok, false);
  assert.equal((await appeler({ action: "check_session", email: "marie.secrete@exemple.fr", membreId: "m-marie" })).json.ok, true, "les autres adresses ne sont pas gênées");
});

// ─── 💾 Copie gardée sur le serveur avant un changement de saison / une réinitialisation ───

test("restaurer : la copie du serveur et le fichier téléchargé marchent tous les deux, la base actuelle est gardée avant, un mauvais fichier ne change rien", async () => {
  etat.fichiers = {};
  const F = await import(compiler("src/lib/fichierSauvegarde.ts", "fichier-sauvegarde.mjs"));
  const adm = { adminEmail: ADMIN.email, adminCode: ADMIN.code };
  const { chemin } = (await appeler({ action: "admin_copie_serveur", ...adm, motif: "nouvelle-saison" })).json;
  const lireCopie = (c) => JSON.parse(new TextDecoder().decode(etat.fichiers.sauvegardes[c]));
  const copie = lireCopie(chemin), n = etat.base.membres.length;
  assert.equal(F.contenuSauvegarde(copie).membres.length, n, "la copie du serveur est reconnue (avant : « 0 adhérents », refusée)");
  assert.equal(F.contenuSauvegarde(copie.data).membres.length, n, "le fichier téléchargé aussi");
  for (const faux of [null, {}, [], "texte", { ok: true }, { data: { actualites: [] } }]) assert.equal(F.contenuSauvegarde(faux), null, JSON.stringify(faux));
  for (const backupData of [copie, copie.data]) {
    etat.base.membres = etat.base.membres.slice(0, 1);
    const r = await appeler({ action: "admin_import_backup", ...adm, confirmRestore: true, backupData: structuredClone(backupData) });
    assert.equal(r.json?.ok, true, r.texte);
    assert.equal(etat.base.membres.length, n, "tout le monde est revenu");
  }
  const avant = Object.keys(etat.fichiers.sauvegardes).filter((c) => c.includes("_avant-restauration"));
  assert.equal(avant.length, 2, "la base remplacée est gardée à chaque fois, même deux fois dans la même seconde");
  assert.equal(lireCopie(avant[0]).data.membres.length, 1);
  // Fichier incomplet : refusé, rien ne bouge
  const temoin = JSON.stringify(etat.base.membres);
  for (const mauvais of [{ actualites: [] }, { membres: [] }, { ok: true, data: { actualites: [] } }]) {
    const r = await appeler({ action: "admin_import_backup", ...adm, confirmRestore: true, backupData: mauvais });
    assert.equal(r.json?.ok, false, r.texte);
    assert.match(r.json.reason, /Rien n'a été changé/);
  }
  assert.equal(JSON.stringify(etat.base.membres), temoin);
});

test("copie serveur : la base est gardée dans un dossier privé, ramenée par la sauvegarde de nuit, jamais comptée comme fichier inutile ; refusée aux admins limités", async () => {
  etat.fichiers = {};
  const r = await appeler({ action: "admin_copie_serveur", adminEmail: ADMIN.email, adminCode: ADMIN.code, motif: "nouvelle-saison" });
  assert.equal(r.json?.ok, true, r.texte);
  assert.match(r.json.chemin, /^\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}_avant-nouvelle-saison\.json$/);
  const garde = JSON.parse(new TextDecoder().decode(etat.fichiers.sauvegardes[r.json.chemin]));
  assert.equal(garde.ok, true);
  assert.equal(garde.data.membres.length, etat.base.membres.length, "base entière, au format d'un fichier de sauvegarde");
  assert.equal(garde.data.adminJournal, undefined, "le journal (propriétaire) ne part pas dans la copie");
  // La sauvegarde de nuit (avec fichiers) emporte la copie
  const nuit = await appeler({ action: "admin_export_backup", adminEmail: ADMIN.email, adminCode: ADMIN.code });
  assert.ok(nuit.json.data._fichiers.fichiers.some((f) => f.bucket === "sauvegardes" && f.path === r.json.chemin), "copie incluse dans la sauvegarde de nuit");
  const src = fs.readFileSync(path.join(RACINE, "supabase/functions/public-api/index.ts"), "utf8");
  assert.ok(src.includes("if (bucket === BUCKET_COPIES) continue;"), "jamais proposée au nettoyage");
  // Admin limité : refusé
  etat.base.adminEmails = [ADMIN.email, { email: "redac@exemple.fr", permissions: ["actualites"] }];
  etat.base.adminCredentials.push({ email: "redac@exemple.fr", code: "CodeRedac7" });
  const k = await appeler({ action: "admin_copie_serveur", adminEmail: "redac@exemple.fr", adminCode: "CodeRedac7", motif: "reinitialisation" });
  assert.notEqual(k.json?.ok, true);
  assert.equal(Object.keys(etat.fichiers.sauvegardes).length, 1);
});

// ─── 👋 Date limite passée : retrait automatique des non-payés sans rien perdre ───

test("date limite passée (tâche de nuit) : les « en attente » restent, les retirés gardent leur fiche (sauf le code)", async () => {
  const hier = new Date(Date.now() - 2 * 86400_000).toISOString().slice(0, 10);
  etat.base.insc_close_date = hier;
  etat.base.seasonRemindersDisabled = false;
  etat.base.formerMembers = [];
  etat.base.membres.push(
    { id: "m-att", nom: "Paul Attente", email: "paul@exemple.fr", type: "Adulte", ok: false, enAttente: true, code: "h$x" },
    { id: "m-part", nom: "Zoé Partie", email: "zoe@exemple.fr", tel: "0611223344", sexe: "F", type: "Etudiant", ok: false, code: "h$seltest$abc", justificatif: { path: "j/zoe.pdf", name: "carte.pdf", type: "application/pdf", uploadedAt: "2026-09-01", saison: "2026-2027" } },
  );
  const r = await appeler({ action: "cleanup_expired", secret: "secret-taches-test" });
  assert.equal(r.json?.ok, true, r.texte);
  assert.ok(etat.base.membres.some((m) => m.id === "m-att"), "la personne en attente n'est pas supprimée");
  assert.ok(!etat.base.membres.some((m) => m.id === "m-part"), "la non-payée est retirée");
  const zoe = etat.base.formerMembers.find((m) => m.email === "zoe@exemple.fr");
  assert.ok(zoe, "gardée dans les anciens adhérents");
  assert.equal(zoe.tel, "0611223344");
  assert.equal(zoe.sexe, "F");
  assert.equal(zoe.justificatif.path, "j/zoe.pdf");
  assert.equal(zoe.code, undefined, "le code n'est jamais gardé");
});

test("date limite passée mais personne n'a payé (date mal tapée au lancement de la saison) : personne n'est retiré, le propriétaire est prévenu", async () => {
  etat.base = baseDeTest();
  etat.base.insc_close_date = "2026-01-15";
  etat.base.formerMembers = [];
  etat.base.membres = Array.from({ length: 6 }, (_, i) => ({ id: `np${i}`, nom: `Personne ${i}`, email: `np${i}@exemple.fr`, type: "Adulte", ok: false, code: "h$x" }));
  const r = await appeler({ action: "cleanup_expired", secret: "secret-taches-test" });
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal(r.json?.skipped, true, r.texte);
  assert.equal(etat.base.membres.length, 6, "tout le monde est encore là");
  // Dès qu'une personne a payé, la règle normale reprend
  etat.base.membres[0].ok = true;
  const r2 = await appeler({ action: "cleanup_expired", secret: "secret-taches-test" });
  assert.equal(r2.json?.removed, 5, r2.texte);
  assert.equal(etat.base.formerMembers.length, 5, "fiches gardées dans les anciens adhérents");
});

test("juste après la connexion, l'espace adhérent s'ouvre avec la version visiteur (sans noms) : il ne doit pas planter", async () => {
  const { compiler } = await import("./outils/compiler.mjs");
  const T = await import(compiler("src/lib/types.ts", "types-connexion.mjs"));
  etat.base = baseDeTest();
  etat.base.inscrits_tournoi = [{ id: "i1", tournoiId: "t1", joueurs: "Paul Attente / Marie Secrète", resultat: "1/8" }];
  etat.base.archives = [{ y1: 2025, y2: 2026, config_tournois: [], inscrits_tournoi: [{ id: "i0", tournoiId: "t0", joueurs: "Marie Secrète / Alex Admin" }] }];
  const { json } = await appeler({ action: "fetch_public" });
  assert.equal(json.inscrits_tournoi[0].joueurs, undefined, "le serveur ne donne pas les noms à un visiteur");
  for (const l of [json.inscrits_tournoi, json.archives[0].inscrits_tournoi]) {
    const surs = T.inscritsAvecNoms(l);
    assert.equal(surs.length, 1, "le nombre d'inscrits reste juste");
    assert.equal(surs[0].joueurs.toLowerCase().includes("marie"), false);
  }
  assert.equal(T.inscritsAvecNoms(etat.base.inscrits_tournoi)[0].joueurs, "Paul Attente / Marie Secrète", "noms gardés pour un adhérent");
  assert.deepEqual(T.inscritsAvecNoms(undefined), []);
  const db = fs.readFileSync(new URL("../src/lib/db.ts", import.meta.url), "utf8");
  assert.equal((db.match(/inscritsAvecNoms\(/g) ?? []).length, 2, "saison en cours et saisons archivées");
});

test("lecture de la base ratée une seconde : aucune action ne peut remplacer la base par une base presque vide", async () => {
  const actions = [
    { action: "contact", name: "Visiteur Test", email: "visiteur@exemple.fr", message: "Bonjour, une question" },
    { action: "add_membre", nom: "Zoé Essai", email: "zoe.essai@exemple.fr", tel: "0612345678", code: "abcdefgh1", type: "Adulte", sexe: "F", rgpdOk: true, conditionsOk: true },
    { action: "prevenir_reouverture", email: "curieux@exemple.fr" },
    { action: "track_view", path: "/" },
    { action: "reset_code_request", email: "marie.secrete@exemple.fr" },
    { action: "check_reminders", secret: "cron-secret" },
  ];
  for (const a of actions) for (let n = 1; n <= 4; n++) {
    etat.base = baseDeTest();
    etat.mailsReussis = true; etat.panneBase = n;
    try { await appeler(a); await new Promise((r) => setTimeout(r, 30)); } finally { etat.panneBase = false; }
    assert.equal(etat.base.membres?.length, baseDeTest().membres.length, `${a.action}, ${n} lecture(s) ratée(s) : adhérents toujours là`);
  }
});

test("écriture ratée une fois pendant que quelqu'un d'autre enregistre : rien n'est effacé, les deux changements restent", async () => {
  etat.mailsReussis = true;
  const nb = etat.base.membres.length;
  const quelquUn = () => { etat.base = { ...etat.base, _rev: (Number(etat.base._rev) || 0) + 1, membres: [...etat.base.membres, { id: "m-autre", nom: "Autre Personne", email: "autre@exemple.fr", type: "Adulte" }] }; };
  etat.panneEcriture = [quelquUn];
  try { await appeler({ action: "contact", name: "Visiteur Test", email: "visiteur@exemple.fr", message: "Bonjour, une question" }); } finally { etat.panneEcriture = []; }
  assert.equal(etat.base.membres.length, nb + 1, "l'adhérent ajouté entre-temps est toujours là");
  assert.ok(etat.base.contactMessages.some((m) => m.name === "Visiteur Test"), "le message aussi est enregistré");
  // Panne qui dure : on abandonne proprement, sans jamais écrire en force
  const avant = JSON.stringify(etat.base);
  etat.panneEcriture = Array.from({ length: 30 }, () => () => {});
  try { await appeler({ action: "contact", name: "Deuxième Visiteur", email: "deux@exemple.fr", message: "Bonjour encore" }); } finally { etat.panneEcriture = []; }
  assert.equal(JSON.stringify(etat.base), avant);
});

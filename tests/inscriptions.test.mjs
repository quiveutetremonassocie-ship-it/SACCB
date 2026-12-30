// 🚪 Qui peut s'inscrire : demandes au bureau, renouvellements, liste d'attente (fausses données, rien ne part).
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { demarrer, appeler, avancerHorloge, etat, mailsIntercepte } from "./outils/fauxServeur.mjs";
import { ADMIN, baseDeTest, chiffrer } from "./outils/donnees.mjs";

const ADM = { adminEmail: ADMIN.email, adminCode: ADMIN.code };
let serveur;
before(async () => { serveur = await demarrer(); });
beforeEach(() => { avancerHorloge(61 * 60_000); etat.base = baseDeTest(); etat.ecritures = 0; etat.ecrituresMembres = 0; etat.appelsExterieurs = []; etat.fichiers = {}; etat.mailsReussis = true; etat.externe = null; });

const inscrire = (plus = {}, ip) => appeler({ action: "add_membre", conditionsAcceptees: true, nom: "Nina Nouvelle", email: "nina@exemple.fr", tel: "0633445566", type: "Adulte", paymentMethod: "online", code: "CodeNina1", ...plus }, ip);
const decider = (ids, accepter, plus = {}) => appeler({ action: "admin_inscription_decision", ...ADM, ids, accepter, ...plus });
const mails = () => mailsIntercepte().map((m) => ({ a: m.to.map((t) => t.email ?? t), sujet: m.subject, html: m.htmlContent ?? m.html, pieces: m.attachment ?? [] }));
const mailsA = (email) => mails().filter((m) => m.a.includes(email));
const demandes = () => etat.base.demandesInscription ?? [];
const membre = (email) => etat.base.membres.find((m) => m.email === email);
const helloasso = (email, montant = 5000, formSlug = "tarif-adulte") => appeler({ eventType: "Order", data: { payer: { email }, amount: { total: montant }, formSlug } }, undefined, { "x-helloasso-secret": "secret-helloasso-test" });

// ─── Personne inconnue ───

test("une personne inconnue n'entre pas dans la liste : sa demande attend, elle et le bureau reçoivent un mail, sans lien de paiement", async () => {
  const r = await inscrire();
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal(r.json.demande, true, "le site sait qu'il ne faut pas ouvrir HelloAsso");
  assert.equal(etat.base.membres.length, 3, "pas dans les adhérents");
  assert.equal(demandes().length, 1);
  assert.equal(demandes()[0].nom, "Nina Nouvelle");
  assert.equal(demandes()[0].ok, undefined);
  assert.ok(demandes()[0].conditionsAcceptees?.le, "conditions acceptées notées");
  assert.ok(!JSON.stringify(etat.base).includes("CodeNina1"), "mot de passe chiffré");
  assert.equal(mailsA("nina@exemple.fr").length, 1);
  assert.match(mailsA("nina@exemple.fr")[0].sujet, /demande d'inscription/);
  assert.ok(!mailsA("nina@exemple.fr")[0].html.includes("helloasso.com"), "rien à payer avant la réponse");
  assert.equal(mails().length, 2, "un mail pour elle, un pour le bureau");
  assert.ok(etat.base.emailHistory.some((h) => h.type === "demande_inscription"));
});

test("les mails d'inscription sont partis AVANT la réponse : rien ne dépend de ce qui se passe après", async () => {
  const retenir = globalThis.EdgeRuntime.waitUntil;
  globalThis.EdgeRuntime.waitUntil = () => {}; // rien n'est garanti après la réponse
  etat.externe = async () => { await new Promise((r) => setTimeout(r, 60)); return null; }; // service de mail un peu lent
  const partis = () => (etat.base.emailHistory ?? []).filter((h) => h.status === "sent").map((h) => h.type).sort();
  try {
    assert.equal((await inscrire()).json.demande, true);
    assert.deepEqual(partis(), ["admin_demande_inscription", "demande_inscription"]);
    etat.base = { ...baseDeTest(), validationInscriptions: false };
    assert.equal((await inscrire()).json.ok, true);
    assert.deepEqual(partis(), ["admin_new_registration_notif", "registration_pending"]);
    etat.base = { ...baseDeTest() };
    const r = await inscrire({ nom: "Paul Attente", email: "paul.attente@exemple.fr", code: "CodePaul" });
    assert.equal(r.json.renewed, true, r.texte);
    assert.deepEqual(partis(), ["registration_pending"]);
  } finally { globalThis.EdgeRuntime.waitUntil = retenir; etat.externe = null; }
});

test("demande : invisible du public, sans mot de passe dans l'admin, et impossible à effacer ou inventer en enregistrant l'admin", async () => {
  await inscrire();
  const pub = await appeler({ action: "fetch_public" });
  assert.ok(!pub.texte.includes("nina@exemple.fr") && !pub.texte.includes("Nina"), "rien côté public");
  assert.equal(pub.json.validationInscriptions, true);
  const vue = (await appeler({ action: "admin_fetch", email: ADMIN.email, code: ADMIN.code })).json.data;
  assert.equal(vue.demandesInscription[0].nom, "Nina Nouvelle");
  assert.equal("code" in vue.demandesInscription[0], false);
  const r = await appeler({ action: "admin_save", email: ADMIN.email, code: ADMIN.code, base: vue, data: { ...structuredClone(vue), demandesInscription: [], sauvegardePC: "2020-01-01", quota: 70 } });
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal(etat.base.quota, 70);
  assert.equal(demandes().length, 1, "toujours là");
  assert.ok(demandes()[0].code, "avec son mot de passe");
  assert.equal(etat.base.sauvegardePC, undefined);
});

test("accepter : la personne entre dans la liste, reçoit le lien de paiement, et peut se connecter avec son mot de passe", async () => {
  await inscrire();
  const id = demandes()[0].id;
  // Avant la réponse : on lui dit d'attendre (seulement avec le bon mot de passe)
  const avant = await appeler({ action: "verify_membre", email: "nina@exemple.fr", code: "CodeNina1" });
  assert.match(avant.json.reason, /attend encore la réponse du bureau/);
  assert.match((await appeler({ action: "verify_membre", email: "nina@exemple.fr", code: "autre" })).json.reason, /incorrect/);
  etat.appelsExterieurs = [];
  const r = await decider([id], true);
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal(r.json.mailEnvoye, true);
  assert.equal(membre("nina@exemple.fr").ok, false, "reste à payer");
  assert.equal(membre("nina@exemple.fr").demandeLe, undefined);
  assert.equal(demandes().length, 0);
  assert.match(mailsA("nina@exemple.fr")[0].html, /helloasso\.com/);
  assert.match(JSON.stringify(etat.base.adminJournal), /Inscription acceptée : Nina Nouvelle/);
  const apres = await appeler({ action: "verify_membre", email: "nina@exemple.fr", code: "CodeNina1" });
  assert.equal(apres.json?.ok, true, apres.texte);
  assert.equal((await decider([id], true)).status, 404, "déjà traitée");
});

test("refuser : rien dans la liste, justificatif mis à la corbeille (effacé au bout de 6 mois), mail seulement si demandé", async () => {
  await inscrire({ type: "Etudiant" });
  const pdf = Buffer.from("%PDF-1.4 carte").toString("base64");
  const j = await appeler({ action: "upload_justificatif", email: "nina@exemple.fr", membreId: demandes()[0].id, code: "CodeNina1", fileData: pdf, fileName: "carte.pdf", contentType: "application/pdf" });
  assert.equal(j.json?.ok, true, j.texte);
  assert.equal(Object.keys(etat.fichiers.justificatifs).length, 1);
  etat.appelsExterieurs = [];
  const r = await decider([demandes()[0].id], false, { notify: true, message: "Le club est <b>complet</b> cette saison." });
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal(demandes().length, 0);
  assert.equal(etat.base.membres.length, 3);
  const corbeille = Object.entries(etat.fichiers.serveur).filter(([f]) => f.startsWith("corbeille/")).map(([, o]) => JSON.parse(new TextDecoder().decode(o)));
  assert.deepEqual(corbeille, Object.keys(etat.fichiers.justificatifs).map((path) => ({ bucket: "justificatifs", path })));
  assert.equal(mailsA("nina@exemple.fr").length, 1);
  assert.match(mailsA("nina@exemple.fr")[0].html, /complet/);
  await inscrire({ email: "autre@exemple.fr", nom: "Autre Personne" });
  etat.appelsExterieurs = [];
  assert.equal((await decider([demandes()[0].id], false, { notify: false })).json?.ok, true);
  assert.deepEqual(mails(), []);
});

test("répondre à une demande : refusé à un inconnu, à un admin en lecture seule et à un admin sans la rubrique Adhérents", async () => {
  await inscrire();
  etat.base.adminEmails = [ADMIN.email, { email: "redac@exemple.fr", permissions: ["actualites"] }, { email: "lecteur@exemple.fr", readOnly: true }];
  etat.base.adminCredentials.push({ email: "redac@exemple.fr", code: "CodeRedac7" }, { email: "lecteur@exemple.fr", code: "CodeLect7" });
  for (const [adminEmail, adminCode] of [["x@exemple.fr", "faux"], ["redac@exemple.fr", "CodeRedac7"], ["lecteur@exemple.fr", "CodeLect7"]]) {
    const r = await appeler({ action: "admin_inscription_decision", adminEmail, adminCode, ids: [demandes()[0].id], accepter: true });
    assert.notEqual(r.json?.ok, true, adminEmail);
  }
  assert.equal(demandes().length, 1);
});

test("quota : on ne peut pas accepter plus de monde que de places", async () => {
  await inscrire();
  etat.base.quota = 3;
  const r = await decider([demandes()[0].id], true);
  assert.equal(r.json.ok, false);
  assert.match(r.json.reason, /complet/);
  assert.equal(demandes().length, 1, "la demande reste");
});

test("personne notée d'avance : inscription directe (accents, majuscules et ordre sans importance), et sa note est retirée", async () => {
  etat.base.invitesInscription = [{ id: "i1", nom: "NOUVELLE  Nina" }, { id: "i2", nom: "Zoé Martin" }];
  const r = await inscrire({ nom: "Nina Nouvelle" });
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal(r.json.demande, undefined);
  assert.ok(membre("nina@exemple.fr"));
  assert.deepEqual(etat.base.invitesInscription.map((x) => x.id), ["i2"]);
  // « Zoé M. » ne suffit pas à passer pour Zoé Martin
  assert.equal((await inscrire({ nom: "Zoé M.", email: "faux@exemple.fr" })).json.demande, true);
  assert.equal(serveur.memeNom("Zoé MARTIN", "martin zoe"), true);
  assert.equal(serveur.memeNom("", ""), false);
});

test("vérification coupée dans les réglages : tout le monde s'inscrit directement, comme avant", async () => {
  etat.base.validationInscriptions = false;
  const r = await inscrire();
  assert.equal(r.json.demande, undefined);
  assert.ok(membre("nina@exemple.fr"));
  assert.equal((await appeler({ action: "fetch_public" })).json.validationInscriptions, false);
});

test("ancien adhérent : sa demande dit au bureau qu'il est déjà venu", async () => {
  etat.base.formerMembers = [{ nom: "Nouvelle Nina", email: "ancienne@exemple.fr", saison: "2024-2025" }];
  await inscrire();
  assert.equal(demandes()[0].dejaVenu, "2024-2025");
  assert.match(mails().find((m) => !m.a.includes("nina@exemple.fr")).html, /2024-2025/);
});

test("groupe : une personne inconnue suffit à faire attendre tout le monde, avec un seul mail pour les deux", async () => {
  const groupe = [{ nom: "Nina Nouvelle", email: "nina@exemple.fr" }, { nom: "Tom Nouvelle", email: "nina@exemple.fr" }];
  const ip = "10.50.0.1";
  for (const p of groupe) assert.equal((await inscrire({ nom: p.nom, grouped: true, groupe }, ip)).json?.demande, true, p.nom);
  assert.equal(demandes().length, 2);
  assert.equal(mailsA("nina@exemple.fr").length, 1);
  assert.match(mailsA("nina@exemple.fr")[0].html, /Tom Nouvelle/);
  // Notés d'avance tous les deux : direct
  etat.base = { ...baseDeTest(), invitesInscription: groupe.map((p, i) => ({ id: "i" + i, nom: p.nom })) };
  for (const p of groupe) assert.equal((await inscrire({ nom: p.nom, grouped: true, groupe }, ip)).json?.demande, undefined, p.nom);
  assert.equal(etat.base.membres.filter((m) => m.email === "nina@exemple.fr").length, 2);
});

test("accepter un groupe : un seul mail pour les deux personnes", async () => {
  const groupe = [{ nom: "Nina Nouvelle", email: "nina@exemple.fr" }, { nom: "Tom Nouvelle", email: "nina@exemple.fr" }];
  for (const p of groupe) await inscrire({ nom: p.nom, grouped: true, groupe });
  assert.equal(new Set(demandes().map((d) => d.id)).size, 2, "deux identifiants différents");
  etat.appelsExterieurs = [];
  assert.equal((await decider(demandes().map((d) => d.id), true)).json?.ok, true);
  assert.equal(etat.base.membres.filter((m) => m.email === "nina@exemple.fr").length, 2);
  assert.equal(mailsA("nina@exemple.fr").length, 1);
});

test("refaire sa demande la remplace au lieu d'en créer une deuxième ; sans le bon mot de passe, elle est refusée", async () => {
  await inscrire();
  const id = demandes()[0].id;
  assert.equal((await inscrire({ tel: "0699999999" })).json?.ok, true);
  assert.equal(demandes().length, 1);
  assert.equal(demandes()[0].id, id);
  assert.equal(demandes()[0].tel, "0699999999");
  const r = await inscrire({ code: "Intrus123" });
  assert.equal(r.json.ok, false);
  assert.match(r.json.reason, /déjà en attente/);
  assert.equal(await serveurVerifie("nina@exemple.fr", "CodeNina1"), true, "le mot de passe d'origine marche toujours");
});
const serveurVerifie = async (email, code) => /attend encore/.test((await appeler({ action: "verify_membre", email, code })).json.reason ?? "");

// ─── Failles bouchées ───

test("inscriptions fermées : le serveur refuse, même en l'appelant directement", async () => {
  etat.base.insc_open = false;
  const r = await inscrire();
  assert.equal(r.status, 403);
  assert.match(r.json.reason, /fermées/);
  assert.equal(etat.ecritures, 0);
});

test("adresse d'un adhérent pas encore à jour : un inconnu ne peut ni changer son nom, ni son mot de passe, ni se greffer sur son compte", async () => {
  const paul = JSON.stringify(membre("paul.attente@exemple.fr"));
  for (const plus of [{ nom: "Pirate Inconnu" }, { nom: "Paul Attente" }, { nom: "Pirate Inconnu", grouped: true }, { nom: "Paul Attente", grouped: true }]) {
    const r = await inscrire({ email: "paul.attente@exemple.fr", code: "Pirate123", ...plus });
    assert.equal(r.json.ok, false, JSON.stringify(plus));
    assert.equal(r.json.connexion, true, "on l'envoie vers la connexion");
  }
  assert.equal(JSON.stringify(membre("paul.attente@exemple.fr")), paul, "fiche intacte");
  assert.equal(etat.base.membres.length, 3);
  assert.equal(demandes().length, 0);
});

test("adresse d'un adhérent à jour : personne ne peut ajouter une fiche en groupe sans son mot de passe", async () => {
  const r = await inscrire({ email: "marie.secrete@exemple.fr", grouped: true, code: "Pirate123" });
  assert.equal(r.json.ok, false);
  assert.equal(etat.base.membres.length, 3);
});

test("renouvellement : avec son mot de passe, l'adhérent met sa fiche à jour sans passer par le bureau", async () => {
  const code = membre("paul.attente@exemple.fr").code;
  const r = await inscrire({ nom: "ATTENTE Paul", email: "paul.attente@exemple.fr", tel: "0655555555", code: "CodePaul", type: "Adulte" });
  assert.equal(r.json?.renewed, true, r.texte);
  assert.equal(etat.base.membres.length, 3, "pas de doublon");
  assert.equal(membre("paul.attente@exemple.fr").tel, "0655555555");
  assert.equal(membre("paul.attente@exemple.fr").nom, "Paul Attente", "le nom déjà noté ne change pas");
  assert.equal(membre("paul.attente@exemple.fr").code, code, "même mot de passe");
  assert.match(mailsA("paul.attente@exemple.fr")[0].sujet, /renouvellement/);
  // Bon mot de passe mais autre nom : la fiche n'est jamais écrasée
  const autre = await inscrire({ nom: "Léa Autre", email: "paul.attente@exemple.fr", code: "CodePaul" });
  assert.equal(autre.json.ok, false);
  assert.match(autre.json.reason, /Paul/);
});

test("deviner un mot de passe par le formulaire d'inscription bloque le compte, comme à la connexion", async () => {
  let bloque = false;
  etat.base.membres.push({ id: "m-dev", nom: "Dev Viner", email: "devine@exemple.fr", tel: "0600000000", type: "Adulte", ok: false, code: chiffrer("CodeDevine") });
  for (let i = 0; i < 12 && !bloque; i++) bloque = (await inscrire({ nom: "Dev Viner", email: "devine@exemple.fr", code: "Essai" + i + "abc" })).status === 429;
  assert.ok(bloque);
  assert.equal((await inscrire({ nom: "Dev Viner", email: "devine@exemple.fr", code: "CodeDevine" })).status, 429, "même le bon attend");
});

test("une famille de 5 peut s'inscrire depuis la même connexion ; un robot est arrêté", async () => {
  const statuts = [];
  for (let i = 0; i < 14; i++) statuts.push((await inscrire({ nom: `Personne Numero${String.fromCharCode(97 + i)}`, email: `p${i}@exemple.fr` }, "10.60.0.1")).status);
  assert.deepEqual(statuts.slice(0, 12), Array(12).fill(200));
  assert.deepEqual(statuts.slice(12), [429, 429]);
});

// ─── Paiements ───

test("payer avant la réponse du bureau : le paiement est noté sur la demande, et l'acceptation valide directement", async () => {
  await inscrire();
  assert.equal((await helloasso("nina@exemple.fr")).json?.ok, true);
  assert.equal(demandes()[0].paiement.montant, 50);
  etat.appelsExterieurs = [];
  assert.equal((await decider([demandes()[0].id], true)).json?.ok, true);
  assert.equal(membre("nina@exemple.fr").ok, true, "à jour");
  assert.ok(membre("nina@exemple.fr").paymentDate);
  assert.ok(!mailsA("nina@exemple.fr")[0].html.includes("helloasso.com"), "on ne lui redemande pas de payer");
});

test("paiement HelloAsso de quelqu'un que le site ne connaît pas : Gabin est prévenu une seule fois", async () => {
  await helloasso("inconnu@exemple.fr");
  await helloasso("inconnu@exemple.fr");
  assert.equal(etat.base.membres.filter((m) => m.ok).length, 2);
  const recus = mailsA("gabin.binay@gmail.com").filter((m) => /Paiement sans adhérent/.test(m.sujet));
  assert.equal(recus.length, 1);
  assert.match(recus[0].html, /50 €[\s\S]*inconnu@exemple\.fr/);
});

// ─── « Me prévenir à la réouverture » ───

test("me prévenir à la réouverture : adresse gardée hors du public, un seul mail au moment choisi par le bureau, puis effacée", async () => {
  etat.base.insc_open = false;
  const noter = (email, plus = {}) => appeler({ action: "prevenir_reouverture", email, ...plus });
  assert.equal((await noter("pas une adresse")).status, 400);
  assert.equal((await noter("robot@exemple.fr", { website: "x" })).json?.ok, true);
  for (const e of ["lea@exemple.fr", "LEA@exemple.fr", "tom@exemple.fr"]) assert.equal((await noter(e)).json?.ok, true);
  assert.deepEqual(etat.base.attenteReouverture.map((x) => x.email), ["lea@exemple.fr", "tom@exemple.fr"]);
  assert.ok(!(await appeler({ action: "fetch_public" })).texte.includes("lea@exemple.fr"));
  // Fermé : l'envoi est refusé
  const envoyer = () => appeler({ action: "admin_prevenir_reouverture", ...ADM, op: "envoyer" });
  assert.equal((await envoyer()).json.ok, false);
  await appeler({ action: "admin_prevenir_reouverture", ...ADM, op: "retirer", id: etat.base.attenteReouverture[1].id });
  assert.equal(etat.base.attenteReouverture.length, 1);
  assert.deepEqual(mails().filter((m) => !m.a.includes("gabin.binay@gmail.com")), [], "aucun mail avant l'ouverture");
  etat.base.insc_open = true;
  assert.equal((await noter("zoe@exemple.fr")).json.ouvertes, true, "déjà ouvertes : rien à noter");
  const r = await envoyer();
  assert.deepEqual([r.json.envoyes, r.json.reste], [1, 0], r.texte);
  assert.equal(mailsA("lea@exemple.fr").length, 1);
  assert.deepEqual(etat.base.attenteReouverture, []);
  assert.ok(!JSON.stringify(etat.base).includes("lea@exemple.fr"), "adresse effacée partout, même de l'historique des mails");
});

test("me prévenir à la réouverture : si le mail ne part pas, l'adresse reste dans la liste", async () => {
  etat.base.attenteReouverture = [{ id: "r1", email: "lea@exemple.fr", le: "2026-12-01T10:00:00Z" }];
  etat.mailsReussis = false;
  const r = await appeler({ action: "admin_prevenir_reouverture", ...ADM, op: "envoyer" });
  assert.deepEqual([r.json.envoyes, r.json.reste], [0, 1]);
  assert.equal(etat.base.attenteReouverture.length, 1);
});

// ─── Bon de retrait dans l'espace adhérent ───

test("bon de retrait : l'adhérent télécharge le sien, une fois payé ; jamais celui d'un autre", async () => {
  const commande = { id: "ts1", membreId: "m-marie", prenom: "Marie", nom: "Secrète", taille: "M", couleur: "Noir", createdAt: "2026-11-20T10:00:00Z" };
  etat.base.tshirtOrders = [commande];
  const bon = (plus = {}) => appeler({ action: "tshirt_bon", email: "marie.secrete@exemple.fr", code: "CodeMarieXy", membreId: "m-marie", ...plus });
  assert.equal((await bon()).status, 403, "pas encore payé");
  etat.base.tshirtOrders = [{ ...commande, paid: true, paidAt: "2026-12-02T10:00:00Z" }];
  const r = await bon();
  assert.equal(r.json?.ok, true, r.texte);
  assert.match(r.json.fichier, /^bon-de-retrait.*\.pdf$/);
  assert.equal(Buffer.from(r.json.base64, "base64").subarray(0, 5).toString(), "%PDF-");
  assert.notEqual((await bon({ code: "faux" })).json?.ok, true);
  const paul = await appeler({ action: "tshirt_bon", email: "paul.attente@exemple.fr", code: "CodePaul", membreId: "m-marie" });
  assert.notEqual(paul.json?.ok, true, "Paul n'a pas le bon de Marie");
});

test("demande acceptée après la date limite : 15 jours pour payer, puis le nettoyage de la nuit la range dans les anciens", async () => {
  await inscrire();
  etat.base.insc_open = false;
  etat.base.insc_close_date = "2026-10-31";
  assert.equal((await decider([demandes()[0].id], true)).json?.ok, true);
  assert.ok(!mailsA("nina@exemple.fr").at(-1).html.includes("À régler avant le"), "pas de date déjà passée dans le mail");
  const nettoyer = () => appeler({ action: "cleanup_expired", secret: "secret-taches-test" });
  assert.equal((await nettoyer()).json?.ok, true);
  assert.ok(membre("nina@exemple.fr"), "encore là la nuit suivante");
  assert.equal(membre("paul.attente@exemple.fr"), undefined, "les autres non-payés sont retirés comme avant");
  avancerHorloge(16 * 86_400_000);
  await nettoyer();
  assert.equal(membre("nina@exemple.fr"), undefined);
  assert.ok(etat.base.formerMembers.some((m) => m.email === "nina@exemple.fr"), "fiche gardée dans les anciens");
});

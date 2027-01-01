// 🔔 Alertes du propriétaire, sauvegarde de secours, rappels automatiques (fausses données, rien ne part).
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { demarrer, appeler, avancerHorloge, etat, mailsIntercepte } from "./outils/fauxServeur.mjs";
import { ADMIN, baseDeTest } from "./outils/donnees.mjs";
import { b64u, fauxTelephone, lireMessage } from "./outils/fauxTelephone.mjs";

const PROPRIO = "gabin.binay@gmail.com";
const ADM = { adminEmail: ADMIN.email, adminCode: ADMIN.code };
const CRON = { secret: "secret-taches-test" };
const H = 3_600_000;
let serveur, recues; // notifications reçues par les faux téléphones : [{ tel, titre, corps, tag, badge }]
const telephones = new Map();

before(async () => {
  serveur = await demarrer();
  for (const nom of ["proprio", "proprio2", "admin"]) telephones.set(nom, await fauxTelephone(`https://fcm.googleapis.com/fcm/send/${nom}`));
});
beforeEach(() => {
  avancerHorloge(7 * H); // au-delà des 6 h pendant lesquelles un même problème n'est pas répété
  etat.base = { ...baseDeTest(), adminEmails: [ADMIN.email, PROPRIO] };
  etat.ecritures = 0; etat.appelsExterieurs = []; etat.fichiers = {}; etat.mailsReussis = true; recues = [];
  etat.externe = async (url, init) => {
    if (!url.startsWith("https://fcm.googleapis.com/")) return null;
    const tel = url.split("/").pop();
    recues.push({ tel, ...(await lireMessage(telephones.get(tel), init)) });
    return new Response("", { status: 201 });
  };
  serveur.problemesAnnonces.delete("place");
});

/** Active les alertes sur des appareils : { proprio: PROPRIO, admin: ADMIN.email }… */
function activer(appareils, coupees = {}) {
  etat.fichiers.serveur = { ...etat.fichiers.serveur, "alertes/abonnements.json": new TextEncoder().encode(JSON.stringify(Object.entries(appareils).map(([nom, email]) => {
    const { endpoint, keys } = telephones.get(nom).abonnement;
    return { email, endpoint, ...keys, le: "2026-12-09T00:00:00Z", ...(coupees[nom] ? { coupees: coupees[nom] } : {}) };
  }))) };
}
const mails = () => mailsIntercepte().map((m) => ({ a: m.to.map((t) => t.email ?? t), sujet: m.subject, html: m.htmlContent ?? m.html, pieces: m.attachment ?? [] }));
const inscrire = (plus = {}) => appeler({ action: "add_membre", conditionsAcceptees: true, nom: "Nina Nouvelle", email: `nina${Math.random().toString(36).slice(2, 8)}@exemple.fr`, tel: "0633445566", type: "Adulte", paymentMethod: "online", code: "CodeNina1", ...plus });
const jour = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date(Date.now() + n * 24 * H));

// ─── Qui reçoit quoi ───

test("demande d'inscription : le propriétaire et les admins qui gèrent les adhérents sont prévenus, avec le bon chiffre rouge", async () => {
  etat.base.adminEmails = [PROPRIO, { email: ADMIN.email, permissions: ["tournois"] }];
  activer({ proprio: PROPRIO, admin: ADMIN.email });
  await inscrire();
  assert.deepEqual(recues.map((r) => r.tel), ["proprio"], "pas l'admin limité aux tournois");
  assert.match(recues[0].titre, /Demande d'inscription/);
  assert.match(recues[0].corps, /Nina Nouvelle/);
  assert.equal(recues[0].badge, 1 + 1, "la demande + la question AG de la fausse base");
});

test("ce qui se passe sur le site ne prévient que le propriétaire, jamais les autres admins", async () => {
  activer({ proprio: PROPRIO, admin: ADMIN.email });
  etat.base.validationInscriptions = false;
  await inscrire();
  await appeler({ eventType: "Order", data: { payer: { email: "paul.attente@exemple.fr" }, amount: { total: 3000 }, formSlug: "tarif-etudiant" } }, undefined, { "x-helloasso-secret": "secret-helloasso-test" });
  await appeler({ action: "member_contact", email: "marie.secrete@exemple.fr", code: "CodeMarieXy", membreId: "m-marie", newTel: "0699887766" });
  assert.deepEqual([...new Set(recues.map((r) => r.tel))], ["proprio"]);
  assert.deepEqual(recues.map((r) => r.titre), ["🎉 Nouvelle inscription", "💳 Cotisation payée", "✏️ Coordonnées modifiées"]);
  assert.equal(new Set(recues.map((r) => r.tag)).size, 3, "aucune ne remplace l'autre");
  assert.ok(!JSON.stringify(recues).includes("0699887766"), "le numéro n'est pas écrit dans la notification");
});

test("familles : couper « Adhérents » sur un appareil ne coupe rien sur l'autre, ni les problèmes", async () => {
  activer({ proprio: PROPRIO, proprio2: PROPRIO });
  etat.base.adminCredentials.push({ email: PROPRIO, code: "CodeProprio" });
  const moi = { adminEmail: PROPRIO, adminCode: "CodeProprio" };
  const endpoint = telephones.get("proprio").abonnement.endpoint;
  const r = await appeler({ action: "admin_alertes_choix", ...moi, endpoint, coupees: ["adherents", "nimportequoi"] });
  assert.equal(r.json?.ok, true, r.texte);
  assert.deepEqual((await appeler({ action: "admin_alertes_etat", ...moi, endpoint })).json.coupees, ["adherents"]);
  recues = [];
  await inscrire();
  assert.deepEqual(recues.map((x) => x.tel), ["proprio2"]);
  recues = [];
  await appeler({ action: "signaler_probleme", quoi: "site", ...CRON });
  assert.deepEqual(recues.map((x) => x.tel).sort(), ["proprio", "proprio2"]);
  // Un autre admin ne peut pas régler l'appareil du propriétaire
  await appeler({ action: "admin_alertes_choix", ...ADM, endpoint, coupees: ["problemes"] });
  assert.deepEqual((await appeler({ action: "admin_alertes_etat", ...moi, endpoint })).json.coupees, ["adherents"]);
});

// ─── Problèmes ───

test("problème : notification et note au journal, pas répété avant 6 h ; sans appareil activé, il part par mail", async () => {
  activer({ proprio: PROPRIO });
  const signaler = () => appeler({ action: "signaler_probleme", quoi: "rappels", ...CRON });
  assert.equal((await signaler()).json.annonce, true);
  assert.equal((await signaler()).json.annonce, false);
  assert.equal(recues.length, 1);
  assert.deepEqual(mails(), []);
  assert.match(JSON.stringify(etat.base.adminJournal), /Tâche automatique ratée/);
  avancerHorloge(7 * H);
  etat.fichiers.serveur["alertes/abonnements.json"] = new TextEncoder().encode("[]");
  assert.equal((await signaler()).json.annonce, true);
  assert.deepEqual(mails().map((m) => m.a), [[PROPRIO]]);
  assert.equal((await appeler({ action: "signaler_probleme", quoi: "<b>texte libre</b>", ...CRON })).status, 400, "seulement les problèmes prévus");
});

test("un mail refusé par Brevo ET par Resend est signalé (sans donner de code secret dans l'alerte)", async () => {
  activer({ proprio: PROPRIO });
  serveur.problemesAnnonces.delete("mail");
  try {
    etat.mailsReussis = false;
    await appeler({ action: "forgot_code", email: ADMIN.email });
    const a = recues.filter((r) => /mail n'est pas parti/.test(r.titre));
    assert.equal(a.length, 1);
    assert.ok(!/\d{6}/.test(a[0].corps));
  } finally { serveur.problemesAnnonces.set("mail", Infinity); }
});

test("adresses mortes : relevées une fois par jour, seulement les adhérents actuels, montrées à l'admin et jamais au public", async () => {
  activer({ proprio: PROPRIO });
  const alertesFcm = etat.externe;
  let lectures = 0;
  etat.externe = (url, init) => {
    if (!url.includes("blockedContacts")) return alertesFcm(url, init);
    lectures++;
    return new Response(JSON.stringify({ contacts: [{ email: "Marie.Secrete@exemple.fr", reason: { code: "hardBounce" }, blockedAt: "2026-12-01T10:00:00Z" }, { email: "ancien@exemple.fr", reason: { code: "hardBounce" } }] }), { status: 200 });
  };
  for (let i = 0; i < 3; i++) assert.equal((await appeler({ action: "check_reminders", heure: 10, ...CRON })).json?.ok, true);
  assert.equal(lectures, 1);
  assert.deepEqual(etat.base.mailsBloques.liste.map((x) => x.email), ["marie.secrete@exemple.fr"]);
  assert.equal(recues.filter((r) => /ne reçoit plus les mails/.test(r.titre)).length, 1);
  const pub = await appeler({ action: "fetch_public" });
  assert.ok(!pub.texte.includes("mailsBloques") && !pub.texte.includes("marie.secrete"));
  const vue = await appeler({ action: "admin_fetch", email: ADMIN.email, code: ADMIN.code });
  assert.equal(vue.json.data.mailsBloques.liste[0].raison, "adresse qui n'existe pas ou plus");
});

test("les réponses des tâches automatiques ne montrent aucun nom ni adresse (les journaux de GitHub sont publics)", async () => {
  etat.base.demandesInscription = [{ id: "d1", nom: "Nina Nouvelle", email: "nina@exemple.fr", demandeLe: new Date(Date.now()).toISOString() }];
  etat.base.sauvegardePC = new Date(Date.now() - 40 * H).toISOString();
  etat.base.insc_close_date = jour(5);
  for (const action of ["check_reminders", "check_backup_email", "cleanup_expired"]) {
    const r = await appeler({ action, heure: 10, ...CRON });
    assert.equal(r.json?.ok, true, r.texte);
    assert.ok(!/@|Paul|Marie|Nina/.test(r.texte), `${action} : ${r.texte}`);
  }
});

// ─── Sauvegarde du PC ───

const surveiller = (heure = 10) => appeler({ action: "check_backup_email", heure, ...CRON });

test("sauvegarde du PC à l'heure : aucun mail, aucune alerte, aucune écriture", async () => {
  activer({ proprio: PROPRIO });
  etat.base.sauvegardePC = new Date(Date.now() - 20 * H).toISOString();
  assert.equal((await surveiller()).json.pc, "à jour");
  assert.deepEqual([mails().length, recues.length, etat.ecritures], [0, 0, 0]);
});

test("PC en panne : notification urgente (répétée toutes les 4 h) et sauvegarde complète par mail, une fois par jour, jusqu'à ce que le PC reprenne", async () => {
  activer({ proprio: PROPRIO });
  etat.base.sauvegardePC = new Date(Date.now() - 27 * H).toISOString();
  etat.base.twoFAPending = { code: "SECRET-2FA" };
  await surveiller(3);
  assert.equal(mails().length, 1, "le mail part même la nuit");
  assert.equal(recues.length, 0, "mais le téléphone ne sonne pas");
  assert.deepEqual(mails()[0].a, [PROPRIO]);
  const copie = JSON.parse(Buffer.from(mails()[0].pieces[0].content, "base64").toString());
  assert.equal((copie.data ?? copie).membres.length, 3, "tous les adhérents y sont");
  assert.ok(!JSON.stringify(copie).includes("SECRET-2FA"));
  for (const h of [9, 11, 13, 15]) { avancerHorloge(2 * H); await surveiller(h); }
  assert.equal(mails().length, 1, "un seul mail par jour");
  assert.equal(recues.length, 2, "urgent : à 9 h, puis à 13 h");
  assert.ok(recues.every((r) => r.urgent === true && /URGENT/.test(r.titre)));
  avancerHorloge(20 * H);
  await surveiller(9);
  assert.equal(mails().length, 2, "le lendemain, un nouveau mail");
  // Le PC reprend (export demandé par le script : sans « Origin »)
  recues = [];
  assert.equal((await appeler({ action: "admin_export_backup", ...ADM })).json?.ok, true);
  assert.ok(Date.now() - Date.parse(etat.base.sauvegardePC) < 60_000 + 24 * 30 * H);
  await surveiller();
  assert.equal(recues.filter((r) => /refonctionne/.test(r.titre)).length, 1);
  assert.equal(etat.base.sauvegardeSecours, undefined);
});

test("PC en panne : une simple visite du site suffit à déclencher l'alerte, même famille coupée, une seule fois", async () => {
  activer({ proprio: PROPRIO, admin: ADMIN.email }, { proprio: ["problemes"] });
  etat.base.sauvegardePC = new Date(Date.now() - 27 * H).toISOString();
  const h = Number(new Date(Date.now()).toLocaleString("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", hour12: false })) % 24;
  if (h < 8 || h > 20) avancerHorloge(((34 - h) % 24) * H); // en journée
  for (let i = 0; i < 3; i++) assert.ok(!(await appeler({ action: "fetch_public" })).texte.includes("sauvegardePC"));
  for (let i = 0; i < 100 && recues.length === 0; i++) await new Promise((r) => setTimeout(r, 20));
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(recues.map((r) => [r.tel, r.urgent]), [["proprio", true]]);
  assert.equal(mails().length, 1);
});

test("télécharger une sauvegarde depuis l'admin ne compte pas comme la sauvegarde du PC", async () => {
  const avant = etat.base.sauvegardePC = new Date(Date.now() - 27 * H).toISOString();
  const r = await appeler({ action: "admin_export_backup", ...ADM }, undefined, { origin: "https://saccb.fr" });
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal(etat.base.sauvegardePC, avant);
});

test("la sauvegarde reçue par mail se restaure depuis l'admin", async () => {
  etat.base.sauvegardePC = new Date(Date.now() - 27 * H).toISOString();
  await surveiller();
  const contenu = JSON.parse(Buffer.from(mails()[0].pieces[0].content, "base64").toString());
  etat.base.membres = etat.base.membres.slice(0, 1);
  etat.base.rappels = { jour: jour(0), file: [] };
  const r = await appeler({ action: "admin_import_backup", ...ADM, email: ADMIN.email, code: ADMIN.code, backupData: contenu, confirmRestore: true });
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal(etat.base.membres.length, 3);
  assert.equal(etat.base.rappels.jour, jour(0), "les rappels déjà envoyés ne repartent pas");
});

// ─── Rappels ───

const passer = (heure = 10) => appeler({ action: "check_reminders", heure, ...CRON });
const aPaul = () => mails().filter((m) => m.a.includes("paul.attente@exemple.fr"));

test("rappels de cotisation : rien la nuit, un seul mail même si la tâche passe dix fois, rien hors des jours prévus", async () => {
  etat.base.insc_close_date = jour(10);
  for (const h of [1, 5, 7]) await passer(h);
  assert.equal(aPaul().length, 0);
  for (const h of [9, 11, 13, 21]) await passer(h);
  assert.equal(aPaul().length, 1);
  for (const [n, attendus] of [[30, 0], [15, 0], [11, 0], [5, 0], [2, 0], [1, 1]]) { // (10 jours et 1 jour avant, rien d'autre)
    etat.appelsExterieurs = [];
    etat.base = { ...baseDeTest(), insc_close_date: jour(n) };
    await passer();
    assert.equal(aPaul().length, attendus, `${n} jours avant`);
  }
});

test("10 jours et 1 jour avant la date limite, le bureau reçoit la liste de ceux qui n'ont pas payé", async () => {
  activer({ proprio: PROPRIO });
  const alerte = () => recues.filter((r) => /pas encore payé/.test(r.titre));
  const preparer = (n, plus = {}) => { etat.base = { ...baseDeTest(), adminEmails: [ADMIN.email, PROPRIO], insc_close_date: jour(n), ...plus }; recues = []; };
  preparer(10);
  etat.base.membres.push(
    { id: "m-vir", nom: "Vera Virement", email: "vera@exemple.fr", type: "Adulte", ok: false, paymentMethod: "virement" },
    { id: "m-att", nom: "Anna Attente", email: "anna@exemple.fr", type: "Adulte", ok: false, enAttente: true }, // mise de côté : gardée
    { id: "m-non", nom: "Nora Arrête", email: "nora@exemple.fr", type: "Adulte", ok: false, renewalSkippedFor: "2026-2027" }); // ne se réinscrit pas
  await passer(); await passer(12);
  assert.equal(alerte().length, 1, "une seule fois dans la journée");
  assert.match(alerte()[0].titre, /2 adhérents pas encore payés/);
  assert.match(alerte()[0].corps, /dans 10 jours, puis ils seront retirés : Paul Attente, Vera Virement\. 1 paie d'habitude par virement/);
  preparer(1, { seasonRemindersDisabled: true }); // mails coupés : les non-payés seront retirés quand même, le bureau doit le savoir
  await passer();
  assert.equal(aPaul().length, 1, "(le mail des 10 jours seulement)");
  assert.match(alerte()[0].corps, /demain soir, puis il sera retiré : Paul Attente/);
  preparer(5); await passer(); assert.equal(alerte().length, 0);
  preparer(10); etat.base.membres.forEach((m) => { m.ok = true; }); await passer(); assert.equal(alerte().length, 0, "tout le monde a payé : rien");
});

test("rappel : si GitHub saute une journée, il part le lendemain avec le bon nombre de jours", async () => {
  etat.base.insc_close_date = jour(9); // le 10e jour était hier, et la tâche n'a pas tourné
  etat.base.rappels = { jour: jour(-2), file: [] };
  await passer();
  assert.equal(aPaul().length, 1);
  assert.match(aPaul()[0].html, /9 jours/);
  await passer(12);
  assert.equal(aPaul().length, 1);
});

test("rappel : payé entre-temps, date repoussée ou rappels coupés → pas de mail", async () => {
  const cas = [
    (b) => { b.membres.find((m) => m.id === "m-paul").ok = true; },
    (b) => { b.insc_close_date = jour(60); },
    (b) => { b.seasonRemindersDisabled = true; },
  ];
  for (const changer of cas) {
    etat.appelsExterieurs = [];
    etat.base = { ...baseDeTest(), insc_close_date: jour(10) };
    await passer(6); // rangé dans la file, trop tôt pour écrire
    changer(etat.base);
    await passer(10);
    assert.equal(aPaul().length, 0, String(changer));
  }
});

test("« Marie S. » dans un binôme désigne bien Marie Secrète ; Marie Martin non", () => {
  const { designe } = serveur;
  assert.ok(designe("Marie S.", "Marie Secrète") && designe("SECRETE Marie", "Marie Secrète") && designe("Marie", "Marie Secrète"));
  assert.ok(!designe("Marie Martin", "Marie Secrète") && !designe("", "Marie Secrète"));
});

test("fermeture automatique : le lendemain de la date limite, une seule fois, et le propriétaire est prévenu", async () => {
  activer({ proprio: PROPRIO });
  etat.base.insc_close_date = jour(0);
  await passer();
  assert.equal(etat.base.insc_open, true, "le dernier jour compte");
  etat.base.insc_close_date = jour(-1);
  await passer(1);
  await passer(3);
  assert.equal(etat.base.insc_open, false);
  assert.equal(recues.filter((r) => /Inscriptions fermées/.test(r.titre)).length, 1);
});

// ─── Clé d'envoi ───

test("clés des notifications : rangées à part, jamais dans la base ni dans la sauvegarde envoyée par mail", async () => {
  activer({ proprio: PROPRIO });
  etat.base.sauvegardePC = new Date(Date.now() - 27 * H).toISOString();
  await surveiller();
  const contenu = Buffer.from(mails()[0].pieces[0].content, "base64").toString();
  assert.ok(!contenu.includes("fcm.googleapis.com") && !contenu.includes('"jwk"'));
  assert.equal(b64u(new Uint8Array([255])), "_w");
});

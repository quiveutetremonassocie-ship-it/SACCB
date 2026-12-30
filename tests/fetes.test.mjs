// 🎄 Mails de fête : allumés d'office, un seul par adresse, jamais deux fois, programmés pour minuit pile (fausses données, rien ne part).
import { test, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { RACINE } from "./outils/compiler.mjs";
import { demarrer, appeler, etat, mailsIntercepte } from "./outils/fauxServeur.mjs";
import { ADMIN, baseDeTest, chiffrer } from "./outils/donnees.mjs";

const ADM = { adminEmail: ADMIN.email, adminCode: ADMIN.code };
const CRON = { secret: "secret-taches-test" };
const vraieAttente = globalThis.setTimeout;
before(async () => {
  await demarrer();
  globalThis.setTimeout = (f, ms, ...r) => vraieAttente(f, Math.min(ms ?? 0, 2), ...r); // (0,6 s entre deux mails : inutile ici)
});
beforeEach(() => { etat.base = baseDeTest(); delete etat.base.mailsFetes; etat.ecritures = 0; etat.appelsExterieurs = []; etat.fichiers = {}; etat.mailsReussis = true; etat.externe = null; });

const mails = () => mailsIntercepte().map((m) => (typeof m === "string" ? JSON.parse(m) : m)).map((m) => ({ a: (m.to || []).map((t) => t.email ?? t), sujet: m.subject, texte: m.textContent ?? m.text, html: m.htmlContent ?? m.html }));
const tache = (plus = {}) => appeler({ action: "check_reminders", heure: 10, fete: "noel", ...CRON, ...plus });
const fetes = (op, id, plus = {}) => appeler({ action: "admin_mails_fetes", ...ADM, op, id, ...plus });
const fiche = (n, plus = {}) => ({ id: "m" + n, nom: "Prenom" + n + " Test", email: `p${String(n).padStart(3, "0")}@exemple.fr`, tel: "0600000000", code: "x", type: "Adulte", ok: true, date: "2026-09-01", ...plus });

test("allumés d'office : Noël part sans rien toucher, et pas si le bureau l'a éteint", async () => {
  etat.base.membres = [fiche(1), { ...fiche(7), email: ADMIN.email, code: chiffrer(ADMIN.code), ok: false }];
  const vue = (await fetes("voir")).json;
  assert.deepEqual(vue.mails.map((m) => m.id).sort(), ["noel", "nouvelan"], "Noël et bonne année, et rien d'autre (choix du bureau)");
  assert.ok(vue.mails.every((m) => m.actif === true));
  await fetes("regler", "noel", { actif: false });
  assert.equal((await tache()).json.ok, true);
  assert.deepEqual(mails(), []);
  delete etat.base.mailsFetes;
  await tache();
  assert.deepEqual(mails().map((m) => m.a), [["p001@exemple.fr"]]);
});

test("allumé : un seul mail par adresse, à tous les adhérents à jour (même sans les nouvelles du club), et jamais deux fois", async () => {
  etat.base.membres = [fiche(1), fiche(2, { nom: "Léa Famille", email: "famille@exemple.fr" }), fiche(3, { nom: "Tom Famille", email: "Famille@exemple.fr" }),
    fiche(4, { ok: false }), fiche(5, { newsOptIn: false }), fiche(6, { email: "" }), { ...fiche(7), email: ADMIN.email, code: chiffrer(ADMIN.code), ok: false }];
  assert.equal((await fetes("regler", "noel", { actif: true })).json.ok, true);
  await tache();
  assert.deepEqual(mails().map((m) => m.a.join()).sort(), ["famille@exemple.fr", "p001@exemple.fr", "p005@exemple.fr"]);
  const famille = mails().find((m) => m.a[0] === "famille@exemple.fr");
  assert.ok(famille.texte.startsWith("Bonjour Léa et Tom,"));
  etat.appelsExterieurs = [];
  await tache(); await tache({ heure: 19 });
  assert.deepEqual(mails(), []);
});

test("jamais la nuit, ni un autre jour, ni quand un autre mail est allumé", async () => {
  await fetes("regler", "nouvelan", { actif: false });
  for (const heure of [0, 8, 20, 23]) await tache({ heure });
  await tache({ fete: "nouvelan" });
  assert.deepEqual(mails(), []);
});

test("coupure au milieu : la suite part au passage d'après, personne n'en reçoit deux et personne n'est oublié", async () => {
  etat.base.membres = [...etat.base.membres.map((m) => ({ ...m, ok: false })), ...Array.from({ length: 40 }, (_, i) => fiche(i))];
  await fetes("regler", "noel", { actif: true });
  const jour = new Date().toLocaleDateString("sv", { timeZone: "Europe/Paris" }), an = Number(jour.slice(0, 4));
  const date = `${jour <= `${an}-12-25` ? an : an + 1}-12-25`; // (le Noël que tache() prépare)
  etat.base.mailsFetesPartis = { noel: { date, jusqua: "p014@exemple.fr", fini: false, tous: true } }; // les 15 premiers sont déjà partis
  await tache();
  assert.deepEqual(mails().map((m) => m.a[0]).sort(), Array.from({ length: 25 }, (_, i) => `p${String(i + 15).padStart(3, "0")}@exemple.fr`));
  assert.equal(etat.base.mailsFetesPartis.noel.fini, true);
});

test("le mot du bureau est ajouté sans balise ; l'essai part seulement à l'admin qui clique", async () => {
  await fetes("regler", "noel", { actif: false });
  await fetes("regler", "noel", { mot: "La salle rouvre le <b>4 janvier</b> & à 18 h 30.\n\nÀ bientôt" });
  assert.equal((await fetes("voir")).json.mails.find((m) => m.id === "noel").actif, false, "écrire un mot ne rallume pas un mail éteint");
  assert.equal((await fetes("essai", "noel", { to: "quelquun@exemple.fr" })).json.ok, true);
  assert.deepEqual(mails().map((m) => m.a), [[ADMIN.email]]);
  assert.ok(!mails()[0].html.includes("<b>") && mails()[0].html.includes("4 janvier/b &amp; à 18 h 30."));
});

test("réservé aux admins : sans code, en lecture seule ou sans la rubrique mails, rien ne change", async () => {
  assert.equal((await appeler({ action: "admin_mails_fetes", op: "regler", id: "noel", actif: true })).json.ok, false);
  etat.base.adminCredentials = [{ email: "lecteur@exemple.fr", code: chiffrer("CodeLecteur"), readOnly: true }, { email: "compta@exemple.fr", code: chiffrer("CodeCompta1"), permissions: ["comptabilite"] }];
  etat.base.adminEmails = [ADMIN.email, "lecteur@exemple.fr", "compta@exemple.fr"];
  for (const [adminEmail, adminCode] of [["lecteur@exemple.fr", "CodeLecteur"], ["compta@exemple.fr", "CodeCompta1"]])
    assert.equal((await appeler({ action: "admin_mails_fetes", op: "regler", id: "noel", actif: true, adminEmail, adminCode })).json.ok, false, adminEmail);
  assert.equal(etat.base.mailsFetes, undefined);
  assert.equal((await fetes("regler", "bidon", { actif: true })).json.ok, false);
});

test("un écran admin resté ouvert ne peut ni rallumer un mail, ni le faire repartir", async () => {
  const vue = (await appeler({ action: "admin_fetch", email: ADMIN.email, code: ADMIN.code })).json.data;
  await fetes("regler", "noel", { actif: true });
  await tache();
  const avant = structuredClone({ a: etat.base.mailsFetes, b: etat.base.mailsFetesPartis });
  await appeler({ action: "admin_save", email: ADMIN.email, code: ADMIN.code, data: { ...structuredClone(vue), quota: 70, mailsFetes: {}, mailsFetesPartis: {} }, base: vue });
  assert.equal(etat.base.quota, 70);
  assert.deepEqual({ a: etat.base.mailsFetes, b: etat.base.mailsFetesPartis }, avant);
  const pub = (await appeler({ action: "fetch_public" })).texte;
  assert.ok(!pub.includes("mailsFetes"), "rien de tout ça côté public");
});

test("dates : 25 décembre et 1er janvier, et chaque mail annonce sa prochaine date", async () => {
  const hier = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
  const { mails: vus } = (await fetes("voir")).json;
  assert.deepEqual(vus.map((m) => m.date.slice(5)).sort(), ["01-01", "12-25"]);
  assert.ok(vus[0].date < vus[1].date, "le prochain à partir en premier"); // (fin décembre, « Bonne année » passe devant)
  for (const m of vus) assert.ok(m.date >= hier, `${m.nom} : ${m.date}`);
});

// 🕛 Minuit pile. Ici, l'ordinateur croit vraiment être à une autre date.
const passage = async (quand, plus = {}) => {
  mock.timers.enable({ apis: ["Date"], now: new Date(quand) });
  try { return (await appeler({ action: "check_reminders", ...CRON, ...plus })).json; } finally { mock.timers.reset(); }
};
const programmes = () => etat.appelsExterieurs.filter((a) => a.corps?.subject && !/prêt|envoyé/.test(a.corps.subject)).map((a) => [a.corps.subject, a.corps.scheduled_at ?? a.corps.scheduledAt ?? "tout de suite", a.corps.html ?? a.corps.htmlContent]);

test("tous les ans : Noël le 25 décembre à 00 h, bonne année le 1er janvier à 00 h, avec la bonne année écrite dedans", async () => {
  etat.base.membres = [fiche(1)];
  for (let an = 2026; an <= 2032; an++) {
    etat.appelsExterieurs = [];
    // GitHub passe à n'importe quelle heure, même la nuit ; tous ces passages ne font partir chaque mail qu'une fois
    for (const quand of [`${an}-12-01T10:00:00Z`, `${an}-12-22T12:00:00Z`]) await passage(quand);
    assert.deepEqual(programmes(), [], `${an} : trop tôt`);
    for (const quand of [`${an}-12-23T02:07:00Z`, `${an}-12-24T13:00:00Z`, `${an}-12-24T22:59:30Z`, `${an}-12-25T09:00:00Z`, `${an}-12-26T10:00:00Z`, `${an}-12-30T03:00:00Z`, `${an}-12-31T18:00:00Z`, `${an + 1}-01-01T09:00:00Z`, `${an + 1}-01-02T10:00:00Z`]) await passage(quand);
    const vus = programmes();
    assert.deepEqual(vus.map((v) => v.slice(0, 2)), [
      ["Un petit mot de votre bureau pour les fêtes", `${an}-12-24T23:00:00.000Z`], // = 25 décembre, 00 h à Paris
      ["Un petit mot de votre bureau pour la nouvelle année", `${an}-12-31T23:00:00.000Z`], // = 1er janvier, 00 h à Paris
    ], String(an));
    assert.deepEqual([...new Set(vus[0][2].match(/\b20\d\d\b/g) ?? [])], [], "aucune année dans celui de Noël");
    assert.deepEqual([...new Set(vus[1][2].match(/\b20\d\d\b/g))], [String(an + 1)], "seulement la nouvelle année");
  }
});

test("programmé : l'écran du bureau le dit et ne le change plus ; le mot du bureau ne ressort pas l'année d'après", async () => {
  etat.base.membres = [fiche(1), { ...fiche(7), email: ADMIN.email, code: chiffrer(ADMIN.code), ok: false }];
  await fetes("regler", "noel", { mot: "La salle rouvre le 4 janvier." });
  await passage("2026-12-23T12:00:00Z");
  assert.ok(programmes()[0][2].includes("La salle rouvre le 4 janvier."));
  mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-24T12:00:00Z") });
  try {
    const noel = (await fetes("voir")).json.mails.find((m) => m.id === "noel");
    assert.deepEqual([noel.programme, noel.quand, noel.mot], [true, "dans la nuit du 24 au 25 décembre 2026, à 00 h", ""]);
    assert.match((await fetes("regler", "noel", { actif: false })).json.reason, /déjà programmé/);
    assert.equal((await fetes("regler", "nouvelan", { mot: "À lundi" })).json.ok, true, "l'autre se change encore");
  } finally { mock.timers.reset(); }
  etat.appelsExterieurs = [];
  await passage("2027-12-24T12:00:00Z");
  assert.ok(programmes().length === 1 && !programmes()[0][2].includes("4 janvier"));
});

test("liste déjà prête sans ceux qui ont coupé les nouvelles : eux seuls sont ajoutés, pour minuit, une seule fois", async () => {
  const lot = () => programmes().map((p) => p[2].match(/Bonjour ([^,]+),/)[1]);
  const base = () => [fiche(1), fiche(2, { newsOptIn: false }), fiche(3), fiche(4, { newsOptIn: false }), fiche(5, { newsOptIn: false, ok: false }),
    fiche(6, { nom: "Léa Famille", email: "famille@exemple.fr" }), fiche(7, { nom: "Tom Famille", email: "famille@exemple.fr", newsOptIn: false })];
  // Tout était prêt : seuls 2 et 4 manquaient (la famille avait déjà le sien)
  etat.base.membres = base();
  etat.base.mailsFetesPartis = { nouvelan: { date: "2027-01-01", jusqua: "p003@exemple.fr", fini: true }, noel: { date: "2026-12-25", jusqua: "p003@exemple.fr", fini: true } };
  await passage("2026-12-30T07:30:00Z");
  assert.deepEqual(lot(), ["Prenom2", "Prenom4"]);
  assert.ok(programmes().every((p) => p[1] === "2026-12-31T23:00:00.000Z" && p[2].includes("Bonne année 2027")));
  etat.appelsExterieurs = [];
  for (const quand of ["2026-12-30T09:00:00Z", "2026-12-31T10:00:00Z", "2027-01-01T09:00:00Z", "2027-01-02T09:00:00Z"]) await passage(quand);
  assert.deepEqual(lot(), [], "plus rien ensuite, et Noël ne repart pas");
  // Coupure pendant la première liste : la suite, plus ceux qui manquaient
  etat.base.membres = base();
  etat.base.mailsFetesPartis = { nouvelan: { date: "2027-01-01", jusqua: "p001@exemple.fr", fini: false } };
  await passage("2026-12-30T07:30:00Z");
  assert.deepEqual(lot(), ["Prenom2", "Prenom3", "Prenom4"]);
  // Coupure pendant le rattrapage : on reprend où on en était
  etat.appelsExterieurs = [];
  etat.base.mailsFetesPartis = { nouvelan: { date: "2027-01-01", jusqua: "p002@exemple.fr", fini: false, tous: true, avant: "~" } };
  await passage("2026-12-30T08:30:00Z");
  assert.deepEqual(lot(), ["Prenom4"]);
  // L'année d'après : tout le monde d'un coup
  etat.appelsExterieurs = [];
  await passage("2027-12-31T08:30:00Z");
  assert.deepEqual(lot(), ["Léa et Tom", "Prenom1", "Prenom2", "Prenom3", "Prenom4"]);
});

test("services de mail en panne la veille : rien n'est perdu ; pas de passage avant minuit : il part le jour même, en journée", async () => {
  etat.base.membres = [fiche(1), fiche(2)];
  etat.mailsReussis = false;
  await passage("2026-12-23T12:00:00Z");
  etat.mailsReussis = true; etat.appelsExterieurs = [];
  await passage("2026-12-24T03:00:00Z");
  assert.deepEqual(programmes().map((p) => p[1]), Array(2).fill("2026-12-24T23:00:00.000Z"));
  delete etat.base.mailsFetesPartis; etat.appelsExterieurs = [];
  await passage("2026-12-25T02:00:00Z");
  assert.deepEqual(programmes(), [], "pas à 3 h du matin");
  await passage("2026-12-25T08:10:00Z");
  assert.deepEqual(programmes().map((p) => p[1]), ["tout de suite", "tout de suite"]);
});

test("pour la boîte principale de Gmail : objet tout simple, aucun lien, envoi par Resend", async () => {
  etat.base.membres = [fiche(1)];
  await tache(); await tache({ fete: "nouvelan" });
  const envois = etat.appelsExterieurs.filter((a) => a.corps?.subject);
  assert.deepEqual(envois.map((a) => new URL(a.url).hostname), ["api.resend.com", "api.resend.com"]);
  assert.deepEqual(mails().map((m) => m.sujet), ["Un petit mot de votre bureau pour les fêtes", "Un petit mot de votre bureau pour la nouvelle année"]);
  for (const m of mails()) {
    assert.ok(!/<a |lien_desabonnement|desabonner=/.test(m.html + m.texte), "aucun lien");
    assert.ok(m.html.includes("répondez simplement à ce mail") && m.texte.includes("répondez simplement à ce mail"));
  }
  assert.ok(envois.every((a) => !a.corps.headers?.["List-Unsubscribe"]), "pas de bouton de mail groupé");
});

test("tâches automatiques : plusieurs déclencheurs en journée (GitHub en saute), jamais deux passages en même temps", () => {
  const lireTache = (f) => fs.readFileSync(path.join(RACINE, ".github/workflows", f), "utf8").replace(/\r\n/g, "\n");
  const t = lireTache("reminders.yml");
  assert.match(t, /cron: '23,53 7-19 \* \* \*'/);
  assert.match(t, /concurrency:\n {2}group: taches-automatiques\n {2}cancel-in-progress: false/);
  const suivies = JSON.parse(t.match(/workflows: (\[.*\])/)[1]);
  const noms = ["classement-bwf.yml", "cleanup-expired.yml", "deploy-edge-functions.yml"].map((f) => lireTache(f).match(/^name: (.+)$/m)[1].trim());
  assert.deepEqual([...suivies].sort(), [...noms].sort(), "le nom doit être exactement celui de l'autre tâche");
});

// 🎄 Mails de fête : allumés d'office, un seul par adresse, jamais deux fois, jamais la nuit (fausses données, rien ne part).
import { test, before, beforeEach } from "node:test";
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
  etat.base.membres = [fiche(1), { ...fiche(7), email: ADMIN.email, code: chiffrer(ADMIN.code), newsOptIn: false }];
  const vue = (await fetes("voir")).json;
  assert.deepEqual(vue.mails.map((m) => m.id), ["noel", "nouvelan"], "Noël et bonne année, et rien d'autre (choix du bureau)");
  assert.ok(vue.mails.every((m) => m.actif === true));
  await fetes("regler", "noel", { actif: false });
  assert.equal((await tache()).json.ok, true);
  assert.deepEqual(mails(), []);
  delete etat.base.mailsFetes;
  await tache();
  assert.deepEqual(mails().map((m) => m.a), [["p001@exemple.fr"]]);
});

test("allumé : un seul mail par adresse, aux adhérents à jour qui acceptent les nouvelles, et jamais deux fois", async () => {
  etat.base.membres = [fiche(1), fiche(2, { nom: "Léa Famille", email: "famille@exemple.fr" }), fiche(3, { nom: "Tom Famille", email: "Famille@exemple.fr" }),
    fiche(4, { ok: false }), fiche(5, { newsOptIn: false }), fiche(6, { email: "" }), { ...fiche(7), email: ADMIN.email, code: chiffrer(ADMIN.code), newsOptIn: false }];
  assert.equal((await fetes("regler", "noel", { actif: true })).json.ok, true);
  await tache();
  assert.deepEqual(mails().map((m) => m.a.join()).sort(), ["famille@exemple.fr", "p001@exemple.fr"]);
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
  etat.base.membres = [...etat.base.membres.map((m) => ({ ...m, newsOptIn: false })), ...Array.from({ length: 40 }, (_, i) => fiche(i))];
  await fetes("regler", "noel", { actif: true });
  const date = (await fetes("voir")).json.mails.find((m) => m.id === "noel").date;
  etat.base.mailsFetesPartis = { noel: { date, jusqua: "p014@exemple.fr", fini: false } }; // les 15 premiers sont déjà partis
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
  assert.deepEqual(vus.map((m) => m.date.slice(5)), ["12-25", "01-01"]);
  for (const m of vus) assert.ok(m.date >= hier, `${m.nom} : ${m.date}`);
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
  const noms = ["classement-bwf.yml", "cleanup-expired.yml"].map((f) => lireTache(f).match(/^name: (.+)$/m)[1].trim());
  assert.deepEqual([...suivies].sort(), [...noms].sort(), "le nom doit être exactement celui de l'autre tâche");
});

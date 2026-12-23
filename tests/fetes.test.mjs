// 🎄 Mails de fête : éteints au départ, un seul par adresse, jamais deux fois, jamais la nuit (fausses données, rien ne part).
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { demarrer, appeler, etat, mailsIntercepte } from "./outils/fauxServeur.mjs";
import { ADMIN, baseDeTest, chiffrer } from "./outils/donnees.mjs";

const ADM = { adminEmail: ADMIN.email, adminCode: ADMIN.code };
const CRON = { secret: "secret-taches-test" };
const vraieAttente = globalThis.setTimeout;
before(async () => {
  await demarrer();
  globalThis.setTimeout = (f, ms, ...r) => vraieAttente(f, Math.min(ms ?? 0, 2), ...r); // (0,6 s entre deux mails : inutile ici)
});
beforeEach(() => { etat.base = baseDeTest(); etat.ecritures = 0; etat.appelsExterieurs = []; etat.fichiers = {}; etat.mailsReussis = true; etat.externe = null; });

const mails = () => mailsIntercepte().map((m) => (typeof m === "string" ? JSON.parse(m) : m)).map((m) => ({ a: (m.to || []).map((t) => t.email ?? t), sujet: m.subject, texte: m.textContent ?? m.text, html: m.htmlContent ?? m.html }));
const tache = (plus = {}) => appeler({ action: "check_reminders", heure: 10, fete: "noel", ...CRON, ...plus });
const fetes = (op, id, plus = {}) => appeler({ action: "admin_mails_fetes", ...ADM, op, id, ...plus });
const fiche = (n, plus = {}) => ({ id: "m" + n, nom: "Prenom" + n + " Test", email: `p${String(n).padStart(3, "0")}@exemple.fr`, tel: "0600000000", code: "x", type: "Adulte", ok: true, date: "2026-09-01", ...plus });

test("éteints au départ : le jour de Noël, rien ne part tant que le bureau n'a rien allumé", async () => {
  assert.equal((await tache()).json.ok, true);
  assert.deepEqual(mails(), []);
  const vue = (await fetes("voir")).json;
  assert.equal(vue.mails.length, 5);
  assert.ok(vue.mails.every((m) => m.actif === false));
});

test("allumé : un seul mail par adresse, aux adhérents à jour qui acceptent les nouvelles, et jamais deux fois", async () => {
  etat.base.membres = [fiche(1), fiche(2, { nom: "Léa Famille", email: "famille@exemple.fr" }), fiche(3, { nom: "Tom Famille", email: "Famille@exemple.fr" }),
    fiche(4, { ok: false }), fiche(5, { newsOptIn: false }), fiche(6, { email: "" }), { ...fiche(7), email: ADMIN.email, code: chiffrer(ADMIN.code), newsOptIn: false }];
  assert.equal((await fetes("regler", "noel", { actif: true })).json.ok, true);
  await tache();
  assert.deepEqual(mails().map((m) => m.a.join()).sort(), ["famille@exemple.fr", "p001@exemple.fr"]);
  const famille = mails().find((m) => m.a[0] === "famille@exemple.fr");
  assert.equal(famille.sujet, "🎄 Léa et Tom, joyeux Noël de la part du SACCB");
  assert.ok(famille.texte.startsWith("Bonjour Léa et Tom,"));
  etat.appelsExterieurs = [];
  await tache(); await tache({ heure: 19 });
  assert.deepEqual(mails(), []);
});

test("jamais la nuit, ni un autre jour, ni quand un autre mail est allumé", async () => {
  await fetes("regler", "noel", { actif: true });
  for (const heure of [0, 8, 20, 23]) await tache({ heure });
  await tache({ fete: "paques" });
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
  await fetes("regler", "noel", { mot: "La salle rouvre le <b>4 janvier</b> & à 18 h 30.\n\nÀ bientôt" });
  assert.equal((await fetes("voir")).json.mails.find((m) => m.id === "noel").actif, false, "écrire un mot n'allume pas le mail");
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

test("dates : Pâques est bien calculé, et chaque mail annonce sa prochaine date", async () => {
  const src = (await import("node:fs")).readFileSync(new URL("../supabase/functions/public-api/index.ts", import.meta.url), "utf8");
  const js = src.slice(src.indexOf("function paques("), src.indexOf("type MailFete =")).replace("annee: number): string", "annee)");
  const paques = new Function(js + "; return paques;")();
  for (const d of ["2025-04-20", "2026-04-05", "2027-03-28", "2028-04-16", "2030-04-21", "2038-04-25"]) assert.equal(paques(Number(d.slice(0, 4))), d);
  const hier = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10);
  for (const m of (await fetes("voir")).json.mails) assert.ok(m.date >= hier, `${m.nom} : ${m.date}`);
});

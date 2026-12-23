// 🤝 « Je cherche un partenaire » et ⏳ liste d'attente des tournois complets (fausses données, rien ne part).
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { demarrer, appeler, avancerHorloge, etat, mailsIntercepte } from "./outils/fauxServeur.mjs";
import { ADMIN, baseDeTest, chiffrer } from "./outils/donnees.mjs";

const H = 3_600_000;
// (vraie date, pas l'horloge avancée par les tests : sinon « hier » devenait « aujourd'hui » quand on les lance le soir)
const jour = (n) => new Date(new Date().getTime() + n * 24 * H).toISOString().slice(0, 10);
const PERSONNES = ["Lea", "Tom", "Zoe", "Max", "Ines", "Noe"].map((p) => ({ id: `m-${p}`, nom: `${p} Essai`, email: `${p.toLowerCase()}@exemple.fr`, code: `Code${p}42`, tel: "0600000000", ok: true, date: "2026-09-02", type: "Adulte" }));
const jetons = {};
before(async () => { await demarrer(); });
beforeEach(async () => {
  avancerHorloge(61 * 60_000);
  etat.base = baseDeTest();
  etat.base.membres.push(...PERSONNES.map((p) => ({ ...p, code: chiffrer(p.code) })));
  etat.base.config_tournois = [{ id: "t1", name: "Tournoi Test", date: jour(40), dateLimit: jour(30), quota: 2 }];
  etat.base.inscrits_tournoi = [{ id: "i1", tournoiId: "t1", joueurs: "Un Dehors / Deux Dehors" }, { id: "i2", tournoiId: "t1", joueurs: "Trois Dehors / Quatre Dehors" }];
  etat.appelsExterieurs = []; etat.mailsReussis = true; etat.externe = null;
  for (const p of PERSONNES.slice(0, 3)) jetons[p.id] = (await appeler({ action: "verify_membre", email: p.email, code: p.code })).json.jeton;
  etat.appelsExterieurs = [];
});

const [lea, tom, zoe] = PERSONNES;
const qui = (p) => ({ email: p.email, membreId: p.id, jeton: jetons[p.id] });
const attente = (p, op, plus = {}) => appeler({ action: "tournoi_attente", ...qui(p), tournoiId: "t1", op, ...plus });
const partenaire = (p, op, plus = {}) => appeler({ action: "tournoi_partenaire", ...qui(p), tournoiId: "t1", op, ...plus });
const inscrire = (p, p1, p2) => appeler({ action: "register_tournoi", tournoiId: "t1", email: p.email, code: p.code, p1, p2 });
const mailsA = (email) => mailsIntercepte().filter((m) => m.to.some((t) => (t.email ?? t) === email));
const file = () => etat.base.attenteTournois ?? [];
const enregistrer = async (changer) => {
  const vue = (await appeler({ action: "admin_fetch", email: ADMIN.email, code: ADMIN.code })).json.data;
  const data = structuredClone(vue); changer(data);
  return appeler({ action: "admin_save", email: ADMIN.email, code: ADMIN.code, base: vue, data });
};
const retirerUnBinome = () => enregistrer((d) => { d.inscrits_tournoi = d.inscrits_tournoi.slice(1); });
const tache = (heure = 10) => appeler({ action: "check_reminders", heure, secret: "secret-taches-test" });
const deuxEnAttente = async () => {
  assert.equal((await attente(lea, "inscrire", { p1: "Lea Essai", p2: "Max Essai" })).json.ok, true);
  assert.equal((await attente(tom, "inscrire", { p1: "Tom Essai", p2: "Ines Essai" })).json.ok, true);
};

test("partenaire : visible des adhérents à jour seulement, sans identifiant ni adresse mail", async () => {
  assert.equal((await partenaire(lea, "chercher", { contact: "" })).json.ok, false, "contact demandé");
  const r = await partenaire(lea, "chercher", { contact: "06 11 22 33 44", mot: "débutante <b>" });
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal(r.json.cherchePartenaire[0].moi, true);
  const vueTom = await appeler({ action: "fetch_public", ...qui(tom) });
  assert.deepEqual(vueTom.json.cherchePartenaire.map((c) => [c.nom, c.contact, c.mot, c.moi]), [["Lea Essai", "06 11 22 33 44", "débutante b", false]]);
  assert.ok(!JSON.stringify(vueTom.json.cherchePartenaire).includes("m-Lea"));
  const visiteur = await appeler({ action: "fetch_public" });
  assert.equal(visiteur.json.cherchePartenaire, undefined);
  assert.ok(!visiteur.texte.includes("06 11 22 33 44"));
  etat.base.presentationMode = true;
  assert.ok(!(await appeler({ action: "fetch_public", email: "x@exemple.fr" })).texte.includes("06 11 22 33 44"), "ni en mode présentation");
});

test("partenaire : une annonce par personne, retirée par elle ou dès qu'elle est inscrite", async () => {
  etat.base.config_tournois[0].quota = 5;
  await partenaire(lea, "chercher", { contact: "06 11 22 33 44" });
  await partenaire(lea, "chercher", { contact: "WhatsApp" });
  await partenaire(tom, "chercher", { contact: "WhatsApp" });
  assert.equal(etat.base.cherchePartenaire.length, 2);
  await partenaire(tom, "retirer");
  assert.deepEqual(etat.base.cherchePartenaire.map((c) => c.nom), ["Lea Essai"]);
  assert.equal((await inscrire(zoe, "Zoe Essai", "Lea Essai")).json.ok, true);
  assert.equal(etat.base.cherchePartenaire.length, 0);
  assert.match((await partenaire(lea, "chercher", { contact: "WhatsApp" })).json.reason, /déjà inscrit/);
});

test("inscription : jamais deux fois la même personne, ni après la date limite (page restée ouverte)", async () => {
  etat.base.config_tournois[0].quota = 10;
  assert.equal((await inscrire(lea, "Lea Essai", "Tom Essai")).json.ok, true);
  const r = await inscrire(tom, "Tom Essai", "Lea Essai");
  assert.equal(r.json.ok, false, "le partenaire s'inscrit aussi de son côté : une seule place prise");
  assert.match(r.json.reason, /Tom Essai est déjà inscrit\(e\).*Lea Essai \/ Tom Essai/);
  assert.match((await inscrire(zoe, "Zoe Essai", "Tom Essai")).json.reason, /Tom Essai est déjà inscrit/);
  assert.match((await inscrire(zoe, "Zoe Essai", "zoe essai")).json.reason, /deux joueurs différents/);
  etat.base.config_tournois[0].dateLimit = jour(-1);
  assert.match((await inscrire(zoe, "Zoe Essai", "Max Essai")).json.reason, /fermées/);
  etat.base.config_tournois[0].dateLimit = jour(0);
  assert.equal((await inscrire(zoe, "Zoe Essai", "Max Essai")).json.ok, true, "ouvert jusqu'au dernier jour compris");
  assert.equal(etat.base.inscrits_tournoi.length, 4);
});

test("refusé sans session, sans adhésion validée, ou inscriptions fermées", async () => {
  for (const action of ["tournoi_partenaire", "tournoi_attente"]) {
    assert.equal((await appeler({ action, email: lea.email, membreId: lea.id, jeton: "faux", tournoiId: "t1", op: "inscrire", p1: "Lea Essai", p2: "Max Essai", contact: "abc" })).status, 401);
  }
  etat.base.membres.find((m) => m.id === lea.id).ok = false;
  assert.equal((await attente(lea, "inscrire", { p1: "Lea Essai", p2: "Max Essai" })).status, 403);
  etat.base.config_tournois[0].dateLimit = jour(-1);
  assert.equal((await attente(tom, "inscrire", { p1: "Tom Essai", p2: "Max Essai" })).status, 403);
  assert.equal(file().length, 0);
});

test("attente : seulement si le tournoi est complet, un binôme une seule fois", async () => {
  await deuxEnAttente();
  assert.match((await attente(lea, "inscrire", { p1: "Lea Essai", p2: "Zoe Essai" })).json.reason, /déjà sur la liste/);
  assert.match((await attente(zoe, "inscrire", { p1: "Zoe Essai", p2: "Ines Essai" })).json.reason, /déjà sur la liste/);
  assert.match((await attente(zoe, "inscrire", { p1: "Zoe Essai", p2: "Un Dehors" })).json.reason, /déjà inscrit/);
  assert.equal(mailsIntercepte().length, 0, "aucun mail tant que rien ne se libère");
  etat.base.config_tournois[0].quota = 9;
  assert.match((await attente(zoe, "inscrire", { p1: "Zoe Essai", p2: "Noe Essai" })).json.reason, /reste de la place/);
});

test("un binôme retiré : le premier est prévenu, lui seul, et la place est gardée pour lui", async () => {
  await deuxEnAttente();
  const r = await retirerUnBinome();
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal(mailsA(lea.email).length, 1);
  assert.match(mailsA(lea.email)[0].subject, /place s'est libérée/);
  assert.equal(mailsA(tom.email).length, 0);
  assert.ok(file()[0].jusqua && !file()[1].jusqua);
  assert.match((await inscrire(zoe, "Zoe Essai", "Noe Essai")).json.reason, /liste d'attente/);
  assert.equal((await attente(tom, "prendre")).json.ok, false, "pas son tour");
  await enregistrer((d) => { d.quota = 70; });
  await tache();
  assert.equal(mailsA(lea.email).length, 1, "jamais deux fois");
  assert.equal((await attente(lea, "prendre")).json.ok, true);
  assert.deepEqual(etat.base.inscrits_tournoi.map((i) => i.joueurs), ["Trois Dehors / Quatre Dehors", "Lea Essai / Max Essai"]);
  assert.deepEqual(file().map((e) => e.joueurs), ["Tom Essai / Ines Essai"]);
  assert.equal(mailsA(tom.email).length, 0, "complet de nouveau");
});

test("place laissée, ou pas de réponse en 48 h : au suivant ; jamais de mail la nuit", async () => {
  await deuxEnAttente();
  await retirerUnBinome();
  avancerHorloge(50 * H);
  await tache(3);
  assert.equal(mailsA(tom.email).length, 0, "nuit");
  assert.match((await inscrire(zoe, "Zoe Essai", "Noe Essai")).json.reason, /liste d'attente/, "toujours gardée pour la liste");
  await tache(10);
  assert.equal(mailsA(tom.email).length, 1);
  assert.equal(file().length, 1);
  assert.equal((await attente(tom, "quitter")).json.ok, true);
  assert.equal(file().length, 0);
  assert.equal((await inscrire(zoe, "Zoe Essai", "Noe Essai")).json.ok, true, "plus personne n'attend : ouvert à tous");
});

test("deux places ajoutées : les deux binômes sont prévenus ; place reprise par le bureau : on attend de nouveau", async () => {
  await deuxEnAttente();
  await enregistrer((d) => { d.config_tournois[0].quota = 4; });
  assert.equal(mailsA(lea.email).length + mailsA(tom.email).length, 2);
  await enregistrer((d) => { d.config_tournois[0].quota = 2; });
  assert.ok(file().length === 2 && file().every((e) => !e.jusqua));
  assert.equal((await attente(lea, "prendre")).json.ok, false);
});

test("un admin ne peut ni effacer ni inventer les listes ; tournoi supprimé : nettoyé par la tâche du jour", async () => {
  await deuxEnAttente();
  await enregistrer((d) => { d.attenteTournois = []; d.cherchePartenaire = [{ id: "faux" }]; });
  assert.equal(file().length, 2);
  assert.equal(etat.base.cherchePartenaire, undefined);
  await enregistrer((d) => { d.config_tournois = []; });
  assert.equal(file().length, 2, "gardées si la suppression est annulée");
  avancerHorloge(25 * H);
  await tache();
  assert.equal(file().length, 0);
});

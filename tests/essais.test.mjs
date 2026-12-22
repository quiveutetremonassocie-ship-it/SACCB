// 🏸 Séances d'essai et ↩️ désinscription d'un tournoi (fausses données, rien ne part).
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { demarrer, appeler, avancerHorloge, etat, mailsIntercepte } from "./outils/fauxServeur.mjs";
import { ADMIN, baseDeTest, chiffrer } from "./outils/donnees.mjs";

const J = 86_400_000;
// (avancerHorloge ne change que Date.now : « aujourd'hui » reste la vraie date)
const jour = (n) => new Date(new Date().getTime() + n * J).toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
/** Prochain lundi (2) ou mardi (3)… après demain */
const prochain = (js) => { for (let n = 2; ; n++) if (new Date(jour(n) + "T12:00:00Z").getUTCDay() === js) return jour(n); };
const ADM = { adminEmail: ADMIN.email, adminCode: ADMIN.code };
const mailsA = (email) => mailsIntercepte().filter((m) => m.to.some((t) => (t.email ?? t) === email));
const corps = (m) => m.htmlContent ?? m.html;
before(async () => { await demarrer(); });
beforeEach(() => { avancerHorloge(13 * 3_600_000); etat.base = baseDeTest(); etat.appelsExterieurs = []; etat.mailsReussis = true; etat.externe = null; });

const demander = (plus = {}, ip) => appeler({ action: "demander_essai", nom: "Lou Curieux", email: "lou@exemple.fr", tel: "0644556677", mot: "Je débute", date: prochain(1), ...plus }, ip);
const decider = (accepter, plus = {}) => appeler({ action: "admin_essai_decision", ...ADM, id: etat.base.demandesEssai?.[0]?.id, accepter, ...plus });

test("essai : la demande arrive au bureau, jamais dans les données publiques", async () => {
  const r = await demander();
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal(etat.base.demandesEssai.length, 1);
  assert.equal(mailsA("lou@exemple.fr").length, 0, "pas de mail avant la réponse");
  assert.equal(mailsIntercepte().length, 1);
  assert.match(mailsIntercepte()[0].subject, /essai : Lou Curieux, lundi/);
  const pub = await appeler({ action: "fetch_public" });
  assert.ok(!pub.texte.includes("lou@exemple.fr") && pub.json.demandesEssai === undefined);
  assert.match((await demander()).json.reason, /déjà reçue/);
});

test("essai : seulement un jour de séance, bientôt, sans lien ; robot et rubrique masquée refusés", async () => {
  for (const date of [prochain(2), jour(0), jour(-7), "2026-13-45", "", jour(70)]) assert.equal((await demander({ date })).json.ok, false, date);
  etat.base = baseDeTest(); avancerHorloge(13 * 3_600_000);
  assert.equal((await demander({ mot: "voir https://arnaque.xyz" })).json.ok, false);
  assert.equal((await demander({ email: "pas une adresse" })).json.ok, false);
  assert.equal((await demander({ website: "robot" })).json.ok, true);
  etat.base.sectionsVisible = { essai: false };
  assert.equal((await demander()).status, 403);
  assert.equal(etat.base.demandesEssai, undefined);
});

test("essai accepté : la personne reçoit jour, heure, adresse et mot du bureau ; une seule réponse possible", async () => {
  etat.base.clubConfig = { horaires: [{ jour: "Lundi", heure: "19h15 → Fermeture" }], salleName: "Salle Essai", salleAdresse: "1 rue du Test" };
  await demander();
  etat.appelsExterieurs = [];
  const id = etat.base.demandesEssai[0].id;
  const r = await decider(true, { message: "Demandez Alex" });
  assert.deepEqual([r.json?.ok, r.json?.mailEnvoye], [true, true], r.texte);
  const [m] = mailsA("lou@exemple.fr");
  for (const x of ["lundi", "19h15", "Salle Essai", "1 rue du Test", "Demandez Alex"]) assert.ok(corps(m).includes(x), x);
  assert.ok(etat.base.demandesEssai[0].accepteLe);
  assert.equal((await decider(true, { id })).status, 404);
  avancerHorloge(60 * J);
  await appeler({ action: "check_reminders", heure: 10, secret: "secret-taches-test" });
  assert.equal(etat.base.demandesEssai.length, 0, "effacée un mois après");
});

test("essai refusé : mail, puis demande effacée ; un inconnu ne peut pas répondre, un admin ne peut pas effacer la liste", async () => {
  await demander();
  assert.notEqual((await appeler({ action: "admin_essai_decision", adminEmail: "x@exemple.fr", adminCode: "non", id: etat.base.demandesEssai[0].id, accepter: true })).json.ok, true);
  const vue = (await appeler({ action: "admin_fetch", email: ADMIN.email, code: ADMIN.code })).json.data;
  await appeler({ action: "admin_save", email: ADMIN.email, code: ADMIN.code, base: vue, data: { ...structuredClone(vue), demandesEssai: [], quota: 70 } });
  assert.equal(etat.base.demandesEssai.length, 1);
  assert.equal((await decider(false, { message: "Salle fermée" })).json.ok, true);
  assert.match(corps(mailsA("lou@exemple.fr")[0]), /Salle fermée/);
  assert.equal(etat.base.demandesEssai.length, 0);
});

// ─── Désinscription d'un tournoi ───
const fiche = (id, nom, email) => ({ id, nom, email, code: chiffrer("CodeTest42"), tel: "0600000000", ok: true, date: "2026-09-02", type: "Adulte" });
const session = async (id, email) => ({ email, membreId: id, jeton: (await appeler({ action: "verify_membre", email, code: "CodeTest42" })).json.jeton });
const preparer = async () => {
  etat.base.membres.push(fiche("m-l", "Lea Essai", "lea@exemple.fr"), fiche("m-t", "Tom Essai", "tom@exemple.fr"), fiche("m-z", "Zoe Essai", "zoe@exemple.fr"));
  etat.base.config_tournois = [{ id: "t1", name: "Tournoi Test", date: jour(40), dateLimit: jour(30), quota: 1 }];
  etat.base.inscrits_tournoi = [{ id: "i1", tournoiId: "t1", joueurs: "Tom Essai / Lea Essai" }];
  etat.base.attenteTournois = [{ id: "a1", tournoiId: "t1", membreId: "m-z", joueurs: "Zoe Essai / Max Dehors", le: "2026-12-01T10:00:00Z" }];
  const s = { lea: await session("m-l", "lea@exemple.fr"), zoe: await session("m-z", "zoe@exemple.fr") };
  etat.appelsExterieurs = [];
  return s;
};

test("désinscription : par l'un des deux joueurs ; l'autre et le premier de la liste d'attente sont prévenus", async () => {
  const { lea } = await preparer();
  const r = await appeler({ action: "tournoi_retrait", ...lea, inscritId: "i1" });
  assert.deepEqual([r.json?.ok, r.json?.partenairePrevenu], [true, true], r.texte);
  assert.equal(etat.base.inscrits_tournoi.length, 0);
  assert.match(mailsA("tom@exemple.fr")[0].subject, /n'est plus inscrit/);
  assert.match(mailsA("zoe@exemple.fr")[0].subject, /place s'est libérée/);
  assert.equal(mailsA("lea@exemple.fr").length, 0);
  assert.match(JSON.stringify(etat.base.adminJournal), /désinscrit par un joueur : Tom Essai \/ Lea Essai/);
});

test("désinscription refusée : pas son binôme, sans session, date limite passée", async () => {
  const { lea, zoe } = await preparer();
  assert.equal((await appeler({ action: "tournoi_retrait", ...zoe, inscritId: "i1" })).status, 404);
  assert.equal((await appeler({ action: "tournoi_retrait", ...lea, jeton: "faux", inscritId: "i1" })).status, 401);
  etat.base.config_tournois[0].dateLimit = jour(-1);
  assert.equal((await appeler({ action: "tournoi_retrait", ...lea, inscritId: "i1" })).status, 403);
  assert.equal(etat.base.inscrits_tournoi.length, 1);
  assert.equal(mailsIntercepte().length, 0);
});

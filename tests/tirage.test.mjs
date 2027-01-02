// 🎲 Tournoi interne : mettre plusieurs personnes d'un coup et tirer les binômes au sort (personnes inventées, rien ne part).
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { compiler } from "./outils/compiler.mjs";
import { demarrer, appeler, etat } from "./outils/fauxServeur.mjs";
import { ADMIN, baseDeTest, chiffrer } from "./outils/donnees.mjs";

let T;
before(async () => { T = await import(compiler("src/lib/tirage.ts", "tirage.mjs")); await demarrer(); });

const gens = (filles, garcons, inconnus = 0) => [
  ...Array.from({ length: filles }, (_, i) => ({ id: "f" + i, nom: `Fille${i} Essai`, sexe: "F" })),
  ...Array.from({ length: garcons }, (_, i) => ({ id: "h" + i, nom: `Garcon${i} Essai`, sexe: "H" })),
  ...Array.from({ length: inconnus }, (_, i) => ({ id: "x" + i, nom: `Inconnu${i} Essai` })),
];
const ids = (l) => l.map((p) => p.id).sort();

test("tirage : chaque personne une seule fois, personne n'est oublié, et le nombre impair est signalé", () => {
  for (const n of [0, 1, 2, 5, 12, 31]) for (let k = 0; k < 30; k++) {
    const tous = gens(n, 0), r = T.tirerBinomes(tous, "Libre");
    assert.equal(r.binomes.length, Math.floor(n / 2));
    assert.equal(r.restent.length, n % 2);
    assert.deepEqual(ids([...r.binomes.flat(), ...r.restent]), ids(tous));
  }
});

test("double mixte : toujours une fille et un garçon ; hommes et dames : seulement eux", () => {
  for (let k = 0; k < 50; k++) {
    const r = T.tirerBinomes(gens(7, 5, 1), "Mixte");
    assert.equal(r.binomes.length, 5);
    for (const [a, b] of r.binomes) assert.deepEqual([a.sexe, b.sexe], ["F", "H"]);
    assert.deepEqual([r.restent.filter((p) => p.sexe === "F").length, r.restent.filter((p) => !p.sexe).length], [2, 1]);
    for (const [type, sexe] of [["Hommes", "H"], ["Femmes", "F"]]) assert.ok(T.tirerBinomes(gens(6, 6, 2), type).binomes.flat().every((p) => p.sexe === sexe));
  }
  assert.equal(T.resumeTirage(gens(7, 5), "Mixte"), "7 filles et 5 garçons : 5 binômes, 2 personnes sans partenaire");
  assert.equal(T.resumeTirage(gens(2, 1), "Libre"), "3 personnes : 1 binôme, 1 personne sans partenaire");
  assert.equal(T.resumeTirage(gens(6, 6), ""), "12 personnes : 6 binômes");
  assert.equal(T.resumeTirage(gens(0, 5), "Mixte"), "5 garçons sans partenaire");
  assert.equal(T.resumeTirage(gens(1, 0), "Libre"), "1 personne sans partenaire");
});

test("tirage équitable : tous les binômes possibles sortent aussi souvent, et la personne seule n'est pas toujours la même", () => {
  const paires = {}, seuls = {}, N = 20000;
  for (let k = 0; k < N; k++) {
    const r = T.tirerBinomes(gens(5, 0), "Libre");
    for (const b of r.binomes) { const c = ids(b).join("-"); paires[c] = (paires[c] || 0) + 1; }
    seuls[r.restent[0].id] = (seuls[r.restent[0].id] || 0) + 1;
  }
  assert.equal(Object.keys(paires).length, 10);
  for (const v of Object.values(paires)) assert.ok(Math.abs(v - N / 5) < 400, `${v} au lieu de ${N / 5} environ`);
  for (const v of Object.values(seuls)) assert.ok(Math.abs(v - N / 5) < 400);
});

test("liste du tirage : sans ceux qui ont déjà un binôme, sont partis du club ou attendent une place", () => {
  const membres = [...gens(3, 0), { id: "att", nom: "Attente Essai", enAttente: true }];
  const t = { aTirer: [{ id: "f2" }, { id: "f0" }, { id: "f1" }, { id: "parti" }, { id: "att" }], clubs: [{ binomes: [{ id: "b", membres: ["f1", "z"] }] }] };
  assert.deepEqual(T.auTirage(t, membres).map((m) => m.id), ["f0", "f2"]);
  assert.deepEqual(T.auTirage({ clubs: [] }, membres), []);
});

// ── Côté adhérent et Journal, avec le vrai code du serveur
const fiche = (p) => ({ id: `m-${p}`, nom: `${p} Essai`, email: `${p.toLowerCase()}@exemple.fr`, code: chiffrer(`Code${p}42`), tel: "0600000000", ok: true, date: "2026-09-02", type: "Adulte" });
const TOUS = ["Lea", "Tom", "Zoe", "Max", "Eva", "Ali"];
const moi = async (p, action = "membre_interne", plus = {}) => (await appeler({ action, email: `${p.toLowerCase()}@exemple.fr`, code: `Code${p}42`, membreId: `m-${p}`, ...(action === "membre_interne" ? {} : { tournoiId: "int1" }), ...plus })).json;
const binome = (id, a, b, plus = {}) => ({ id, joueur1: `${a} Essai`, joueur2: `${b} Essai`, niveau: "", membres: [`m-${a}`, `m-${b}`], createdAt: "2026-12-01T10:00:00.000Z", ...plus });
const tournoi = () => etat.base.interclubs[0];
const adminSauve = async (changer) => { const base = structuredClone(etat.base), data = structuredClone(etat.base); changer(data.interclubs[0]); return (await appeler({ action: "admin_save", email: ADMIN.email, code: ADMIN.code, base, data })).json; };
beforeEach(() => {
  etat.base = baseDeTest();
  etat.base.membres.push(...TOUS.map(fiche));
  etat.base.interclubs = [{ id: "int1", name: "Tournoi des Rois", date: "2099-01-10", dateLimit: "2099-01-05", type: "Libre", niveaux: [], interne: true, visible: true, createdAt: "2026-12-01T10:00:00.000Z",
    clubs: [{ id: "c", nom: "SACCB", token: "jeton", quota: 3, binomes: [] }], aTirer: ["Lea", "Tom", "Zoe", "Max"].map((p) => ({ id: `m-${p}` })) }];
});

test("adhérent dans la liste : il le voit, peut se retirer, et personne ne voit les noms de la liste", async () => {
  let r = await moi("Lea");
  assert.deepEqual([r.tournois[0].auTirage, r.tournois[0].nbTirage, r.tournois[0].monBinome], [true, 4, null]);
  assert.equal(JSON.stringify(r.tournois).includes("aTirer"), false);
  assert.equal((await moi("Eva")).tournois[0].auTirage, false);
  r = await moi("Lea", "membre_interne_retrait");
  assert.deepEqual([r.ok, r.tournois[0].auTirage, r.tournois[0].nbTirage], [true, false, 3]);
});

test("les places du tirage sont gardées ; s'inscrire avec quelqu'un fait sortir les deux de la liste", async () => {
  assert.equal((await moi("Eva", "membre_interne_inscription", { partenaireId: "m-Ali" })).ok, true, "3 places : 2 gardées pour le tirage, 1 libre");
  tournoi().clubs[0].binomes = [binome("b1", "Eva", "Ali")];
  etat.base.membres.push(fiche("Ugo"), fiche("Ana"));
  const r = await moi("Ugo", "membre_interne_inscription", { partenaireId: "m-Ana" });
  assert.deepEqual([r.ok, r.reason], [false, "Le tournoi est complet."]);
  assert.equal((await moi("Lea", "membre_interne_inscription", { partenaireId: "m-Tom" })).ok, true, "deux personnes de la liste qui jouent ensemble : leur place est la leur");
  assert.deepEqual(tournoi().aTirer, [{ id: "m-Zoe" }, { id: "m-Max" }]);
});

test("binôme tiré au sort : si l'un se désinscrit, l'autre revient dans la liste ; un binôme choisi part en entier", async () => {
  tournoi().aTirer = []; tournoi().clubs[0].binomes = [binome("b1", "Lea", "Tom", { tire: true }), binome("b2", "Zoe", "Max")];
  await moi("Lea", "membre_interne_retrait");
  assert.deepEqual([tournoi().aTirer, tournoi().clubs[0].binomes.map((b) => b.id)], [[{ id: "m-Tom" }], ["b2"]]);
  await moi("Zoe", "membre_interne_retrait");
  assert.deepEqual([tournoi().aTirer, tournoi().clubs[0].binomes], [[{ id: "m-Tom" }], []]);
});

test("Journal : le tirage est écrit avec les noms, sans ligne en double", async () => {
  const r = await adminSauve((t) => { t.clubs[0].binomes = [binome("b1", "Lea", "Zoe", { tire: true }), binome("b2", "Max", "Tom", { tire: true }), binome("b3", "Eva", "Ali")]; t.aTirer = []; });
  assert.equal(r.ok, true, r.reason);
  assert.deepEqual(etat.base.adminJournal[0].actions, [
    "🎲 Tirage au sort, Tournoi des Rois : Lea Essai / Zoe Essai, Max Essai / Tom Essai",
    "👥 Binômes ajoutés, Tournoi des Rois : Eva Essai / Ali Essai",
    "✏️ Tournoi inter-clubs modifié(e) : Tournoi des Rois (liste du tirage au sort)",
  ]);
  await adminSauve((t) => { t.clubs[0].binomes = []; });
  assert.deepEqual(etat.base.adminJournal[0].actions, ["🎲 Tirage au sort défait, Tournoi des Rois : Lea Essai / Zoe Essai, Max Essai / Tom Essai", "👥 Binômes retirés, Tournoi des Rois : Eva Essai / Ali Essai"]);
  await adminSauve((t) => { t.clubs[0].quota = 8; });
  assert.match(etat.base.adminJournal[0].actions[0], /modifié\(e\) : Tournoi des Rois \(clubs\)/);
});

test("deux personnes en même temps : un adhérent s'inscrit pendant que le bureau enregistre la liste, rien n'est perdu", async () => {
  const base = structuredClone(etat.base), data = structuredClone(etat.base);
  data.interclubs[0].aTirer = [...data.interclubs[0].aTirer, { id: "m-Eva" }, { id: "m-Ali" }];
  await moi("Lea", "membre_interne_inscription", { partenaireId: "m-Tom" });
  const r = (await appeler({ action: "admin_save", email: ADMIN.email, code: ADMIN.code, base, data })).json;
  assert.equal(r.ok, true, r.reason);
  assert.deepEqual(tournoi().aTirer.map((x) => x.id), ["m-Zoe", "m-Max", "m-Eva", "m-Ali"]);
  assert.equal(tournoi().clubs[0].binomes.length, 1);
});

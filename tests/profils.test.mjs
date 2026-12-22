// 👥 Plusieurs personnes inscrites avec le même mail et le même mot de passe (fausses données, rien ne part).
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { demarrer, appeler, avancerHorloge, etat, mailsIntercepte } from "./outils/fauxServeur.mjs";
import { baseDeTest, chiffrer } from "./outils/donnees.mjs";

const EMAIL = "famille@exemple.fr", CODE = "CodeFamille";
const fiche = (id, nom, plus = {}) => ({ id, nom, email: EMAIL, code: chiffrer(CODE, "sel" + id), tel: "0600000000", ok: true, date: "2026-09-02", type: "Adulte", sexe: "F", ...plus });
before(async () => { await demarrer(); });
beforeEach(() => {
  avancerHorloge(13 * 3_600_000); etat.base = baseDeTest(); etat.appelsExterieurs = []; etat.mailsReussis = true; etat.externe = null;
  etat.base.membres.push(fiche("m-lea", "Lea Duo"), fiche("m-tom", "Tom Duo", { sexe: "H" }));
  Object.assign(etat.base, { tshirtOpen: true, tshirtSizesH: ["L"], tshirtSizesF: ["S"], tshirtPrice: 20, tshirtPaymentUrl: "https://www.helloasso.com/associations/x/boutiques/tshirts" });
});
const connexion = async () => (await appeler({ action: "verify_membre", email: EMAIL, code: CODE })).json;
const changer = async (vers, plus = {}) => { const c = await connexion(); return appeler({ action: "changer_profil", email: EMAIL, membreId: c.membre.id, jeton: c.jeton, code: CODE, vers, ...plus }); };
const commander = (membreId, taille) => appeler({ action: "tshirt_order", email: EMAIL, code: CODE, membreId, taille, nomFloque: "" });
const payer = (total, id, plus = {}, type = "Order") => appeler({ eventType: type, data: { ...(type === "Order" ? { id, amount: { total } } : { order: { id }, amount: total, state: "Authorized" }), payer: { email: EMAIL, firstName: "Lea", lastName: "Duo" }, formSlug: "tshirts", ...plus } }, undefined, { "x-helloasso-secret": "secret-helloasso-test" });
const payes = () => etat.base.tshirtOrders.filter((o) => o.paid).map((o) => o.prenom);

test("la session dit qui est sur le compte, et rien pour quelqu'un de seul", async () => {
  const c = await connexion();
  assert.equal(c.membre.id, "m-lea");
  const s = await appeler({ action: "check_session", email: EMAIL, membreId: "m-lea", jeton: c.jeton });
  assert.deepEqual(s.json.profils, [{ id: "m-lea", nom: "Lea Duo" }, { id: "m-tom", nom: "Tom Duo" }], s.texte);
  etat.base.membres.pop();
  assert.equal((await appeler({ action: "check_session", email: EMAIL, membreId: "m-lea", jeton: c.jeton })).json.profils, undefined);
});

test("passer à Tom : sa session, son t-shirt, sans toucher à celui de Léa", async () => {
  const r = await changer("m-tom");
  assert.equal(r.json?.membre?.nom, "Tom Duo", r.texte);
  const s = await appeler({ action: "check_session", email: EMAIL, membreId: "m-tom", jeton: r.json.jeton });
  assert.equal(s.json?.adherent?.nom, "Tom Duo", s.texte);
  assert.equal((await commander("m-lea", "S")).json?.ok, true);
  assert.equal((await commander("m-tom", "L")).json?.ok, true);
  assert.deepEqual(etat.base.tshirtOrders.map((o) => [o.prenom, o.taille]), [["Lea", "S"], ["Tom", "L"]]);
  assert.equal((await appeler({ action: "tshirt_my_order", email: EMAIL, code: CODE, membreId: "m-tom" })).json.order.taille, "L");
});

test("chacun son vote", async () => {
  etat.base.polls = [{ id: "p1", question: "?", options: ["A", "B"], votes: [] }];
  for (const [membreId, optionIdx] of [["m-lea", 0], ["m-tom", 1]]) assert.equal((await appeler({ action: "vote_poll", email: EMAIL, code: CODE, membreId, pollId: "p1", optionIdx })).json.ok, true);
  assert.deepEqual(etat.base.polls[0].votes.map((v) => [v.membreId, v.optionIdx]), [["m-lea", 0], ["m-tom", 1]]);
});

test("refusé : fiche d'un autre compte, mauvais mot de passe, session fausse, mot de passe différent", async () => {
  assert.equal((await changer("m-paul")).status, 404);
  assert.equal((await changer("m-tom", { code: "faux" })).status, 401);
  assert.equal((await changer("m-tom", { code: "" })).status, 401);
  assert.equal((await changer("m-tom", { jeton: "faux" })).status, 401);
  assert.equal((await commander("m-paul", "S")).status, 403);
  etat.base.membres.find((m) => m.id === "m-tom").code = chiffrer("AutreCode99");
  const r = await changer("m-tom");
  assert.equal(r.status, 403);
  assert.match(r.json.reason, /autre mot de passe/);
});

test("changer le mot de passe le change pour les deux, pas pour les autres", async () => {
  const r = await appeler({ action: "change_code", email: EMAIL, membreId: "m-tom", oldCode: CODE, newCode: "Volant2027x" });
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal((await appeler({ action: "check_session", email: EMAIL, membreId: "m-tom", jeton: r.json.jeton })).json.adherent.nom, "Tom Duo");
  for (const membreId of ["m-lea", "m-tom"]) assert.equal((await appeler({ action: "tshirt_my_order", email: EMAIL, code: "Volant2027x", membreId })).json.ok, true);
  assert.equal((await appeler({ action: "verify_membre", email: "paul.attente@exemple.fr", code: "CodePaul" })).json.ok, true);
});

test("t-shirts : un seul payé → un seul validé, même quand HelloAsso prévient deux fois ; puis le deuxième", async () => {
  await commander("m-lea", "S"); await commander("m-tom", "L");
  await payer(2000, 71);
  assert.deepEqual(payes(), ["Lea"]);
  await payer(2000, 71, {}, "Payment");
  assert.deepEqual(payes(), ["Lea"], "même achat annoncé deux fois");
  await payer(2000, 72);
  assert.deepEqual(payes(), ["Lea", "Tom"]);
});

test("t-shirts : le nom du participant compte avant celui du payeur ; les deux payés d'un coup", async () => {
  await commander("m-lea", "S"); await commander("m-tom", "L");
  await payer(2000, 81, { items: [{ user: { firstName: "Tom", lastName: "Duo" } }] });
  assert.deepEqual(payes(), ["Tom"]);
  etat.base.tshirtOrders.forEach((o) => { delete o.paid; delete o.paiementRef; });
  await payer(4000, 82);
  assert.deepEqual(payes(), ["Lea", "Tom"]);
});

test("t-shirts : impossible de savoir pour qui → rien n'est validé, personne ne reçoit de bon", async () => {
  await commander("m-lea", "S"); await commander("m-tom", "L");
  etat.appelsExterieurs = [];
  const r = await payer(2000, 91, { payer: { email: EMAIL, firstName: "Mamie", lastName: "Autre" } });
  assert.equal(r.json?.matched, 0, r.texte);
  assert.deepEqual(payes(), []);
  assert.equal(mailsIntercepte().filter((m) => m.to.some((t) => (t.email ?? t) === EMAIL)).length, 0);
});

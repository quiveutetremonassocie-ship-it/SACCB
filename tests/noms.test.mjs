// 🧪 Noms affichés « Prénom N. » dans l'admin (le nom complet reste enregistré)
import { test } from "node:test";
import assert from "node:assert/strict";
import { compiler } from "./outils/compiler.mjs";

const T = await import(compiler("src/lib/types.ts", "types-noms.mjs"));

test("tournoi interne : équipes affichées « Prénom N. », homonymes distingués", () => {
  const e = T.equipesCourtes({ a: { joueur1: "Eva Inventée", joueur2: "Max Modèle", club: "SACCB" }, b: { joueur1: "Max Moulin", joueur2: "Léa Exemple", club: "SACCB" } });
  assert.deepEqual([e.a.joueur1, e.b.joueur2, e.a.club], ["Eva I.", "Léa E.", "SACCB"]);
  assert.notEqual(e.a.joueur2, e.b.joueur1);
  assert.match(e.a.joueur2, /^Max Mod?\.$/);
});

test("résultat d'un binôme : « 3/25 » et ses variantes, et refus clair de ce que le palmarès ignorerait", () => {
  for (const t of ["3/25", " 3 / 25 ", "3e/25", "3ème / 25", "3 sur 25", "3eme/25"]) assert.deepEqual(T.lireResultat(t), { rank: 3, total: 25 }, t);
  assert.deepEqual(T.lireResultat("1er/12"), { rank: 1, total: 12 });
  assert.deepEqual(T.lireResultat("1ère/12"), { rank: 1, total: 12 });
  for (const t of ["", null, "3", "abandon", "25/3", "0/4"]) assert.equal(T.lireResultat(t), null, String(t));
  const messages = []; globalThis.alert = (m) => messages.push(m);
  assert.equal(T.resultatSaisi(""), null);
  assert.equal(T.resultatSaisi("2e sur 8"), "2/8");
  assert.equal(messages.length, 0);
  assert.equal(T.resultatSaisi("2"), undefined);
  assert.match(messages[0], /3\/25/);
});

test("noms courts : prénom + initiale, et assez de lettres pour distinguer les homonymes", () => {
  const c = T.nomsCourtsUniques(["Julie Martin", "Julie Moreau", "Paul Petit", "Zoé", " Paul Petit ", "Marc Durand", "Marc Dupont"]);
  assert.equal(c.get("Paul Petit"), "Paul P.");
  assert.equal(c.get("Zoé"), "Zoé");
  assert.equal(c.get("Julie Martin"), "Julie Ma.");
  assert.equal(c.get("Julie Moreau"), "Julie Mo.");
  assert.equal(c.get("Marc Durand"), "Marc Dur.");
  assert.equal(c.get("Marc Dupont"), "Marc Dup.");
  assert.equal(new Set(c.values()).size, c.size, "aucun doublon à l'affichage");
});

test("binôme court : adhérents reconnus, personne extérieure raccourcie aussi", () => {
  const c = T.nomsCourtsUniques(["Julie Martin", "Julie Moreau"]);
  assert.equal(T.binomeCourt("Julie Martin / Karim Benali", c), "Julie Ma. / Karim B.");
  assert.equal(T.binomeCourt("Julie Moreau / Zoé", c), "Julie Mo. / Zoé");
  assert.equal(T.binomeCourt("", c), "");
});

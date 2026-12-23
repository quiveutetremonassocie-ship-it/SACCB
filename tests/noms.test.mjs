// 🧪 Noms affichés « Prénom N. » dans l'admin (le nom complet reste enregistré)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { RACINE, compiler } from "./outils/compiler.mjs";

const T = await import(compiler("src/lib/types.ts", "types-noms.mjs"));
const G = await import(compiler("src/lib/agenda.ts", "agenda-noms.mjs"));

test("joueur tapé à la main : l'adhérent reprend son nom exact, un prénom seul ne suffit pas pour s'inscrire", () => {
  const noms = ["Max Modèle", "Léa Exemple", "Jean-Baptiste De La Tour "];
  for (const [t, n] of [["max modele", "Max Modèle"], ["  Modèle  Max", "Max Modèle"], ["LÉA EXEMPLE", "Léa Exemple"], ["jean baptiste de la tour", "Jean-Baptiste De La Tour"], ["Paul Extérieur", "Paul Extérieur"], ["Max / Paul", "Max Paul"]]) assert.equal(T.nomJoueurSaisi(t, noms, true), n, t);
  assert.equal(T.nomJoueurSaisi("Max", noms, true), null);
  assert.equal(T.nomJoueurSaisi("Max", noms), "Max", "le bureau peut noter un prénom seul");
});

test("tournoi de démonstration : reconnu, absent de l'agenda, jamais envoyé au palmarès", () => {
  for (const [t, oui] of [[{ name: "DÉMO — Tournoi SACCB (à supprimer)" }, true], [{ name: "demo du 12" }, true], [{ name: "Tournoi de janvier", demo: true }, false], [{ name: "Tournoi de Noël" }, false], [{ name: "Démolition Cup" }, false], [{}, false]]) assert.equal(G.estDemo(t), oui, JSON.stringify(t));
  assert.deepEqual(G.evenementsAgenda({ interclubs: [{ id: "a", name: "DÉMO — essai", date: "2027-01-06" }, { id: "b", name: "Inter-clubs", date: "2027-01-07" }] }, true).map((e) => e.id), ["ic-b"]);
  assert.match(fs.readFileSync(path.join(RACINE, "src/components/admin/InterclubsAdmin.tsx"), "utf8"), /if \(apres && live && !estDemo\(t\)\)/);
});

test("agenda : une soirée qui finit après minuit se termine le lendemain", () => {
  const ev = (heureDebut, heureFin) => G.fichierIcs({ id: "e", titre: "Soirée", date: "2026-12-31", heureDebut, heureFin, genre: "club", modifiable: true });
  assert.match(ev("19:00", "01:00"), /DTSTART;TZID=Europe\/Paris:20261231T190000\r\nDTEND;TZID=Europe\/Paris:20270101T010000/);
  assert.match(ev("19:00", "21:00"), /DTEND;TZID=Europe\/Paris:20261231T210000/);
});

test("dates de tournoi : toutes les façons dont le bureau les écrit sont comprises, partout la même lecture", () => {
  for (const [t, iso] of [["27 novembre 2026", "2026-11-27"], ["5 Décembre 2026 (11h30-17h)", "2026-12-05"], ["11/10/2026", "2026-10-11"], ["Samedi 1er août 2027", "2027-08-01"], ["2027-03-14", "2027-03-14"], ["au printemps", ""], ["", ""]]) assert.equal(G.dateISO(t), iso, t);
  // « Tournois passés » de l'espace adhérent et « prochain tournoi » du tableau de bord ne comprenaient que les chiffres
  const lire = (f) => fs.readFileSync(path.join(RACINE, f), "utf8");
  assert.match(lire("src/components/MemberPanel.tsx"), /const isDatePast = \(date: string\) => !!dateISO\(date\)/);
  assert.match(lire("src/components/admin/AdminAccueil.tsx"), /const iso = dateISO\(s\)/);
});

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

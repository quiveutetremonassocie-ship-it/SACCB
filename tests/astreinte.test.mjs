// ☎️ Numéro d'astreinte : bien écrit, appelable, et seulement pour les adhérents à jour (personnes et numéros inventés).
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { compiler, RACINE } from "./outils/compiler.mjs";
import { demarrer, appeler, etat } from "./outils/fauxServeur.mjs";
import { ADMIN, baseDeTest, chiffrer } from "./outils/donnees.mjs";

let T;
const NUMERO = "06 39 98 12 34"; // (tranche réservée aux œuvres de fiction)
const fiche = (p, ok) => ({ id: `m-${p}`, nom: `${p} Essai`, email: `${p.toLowerCase()}@exemple.fr`, code: chiffrer(`Code${p}42`), tel: "0600000000", ok, date: "2026-09-02", type: "Adulte" });
before(async () => { T = await import(compiler("src/lib/telephone.ts", "telephone.mjs")); await demarrer(); });
beforeEach(() => { etat.base = baseDeTest(); etat.base.membres.push(fiche("Lea", true), fiche("Nonpaye", false)); etat.base.astreinteTel = NUMERO; etat.base.astreinteNote = "Camille, les soirs de séance"; });

test("numéro : toutes les façons de l'écrire, et refus de ce qui n'en est pas un", () => {
  for (const s of ["0639981234", "06 39 98 12 34", "06.39.98.12.34", "06-39-98-12-34", "+33639981234", "+33 (0)6 39 98 12 34", "0033 6 39 98 12 34", " 06 39 98 12 34 "]) assert.deepEqual(T.lireTel(s), { affiche: NUMERO, lien: "+33639981234" }, s);
  assert.deepEqual(T.lireTel("+32 470 12 34 56"), { affiche: "+32470123456", lien: "+32470123456" });
  for (const s of ["", null, undefined, "06 39 98 12", "063998123456", "appelle Camille", "15", "+33 6 39", "javascript:alert(1)"]) assert.equal(T.lireTel(s), null, String(s));
});

const session = async (p) => {
  const c = (await appeler({ action: "verify_membre", email: `${p.toLowerCase()}@exemple.fr`, code: `Code${p}42` })).json;
  return (await appeler({ action: "check_session", email: `${p.toLowerCase()}@exemple.fr`, membreId: `m-${p}`, jeton: c.jeton })).json;
};

test("le numéro arrive aux adhérents à jour, jamais à un visiteur ni à quelqu'un qui n'a pas payé", async () => {
  assert.deepEqual((await session("Lea")).astreinte, { tel: NUMERO, note: "Camille, les soirs de séance" });
  const non = await session("Nonpaye");
  assert.deepEqual([non.ok, non.astreinte], [true, undefined]);
  const public_ = (await appeler({ action: "fetch_public" })).texte;
  assert.equal(/39 98 12 34|astreinte/.test(public_), false);
  delete etat.base.astreinteTel;
  assert.equal((await session("Lea")).astreinte, undefined, "pas de numéro : rien ne s'affiche");
});

test("changer le numéro : écrit au Journal avec l'ancien et le nouveau", async () => {
  const base = structuredClone(etat.base);
  const r = (await appeler({ action: "admin_save", email: ADMIN.email, code: ADMIN.code, base, data: { ...structuredClone(base), astreinteTel: "06 39 98 99 99" } })).json;
  assert.equal(r.ok, true, r.reason);
  assert.deepEqual(etat.base.adminJournal[0].actions, [`⚙️ numéro d'astreinte : ${NUMERO} → 06 39 98 99 99`]);
});

test("l'écran : un vrai lien d'appel, gardé sans réseau et effacé à la déconnexion", () => {
  const lire = (f) => fs.readFileSync(path.join(RACINE, f), "utf8");
  assert.match(lire("src/components/Astreinte.tsx"), /href=\{`tel:\$\{numero\.lien\}`\}/);
  const s = lire("src/lib/useMemberSession.ts");
  assert.match(s.slice(s.indexOf("export function clearMemberSession")), /garderAstreinte\(undefined\)/);
});

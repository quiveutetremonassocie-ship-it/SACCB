// ❓ Page Aide : les questions du site, et celles que le bureau ajoute dans l'admin
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { demarrer, appeler, etat } from "./outils/fauxServeur.mjs";
import { ADMIN, baseDeTest } from "./outils/donnees.mjs";

before(async () => { await demarrer(); });
beforeEach(() => { etat.base = baseDeTest(); delete etat.base.faqItems; etat.mailsReussis = false; });

const publiques = async () => (await appeler({ action: "fetch_public" })).json.faqItems;
const adm = (action, reste = {}) => appeler({ action, email: ADMIN.email, code: ADMIN.code, ...reste });
const vue = async () => { const r = (await adm("admin_fetch")).json; return r.data ?? r; };
const enregistrer = (base, faqItems, reste = {}) => adm("admin_save", { base, data: { ...structuredClone(base), faqItems, ...reste } });
const NOUVELLE = { id: "faq-bureau-1", question: "Où se garer ?", answer: "Devant la salle.", category: "Entraînements", order: 99 };

test("l'admin voit les mêmes questions que le site, même si le bureau n'en a jamais écrit", async () => {
  const site = await publiques();
  assert.ok(site.length >= 15);
  assert.deepEqual((await vue()).faqItems.map((q) => q.id), site.map((q) => q.id));
});

test("ajouter une question dans l'admin ne fait pas disparaître les autres", async () => {
  const avant = await publiques(), base = await vue();
  assert.equal((await enregistrer(base, [...(base.faqItems ?? []), NOUVELLE])).json.ok, true);
  const apres = await publiques();
  assert.equal(apres.length, avant.length + 1);
  assert.ok(apres.some((q) => q.id === NOUVELLE.id));
});

test("répondre à un adhérent ajoute la question, sans effacer les autres", async () => {
  const avant = await publiques();
  etat.base.faqPending = [{ id: "p1", question: "Peut-on venir en famille ?", membreNom: "Camille Test", createdAt: "2026-12-01T10:00:00Z" }];
  assert.equal((await adm("admin_faq_answer", { pendingId: "p1", answer: "Oui, avec l'accord du bureau.", notify: false })).json.ok, true);
  assert.equal((await publiques()).length, avant.length + 1);
});

test("corriger ou supprimer une question marche, et les autres restent", async () => {
  const avant = await publiques(), base = await vue();
  const modifie = base.faqItems.filter((q) => q.id !== "faq-seed-3").map((q) => (q.id === "faq-seed-1" ? { ...q, answer: "Texte du bureau." } : q));
  assert.equal((await enregistrer(base, modifie)).json.ok, true);
  const apres = await publiques();
  assert.equal(apres.length, avant.length - 1);
  assert.equal(apres.find((q) => q.id === "faq-seed-1").answer, "Texte du bureau.");
});

test("un autre réglage enregistré ne fige pas les questions du site (elles peuvent encore être mises à jour)", async () => {
  const base = await vue();
  assert.equal((await enregistrer(base, base.faqItems, { quota: 70 })).json.ok, true);
  assert.equal(etat.base.quota, 70);
  assert.ok(!etat.base.faqItems?.length, "rien de recopié dans la base");
  assert.ok(!JSON.stringify(etat.base.adminJournal ?? []).includes("FAQ"), "rien au journal");
});

test("un écran d'admin ouvert avant la mise à jour n'efface rien", async () => {
  const avant = await publiques(), base = { ...(await vue()), faqItems: [] };
  assert.equal((await enregistrer(base, [], { quota: 71 })).json.ok, true);
  assert.equal((await publiques()).length, avant.length);
  assert.equal((await enregistrer(base, [NOUVELLE])).json.ok, true);
  assert.equal((await publiques()).length, avant.length + 1);
});

test("les questions du site sont complètes, sans doublon, et disent la même chose que le site", async () => {
  const q = await publiques();
  assert.equal(q.length, 26);
  assert.equal(new Set(q.map((x) => x.id)).size, 26);
  assert.equal(new Set(q.map((x) => x.question)).size, 26);
  assert.deepEqual(q.map((x) => x.order), q.map((_, i) => i));
  const lis = (f) => fs.readFileSync(new URL(`../src/components/${f}`, import.meta.url), "utf8").replaceAll("&apos;", "'");
  const reponse = (id) => q.find((x) => x.id === id).answer;
  for (const [id, fichier, bouton] of [
    ["faq-compte-coordonnees", "MemberPanel.tsx", "Changer mon adresse mail ou mon téléphone"], ["faq-compte-deux", "ChoixPersonne.tsx", "Tu es :"],
    ["faq-saison", "MemberPanel.tsx", "Adhésion à renouveler"], ["faq-etudiant", "MemberPanel.tsx", "Justificatif de scolarité"],
    ["faq-partenaire", "ListesTournoi.tsx", "Je cherche un partenaire"], ["faq-attente", "ListesTournoi.tsx", "Prendre la place"], ["faq-tshirt", "TshirtOrderForm.tsx", "Demander un changement"],
  ]) { assert.ok(reponse(id).includes(`« ${bouton} »`), `${id} cite le bouton`); assert.ok(lis(fichier).includes(bouton), `le bouton « ${bouton} » existe toujours`); }
});

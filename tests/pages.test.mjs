// 📱 Pages publiques : ce que voit un visiteur sur téléphone et ce que lit Google
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { RACINE } from "./outils/compiler.mjs";

const lire = (f) => fs.readFileSync(path.join(RACINE, f), "utf8");

test("accueil : avant l'arrivée des vraies infos, aucune saison ni état des inscriptions inventés (ex. « ouvertes 2024-2025 »)", () => {
  const hero = lire("src/components/AccueilHero.tsx");
  const bandeau = hero.slice(hero.indexOf("{statutConnu ? ("), hero.indexOf("<h1"));
  assert.ok(bandeau.includes(`pour la saison {seasonY1}-{seasonY2}`), "le vrai bandeau seulement quand le statut est connu");
  const vide = bandeau.slice(bandeau.indexOf(") : ("));
  assert.ok(vide.includes(`aria-hidden="true"`) && vide.includes("/>"), "à la place : une forme vide (aucun texte que Google pourrait lire)");
  assert.ok(!/saison|Inscriptions/.test(vide), "aucun texte dans la place vide");
  assert.ok(hero.includes("{statutConnu && inscOpen && !isMember && ("), "pas de bouton « S'inscrire » tant qu'on ne sait pas si c'est ouvert");
  const site = lire("src/components/Site.tsx");
  assert.ok(site.includes("statutConnu={publicCharge || !!adminBaseRef.current}"));
  assert.ok(site.indexOf("setPublicCharge(true)") > site.indexOf("const d = await fetchPublicDB("), "connu seulement après la réponse du serveur");
});

test("formulaire « Nous écrire » : texte de 16 px sur téléphone (sinon l'iPhone zoome tout seul quand on touche un champ)", () => {
  const f = lire("src/components/ContactForm.tsx");
  const cls = f.slice(f.indexOf("const inputCls"), f.indexOf("const formCls"));
  assert.equal((cls.match(/text-base sm:text-sm"/g) ?? []).length, 2);
  assert.ok(!/transition text-sm"/.test(cls));
});

test("page Contact : accents corrigés", () => {
  const c = lire("src/components/ContactSection.tsx");
  for (const juste of ["Où nous trouver", `title="Créneaux"`, "Plusieurs créneaux par semaine", "communauté SACCB", "page d&apos;adhésion"]) assert.ok(c.includes(juste), juste);
  for (const faux of ["Ou nous trouver", "Creneaux", "creneaux", "communaute", "d&apos;adhesion"]) assert.ok(!c.includes(faux), faux);
});

test("chaque page a un titre principal (h1) : Tournois, Actualités, Adhésion, FAQ, Contact — et un seul sur l'accueil", () => {
  for (const f of ["src/components/Tournois.tsx", "src/components/Actualites.tsx", "src/components/Inscription.tsx"]) {
    assert.match(lire(f), /const Titre = \(titrePrincipal \? "h1" : "h2"\) as "h2";/, f);
  }
  const site = lire("src/components/Site.tsx");
  for (const m of ["actualites", "tournois", "inscription"]) assert.ok(site.includes(`titrePrincipal={mode === "${m}"}`), m);
  assert.ok(lire("src/components/FAQ.tsx").includes(`<h1 className="font-display text-5xl md:text-6xl h-display">Questions fréquentes</h1>`));
  assert.ok(lire("src/components/ContactSection.tsx").includes(">Contactez-nous</h1>"));
  // Sur l'accueil (mode « full »), ces blocs restent des sous-titres : le seul h1 est celui de la grande photo
  for (const m of ["actualites", "tournois", "inscription"]) assert.ok(!site.includes(`titrePrincipal={mode === "full"}`), m);
});

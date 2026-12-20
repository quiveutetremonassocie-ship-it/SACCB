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

// ─── 🔎 Google : plan du site à jour, bonnes adresses, admin caché ───
test("Google : le plan du site liste les vraies pages, les pages légales ont leur propre adresse, l'admin n'est pas indexé", () => {
  const plan = fs.readFileSync(path.join(RACINE, "public/sitemap.xml"), "utf8");
  for (const p of ["", "inscription/", "tournois/", "actualites/", "contact/", "faq/", "mentions-legales/"]) assert.ok(plan.includes(`<loc>https://saccb.fr/${p}</loc>`), p || "accueil");
  assert.ok(!plan.includes("#"), "plus d'ancres (#inscription…) dans le plan du site");
  for (const p of fs.readdirSync(path.join(RACINE, "src/app"))) {
    const f = path.join(RACINE, "src/app", p, "page.tsx");
    if (["admin", "apercu-temp"].includes(p) || !fs.existsSync(f) || !plan.includes(`saccb.fr/${p}/`)) continue;
    assert.ok(fs.readFileSync(f, "utf8").includes(`canonical: "https://saccb.fr/${p}"`), `adresse propre pour /${p}/ (sinon Google la confond avec l'accueil)`);
  }
  assert.match(fs.readFileSync(path.join(RACINE, "src/app/admin/layout.tsx"), "utf8"), /robots: \{ index: false/);
});

test("page introuvable en français (jamais indexée) et un seul nom pour l'espace : « Espace adhérent »", () => {
  const p = lire("src/app/not-found.tsx");
  assert.ok(p.includes("Page introuvable") && p.includes("Retour à l&apos;accueil"));
  assert.match(p, /robots: \{ index: false/);
  // Plus de « espace membre » dans les textes vus par les adhérents (site + mails du serveur)
  const textes = ["src/components/Navbar.tsx", "src/components/modals/MemberLoginModal.tsx", "src/components/Site.tsx", "src/components/FAQ.tsx", "src/components/Inscription.tsx", "src/components/Tournois.tsx", "src/components/Rules.tsx", "src/components/Engagement.tsx", "supabase/functions/public-api/index.ts"];
  for (const f of textes) {
    const lignes = lire(f).split(/\r?\n/).filter((l) => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(l)).map((l) => l.replace(/\/\/.*$/, ""));
    assert.ok(!lignes.some((l) => /espace membre/i.test(l)), f);
  }
});

test("inscription et renouvellement : la case d'acceptation cite les CGU, les CGV et la politique de confidentialité", () => {
  for (const f of ["src/components/Inscription.tsx", "src/components/MemberPanel.tsx"]) {
    const s = lire(f);
    for (const lien of ['href="/cgu"', 'href="/cgv"', 'href="/politique-confidentialite"']) assert.ok(s.includes(lien), `${f} : ${lien}`);
    assert.ok(s.includes("href={lienReglement}"), `${f} : lien vers le règlement intérieur`);
    assert.match(s, /cotisation n&apos;est pas remboursable/, f);
    assert.match(s, /conditionsAcceptees: (rgpdOk|renCond)/, `${f} : acceptation envoyée au serveur`);
  }
  assert.match(lire("src/components/admin/SeasonSettings.tsx"), /conditionsAcceptees: m\.conditionsAcceptees/, "preuve gardée dans l'archive de la saison");
});

test("remboursement : CGV, FAQ et règlement disent la même chose, et le règlement se lit sans être connecté", () => {
  const cgv = lire("src/app/cgv/page.tsx").replace(/\s+/g, " ");
  assert.match(cgv, /L\.221-28/, "droit de rétractation gardé");
  assert.match(cgv, /la cotisation n'est pas remboursée, y compris en cas de départ volontaire en cours de saison/);
  assert.ok(!/titre exceptionnel|force majeure/.test(cgv), "plus de remboursement exceptionnel");
  assert.match(cgv, /exclure, sans remboursement,/);
  assert.ok(!/valeurs du l/.test(cgv), "faute corrigée");
  assert.match(lire("supabase/functions/public-api/index.ts"), /Puis-je être remboursé de ma cotisation \?[\s\S]{0,40}answer: "Non\. Une fois payée, la cotisation n'est pas remboursée/);
  assert.ok(!/isLoggedIn|onLoginRequest/.test(lire("src/components/Rules.tsx")), "règlement lisible avant de s'inscrire");
});

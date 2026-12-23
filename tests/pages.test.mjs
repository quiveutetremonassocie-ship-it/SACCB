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

test("serveur occupé ou en panne : jamais « aucun tournoi » ni de valeurs inventées ; on garde l'affichage et on réessaie", async () => {
  const db = lire("src/lib/db.ts"), site = lire("src/components/Site.tsx").replace(/\r\n/g, "\n"), t = lire("src/components/Tournois.tsx");
  const f = db.slice(db.indexOf("export async function fetchPublicDB("), db.indexOf("insc_open: d.insc_open ?? true"));
  assert.ok(f.indexOf("if (!res.ok) throw") > 0 && f.indexOf("if (!res.ok) throw") < f.indexOf("await res.json()"), "une réponse d'erreur n'est pas lue comme des données");
  const r = site.slice(site.indexOf("const refreshPublic = useCallback"), site.indexOf("const refreshPublicRef = useRef"));
  assert.ok(r.includes("} catch {\n      if (n !=="), "cas du chargement raté");
  const rate = r.slice(r.indexOf("} catch {\n      if (n !=="));
  assert.ok(rate.includes("setTimeout(() => refreshPublicRef.current()") && !rate.includes("setDb("), "nouvel essai, sans toucher à ce qui est affiché");
  assert.ok(rate.includes("essaisRef.current >= 10"), "nombre d'essais limité");
  assert.match(t, /etat === "ok" \? "Aucun tournoi à venir/);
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

test("carte « MEMBRE OFFICIEL » et « Paiement confirmé » : seulement quand le paiement est vraiment reçu", () => {
  const i = lire("src/components/Inscription.tsx");
  const ecrans = i.slice(i.indexOf('done.mode === "remise" ? ('));
  const virement = ecrans.slice(ecrans.indexOf("Paiement en attente"), ecrans.indexOf("<form") > 0 ? ecrans.indexOf("<form") : undefined);
  assert.ok(!virement.includes("<Badge"), "pas de carte pour un virement pas encore reçu");
  assert.equal((i.match(/<Badge /g) ?? []).length, 1, "une seule carte : paiement confirmé");
  assert.ok(i.includes('if (results.every((r) => r.ok && r.paid === true)) {'), "confirmé seulement si le serveur dit payé");
  assert.ok(i.includes("Paiement en cours de vérification"));
  assert.match(i, /\|\| retourVerifie\.current\) return;[\s\S]{0,200}retourVerifie\.current = true;/, "une seule vérification, même si la page se rafraîchit");
  assert.match(lire("src/components/MemberPanel.tsx"), /\{session\.paid !== false && <div className="mb-6">/);
});

test("pages légales : vraie date de mise à jour, siège, pas d'adresse personnelle, pas d'affiliation fausse", () => {
  for (const p of ["cgu", "cgv", "mentions-legales", "politique-confidentialite"]) {
    const t = lire(`src/app/${p}/page.tsx`);
    assert.match(t, /majLe="20\d\d-\d\d-\d\d"/, p);
    assert.ok(!/hotmail|gmail/.test(t), `${p} : adresse personnelle`);
  }
  assert.ok(!/new Date\(/.test(lire("src/components/LegalLayout.tsx")), "la date ne change pas toute seule");
  assert.match(lire("src/app/mentions-legales/page.tsx"), /Siège social :<\/strong> 20 rue d&apos;Ignauval/);
  assert.ok(!/memberOf|officielle/.test(lire("src/app/layout.tsx")));
});

test("virement : partout, le bureau accepte d'abord l'inscription puis envoie le RIB", () => {
  const s = lire("supabase/functions/public-api/index.ts");
  assert.ok(!/Rapprochez-vous d'un membre du bureau au prochain/.test(s + lire("src/components/Inscription.tsx")));
  assert.ok(!/donner ton règlement à un membre du bureau/.test(s));
  assert.match(lire("src/app/cgv/page.tsx").replace(/\s+/g, " "), /une fois l'inscription acceptée par le bureau/);
});

test("Next.js 16 : vieux téléphones toujours pris en charge, icône de l'écran d'accueil iPhone gardée", () => {
  const p = JSON.parse(lire("package.json"));
  assert.ok(p.browserslist.includes("safari 12") && p.browserslist.includes("chrome 64"), "sans cette liste, Next.js 16 abandonne les iPhone sous iOS 16.4");
  assert.match(lire("src/app/layout.tsx"), /"apple-mobile-web-app-capable": "yes"/);
  assert.match(lire("next.config.js"), /output: 'export'/, "le site reste en pages fixes");
});

// ─── 🚪 Inscriptions : fermées, demande au bureau, réouverture (2026-12-22) ───
test("inscriptions fermées : plus de « Plus que 1 place disponible ! » au-dessus de « Inscriptions closes », et « Me prévenir à la réouverture »", () => {
  const i = lire("src/components/Inscription.tsx");
  assert.ok(i.includes(`{db.insc_open && <div className="mb-6">`), "le compteur de places seulement quand on peut s'inscrire");
  assert.ok(i.indexOf("<PrevenirReouverture />") > i.indexOf("Inscriptions closes"));
  const p = lire("src/components/PrevenirReouverture.tsx");
  assert.ok(p.includes("puis elle est effacée"), "on dit à quoi sert l'adresse");
  assert.ok(p.includes(`htmlFor="mail-reouverture"`) && p.includes(`role="alert"`) && p.includes(`role="status"`), "lisible par un lecteur d'écran");
});

test("personne inconnue du club : écran « demande envoyée », jamais envoyée vers HelloAsso", () => {
  const i = lire("src/components/Inscription.tsx");
  const demande = i.indexOf("results.some((r) => r.demande)");
  assert.ok(demande > 0 && demande < i.indexOf("window.location.href"), "la réponse « demande » est lue avant toute redirection vers le paiement");
  assert.ok(i.slice(demande, demande + 420).includes("return;"));
  assert.ok(i.includes("Rien n&apos;est à régler pour l&apos;instant."));
  assert.ok(i.includes(`refus.connexion && <a href="/?member=1"`), "adresse déjà connue : lien vers l'espace adhérent");
});

test("règlement intérieur : replié sur téléphone seulement, le PDF reste visible", () => {
  const r = lire("src/components/Rules.tsx");
  assert.ok(r.includes("max-md:max-h-32") && !/[^:]max-h-32/.test(r), "jamais coupé sur ordinateur");
  assert.ok(r.includes("aria-expanded={ouvert}") && r.includes("Lire tout le règlement"));
  assert.ok(r.indexOf("clubRulesPdfUrl") < r.indexOf("texte-reglement"));
});

test("politique de confidentialité : mesure Brevo, demandes et adresses de réouverture", () => {
  const p = lire("src/app/politique-confidentialite/page.tsx");
  for (const t of ["Brevo mesure si les mails du club sont ouverts", "Demande d&apos;inscription :", "Me prévenir à la réouverture"]) assert.ok(p.includes(t), t);
});

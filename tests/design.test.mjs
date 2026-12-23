// 🍂 Design « quatre saisons » : couleurs, décor et logo qui changent tout seuls avec la date
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { compiler, RACINE } from "./outils/compiler.mjs";

const lire = (f) => fs.readFileSync(path.join(RACINE, f), "utf8").replace(/\r\n/g, "\n");
const S = await import(compiler("src/lib/saison.ts", "saison.mjs"));

/** Fait tourner le petit script du haut de page, avec une date et une adresse au choix */
function lancer(date, { search = "", garde = {}, sansHeureParis = false } = {}) {
  const attributs = {}, meta = {};
  const D = class extends Date { constructor(...a) { super(...(a.length ? a : [date])); } };
  if (sansHeureParis) D.prototype.toLocaleDateString = () => { throw new Error("vieux navigateur"); };
  const document = {
    documentElement: { getAttribute: (k) => attributs[k] ?? null, setAttribute: (k, v) => { attributs[k] = v; }, removeAttribute: (k) => { delete attributs[k]; } },
    querySelector: () => ({ setAttribute: (k, v) => { meta[k] = v; } }), addEventListener: () => {}, hidden: false,
  };
  const sessionStorage = { getItem: (k) => garde[k] ?? null, setItem: (k, v) => { garde[k] = v; } };
  vm.runInNewContext(S.SCRIPT_SAISON, { document, sessionStorage, location: { search }, Date: D });
  return { saison: attributs["data-saison"], fete: attributs["data-fete"] ?? "", chargement: attributs["data-splash"] === "1", ciel: meta.content, garde };
}

test("la saison suit la date : 20 mars, 21 juin, 22 septembre, 21 décembre", () => {
  for (const [m, j, s] of [[3, 19, "hiver"], [3, 20, "printemps"], [6, 20, "printemps"], [6, 21, "ete"], [9, 21, "ete"], [9, 22, "automne"], [12, 20, "automne"], [12, 21, "hiver"], [1, 1, "hiver"]]) assert.equal(S.saisonDuMoisJour(m, j), s, `${j}/${m}`);
});

test("le script du haut de page donne la même réponse que la fonction, tous les jours de l'année (avec ou sans heure de Paris)", () => {
  for (let t = Date.UTC(2027, 0, 1, 12); t < Date.UTC(2028, 0, 1); t += 864e5) {
    const d = new Date(t), m = d.getUTCMonth() + 1, j = d.getUTCDate();
    const r = lancer(t);
    assert.equal(r.saison, S.saisonDuMoisJour(m, j), `${j}/${m}`);
    assert.equal(r.ciel, S.CIEL[r.saison]);
  }
  assert.equal(lancer(Date.UTC(2027, 6, 14, 12), { sansHeureParis: true }).saison, "ete");
});

test("jours de fête : la bonne fête le bon jour, y compris Pâques et Mardi gras qui bougent", () => {
  const jour = (a, m, j) => lancer(Date.UTC(a, m - 1, j, 12)).fete;
  for (const [a, m, j, f] of [
    [2026, 12, 1, "noel"], [2026, 12, 25, "noel"], [2026, 12, 30, "noel"], [2026, 12, 31, "nouvelan"], [2027, 1, 1, "nouvelan"], [2027, 1, 3, "noel"], [2027, 1, 6, "rois"], [2027, 1, 7, ""],
    [2027, 2, 2, "chandeleur"], [2027, 2, 14, "amour"], [2027, 2, 9, "mardigras"], [2028, 2, 29, "mardigras"], [2027, 3, 26, ""], [2027, 3, 27, "paques"], [2027, 3, 28, "paques"], [2027, 3, 29, "paques"], [2027, 3, 30, ""],
    [2028, 4, 16, "paques"], [2027, 4, 1, "avril"], [2027, 5, 1, "muguet"], [2027, 6, 21, "musique"], [2027, 7, 5, "badminton"], [2027, 7, 14, "tricolore"], [2027, 7, 15, ""],
    [2027, 9, 1, "rentree"], [2027, 9, 8, ""], [2027, 10, 31, "halloween"], [2027, 11, 1, ""], [2027, 11, 30, ""],
  ]) assert.equal(jour(a, m, j), f, `${j}/${m}/${a}`);
  const logos = lire("src/app/logos.css");
  for (const f of Object.keys(S.SAISON_DE_LA_FETE)) assert.ok(logos.includes(`[data-fete="${f}"] .qs-acc`), "dessin manquant : " + f);
  for (const [f] of S.FETES) assert.ok(S.SAISON_DE_LA_FETE[f], f);
});

test("?saison=… montre une autre saison (gardée dans l'onglet), une valeur inconnue est ignorée", () => {
  const ete = Date.UTC(2027, 6, 14, 12);
  const r = lancer(ete, { search: "?saison=hiver" });
  assert.equal(r.saison, "hiver"); assert.equal(r.fete, "");
  assert.equal(lancer(ete, { garde: r.garde }).saison, "hiver");
  assert.equal(lancer(ete, { search: "?saison=auto", garde: r.garde }).saison, "ete");
  for (const [f, s] of Object.entries(S.SAISON_DE_LA_FETE)) { const x = lancer(ete, { search: "?saison=" + f }); assert.deepEqual([x.saison, x.fete], [s, f]); }
  for (const faux of ["constructor", "bidon", "toString"]) assert.equal(lancer(ete, { search: "?saison=" + faux }).saison, "ete", faux);
});

test("page de chargement : une seule fois par visite, et elle s'en va toute seule", () => {
  assert.ok(lancer(Date.UTC(2027, 1, 1)).chargement);
  assert.ok(!lancer(Date.UTC(2027, 1, 1), { garde: { saccb_splash_done: "1" } }).chargement);
  const attributs = { "data-splash": "1" }, garde = {}, attentes = [];
  vm.runInNewContext(S.SCRIPT_CHARGEMENT, {
    document: { documentElement: { getAttribute: (k) => attributs[k] ?? null, setAttribute: (k, v) => { attributs[k] = v; }, removeAttribute: (k) => { delete attributs[k]; } } },
    sessionStorage: { setItem: () => { garde.vu = 1; throw new Error("stockage bloqué"); } },
    setTimeout: (f, ms) => { attentes.push(ms); f(); },
  });
  assert.deepEqual(attributs, {}, "la page de chargement disparaît même si le stockage est bloqué");
  assert.ok(attentes.reduce((a, b) => a + b) <= 2500, "jamais plus de 2,5 secondes");
});

test("les quatre saisons ont toutes leurs couleurs, et chacune son accessoire sur le logo", () => {
  const css = lire("src/app/saisons.css"), logos = lire("src/app/logos.css");
  const blocs = Object.fromEntries(S.SAISONS.map((s) => [s, css.split("\n").find((l) => l.includes(`[data-saison="${s}"]{`)) ?? ""]));
  const noms = (b) => [...b.matchAll(/(--[a-z0-9-]+):/g)].map((x) => x[1]).sort();
  for (const s of S.SAISONS) {
    assert.deepEqual(noms(blocs[s]), noms(blocs.hiver), "couleurs manquantes : " + s);
    assert.ok(logos.includes(`[data-saison="${s}"] .qs-acc`), "logo : " + s);
  }
  assert.ok(logos.indexOf('[data-fete="noel"] .qs-acc') > logos.indexOf('[data-saison="hiver"] .qs-acc'), "le bonnet de Noël passe devant le bonnet d'hiver");
  assert.ok(!/url\("?https?:/.test(css + logos + lire("src/app/paysage.css")), "aucune image venue d'un autre site");
});

test("mise en page : saison posée avant l'affichage, police sur le site, accès direct aux prix", () => {
  const l = lire("src/app/layout.tsx");
  assert.ok(l.indexOf("SCRIPT_SAISON }}") > 0 && l.indexOf("SCRIPT_SAISON }}") < l.indexOf("<body"));
  assert.ok(l.includes("suppressHydrationWarning"), "React ne doit pas enlever la saison posée par le script");
  assert.ok(l.includes('href="/fonts/gabarito.woff2"') && fs.existsSync(path.join(RACINE, "public/fonts/gabarito.woff2")));
  assert.ok(lire("src/components/Navbar.tsx").includes(`href: "/#prix"`));
  assert.ok(lire("src/components/Horaires.tsx").includes(`id="prix"`));
});

test("accueil : inscriptions fermées = pas de formulaire d'inscription, mais « Nous écrire » est toujours là", () => {
  const site = lire("src/components/Site.tsx");
  assert.match(site, /mode === "full" && \(!memberSession \|\| db\.presentationMode\) && db\.insc_open/);
  assert.ok(lire("src/components/Footer.tsx").includes(`id="contact"`) && lire("src/components/Footer.tsx").includes("<ContactForm"));
  assert.ok(site.includes(`formulaire={mode !== "contact"}`), "pas deux fois le formulaire sur la page Contact");
});

test("admin : le décor du jour affiché est le même que celui du site, tous les jours pendant 6 ans", () => {
  for (let t = Date.UTC(2026, 0, 1, 12); t < Date.UTC(2032, 0, 1); t += 864e5) {
    const d = new Date(t), r = lancer(t), x = S.decorDuJour(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    assert.deepEqual([x.saison, x.fete], [r.saison, r.fete], d.toISOString());
  }
  for (const k of [...S.SAISONS, ...Object.keys(S.SAISON_DE_LA_FETE)]) assert.ok(S.NOMS_DECORS[k], "nom manquant : " + k);
});

test("admin : « Décor du site : Noël. Ensuite : Nouvel An, le 31 décembre »", () => {
  const dire = (a, m, j, h = 12) => { const x = S.decorEtSuite(new Date(Date.UTC(a, m - 1, j, h))); return `${x.nom} > ${x.suite}`; };
  assert.equal(dire(2026, 12, 23), "Noël > Nouvel An, le 31 décembre");
  assert.equal(dire(2026, 12, 20), "Noël > Hiver, le 21 décembre");
  assert.equal(dire(2027, 1, 2), "Nouvel An > Noël, le 3 janvier");
  assert.equal(dire(2027, 1, 6), "Galette des Rois > Hiver, le 7 janvier");
  assert.equal(dire(2027, 3, 1), "Hiver > Printemps, le 20 mars");
  assert.equal(dire(2027, 4, 15), "Printemps > 1er mai, le 1er mai");
  assert.equal(dire(2027, 6, 20), "Printemps > Fête de la musique, le 21 juin");
  assert.equal(dire(2027, 7, 20), "Été > Rentrée, le 1er septembre");
  assert.equal(dire(2026, 12, 30, 23), "Nouvel An > Noël, le 3 janvier", "à 23 h 30 en temps universel, il est déjà le 31 à Paris");
});

test("admin : logo de saison dans le menu et sur la page de connexion, paysage en haut", () => {
  const panneau = lire("src/components/admin/AdminPanel.tsx"), connexion = lire("src/app/admin/page.tsx");
  assert.match(panneau, /src="\/logo\.png"[^>]*\/>\s*<Accessoires \/>/);
  assert.match(connexion, /src="\/logo\.png"[^>]*\/>\s*<Accessoires \/>/);
  assert.ok(panneau.includes("<PaysageAdmin menu />") && panneau.includes("<PaysageAdmin />"));
});

test("phare : la page de chargement (cachée) ne porte pas les mêmes dégradés que le paysage, sinon Chrome n'affiche plus la lumière", () => {
  assert.match(lire("src/components/decor/Logo.tsx"), /FALAISE_CHARGEMENT = D\.falaise\.replace\(\/qs-\(feu\|eclat\)\/g/);
  assert.ok(!/\$\{D\.falaise\}/.test(lire("src/components/decor/Logo.tsx")));
});

test("admin : les mêmes bâtiments que l'accueil en haut de l'écran, sur téléphone aussi (église, mairie, estacade, phare)", () => {
  const decor = lire("src/components/decor/Paysage.tsx"), css = lire("src/app/paysage.css"), panneau = lire("src/components/admin/AdminPanel.tsx");
  const admin = decor.slice(decor.indexOf("export function PaysageAdmin"));
  for (const d of ["falaise", "ville", "estacade", "plage", "bat1"]) assert.ok(admin.includes(`\${D.${d}}`), d);
  const tel = css.slice(css.indexOf("/* Téléphone et tablette : le paysage passe sous le titre"), css.indexOf("(max-width: 1023px) and (max-height: 520px)"));
  assert.ok(tel.length > 300);
  for (const regle of tel.match(/[^{}]+\{[^{}]*display: none[^{}]*\}/g) || []) assert.ok(!/\.(ville|estacade|falaise|plage)/.test(regle), regle);
  // La mairie ne doit pas repasser derrière les cabines : la plage reste plus étroite que la ville
  const largeur = (nom) => Number(tel.match(new RegExp(`\\.${nom} \\{[^}]*width: (\\d+)px`))[1]);
  assert.ok(largeur("plage") <= largeur("ville") * 0.85);
  // iPhone : la bande derrière l'heure reprend la couleur unie du haut de l'admin, donc celle du ciel
  assert.match(css, /\.qs-cap \{[^}]*background: var\(--c1\) linear-gradient/);
  assert.match(panneau, /admin-shell fixed inset-0[^>]*backgroundColor: "var\(--c1\)"/);
});

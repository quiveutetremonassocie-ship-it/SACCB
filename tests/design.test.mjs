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
  return { saison: attributs["data-saison"], noel: attributs["data-fete"] === "noel", chargement: attributs["data-splash"] === "1", ciel: meta.content, garde };
}

test("la saison suit la date : 20 mars, 21 juin, 22 septembre, 21 décembre", () => {
  for (const [m, j, s] of [[3, 19, "hiver"], [3, 20, "printemps"], [6, 20, "printemps"], [6, 21, "ete"], [9, 21, "ete"], [9, 22, "automne"], [12, 20, "automne"], [12, 21, "hiver"], [1, 1, "hiver"]]) assert.equal(S.saisonDuMoisJour(m, j), s, `${j}/${m}`);
});

test("le script du haut de page donne la même réponse que la fonction, tous les jours de l'année (avec ou sans heure de Paris)", () => {
  for (let t = Date.UTC(2027, 0, 1, 12); t < Date.UTC(2028, 0, 1); t += 864e5) {
    const d = new Date(t), m = d.getUTCMonth() + 1, j = d.getUTCDate();
    const r = lancer(t);
    assert.equal(r.saison, S.saisonDuMoisJour(m, j), `${j}/${m}`);
    assert.equal(r.noel, S.estNoel(m, j), `Noël ${j}/${m}`);
    assert.equal(r.ciel, S.CIEL[r.saison]);
  }
  assert.equal(lancer(Date.UTC(2027, 6, 14, 12), { sansHeureParis: true }).saison, "ete");
});

test("bonnet de Noël du 1er décembre au 6 janvier seulement", () => {
  assert.ok(!S.estNoel(11, 30) && S.estNoel(12, 1) && S.estNoel(12, 25) && S.estNoel(1, 6) && !S.estNoel(1, 7));
});

test("?saison=… montre une autre saison (gardée dans l'onglet), une valeur inconnue est ignorée", () => {
  const ete = Date.UTC(2027, 6, 14, 12);
  const r = lancer(ete, { search: "?saison=hiver" });
  assert.equal(r.saison, "hiver"); assert.ok(!r.noel);
  assert.equal(lancer(ete, { garde: r.garde }).saison, "hiver");
  assert.equal(lancer(ete, { search: "?saison=auto", garde: r.garde }).saison, "ete");
  assert.deepEqual([lancer(ete, { search: "?saison=noel" })].map((x) => [x.saison, x.noel])[0], ["hiver", true]);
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

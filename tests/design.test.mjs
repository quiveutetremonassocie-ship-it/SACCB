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
  vm.runInNewContext(S.SCRIPT_SAISON, { document, sessionStorage, location: { search }, Date: D, setInterval: () => {} });
  return { saison: attributs["data-saison"], heure: attributs["data-heure"], astre: attributs["data-astre"], fete: attributs["data-fete"] ?? "", chargement: attributs["data-splash"] === "1", ciel: meta.content, garde };
}

test("la saison suit la date : 20 mars, 21 juin, 22 septembre, 21 décembre", () => {
  for (const [m, j, s] of [[3, 19, "hiver"], [3, 20, "printemps"], [6, 20, "printemps"], [6, 21, "ete"], [9, 21, "ete"], [9, 22, "automne"], [12, 20, "automne"], [12, 21, "hiver"], [1, 1, "hiver"]]) assert.equal(S.saisonDuMoisJour(m, j), s, `${j}/${m}`);
});

test("le script du haut de page donne la même réponse que la fonction, tous les jours de l'année (avec ou sans heure de Paris)", () => {
  for (let t = Date.UTC(2027, 0, 1, 12); t < Date.UTC(2028, 0, 1); t += 864e5) {
    const d = new Date(t), m = d.getUTCMonth() + 1, j = d.getUTCDate();
    const r = lancer(t);
    assert.equal(r.saison, S.saisonDuMoisJour(m, j), `${j}/${m}`);
    assert.equal(r.heure, "jour"); assert.equal(r.ciel, S.CIEL[r.saison]);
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
  assert.ok(attentes.reduce((a, b) => a + b) <= 3500, "jamais plus de 3,5 secondes");
});

test("page de chargement : l'heure, la date et l'année de Paris, l'été comme l'hiver ; un vieux navigateur n'affiche rien et la page s'en va quand même", () => {
  const ecrire = (quand, casse = false) => {
    const attributs = { "data-splash": "1" }, cases = [{ textContent: "" }, { textContent: "" }, { textContent: "" }];
    const D = class extends Date { constructor() { super(quand); } };
    if (casse) D.prototype.toLocaleTimeString = () => { throw new Error("vieux navigateur"); };
    vm.runInNewContext(S.SCRIPT_CHARGEMENT, {
      document: { querySelector: (s) => (s === ".qs-splash .quand" ? { children: cases } : null), documentElement: { getAttribute: (k) => attributs[k] ?? null, setAttribute: (k, v) => { attributs[k] = v; }, removeAttribute: (k) => { delete attributs[k]; } } },
      sessionStorage: { setItem: () => {} }, Date: D, setTimeout: (f) => f(),
    });
    assert.deepEqual(attributs, {});
    return cases.map((x) => x.textContent);
  };
  assert.deepEqual(ecrire("2026-12-29T07:42:00Z"), ["08:42", "Mardi 29 décembre", "2026"]);
  assert.deepEqual(ecrire("2027-07-10T10:15:00Z"), ["12:15", "Samedi 10 juillet", "2027"]);
  assert.deepEqual(ecrire("2026-12-31T23:00:00Z"), ["00:00", "Vendredi 1er janvier", "2027"], "minuit à Paris : déjà la nouvelle année");
  assert.deepEqual(ecrire("2027-01-11T11:00:00Z"), ["12:00", "Lundi 11 janvier", "2027"], "le 11 ne devient pas « 1er »");
  assert.deepEqual(ecrire("2026-12-29T07:42:00Z", true), ["", "", ""]);
  assert.ok(lire("src/components/decor/Logo.tsx").includes('className="quand"') && lire("src/app/logos.css").includes(".qs-splash .quand"));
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
  assert.match(panneau, /admin-shell fixed inset-0[\s\S]{0,500}?backgroundColor: "var\(--c1\)"/);
});

test("🌅 lever et coucher du soleil à Sainte-Adresse : à moins de 4 minutes des vraies heures, toute l'année", () => {
  // Calcul de référence, plus précis (formules de la NOAA)
  const r = Math.PI / 180, reference = (t) => {
    const T = (t / 864e5 + 2440587.5 - 2451545) / 36525, L = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360, M = 357.52911 + T * (35999.05029 - 0.0001537 * T), e = 0.016708634 - T * 0.000042037;
    const C = Math.sin(M * r) * (1.914602 - T * 0.004817) + Math.sin(2 * M * r) * 0.019993 + Math.sin(3 * M * r) * 0.000289, om = 125.04 - 1934.136 * T, la = L + C - 0.00569 - 0.00478 * Math.sin(om * r);
    const ob = 23.4392911 - 0.0130042 * T + 0.00256 * Math.cos(om * r), d = Math.asin(Math.sin(ob * r) * Math.sin(la * r)), y = Math.tan((ob * r) / 2) ** 2;
    const eq = (4 / r) * (y * Math.sin(2 * L * r) - 2 * e * Math.sin(M * r) + 4 * e * y * Math.sin(M * r) * Math.cos(2 * L * r) - 0.5 * y * y * Math.sin(4 * L * r) - 1.25 * e * e * Math.sin(2 * M * r));
    const h = Math.acos(Math.cos(90.833 * r) / (Math.cos(49.51 * r) * Math.cos(d)) - Math.tan(49.51 * r) * Math.tan(d)) / r, midi = 720 - 4 * 0.07 - eq;
    return [midi - 4 * h, midi + 4 * h];
  };
  for (let t = Date.UTC(2027, 0, 1, 12); t < Date.UTC(2029, 0, 1); t += 864e5) {
    const s = S.soleil(new Date(t)), [l, c] = reference(t);
    assert.ok(Math.abs(s.lever - l) < 4 && Math.abs(s.coucher - c) < 4, new Date(t).toISOString().slice(0, 10) + ` ${s.lever - l} ${s.coucher - c}`);
  }
});

test("🌅 le ciel suit l'heure : le script et la fonction donnent la même réponse, à toute heure et toute l'année", () => {
  for (let t = Date.UTC(2027, 0, 1, 0, 7); t < Date.UTC(2028, 0, 2); t += 864e5 * 5 + 36e5) for (let h = 0; h < 24; h++) {
    const q = t + h * 36e5, r = lancer(q), m = S.momentDuJour(new Date(q));
    assert.equal(r.heure, m, new Date(q).toISOString());
    assert.equal(r.ciel, S.CIEL_MOMENT[m] ?? S.CIEL[r.saison]);
    assert.equal(r.astre, m === "nuit" ? "lune" : m === "jour" && r.saison === "ete" ? "haut" : "bas");
  }
  const dire = (...d) => lancer(Date.UTC(...d)).heure;
  assert.equal(dire(2026, 11, 24, 19, 0), "nuit"); // Noël, 20 h
  assert.equal(dire(2026, 11, 24, 12, 0), "jour");
  assert.equal(dire(2026, 11, 24, 15, 50), "soir"); // 16 h 50
  assert.equal(dire(2026, 11, 24, 8, 10), "matin"); // 9 h 10
  assert.equal(dire(2027, 5, 21, 19, 45), "soir"); // été, 21 h 45
  assert.equal(dire(2027, 5, 21, 17, 0), "jour");
});

test("🌙 la nuit, un croissant de lune : dans tous les paysages (site, admin, page de chargement), sans nom interne, jamais le jour", async () => {
  const { LUNE } = await import(compiler("src/components/decor/lune.ts", "lune.mjs")), css = lire("src/app/paysage.css");
  assert.match(LUNE, /^<svg class="lune"[^>]*aria-hidden="true">/); assert.doesNotMatch(LUNE, /\bid=|url\(/);
  for (const f of ["src/components/decor/Paysage.tsx", "src/components/decor/Logo.tsx"]) {
    const t = lire(f); assert.ok(t.includes("${ASTRE}"), f); assert.ok(!t.includes('class="astre"'), f);
  }
  assert.ok(css.includes(".qs-decor .lune { display: none;"), "cachée le jour");
  assert.ok(css.includes('[data-astre="lune"] .qs-decor .lune { display: block; }'), "visible la nuit");
});

test("☀️ le jour, un soleil à douze rayons : le même partout, jamais la nuit, avec sa couleur à chaque moment", async () => {
  const { RAYONS, LUNE, ASTRE } = await import(compiler("src/components/decor/lune.ts", "soleil.mjs")), css = lire("src/app/paysage.css"), couleurs = lire("src/app/saisons.css");
  assert.match(RAYONS, /^<svg class="rayons"[^>]*aria-hidden="true">/); assert.equal(RAYONS.match(/<rect /g).length, 12); assert.doesNotMatch(RAYONS, /\bid=|url\(/);
  assert.equal(ASTRE, `<div class="astre">${RAYONS}${LUNE}</div>`);
  assert.ok(css.includes(".qs-decor .rayons { display: none;"), "cachés la nuit");
  assert.ok(css.includes('[data-astre="haut"] .qs-decor .rayons, [data-astre="bas"] .qs-decor .rayons { display: block; }'), "visibles le jour");
  for (const m of ['[data-heure="matin"]', '[data-heure="soir"]', '[data-saison="hiver"][data-heure="jour"]', '[data-saison="printemps"]', '[data-saison="ete"]', '[data-saison="automne"]'])
    assert.ok(couleurs.split("\n").some((l) => l.startsWith(m + "{") && /--astre:#[0-9a-f]{6};--rayon:#[0-9a-f]{6};/.test(l)), m);
});

test("?heure=… montre un autre moment (gardé dans l'onglet), une valeur inconnue est ignorée", () => {
  const midi = Date.UTC(2027, 6, 14, 12), r = lancer(midi, { search: "?heure=nuit&saison=hiver" });
  assert.equal(r.heure, "nuit"); assert.equal(r.saison, "hiver");
  assert.equal(lancer(midi, { garde: r.garde }).heure, "nuit");
  assert.equal(lancer(midi, { search: "?heure=auto", garde: { ...r.garde } }).heure, "jour");
  for (const v of ["x", "constructor", "toString"]) assert.equal(lancer(midi, { search: "?heure=" + v }).heure, "jour", v);
  assert.equal(lancer(Date.UTC(2027, 6, 14, 23), { search: "?heure=jour" }).heure, "jour");
});

test("🌅 textes lisibles sur le ciel, à chaque saison et à chaque heure ; la barre de l'heure du téléphone a la couleur du ciel", () => {
  const lignes = lire("src/app/saisons.css").split("\n").map((l) => l.split("{")).filter((l) => l.length === 2);
  const lum = (h) => { const x = h.length === 4 ? h.replace(/[0-9a-f]/g, "$&$&") : h; return [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0); };
  const contraste = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const s of S.SAISONS) for (const m of S.MOMENTS) {
    const v = {};
    for (const cible of [`[data-saison="${s}"]`, `[data-heure="${m}"]`, `[data-saison="${s}"][data-heure="${m}"]`]) for (const [sel, corps] of lignes) if (sel.split(",").includes(cible)) for (const [, k, c] of corps.matchAll(/--([a-z0-9]+):(#[0-9a-f]{3,6})/g)) v[k] = c;
    assert.equal(v.c1, S.CIEL_MOMENT[m] ?? S.CIEL[s], `${s} ${m} : barre de l'heure`);
    for (const k of ["c1", "c2"]) assert.ok(contraste(v.ht, v[k]) >= 4.5, `${s} ${m} ${k}`);
    assert.ok(contraste(v.ht, v.c3) >= 3 && contraste(v.ht, v.v1) >= 3 && contraste(v.btn, v.btnt) >= 4.5, `${s} ${m}`);
  }
});

test("💡 Le saviez-vous ? : une anecdote par jour, toutes avec leur source et leur dessin", async () => {
  const A = await import(compiler("src/lib/anecdotes.ts", "anecdotes.mjs")), vue = lire("src/components/decor/VueAnecdote.tsx");
  assert.ok(A.ANECDOTES.length >= 50, "plus d'un mois et demi sans revoir la même");
  assert.equal(new Set(A.ANECDOTES.map((a) => a.titre)).size, A.ANECDOTES.length);
  A.ANECDOTES.forEach((a, i) => {
    assert.match(a.source, /^\[[1-5]\]( \[[1-5]\])*$/, a.titre);
    assert.ok(a.texte.length <= 190 && a.titre.length <= 42, a.titre);
    assert.ok(vue.includes(`\n  ${a.dessin}: `), a.dessin);
    assert.notEqual(a.dessin, A.ANECDOTES[(i + 1) % A.ANECDOTES.length].dessin, "deux fois le même dessin de suite : " + a.titre);
  });
  // Change à minuit, heure de Paris
  const n = (...d) => A.anecdoteDuJour(new Date(Date.UTC(...d)));
  assert.equal(n(2026, 11, 24, 22, 59), n(2026, 11, 24, 3)); assert.equal(n(2026, 11, 24, 23, 1), (n(2026, 11, 24, 3) + 1) % A.ANECDOTES.length);
  assert.equal(A.insecable("Son nom : « le cap »"), "Son nom\u00a0: «\u00a0le cap\u00a0»");
  assert.ok(lire("src/components/Presentation.tsx").includes("<Anecdote />"));
  // Une seule par jour : aucun bouton pour passer à la suivante, et relue au retour sur le site
  const carte = lire("src/components/Anecdote.tsx");
  assert.ok(!/<button|onClick/.test(carte)); assert.ok(carte.includes('addEventListener("visibilitychange", lire)'));
});

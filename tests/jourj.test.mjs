// 🧪 Jour de tournoi inter-clubs : le vrai serveur, des clubs inventés, tout le gymnase sur le même wifi
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { compiler, RACINE } from "./outils/compiler.mjs";
import { baseDeTest, ADMIN } from "./outils/donnees.mjs";
import { demarrer, appeler, avancerHorloge, etat, mailsIntercepte } from "./outils/fauxServeur.mjs";

let serveur, T, P;
const jeton = (n) => `jeton-du-club-${n}-abcdefgh`;
const WIFI = "203.0.113.50"; // tout le gymnase
const club = (n, plus = {}, ip = WIFI) => appeler({ action: "interclub_get", token: jeton(n), code: `CODE${n}`, ...plus }, ip);
const score = (n, matchId, sa, sb, plus = {}) => club(n, { action: "interclub_score", matchId, sa, sb, ...plus });
const leTournoi = () => etat.base.interclubs[0];
const lesMatchs = () => leTournoi().live.phases.at(-1).poules.flatMap((p) => p.matchs);
const leMatch = (id) => leTournoi().live.phases.flatMap((ph) => ph.poules.flatMap((p) => p.matchs)).find((m) => m.id === id);
const matchEntre = (a, b) => lesMatchs().find((m) => [m.a, m.b].every((e) => e.startsWith(`e${a}-`) || e.startsWith(`e${b}-`)) && m.a[1] !== m.b[1]);

function tournoi(nbClubs = 4, parClub = 2) {
  return {
    id: "tj", name: "Tournoi d'essai", date: "2099-05-01", dateLimit: "2099-04-20", type: "Mixte", niveaux: ["Confirmé", "Débutant"], createdAt: "2026-12-01T10:00:00Z",
    clubs: Array.from({ length: nbClubs }, (_, c) => ({
      id: `c${c}`, nom: `Club ${c}`, token: jeton(c), code: `CODE${c}`, quota: parClub + 1,
      binomes: Array.from({ length: parClub }, (_, b) => ({ id: `e${c}-${b}`, joueur1: `Joueur${c}${b} Un`, joueur2: `Joueur${c}${b} Deux`, niveau: b % 2 ? "Débutant" : "Confirmé", createdAt: "2026-12-01T10:00:00Z" })),
    })),
  };
}
const lancer = (poules = 1, format = { sets: 1, points: 12, cassant: true }) => {
  leTournoi().live = { liveToken: "ecran-geant-abcdefghijk", startedAt: "2026-12-23T08:00:00Z", phases: [T.genererBrassage(leTournoi(), poules, format)] };
};

before(async () => {
  serveur = await demarrer();
  T = await import(compiler("src/lib/interclubLive.ts", "interclubLive.mjs"));
  P = await import(compiler("src/lib/interclubPage.ts", "interclubPage.mjs"));
});
beforeEach(() => {
  avancerHorloge(11 * 60_000); // les compteurs (10 min) et la lecture gardée en mémoire du test précédent sont finis
  etat.base = baseDeTest(); etat.appelsExterieurs = []; etat.mailsReussis = true; etat.externe = null; etat.panneBase = false;
  etat.base.interclubs = [tournoi()];
});

test("jour J : 40 téléphones sur le même wifi pendant une minute, personne n'est bloqué ; le reste du site garde sa limite", async () => {
  lancer(2);
  const statuts = await Promise.all(Array.from({ length: 40 * 12 }, (_, i) => (i % 12 ? club(i % 4) : appeler({ action: "interclub_live", liveToken: "ecran-geant-abcdefghijk" }, WIFI)).then((r) => r.json.ok)));
  assert.ok(statuts.every((ok) => ok === true));
  assert.equal((await appeler({ action: "check_session" }, WIFI)).status, 200, "les tournois ne comptent pas dans la limite générale");
  const autres = [];
  for (let i = 0; i < 130; i++) autres.push((await appeler({ action: "check_session" }, "203.0.113.51")).status);
  assert.ok(autres.includes(429), "la limite générale existe toujours");
});

test("code d'un club : 100 mauvais essais et ce club est bloqué depuis cette adresse, pas les autres ; un vieux lien ne bloque personne", async () => {
  for (let i = 0; i < 100; i++) assert.equal((await club(0, { code: "FAUX" + i })).status, 403);
  assert.equal((await club(0)).status, 429, "même avec le bon code");
  assert.equal((await club(1)).json.ok, true, "un autre club n'est pas gêné");
  assert.equal((await club(0, {}, "203.0.113.99")).json.ok, true, "ni ce club depuis une autre connexion");
  for (let i = 0; i < 150; i++) assert.equal((await appeler({ action: "interclub_live", liveToken: "ancien-ecran-oublie-123" }, "203.0.113.60")).status, 404);
  assert.equal((await club(1, {}, "203.0.113.60")).json.ok, true);
});

test("score : saisi, confirmé ; corrigé puis contesté ; effacé ; et un même score envoyé deux fois n'est pas une erreur", async () => {
  lancer(1);
  const m = matchEntre(0, 1);
  const moi = Number(m.a[1]), lui = Number(m.b[1]);
  let r = await score(moi, m.id, [12], [8]);
  assert.equal(r.json.ok, true, r.texte);
  assert.deepEqual([leMatch(m.id).etat, leMatch(m.id).par], ["saisi", `c${moi}`]);
  assert.equal((await score(3, m.id, [12], [8])).status, 403, "un autre club ne touche pas à ce match");
  assert.equal((await score(lui, m.id, [12], [8])).json.ok, true);
  assert.equal(leMatch(m.id).etat, "valide");
  // Réseau coupé avant la réponse : le téléphone renvoie le même score, déjà validé
  const ecritures = etat.ecritures;
  assert.equal((await score(moi, m.id, [12], [8])).json.ok, true);
  assert.equal(etat.ecritures, ecritures, "rien n'est réécrit");
  assert.match((await score(moi, m.id, [12], [9])).json.reason, /déjà été validé/);

  const n = matchEntre(2, 3), a = Number(n.a[1]), b = Number(n.b[1]);
  await score(a, n.id, [12], [5]);
  await score(b, n.id, [5], [12]);
  assert.deepEqual([leMatch(n.id).corrige, leMatch(n.id).ancien.sa], [true, [12]]);
  assert.match((await score(a, n.id, [12], [6])).json.reason, /confirmer ou le contester/);
  assert.equal((await club(a, { action: "interclub_score", matchId: n.id, contester: true })).json.ok, true);
  assert.equal(leMatch(n.id).conteste, true);
  assert.match((await score(b, n.id, [5], [12])).json.reason, /contesté/);

  const e = lesMatchs().find((x) => !x.sa && x.a[1] !== x.b[1]), c = Number(e.a[1]), d = Number(e.b[1]);
  await score(c, e.id, [3], [12]);
  assert.equal((await club(d, { action: "interclub_score", matchId: e.id, effacer: true })).status, 403, "seul celui qui l'a entré l'efface");
  assert.equal((await club(c, { action: "interclub_score", matchId: e.id, effacer: true })).json.ok, true);
  assert.equal(leMatch(e.id).sa, undefined);
  assert.match((await score(c, e.id, [11], [8])).json.reason, /impossible/);
});

test("scores de tous les clubs au même instant : aucun n'est perdu", async () => {
  etat.base.interclubs = [tournoi(8, 1)];
  lancer(1);
  const pris = new Set(), aJouer = lesMatchs().filter((m) => ![m.a, m.b].some((e) => pris.has(e)) && (pris.add(m.a), pris.add(m.b), true));
  assert.equal(aJouer.length, 4);
  const r = await Promise.all(aJouer.map((m, i) => score(Number(m.a[1]), m.id, [12], [i])));
  assert.ok(r.every((x) => x.json.ok), r.map((x) => x.texte.slice(0, 80)).join("\n"));
  assert.deepEqual(aJouer.map((m) => leMatch(m.id).sb), [[0], [1], [2], [3]]);
});

test("table de marque et club en même temps sur le même match : jamais un score « validé » que personne n'a vu", () => {
  const base = { id: "m", a: "x", b: "y", sa: [12], sb: [5], etat: "saisi", par: "c1" };
  const admin = { ...base, etat: "valide" }, clubCorrige = { ...base, sa: [12], sb: [9], par: "c2", corrige: true, ancien: { sa: [12], sb: [5] } };
  assert.deepEqual(serveur.merge3([base], [admin], [clubCorrige]), [admin]);
  // Deux matchs différents : les deux changements restent
  const autre = { id: "n", a: "x", b: "z" };
  assert.deepEqual(serveur.merge3([base, autre], [admin, autre], [base, { ...autre, sa: [3], sb: [12] }]), [admin, { ...autre, sa: [3], sb: [12] }]);
});

test("ce que voient les clubs : numéro de version, pas d'historique des matchs, pas de codes ni de liens des autres clubs", async () => {
  lancer(1);
  const m = matchEntre(0, 1);
  await score(Number(m.a[1]), m.id, [12], [8]);
  assert.equal(leMatch(m.id).historique.length, 1, "gardé pour la table de marque");
  const r = await club(2), ecran = await appeler({ action: "interclub_live", liveToken: "ecran-geant-abcdefghijk" }, WIFI);
  assert.equal(r.json.rev, etat.base._rev);
  for (const x of [r, ecran]) {
    assert.ok(!/historique/.test(x.texte));
    assert.ok(!/CODE\d|jeton-du-club/.test(x.texte));
    assert.deepEqual(x.json.live.phases[0].poules[0].matchs.find((y) => y.id === m.id).sa, [12]);
  }
});

test("la base ne répond plus un instant : les téléphones gardent la dernière version, et une erreur se réessaie", async () => {
  lancer(1);
  assert.equal((await club(0)).json.ok, true);
  etat.panneBase = true;
  avancerHorloge(10_000);
  assert.equal((await club(0)).json.ok, true, "dernière lecture, 10 s avant");
  avancerHorloge(120_000);
  assert.equal((await club(0)).status, 500);
  assert.ok(P.aReessayer(500) && P.aReessayer(429) && P.aReessayer(546) && !P.aReessayer(403) && !P.aReessayer(200));
});

test("inscriptions d'un club : un binôme ajouté entre-temps par quelqu'un d'autre n'est jamais effacé", async () => {
  const binomes = () => leTournoi().clubs[0].binomes;
  const [un, deux] = structuredClone(binomes());
  const page = [un.id, deux.id]; // ce que la première personne a sous les yeux
  const ajout = { joueur1: "Nina Nouvelle", joueur2: "Paul Partenaire", niveau: "Débutant" };
  let r = await club(0, { action: "interclub_save", binomes: [un, deux, ajout], connus: page });
  assert.equal(r.json.club.binomes.length, 3, r.texte);
  // La première personne, page ouverte depuis hier, corrige un nom : le binôme de Nina reste
  r = await club(0, { action: "interclub_save", binomes: [{ ...un, joueur1: "Prénom Corrigé" }, deux], connus: page });
  assert.deepEqual(r.json.club.binomes.map((b) => b.joueur1), ["Prénom Corrigé", deux.joueur1, "Nina Nouvelle"]);
  // Elle en ajoute un aussi : plus de place, on le dit et rien ne change
  r = await club(0, { action: "interclub_save", binomes: [un, deux, { ...ajout, joueur1: "Trop Tard" }], connus: page });
  assert.match(r.json.reason, /ajouté un binôme pendant ce temps/);
  assert.equal(binomes().length, 3);
  // Retirer un binôme qu'on a sous les yeux marche toujours ; un identifiant en double n'écrase rien
  r = await club(0, { action: "interclub_save", binomes: [un, { ...un, joueur1: "Copie" }], connus: binomes().map((b) => b.id) });
  assert.equal(r.json.club.binomes.length, 2);
  assert.equal(new Set(r.json.club.binomes.map((b) => b.id)).size, 2);
});

test("inscriptions : fermées dès le lancement, même si la page du club ne le sait pas encore ; ouvertes tout le dernier jour (heure de Paris)", async () => {
  assert.equal((await club(0)).json.ouvert, true);
  lancer(1); // la lecture gardée 1,5 s en mémoire dit encore « ouvert »
  const r = await club(0, { action: "interclub_save", binomes: [], connus: [] });
  assert.match(r.json.reason, /a commencé/);
  assert.equal(leTournoi().clubs[0].binomes.length, 2);
  const auj = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }), hier = new Date(Date.parse(auj) - 86_400_000).toISOString().slice(0, 10);
  for (const [limite, ouvert] of [[auj, true], [hier, false], ["", true]]) {
    etat.base.interclubs = [{ ...tournoi(), dateLimit: limite }];
    avancerHorloge(3000);
    assert.equal((await club(0)).json.ouvert, ouvert, limite);
  }
  const source = fs.readFileSync(path.join(RACINE, "supabase/functions/public-api/index.ts"), "utf8");
  assert.ok(!/T23:59:59\+02:00/.test(source), "l'heure d'hiver fermait les inscriptions à 23 h");
});

test("fin de tournoi : la sauvegarde finale part par mail même si une autre vient de partir", async () => {
  lancer(1);
  const envoyer = () => appeler({ action: "admin_interclub_sauvegarde_mail", email: ADMIN.email, code: ADMIN.code, tournoiId: "tj", pdf: "JVBERi0=" });
  assert.deepEqual([(await envoyer()).json.ignore, (await envoyer()).json.ignore], [undefined, true]);
  leTournoi().live.termine = true;
  assert.equal((await envoyer()).json.ignore, undefined);
  assert.equal((await envoyer()).json.ignore, true, "une seule sauvegarde finale");
  assert.deepEqual(mailsIntercepte().map((m) => /finale/.test(m.subject)), [false, true]);
});

test("déroulement : les lignes du modèle pas complétées ne sont pas montrées aux clubs", () => {
  const source = fs.readFileSync(path.join(RACINE, "src/components/admin/InterclubsAdmin.tsx"), "utf8").replace(/\r\n/g, "\n");
  const modele = source.match(/MODELE_DEROULEMENT = `([^`]+)`/)[1];
  const vide = P.deroulementVisible(modele);
  assert.ok(!/\.{3}/.test(vide), vide);
  assert.deepEqual(vide.split("\n")[0], "📋 À SAVOIR", "les titres sans ligne disparaissent aussi");
  const rempli = P.deroulementVisible(modele.replace("...h... : accueil", "8h30 : accueil"));
  assert.match(rempli, /^🕗 HORAIRES\n• 8h30 : accueil des joueurs et pointage\n\n📋/);
  assert.equal(P.deroulementVisible("Venez nombreux...\n\nÀ bientôt"), "Venez nombreux...\n\nÀ bientôt", "un texte libre ne change pas");
});

test("PDF du tournoi : classement et scores se fabriquent (nom très long, emojis), et « Restaurer depuis le PDF » relit exactement le tournoi", async () => {
  const Pdf = await import(compiler("src/lib/interclubPdf.ts", "interclubPdf.mjs", (s) => s.replace(`"./interclubLive"`, `"./interclubLive.mjs"`).replace(`"@/lib/premierDuMois"`, `"./premier-du-mois-jourj.mjs"`)));
  compiler("src/lib/premierDuMois.ts", "premier-du-mois-jourj.mjs");
  lancer(2);
  const t = leTournoi(), m = lesMatchs()[0];
  t.name = "Grand tournoi de Noël 🎄 du Sainte-Adresse Club Compétition Badminton et de tous ses amis de la côte";
  t.clubs[0].nom = "L’Étoile d’Œuilly 🏸";
  Object.assign(m, { sa: [12], sb: [7], etat: "valide" });
  for (const f of [Pdf.exporterResultatsPdf, Pdf.exporterScoresPdf]) assert.equal(Buffer.from(await f(t, true)).subarray(0, 5).toString(), "%PDF-");
  const lu = await Pdf.lireSauvegardePdf(new Blob([await Pdf.exporterScoresPdf(t, true)]));
  assert.deepEqual(lu.live, JSON.parse(JSON.stringify(t.live)));
  assert.deepEqual(lu.clubs.map((c) => c.nom), t.clubs.map((c) => c.nom));
  assert.equal(await Pdf.lireSauvegardePdf(new Blob(["%PDF-1.3 un autre document"])), null);
});

test("page du club : jours restants, et une vieille réponse n'efface pas un score plus récent", () => {
  const le = (j) => new Date(`2027-01-${j}T21:30:00Z`); // 22 h 30 à Paris
  assert.deepEqual(["12", "14", "15", "16"].map((j) => P.joursRestants("2027-01-15", le(j))), [3, 1, 0, -1]);
  assert.equal(P.joursRestants("2027-01-15", new Date("2027-01-14T23:30:00Z")), 0, "minuit passé à Paris");
  assert.equal(P.joursRestants(""), null);
  const recente = P.suiviVersions();
  assert.deepEqual([recente(10, 0), recente(12, 100), recente(11, 200), recente(12, 300), recente(undefined, 400)], [true, true, false, true, true]);
  assert.equal(recente(5, 20_000), true, "après 15 s, on reprend ce que dit le serveur");
});

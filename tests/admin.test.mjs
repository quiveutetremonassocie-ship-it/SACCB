// 🧪 Pastilles et tableau de bord de l'admin
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { compiler } from "./outils/compiler.mjs";

const T = await import(compiler("src/lib/types.ts", "types-admin.mjs"));

test("questions AG à traiter : seules celles sans réponse ni ✓ comptent (pastille rouge)", () => {
  const db = {
    agItems: [
      { id: "1", type: "question", text: "Créneau le samedi ?", anonymous: false, createdAt: "2026-12-09T10:00:00Z", resolved: false },
      { id: "2", type: "amelioration", text: "Des volants plumes", anonymous: true, createdAt: "2026-12-09T11:00:00Z" },
      { id: "3", type: "question", text: "Prix de la licence ?", anonymous: false, createdAt: "2026-12-01T10:00:00Z", reponse: "60 €", resolved: true },
    ],
  };
  assert.deepEqual(T.questionsAGATraiter(db).map((i) => i.id), ["1", "2"]);
  assert.equal(T.questionsAGATraiter({}).length, 0, "aucune question : pas de pastille");
  assert.equal(T.questionsAGATraiter({ agItems: db.agItems.map((i) => ({ ...i, resolved: true })) }).length, 0, "tout traité : la pastille disparaît");
});

test("bouton ☰ du téléphone : total des pastilles des seules rubriques que l'admin peut voir", () => {
  assert.equal(T.sommePastilles([
    { visible: true, badge: 1 },   // Sondages & AG
    { visible: true, badge: 2 },   // Messages reçus
    { visible: false, badge: 5 },  // rubrique interdite à cet admin
    { visible: true },             // rien de nouveau
    { visible: true, badge: 0 },
  ]), 3);
  assert.equal(T.sommePastilles([]), 0, "rien de nouveau : pas de point rouge");
});

test("questions au bureau à traiter : ni réponse, ni ✓ « traitée » (pastille rouge + tableau de bord)", () => {
  const db = {
    questionsBureau: [
      { id: "a", membreId: "m1", auteurNom: "Marie S.", texte: "Créneau le samedi ?", publique: true, createdAt: "2026-12-09T10:00:00Z" },
      { id: "b", membreId: "m2", auteurNom: "Paul A.", texte: "Mon certificat ?", publique: false, createdAt: "2026-12-09T11:00:00Z", reponse: "Reçu, merci", traitee: true },
      { id: "c", membreId: "m2", auteurNom: "Paul A.", texte: "Réglé à l'entraînement", publique: false, createdAt: "2026-12-09T12:00:00Z", traitee: true },
      { id: "d", membreId: "m3", auteurNom: "Léa V.", texte: "Réponse vide", publique: false, createdAt: "2026-12-09T13:00:00Z", reponse: "   " },
    ],
  };
  assert.deepEqual(T.questionsBureauATraiter(db).map((q) => q.id), ["a", "d"]);
  assert.equal(T.questionsBureauATraiter({}).length, 0);
});

// 📄 Documents & PDF : tous les documents de l'admin au même endroit (partie sans affichage seulement)
const D = await import(compiler("src/components/admin/DocumentsPdf.tsx", "documents-pdf.mjs", (s) =>
  s.replace(/^import \{ (useState|ChevronRight)[^\n]*\n/gm, "").split("/** 📦 Avant de démarrer")[0]));
const tout = () => true;
const ids = (groupes) => groupes.flatMap((g) => g.docs.map((d) => d.id));
const baseDocs = (extra = {}) => ({ y1: 2026, y2: 2027, membres: [{ ok: true }, { ok: false }], agItems: [], reunionReports: [], factures: [], tshirtOrders: [], interclubs: [], ...extra });

test("Documents & PDF : chaque document mène à une vraie page de l'admin, avec son chemin", () => {
  const groupes = D.listeDocuments(baseDocs({ adminJournal: [] }), tout);
  const cibles = new Set(["admin-engagement", "admin-engagement-ag", "admin-engagement-reports", "admin-analytics", "admin-comptabilite", "admin-sauvegarde", "admin-membres", "admin-interclubs", "admin-tshirts", "admin-helloasso", "admin-rules", "admin-journal"]);
  for (const d of groupes.flatMap((g) => g.docs)) {
    assert.ok(cibles.has(d.cible), `${d.id} → ${d.cible}`);
    assert.ok(d.ou.length > 3 && d.contenu.length > 10, d.id);
  }
  assert.ok(ids(groupes).includes("ag-questions") && ids(groupes).includes("adh-emargement") && ids(groupes).includes("save-fiche"));
  // Les pages citées existent bien dans le menu de l'admin
  const panneau = fs.readFileSync(new URL("../src/components/admin/AdminPanel.tsx", import.meta.url), "utf8");
  for (const c of cibles) {
    const page = c.startsWith("admin-engagement-") ? "admin-engagement" : c === "admin-interclubs" ? "admin-tournois" : c;
    assert.ok(panneau.includes(`id: "${page}"`), `page ${page} dans le menu`);
  }
  assert.ok(panneau.includes(`cible === "admin-engagement-ag"`) && panneau.includes(`cible === "admin-engagement-reports"`), "ouvre le bon onglet de Sondages & AG");
});

test("Documents & PDF : on voit ce qui n'est pas encore disponible (ex. pas encore de question pour l'AG)", () => {
  const vide = D.listeDocuments(baseDocs(), tout).flatMap((g) => g.docs);
  const q = vide.find((d) => d.id === "ag-questions");
  assert.equal(q.pasEncore, true);
  assert.match(q.etat, /Aucune question/);
  const plein = D.listeDocuments(baseDocs({ agItems: [{ type: "question" }, { type: "question" }, { type: "amelioration" }] }), tout).flatMap((g) => g.docs);
  const q2 = plein.find((d) => d.id === "ag-questions");
  assert.equal(q2.pasEncore, false);
  assert.equal(q2.etat, "2 questions, 1 idée");
  assert.equal(plein.find((d) => d.id === "adh-emargement").etat, "1 adhérent à jour");
});

test("Documents & PDF : un admin ne voit que les documents des rubriques auxquelles il a accès ; la fiche du site seulement pour le propriétaire", () => {
  const seulementTournois = D.listeDocuments(baseDocs(), (s) => s === "tournois");
  const vus = ids(seulementTournois);
  assert.ok(vus.includes("tournoi-interclub"));
  for (const cache of ["ag-questions", "ag-bilan", "adh-excel", "tresor-tshirts", "save-fiche"]) assert.ok(!vus.includes(cache), cache);
  assert.ok(!ids(D.listeDocuments(baseDocs(), tout)).includes("save-fiche"), "sans Journal (pas le propriétaire) : pas de fiche du site");
});

test("Documents & PDF : à côté de « Y aller », un bouton télécharge le document directement (PDF déposés : lien https seulement ; inter-clubs : seulement les tournois joués)", () => {
  const action = () => {};
  const actions = { questionsAg: action, rapportAg: action, bilan: action, tableurAdherents: action, tshirts: action, qrHelloAsso: action, emargement: action, sauvegarde: action, exportCsv: action, ficheSite: action, interclub: async () => {} };
  const docs = D.listeDocuments(baseDocs({
    adminJournal: [],
    agItems: [{ type: "question" }],
    reunionReports: [{ id: "r1", title: "CR AG 2026", pdfUrl: "https://stockage.exemple/cr.pdf" }, { id: "r2", title: "Sans PDF" }, { id: "r3", title: "Lien douteux", pdfUrl: "javascript:alert(1)" }],
    interclubs: [{ id: "ic1", name: "Inter-clubs de mars", date: "2027-03-10", live: { phases: [] } }, { id: "ic2", name: "Pas encore joué", date: "2027-05-01" }],
    clubRulesPdfUrl: "https://stockage.exemple/reglement.pdf",
  }), tout, actions).flatMap((g) => g.docs);
  const de = (id) => docs.find((d) => d.id === id);
  for (const id of ["ag-questions", "ag-rapport", "ag-bilan", "adh-emargement", "adh-excel", "tresor-tshirts", "tresor-qr", "save-json", "save-csv", "save-fiche"]) {
    assert.equal(de(id).boutons.length, 1, id);
    assert.equal(typeof de(id).boutons[0].action, "function", id);
  }
  assert.deepEqual(de("ag-comptes-rendus").boutons.map((b) => b.url), ["https://stockage.exemple/cr.pdf"], "seulement les vrais PDF en https");
  assert.deepEqual(de("save-reglement").boutons.map((b) => b.url), ["https://stockage.exemple/reglement.pdf"]);
  assert.deepEqual(de("tournoi-interclub").boutons.map((b) => `${b.groupe} : ${b.libelle}`), ["Inter-clubs de mars : Classement", "Inter-clubs de mars : Scores", "Inter-clubs de mars : QR codes"]);
  assert.equal(de("adh-recu").boutons, undefined, "le reçu demande de choisir l'adhérent : seulement « Y aller »");
  // Sans actions fournies : seulement « Y aller »
  assert.ok(D.listeDocuments(baseDocs(), tout).flatMap((g) => g.docs).every((d) => !d.boutons || d.boutons.every((b) => b.url)));
});

test("Documents & PDF : les pages de l'admin et Documents & PDF utilisent le MÊME code pour fabriquer les documents", () => {
  const lire = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
  assert.match(lire("src/components/admin/EngagementAdmin.tsx"), /ouvrirQuestionsAg\(db\)/);
  assert.match(lire("src/components/admin/Accounting.tsx"), /ouvrirBilanFinancier\(db\)/);
  assert.match(lire("src/components/admin/TshirtAdmin.tsx"), /telechargerCommandeTshirts\(db\)/);
  assert.match(lire("src/components/admin/MembresAdmin.tsx"), /telechargerTableurAdherents\(liste[,)]/);
  const panneau = lire("src/components/admin/AdminPanel.tsx");
  for (const f of ["ouvrirQuestionsAg(db)", "ouvrirBilanFinancier(db)", "telechargerCommandeTshirts(db)", "telechargerTableurAdherents(db.membres)", "telechargerRapportAg(db", "telechargerFicheSite(db", "exporterResultatsPdf(t)", "exporterScoresPdf(t)", "imprimerQrCodes(t)"]) {
    assert.ok(panneau.includes(f), f);
  }
});

// ─── 🗂️ Changement de saison : plus rien n'est supprimé, documents des saisons précédentes ───
const PM = await import(compiler("src/lib/premierDuMois.ts", "premier-du-mois.mjs"));
compiler("src/lib/archivesSaison.ts", "archives-saison.mjs");
compiler("src/lib/assemblee.ts", "assemblee.mjs", (s) => s.replace(`from "@/lib/premierDuMois"`, `from "./premier-du-mois.mjs"`));
compiler("src/lib/pdfDocuments.ts", "pdf-documents.mjs", (s) => s.replace(`from "@/lib/premierDuMois"`, `from "./premier-du-mois.mjs"`).replace(`from "@/lib/archivesSaison"`, `from "./archives-saison.mjs"`).replace(`from "@/lib/assemblee"`, `from "./assemblee.mjs"`));
const P = await import(compiler("src/lib/pdfAdmin.ts", "pdf-admin.mjs", (s) => s.replace(`from "@/lib/types"`, `from "./types-admin.mjs"`).replace(`from "@/lib/pdfDocuments"`, `from "./pdf-documents.mjs"`)));

test("dates en français : « 1er » pour le premier du mois, rien d'autre ne change", () => {
  assert.equal(PM.premierDuMois("1 décembre 2026"), "1er décembre 2026");
  assert.equal(PM.premierDuMois("lundi 1 juin"), "lundi 1er juin");
  assert.equal(PM.premierDuMois("1 juil. 2027"), "1er juil. 2027");
  for (const x of ["11 décembre 2026", "21 mars", "31 mai 2027", "10 janvier"]) assert.equal(PM.premierDuMois(x), x);
});

test("nouvelle saison : questions AG, sondages et photo des adhérents (payé, montant) sont ARCHIVÉS, plus supprimés ; sauvegarde complète téléchargée avant", () => {
  const src = fs.readFileSync(new URL("../src/components/admin/SeasonSettings.tsx", import.meta.url), "utf8");
  const appel = src.slice(src.indexOf("archiverSaison(db, aujourdhui,"), src.indexOf("await onPersist({", src.indexOf("archiverSaison(db, aujourdhui,")));
  for (const champ of ["adherents: db.membres.map", "montant: getMontantMembre(db, m)", "prix: getEffectivePrix(db)"]) assert.ok(appel.includes(champ), champ);
  assert.ok(!src.includes("SUPPRIMÉS définitivement"), "plus d'annonce de suppression");
  assert.ok(src.indexOf("sauvegardeAvant(`saccb_sauvegarde_fin_saison_") < src.indexOf("archiverSaison(db, aujourdhui,"), "la sauvegarde part AVANT le changement");
  const lib = fs.readFileSync(new URL("../src/lib/archivesSaison.ts", import.meta.url), "utf8");
  for (const champ of ["polls: fusion(", "agItems: fusion(", "factures: fusion(", "reunionReports: fusion(", "tshirtOrders: fusion("]) assert.ok(lib.includes(champ), champ);
});

test("saison archivée : on refait ses questions AG, son bilan et son émargement avec ses propres chiffres", () => {
  const db = { y1: 2027, y2: 2028, membres: [{ id: "x", nom: "Nouveau", type: "Adulte", ok: false }], agItems: [], factures: [], reportPrecedent: 999, clubConfig: { prixAdulte: 60, prixEtudiant: 35 } };
  const ar = { y1: 2026, y2: 2027, membresCount: 2, config_tournois: [], inscrits_tournoi: [],
    agItems: [{ id: "q", type: "question", text: "Créneau samedi ?" }], factures: [{ id: "f", date: "2027-01-01", desc: "Volants", montant: 120 }],
    adherents: [{ nom: "Marie Secrète", type: "Adulte", ok: true, montant: 45 }, { nom: "Paul Attente", type: "Etudiant", ok: false }],
    prix: { Adulte: 50, Etudiant: 30 }, reportPrecedent: 200 };
  const d = P.dbDeSaison(db, ar);
  assert.equal(d.y1, 2026);
  assert.deepEqual(d.agItems.map((q) => q.id), ["q"]);
  assert.equal(d.factures[0].montant, 120);
  assert.equal(d.reportPrecedent, 200, "le report de CETTE saison, pas celui d'aujourd'hui");
  assert.deepEqual([d.clubConfig.prixAdulte, d.clubConfig.prixEtudiant], [50, 30], "les tarifs de cette saison");
  assert.deepEqual(d.membres.map((m) => [m.nom, m.ok, m.montantPaye]), [["Marie Secrète", true, 45], ["Paul Attente", false, undefined]]);
  assert.equal(db.membres.length, 1, "la vraie base n'est pas touchée");
});

test("Documents & PDF → Saisons précédentes : boutons selon ce qui a été gardé ; une vieille saison l'explique", () => {
  const saison = () => {};
  const groupes = D.listeDocuments(baseDocs({ archives: [
    { y1: 2025, y2: 2026, membresCount: 40, config_tournois: [], inscrits_tournoi: [], reunionReports: [{ title: "CR AG 2025", pdfUrl: "https://stockage.exemple/cr25.pdf" }] },
    { y1: 2026, y2: 2027, membresCount: 47, config_tournois: [], inscrits_tournoi: [], agItems: [{ type: "question" }, { type: "amelioration" }], adherents: [{ nom: "A", type: "Adulte", ok: true, montant: 50 }] },
  ] }), tout, { saison });
  const g = groupes.find((x) => x.titre === "Saisons précédentes");
  assert.deepEqual(g.docs.map((d) => d.titre), ["Saison 2026-2027", "Saison 2025-2026"], "la plus récente d'abord");
  assert.deepEqual(g.docs[0].boutons.map((b) => b.libelle), ["Questions AG (2)", "Bilan", "Émargement"]);
  assert.deepEqual(g.docs[1].boutons.map((b) => b.url), ["https://stockage.exemple/cr25.pdf"]);
  assert.match(g.docs[1].avertissement, /avant la conservation complète/);
  // Un admin sans la compta ne voit pas le bilan
  const sansCompta = D.listeDocuments(baseDocs({ archives: [{ y1: 2026, y2: 2027, membresCount: 1, config_tournois: [], inscrits_tournoi: [], adherents: [{ nom: "A", type: "Adulte", ok: true }] }] }), (x) => x !== "comptabilite", { saison });
  assert.deepEqual(sansCompta.find((x) => x.titre === "Saisons précédentes").docs[0].boutons.map((b) => b.libelle), ["Émargement"]);
});

test("site public : la photo des adhérents et les questions AG d'une saison archivée ne sont jamais envoyées", () => {
  const src = fs.readFileSync(new URL("../supabase/functions/public-api/index.ts", import.meta.url), "utf8");
  const bloc = src.slice(src.indexOf("const archives = ((d.archives"), src.indexOf("const reunionReports = rapportsVisibles(d.reunionReports)"));
  const sansCommentaires = bloc.split("\n").map((l) => l.replace(/\/\/.*$/, "")).join("\n");
  assert.ok(bloc.length > 0 && !/adherents|agItems|polls|factures|recettes|tshirtOrders|interclubs|agendaEvents/.test(sansCommentaires), "liste blanche des champs d'archive publics");
});

// ─── 🗂️ Tout est archivé à sa place au changement de saison ───
const A = await import(compiler("src/lib/archivesSaison.ts", "archives-saison.mjs"));

test("dépenses notées à la française (15/10/2026) : rangées par vraie date, sans « Invalid Date » ni mois inversé", () => {
  const l = [{ date: "02/12/2026" }, { date: "pas de date" }, { date: "2026-11-05" }, { date: "15/10/2026" }, { date: "1 janvier 2027" }];
  assert.deepEqual([...l].sort(A.parDate).map((x) => x.date), ["15/10/2026", "2026-11-05", "02/12/2026", "1 janvier 2027", "pas de date"]);
  assert.equal(A.dateISO("01/12/2026"), "2026-12-01"); // (jamais le 12 janvier)
  for (const f of ["src/components/admin/ArchiveEditModal.tsx", "src/components/admin/ArchivesSaisons.tsx", "src/lib/pdfDocuments.ts"]) {
    const code = fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
    assert.ok(/sort\((parDate|\(a, b\) => parDate)/.test(code) && !/new Date\(f\.date\)/.test(code), f);
  }
});

const baseSaison = () => ({
  y1: 2026, y2: 2027, reportPrecedent: 150,
  membres: [{ id: "a", nom: "Ana", type: "Adulte", ok: true }, { id: "b", nom: "Bob", type: "Etudiant", ok: false }],
  config_tournois: [{ id: "t-fini", name: "Rouen", date: "10 janvier 2027" }, { id: "t-avenir", name: "Caen", date: "2027-09-20" }, { id: "t-flou", name: "Date à venir", date: "printemps" }],
  inscrits_tournoi: [{ id: "i1", tournoiId: "t-fini", joueurs: "Ana / Léa", resultat: "1/12" }, { id: "i2", tournoiId: "t-avenir", joueurs: "Bob / Max" }],
  interclubs: [{ id: "ic-fini", name: "Inter-clubs de mars", date: "2027-03-14", clubs: [] }, { id: "ic-avenir", name: "Inter-clubs d'octobre", date: "2027-10-02", clubs: [] }],
  agendaEvents: [{ id: "e1", titre: "AG", date: "2027-06-01" }, { id: "e2", titre: "Reprise", date: "2027-09-08" }],
  tshirtOrders: [{ id: "o1", nom: "Ana", prenom: "A", taille: "M", createdAt: "2027-01-02", paid: true }],
  tshirtOpen: true,
  factures: [{ id: "f1", date: "2027-02-01", desc: "Volants", montant: 120 }],
  recettes: [{ id: "r1", date: "2027-02-02", desc: "Cotisation gardée", montant: 30 }],
  polls: [{ id: "p1", question: "Soirée ?", options: ["Oui", "Non"], votes: [], createdAt: "x" }],
  agItems: [{ id: "q1", type: "question", text: "Créneau ?", anonymous: true, createdAt: "x" }],
  reunionReports: [{ id: "r1", title: "CR", type: "ag", date: "2027-06-01", content: "" }],
  // Archive de la saison EN COURS déjà créée en cours d'année (tournoi archivé à la main dans l'onglet Tournois)
  archives: [
    { y1: 2025, y2: 2026, membresCount: 40, config_tournois: [{ id: "vieux", name: "Vieux", date: "2026-01-01" }], inscrits_tournoi: [] },
    { y1: 2026, y2: 2027, membresCount: 1, config_tournois: [{ id: "t-manuel", name: "Archivé à la main", date: "2026-11-01" }], inscrits_tournoi: [{ id: "im", tournoiId: "t-manuel", joueurs: "X / Y" }] },
  ],
});
const photo = { adherents: [{ nom: "Ana", type: "Adulte", ok: true, montant: 50 }, { nom: "Bob", type: "Etudiant", ok: false }], prix: { Adulte: 50, Etudiant: 30 } };

test("dates des tournois : ISO, JJ/MM/AAAA et « 14 mars 2027 » ; date illisible = on ne sait pas (pas archivé)", () => {
  assert.equal(A.dateISO("2027-03-14"), "2027-03-14");
  assert.equal(A.dateISO("4/3/2027"), "2027-03-04");
  assert.equal(A.dateISO("1er mars 2027"), "2027-03-01");
  assert.equal(A.dateISO("14 Décembre 2026"), "2026-12-14");
  assert.equal(A.dateISO("printemps"), null);
  assert.equal(A.estPasse("printemps", "2030-01-01"), false);
});

test("nouvelle saison : tournois, inter-clubs et agenda PASSÉS rangés dans l'archive ; ceux à venir restent ; t-shirts, dépenses, sondages, AG, comptes-rendus archivés", () => {
  const db = baseSaison();
  const { archive, autresArchives, reste } = A.archiverSaison(db, "2027-07-01", photo);
  assert.deepEqual(archive.config_tournois.map((t) => t.id), ["t-manuel", "t-fini"]);
  assert.deepEqual(archive.inscrits_tournoi.map((i) => i.id), ["im", "i1"]);
  assert.deepEqual(reste.config_tournois.map((t) => t.id), ["t-avenir", "t-flou"], "à venir (et date illisible) : restent");
  assert.deepEqual(reste.inscrits_tournoi.map((i) => i.id), ["i2"]);
  assert.deepEqual(archive.interclubs.map((t) => t.id), ["ic-fini"]);
  assert.deepEqual(reste.interclubs.map((t) => t.id), ["ic-avenir"]);
  assert.deepEqual(archive.agendaEvents.map((e) => e.id), ["e1"]);
  assert.deepEqual(reste.agendaEvents.map((e) => e.id), ["e2"]);
  assert.deepEqual(archive.tshirtOrders.map((o) => o.id), ["o1"]);
  assert.deepEqual(reste.tshirtOrders, []);
  assert.equal(reste.tshirtOpen, false, "commandes de t-shirts fermées pour la nouvelle saison");
  for (const [k, id] of [["factures", "f1"], ["recettes", "r1"], ["polls", "p1"], ["agItems", "q1"], ["reunionReports", "r1"]]) {
    assert.deepEqual(archive[k].map((x) => x.id), [id], k);
    assert.deepEqual(reste[k], [], k);
  }
  assert.deepEqual(archive.adherents, photo.adherents);
  assert.deepEqual(archive.prix, photo.prix);
  assert.equal(archive.reportPrecedent, 150);
  assert.equal(archive.membresCount, 1);
  assert.equal(archive.archiveeLe, "2027-07-01");
  assert.deepEqual(autresArchives.map((a) => a.y1), [2025], "les autres saisons ne bougent pas");
  // Rien n'est perdu : chaque tournoi / inter-club / événement est soit archivé, soit resté
  assert.equal(archive.config_tournois.length + reste.config_tournois.length, db.config_tournois.length + 1);
  assert.equal(archive.interclubs.length + reste.interclubs.length, db.interclubs.length);
  assert.equal(db.config_tournois.length, 3, "la base d'origine n'est pas modifiée");
});

test("nouvelle saison : une archive de la même saison déjà créée est COMPLÉTÉE (avant : remplacée → tournois archivés à la main perdus), sans doublon", () => {
  const db = baseSaison();
  db.archives[1].config_tournois.push({ id: "t-fini", name: "Rouen", date: "10 janvier 2027" }); // déjà archivé à la main
  const { archive } = A.archiverSaison(db, "2027-07-01", photo);
  assert.deepEqual(archive.config_tournois.map((t) => t.id), ["t-manuel", "t-fini"], "pas de doublon");
  const src = fs.readFileSync(new URL("../src/components/admin/SeasonSettings.tsx", import.meta.url), "utf8");
  assert.ok(src.includes("archiverSaison(db, aujourdhui,"), "le bouton utilise la fonction testée");
  assert.ok(src.includes("archives: [...autresArchives, archive]"));
  assert.ok(!src.includes("prevArchives.filter"), "plus de remplacement de l'archive de la saison");
});

test("admin : onglet « Archives » et une partie archives dans T-shirts, Inter-clubs, Comptabilité, Sondages & AG, Adhérents, Agenda", () => {
  const src = fs.readFileSync(new URL("../src/components/admin/AdminPanel.tsx", import.meta.url), "utf8");
  assert.ok(src.includes(`{ id: "admin-archives", label: "Archives"`));
  for (const p of ["tshirts", "interclubs", "depenses", "ag", "adherents", "agenda"]) assert.ok(src.includes(`parties={["${p}"]}`), p);
  const comp = fs.readFileSync(new URL("../src/components/admin/ArchivesSaisons.tsx", import.meta.url), "utf8");
  assert.ok(comp.includes("visibles = parties.filter((p) => peutVoir(DROIT[p]))"), "chaque partie suit les droits de l'admin");
});

test("archives : on retrouve tout comme avant (binômes et placements, justificatifs, rapport d'AG, Excel) et la saison archivée garde de quoi refaire les documents", () => {
  const comp = fs.readFileSync(new URL("../src/components/admin/ArchivesSaisons.tsx", import.meta.url), "utf8");
  for (const s of ["Voir les binômes et leur placement", "ouvrirJustificatif(acces, fi.path)", "Rapport d'AG (PDF)", "Liste (PDF)", "Récapitulatif (PDF)", "Questions et idées (PDF)", "Bilan financier", "Feuille d'émargement"]) assert.ok(comp.includes(s), s);
  const saison = fs.readFileSync(new URL("../src/components/admin/SeasonSettings.tsx", import.meta.url), "utf8");
  for (const s of ["sexe: m.sexe", "email: m.email", "tel: m.tel", "paymentDate: m.paymentDate"]) assert.ok(saison.includes(s), s);
  const archive = { y1: 2025, y2: 2026, membresCount: 2, config_tournois: [{ id: "t", name: "Rouen", date: "2026-01-10" }], inscrits_tournoi: [{ id: "i", tournoiId: "t", joueurs: "A / B", resultat: "2/8" }],
    adherents: [{ nom: "Ana", type: "Adulte", ok: true, montant: 50, sexe: "F", email: "ana@x.fr" }], agendaEvents: [{ id: "e", titre: "AG", date: "2026-06-01" }] };
  const d = P.dbDeSaison({ y1: 2026, y2: 2027, membres: [], config_tournois: [{ id: "nouveau", name: "Saison suivante", date: "2027-01-01" }], inscrits_tournoi: [], clubConfig: {} }, archive);
  assert.deepEqual(d.config_tournois.map((t) => t.id), ["t"], "rapport d'AG : seulement les tournois de la saison archivée");
  assert.equal(d.inscrits_tournoi[0].resultat, "2/8");
  assert.equal(d.membres[0].sexe, "F");
  assert.equal(d.membres[0].email, "ana@x.fr");
  assert.equal(d.agendaEvents.length, 1);
});

test("admin hors connexion : la copie de la base gardée sur l'appareil est effacée à la déconnexion et expire après 3 jours", async () => {
  const stock = new Map();
  globalThis.localStorage = { getItem: (k) => (stock.has(k) ? stock.get(k) : null), setItem: (k, v) => stock.set(k, String(v)), removeItem: (k) => stock.delete(k) };
  const S = await import(compiler("src/lib/useMemberSession.ts", "session-admin.mjs"));
  stock.set(S.CLE_ADMIN_EN_ATTENTE, JSON.stringify({ email: "a@x.fr", db: { membres: [{ nom: "Ana" }] }, at: new Date().toISOString() }));
  S.clearMemberSession();
  assert.equal(stock.has(S.CLE_ADMIN_EN_ATTENTE), false, "plus de copie de la base après la déconnexion");
  assert.equal(S.ADMIN_EN_ATTENTE_MAX_MS, 72 * 3600_000);
  delete globalThis.localStorage;
  const page = fs.readFileSync(new URL("../src/app/admin/page.tsx", import.meta.url), "utf8");
  assert.ok(page.includes("age <= ADMIN_EN_ATTENTE_MAX_MS"), "copie trop ancienne effacée au chargement");
  assert.ok(page.indexOf("Si tu te déconnectes maintenant, elles seront perdues") < page.indexOf("clearMemberSession();", page.indexOf("function handleFullLogout")), "prévenu avant de perdre des modifications pas envoyées");
});

// ─── 📊 Affluence des séances : les calculs de l'écran et du PDF ───
const AF = await import(compiler("src/lib/affluence.ts", "affluence.mjs"));
test("affluence : saison d'août à juillet, moyenne par jour, jour le plus plein seulement s'il y a assez de séances ; un vrai PDF, même pour une saison entière", async () => {
  const s = (date, nb, plus = "") => ({ id: date + plus, date, nb });
  const deux = [s("2026-07-30", 9), s("2026-09-07", 10), s("2026-09-10", 4), s("2026-09-14", 14), s("2026-09-17", 0), s("2026-09-16", 6, "-a2000")];
  assert.deepEqual(AF.saisonsAffluence(deux), [2026, 2025]);
  const x = AF.affluence(deux, 2026);
  assert.deepEqual(x.lignes.map((l) => [l.nom, l.moy, l.l.length]), [["Lundi", 12, 2], ["Mercredi", 6, 1], ["Jeudi", 2, 2]]);
  assert.equal(x.extremes, null, "deux séances : trop tôt pour dire quel jour est le plus plein");
  assert.equal(AF.affluence(deux, 2020), null);
  for (const [jour, lundi] of [["2026-12-28", "2026-12-28"], ["2027-01-03", "2026-12-28"], ["2027-01-04", "2027-01-04"], ["2027-03-28", "2027-03-22"]]) assert.equal(AF.lundiDe(AF.semaineDe(jour)).toISOString().slice(0, 10), lundi, jour);
  const an = [];
  for (let j = Date.parse("2026-09-07T12:00:00Z"); j < Date.parse("2027-07-05T12:00:00Z"); j += 86_400_000) { const d = new Date(j), n = d.getUTCDay(); if ([1, 4, 6].includes(n)) an.push(s(d.toISOString().slice(0, 10), n === 1 ? 14 : n === 4 ? 8 : 3)); }
  const e = AF.affluence(an, 2026);
  assert.deepEqual(e.extremes, { plein: "lundi", calme: "samedi" });
  assert.ok(e.mois.every((m, i) => i === 0 || m.i - e.mois[i - 1].i >= e.nbSemaines / 7), "les noms des mois ne se touchent pas");
  compiler("src/lib/pdfDocuments.ts", "pdf-documents.mjs", (c) => c.replace(`from "@/lib/premierDuMois"`, `from "./premier-du-mois.mjs"`).replace(`from "@/lib/archivesSaison"`, `from "./archives-saison.mjs"`).replace(`from "@/lib/assemblee"`, `from "./assemblee.mjs"`));
  const { pdfAffluence } = await import(compiler("src/lib/pdfAffluence.ts", "pdf-affluence.mjs", (c) => c.replace(`from "@/lib/premierDuMois"`, `from "./premier-du-mois.mjs"`).replace(`from "@/lib/pdfDocuments"`, `from "./pdf-documents.mjs"`).replace(`from "@/lib/affluence"`, `from "./affluence.mjs"`)));
  for (const [l, a] of [[deux, 2026], [deux, 2025], [an, 2026]]) { const b = Buffer.from(await pdfAffluence(l, a, { retour: true })); assert.equal(b.subarray(0, 5).toString(), "%PDF-"); assert.ok(b.length > 1500); if (process.env.VOIR_PDF) fs.writeFileSync(`${process.env.VOIR_PDF}-${a}-${l.length}.pdf`, b); }
});

// ─── 📄 Tous les documents en vrai PDF (l'iPhone n'ouvrait pas les pages à imprimer ni les fichiers Excel) ───
test("documents : reçu, procuration, émargement, questions AG, bilan, liste des adhérents et QR codes sont de vrais fichiers PDF", async () => {
  const Doc = await import(compiler("src/lib/pdfDocuments.ts", "pdf-documents.mjs", (s) => s.replace(`from "@/lib/premierDuMois"`, `from "./premier-du-mois.mjs"`).replace(`from "@/lib/archivesSaison"`, `from "./archives-saison.mjs"`).replace(`from "@/lib/assemblee"`, `from "./assemblee.mjs"`)));
  const o = { retour: true };
  const estPdf = (b, quoi) => { const x = Buffer.from(b); assert.equal(x.subarray(0, 5).toString(), "%PDF-", quoi); assert.ok(x.length > 1500, quoi); };
  const membres = [{ nom: "Zoé Łukasz", type: "Etudiant", ok: true, email: "z@x.fr", paymentDate: "2026-09-10" }, { nom: "Paul Durand 🏸", type: "Adulte", ok: false }];
  estPdf(await Doc.pdfRecu({ nom: "Camille Exemple", y1: 2026, y2: 2027 }, o), "reçu");
  estPdf(await Doc.pdfRecu({ nom: "admin@saccb.fr", y1: 2026, y2: 2027 }, o), "reçu d'un compte sans fiche");
  estPdf(await Doc.pdfProcuration({ nomComplet: "Camille Exemple", mandataire: "Dominique Exemple", y1: 2026, y2: 2027 }, o), "procuration");
  estPdf(await Doc.pdfEmargement({ y1: 2026, y2: 2027, membres }, o), "émargement");
  // 🏛️ Assemblée générale : convocation (courte, puis longue sur plusieurs pages) et feuille de présence
  const ag = { genre: "ordinaire", date: "2027-06-01", heure: "19:30", lieu: "Salle Paul Vatine, 30bis Rue Georges Boissaye du Bocage, 76310 Sainte-Adresse", ordre: ["Bilan de la saison (rapport moral et d'activité)", "Comptes de la saison (rapport financier)", "Cotisations de la saison prochaine", "Élection du bureau", "Questions des adhérents"], mot: "Un verre de l'amitié sera servi après l'assemblée.", maxPouvoirs: 2, saison: "2026-2027", president: "Camille Exemple" };
  const longue = { ...ag, genre: "extraordinaire", maxPouvoirs: 0, president: "", mot: "Ligne du mot. ".repeat(60), ordre: Array.from({ length: 30 }, (_, i) => `Point ${i + 1} : ${"texte ".repeat(25)}`) };
  const lignes = [["Zoé Łukasz", "viens"], ["Paul Durand", "pouvoir", "Zoé Łukasz"], ["Anne Martin", "pouvoir", "Paul Durand", "a donné son pouvoir aussi"], ["Luc Petit", "absent"], ...Array.from({ length: 40 }, (_, i) => [`Adhérent Numéro${i}`, ""])].map(([nom, choix, a, perdu]) => ({ nom, choix, a, perdu }));
  for (const [nom, pdf] of [["convocation", await Doc.pdfConvocation(ag, o)], ["convocation-longue", await Doc.pdfConvocation(longue, o)], ["presence", await Doc.pdfPresenceAG({ ...ag, lignes }, o)]]) {
    estPdf(pdf, nom);
    if (process.env.VOIR_PDF) fs.writeFileSync(`${process.env.VOIR_PDF}/${nom}.pdf`, Buffer.from(pdf));
  }
  estPdf(await Doc.pdfQuestionsAg({ y1: 2026, y2: 2027, items: [] }, o), "questions AG vides");
  estPdf(await Doc.pdfQuestionsAg({ y1: 2026, y2: 2027, items: [{ type: "question", text: "Créneau ?", authorNom: null, createdAt: "2027-03-01T10:00:00Z", reponse: "Oui" }] }, o), "questions AG");
  const d = P.donneesBilan({ y1: 2026, y2: 2027, membres: [{ id: "a", nom: "A", type: "Adulte", ok: true, montantPaye: 40 }, { id: "b", nom: "B", type: "Etudiant", ok: false }], factures: [{ date: "2026-10-01", desc: "Volants", montant: 100 }], reportPrecedent: 50, clubConfig: { prixAdulte: 50, prixEtudiant: 30 } });
  assert.deepEqual([d.adultes.payes, d.adultes.recette, d.adultes.reduits, d.etudiants.total, d.reduits[0].ecart], [1, 40, 1, 1, 10]);
  estPdf(await Doc.pdfBilan(d, o), "bilan");
  // 💶 Autres recettes : dans le bilan, le rapport d'AG et les saisons archivées
  const avecRecette = P.donneesBilan({ y1: 2026, y2: 2027, membres: [], factures: [], recettes: [{ id: "r", date: "21/12/2026", desc: "Cotisation gardée", montant: 30 }], reportPrecedent: 0, clubConfig: {} });
  assert.deepEqual(avecRecette.recettes.map((r) => r.montant), [30]);
  estPdf(await Doc.pdfBilan(avecRecette, o), "bilan avec une autre recette");
  // Le PDF de fin de saison (rapport d'AG) écrit chaque autre recette avec son explication — saison en cours ET saison archivée
  const zlib = await import("node:zlib");
  const texteDuPdf = (b) => { const s = Buffer.from(b).toString("latin1"); let out = s; for (const m of s.matchAll(/stream\r?\n([\s\S]*?)endstream/g)) { try { out += zlib.inflateSync(Buffer.from(m[1], "latin1")).toString("latin1"); } catch { /* pas compressé */ } } return out; };
  compiler("src/lib/agenda.ts", "agenda-rapport.mjs", (s) => s.replace(/from "(\.\/types|@\/lib\/types)"/g, `from "./types-admin.mjs"`));
  const R = await import(compiler("src/lib/rapportAg.ts", "rapport-ag-recettes.mjs", (s) => s.replace(`from "./types"`, `from "./types-admin.mjs"`).replace(`from "./agenda"`, `from "./agenda-rapport.mjs"`).replace(`from "@/lib/premierDuMois"`, `from "./premier-du-mois.mjs"`)));
  const saisonAvecRecette = { y1: 2026, y2: 2027, membres: [{ id: "a", nom: "A", type: "Adulte", ok: true }], factures: [], recettes: [{ id: "r", date: "21/12/2026", desc: "Cotisation gardee", montant: 30 }], reportPrecedent: 0, clubConfig: { prixAdulte: 50, prixEtudiant: 30 }, config_tournois: [], inscrits_tournoi: [], archives: [] };
  const optAg = { tournois: false, palmares: false, finances: true, detailDepenses: false };
  for (const [quoi, db] of [["saison en cours", saisonAvecRecette], ["saison archivée", P.dbDeSaison({ ...saisonAvecRecette, y1: 2027, y2: 2028, recettes: [] }, { y1: 2026, y2: 2027, membresCount: 1, config_tournois: [], inscrits_tournoi: [], recettes: saisonAvecRecette.recettes, adherents: [{ nom: "A", type: "Adulte", ok: true }], prix: { Adulte: 50, Etudiant: 30 } })]]) {
    assert.equal(R.chiffresSaison(db).autresRecettes, 30, quoi);
    const txt = texteDuPdf(await R.telechargerRapportAg(db, optAg, true));
    assert.ok(/Autre recette : Cotisation gardee/.test(txt), quoi + " : ligne de la recette dans le rapport d'AG");
    assert.ok(/80,00/.test(txt), quoi + " : total des recettes 50 + 30");
  }
  assert.deepEqual(P.dbDeSaison({ y1: 2027, y2: 2028, membres: [], recettes: [] }, { y1: 2026, y2: 2027, membresCount: 0, config_tournois: [], inscrits_tournoi: [], recettes: [{ id: "r", montant: 30 }] }).recettes.map((r) => r.id), ["r"]);
  estPdf(await Doc.pdfListeAdherents(membres, { ...o, saison: "2026-2027" }), "liste des adhérents");
  // 👫 Hommes / femmes : nombre et pourcentage dans la liste, le bilan et le rapport d'AG
  const hf = [{ id: "1", nom: "A", type: "Adulte", ok: true, sexe: "H" }, { id: "2", nom: "B", type: "Adulte", ok: true, sexe: "F" }, { id: "3", nom: "C", type: "Adulte", ok: true, sexe: "F" }, { id: "4", nom: "D", type: "Adulte", ok: true }, { id: "5", nom: "E", type: "Adulte", ok: false, sexe: "H" }];
  assert.equal(T.texteHommesFemmes(hf), "Hommes : 2 (40 %)  |  Femmes : 2 (40 %)  |  Non renseigné : 1 (20 %)");
  assert.equal(T.texteHommesFemmes([hf[0], hf[1]]), "Hommes : 1 (50 %)  |  Femmes : 1 (50 %)", "tout est rempli : pas de « non renseigné »");
  assert.equal(T.texteHommesFemmes([hf[3]]) + T.texteHommesFemmes([]), "", "vieille saison sans l'information : rien");
  assert.deepEqual(T.pourcentages([37, 24, 3]), [58, 38, 4], "le total fait 100, pas 101");
  for (let h = 0; h <= 40; h++) for (let f = 0; f <= 40; f++) for (const s of [0, 1, 2, 7]) if (h + f + s > 0) {
    const p = T.pourcentages([h, f, s]), quoi = `${h} / ${f} / ${s} : ${p}`;
    assert.equal(p[0] + p[1] + p[2], 100, quoi);
    p.forEach((x, i) => assert.ok(x >= 0 && Math.abs(x - ([h, f, s][i] / (h + f + s)) * 100) <= 1, quoi));
    if (h === f && s > 0) assert.equal(p[0], p[1], quoi);
  }
  const saisonHf = { ...saisonAvecRecette, membres: hf };
  assert.equal(P.donneesBilan(saisonHf).hommesFemmes, "Hommes : 1 (25 %)  |  Femmes : 2 (50 %)  |  Non renseigné : 1 (25 %)", "bilan : adhérents à jour seulement");
  const dansPdf = (b) => texteDuPdf(b).replace(/\\([()])/g, "$1");
  assert.match(dansPdf(await Doc.pdfBilan(P.donneesBilan(saisonHf), o)), /Femmes : 2 \(50 %\)/);
  assert.match(dansPdf(await Doc.pdfListeAdherents(hf, { ...o, hommesFemmes: T.texteHommesFemmes(hf) })), /Hommes : 2 \(40 %\)/);
  const rapport = dansPdf(await R.telechargerRapportAg(saisonHf, optAg, true));
  for (const mot of ["Femmes", "Hommes", "Homme / femme non renseign", "50 %"]) assert.ok(rapport.includes(mot), "rapport d'AG : " + mot);
  estPdf(await Doc.pdfFichesQr("Inter-clubs", [1, 2, 3, 4, 5].map((i) => ({ surTitre: "Tournoi", titre: "Inter-clubs", club: "Club " + i, qr: "", aide: "Scannez", code: "AB12", lien: "https://saccb.fr/interclub/#x" + i })), o), "QR codes (2 pages)");
  assert.equal(Doc.t("Zoé Łukasz 🏸 − 1ʳᵉ"), "Zoé Lukasz - 1re", "lettres que le PDF sait afficher");
  assert.equal(Doc.nomFichier("Inter-clubs de mars !"), "Inter-clubs-de-mars");
});

test("documents : plus aucune page « à imprimer » ni fichier Excel, sauf l'export de « Sauvegarde & export » ; sauvegardes et agendas gardent leur format", () => {
  const lire = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8");
  for (const f of ["src/components/admin/RecuModal.tsx", "src/components/admin/EmargementModal.tsx", "src/components/modals/ProcurationModal.tsx", "src/lib/pdfAdmin.ts", "src/lib/interclubQr.ts", "src/components/admin/TshirtAdmin.tsx", "src/components/admin/MembresAdmin.tsx", "src/components/admin/ArchivesSaisons.tsx"]) {
    const s = lire(f);
    assert.ok(!s.includes("window.print()") && !s.includes("text/csv") && !/\(Excel\)/.test(s), f);
  }
  const panneau = lire("src/components/admin/AdminPanel.tsx");
  assert.ok(panneau.includes("text/csv") && panneau.includes(".json`"), "export CSV et sauvegarde JSON gardés");
  assert.ok(lire("src/lib/agenda.ts").includes(".ics"), "dates d'agenda en .ics");
});

// ─── 🚪 Demandes d'inscription, adresses mortes, alertes (2026-12-22) ───
const source = (f) => fs.readFileSync(new URL("../" + f, import.meta.url), "utf8").replace(/\r\n/g, "\n");
test("admin : chaque modification part de la bonne version de la base (sinon elle annulerait ce que les autres viennent de faire)", async () => {
  const { suiviVersionsAdmin } = await import(compiler("src/lib/versionsAdmin.ts", "versions-admin.mjs"));
  const neuve = (n) => JSON.parse(JSON.stringify({ y1: 2026, membres: [{ id: "a", nom: "A" }, { id: "b", nom: "B" }], factures: [], matchs: [{ id: "m1", s: n }, { id: "m2" }] }));
  const score = (db, id, s) => ({ ...db, matchs: db.matchs.map((m) => (m.id === id ? { ...m, s } : m)) });
  const v = suiviVersionsAdmin();
  const d0 = neuve(0); v.recue(d0);
  // Deux modifications de suite, la première pas encore enregistrée : la 2e part de la base, puis de la 1re une fois enregistrée
  const m1 = score(d0, "m1", 5); v.modifiee(m1);
  const m2 = score(m1, "m2", 7); v.modifiee(m2);
  assert.equal(v.base(m1), d0);
  assert.equal(v.base(m2), d0);
  v.enregistree(m1);
  assert.equal(v.base(m2), m1);
  v.enregistree(m2);
  // Une actualisation arrive ; un bouton resté sur l'ancienne version (il attendait une réponse) enregistre quand même
  const d1 = neuve(5); v.recue(d1);
  const retard = score(m2, "m1", 9); v.modifiee(retard);
  assert.equal(v.base(retard), m2, "départ = la version que ce bouton avait sous les yeux, pas la dernière reçue");
  const normale = { ...d1, membres: d1.membres.slice(1) }; v.modifiee(normale);
  assert.equal(v.base(normale), d1);
  // Restauration complète (rien en commun) : la dernière version sert de départ
  const w = suiviVersionsAdmin(); w.recue(neuve(1)); const der = neuve(2); w.recue(der);
  const tout = neuve(3); w.modifiee(tout);
  assert.equal(w.base(tout), der);
  const page = fs.readFileSync(new URL("../src/app/admin/page.tsx", import.meta.url), "utf8");
  assert.equal((page.match(/versions\.current\.base\((next|aEnvoyer)\) \?\? adminBaseRef/g) || []).length, 3, "utilisée à chaque envoi");
});

test("admin : demandes d'inscription dans Adhérents, dans « À faire » et sur la pastille du menu", () => {
  assert.ok(source("src/components/admin/MembresAdmin.tsx").includes("<DemandesInscription db={db}"));
  assert.ok(source("src/components/admin/AdminPanel.tsx").includes("badge: db.demandesInscription?.length"));
  const accueil = source("src/components/admin/AdminAccueil.tsx");
  assert.match(accueil, /d'inscription`[^\n]*niveau: "urgent", visible: demandes\.length > 0 && peutVoir\("membres"\)/);
  assert.match(accueil, /plus les mails du club`[^\n]*peutVoir\("membres"\)/);
});

test("ouvrir les inscriptions : une date limite passée est enlevée, et rien ne part à la liste d'attente sans un oui", () => {
  const s = source("src/components/admin/SeasonSettings.tsx");
  const t = s.slice(s.indexOf("async function toggle()"), s.indexOf("async function toggle()") + 1100);
  assert.ok(t.includes("dateFinie ? { insc_close_date: undefined }") && t.includes("if (dateFinie && !confirm("));
  const p = source("src/components/admin/DemandesInscription.tsx");
  const f = p.slice(p.indexOf("export async function prevenirLaListe"));
  assert.ok(f.indexOf("if (!confirm(") > 0 && f.indexOf("if (!confirm(") < f.indexOf(`"envoyer"`), "confirmation avant le premier envoi");
});

test("paramètres de saison : le formulaire suit la base (sinon il remettrait l'ancienne saison juste après en avoir lancé une)", () => {
  const s = source("src/components/admin/SeasonSettings.tsx");
  for (const c of ["db.y1", "db.y2", "currentQuota", "db.whatsappLink", "db.astreinteTel", "db.astreinteNote", "db.presidentName", "db.emailSignature", "db.smashUrl", "db.insc_close_date"]) assert.ok(s.includes(`useChampBase(${c}`), c);
  assert.ok(s.slice(s.indexOf("async function newSeason()")).includes("setY1(newY1); setY2(newY2); setInscCloseDate("));
});

test("nouvelle saison et archives : date limite passée refusée, et remettre une archive n'efface jamais les tournois en cours", () => {
  const s = source("src/components/admin/SeasonSettings.tsx");
  const n = s.slice(s.indexOf("async function newSeason()"));
  assert.ok(n.indexOf("trimmed <= parisAujourdhui()") > 0 && n.indexOf("trimmed <= parisAujourdhui()") < n.indexOf("await onPersist("), "date contrôlée avant d'enregistrer");
  const r = s.slice(s.indexOf("async function restoreFromArchive("), s.indexOf("async function deleteArchive("));
  assert.ok(r.includes("config_tournois: [...(db.config_tournois ?? []), ...remis") && r.includes("inscrits_tournoi: [...(db.inscrits_tournoi ?? []), "), "ajout, pas remplacement");
});

test("alertes : les 5 familles proposées à l'écran sont celles du serveur", () => {
  const ecran = [...source("src/components/admin/AlertesTelephone.tsx").split("const FAMILLES = [")[1].split("] as const")[0].matchAll(/^  \["(\w+)"/gm)].map((m) => m[1]);
  const serveur = [...source("supabase/functions/public-api/index.ts").match(/const FAMILLES_ALERTES = \[([^\]]*)\]/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(ecran.sort(), serveur.sort());
  assert.equal(ecran.length, 5);
});

test("admin : la liste des connectés de la semaine est dans le Journal (propriétaire seul), nulle part ailleurs", () => {
  const journal = source("src/components/admin/JournalAdmin.tsx");
  assert.ok(journal.includes("<VisitesSemaine membres={db.membres} />"));
  assert.ok(!source("src/components/admin/AdminAccueil.tsx").includes("vuLe"));
});

test("statistiques : hommes / femmes inscrits et payés, les fiches sans l'information sont comptées à part (jamais devinées)", () => {
  const r = T.repartitionHommesFemmes([{ sexe: "H", ok: true }, { sexe: "H", ok: false }, { sexe: "F", ok: true }, { ok: true }]);
  assert.deepEqual(r, { hTotal: 2, hPayes: 1, fTotal: 1, fPayes: 1, connus: 3, sans: 1, hPct: 67, fPct: 33 });
  const vide = T.repartitionHommesFemmes([]);
  assert.equal(vide.hPct + vide.fPct + vide.connus + vide.sans, 0, "aucun adhérent : pas de NaN");
  assert.equal(T.repartitionHommesFemmes([{ sexe: "F", ok: true }]).fPct, 100);
  const carte = fs.readFileSync("src/components/admin/StatsAdhesions.tsx", "utf8");
  for (const mot of ["Hommes payés", "Femmes payées", "sans homme / femme renseigné"]) assert.ok(carte.includes(mot), mot);
  assert.match(fs.readFileSync("src/components/admin/AdminPanel.tsx", "utf8"), /<StatsAdhesions totals=\{totals\} membres=\{db\.membres\} \/>/);
});

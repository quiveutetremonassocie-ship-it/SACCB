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
  s.replace(/^import \{ (useState|ChevronRight)[^\n]*\n/gm, "").split("function BoutonTelecharger")[0]));
const tout = () => true;
const ids = (groupes) => groupes.flatMap((g) => g.docs.map((d) => d.id));
const baseDocs = (extra = {}) => ({ y1: 2026, y2: 2027, membres: [{ ok: true }, { ok: false }], agItems: [], reunionReports: [], factures: [], tshirtOrders: [], interclubs: [], ...extra });

test("Documents & PDF : chaque document mène à une vraie page de l'admin, avec son chemin", () => {
  const groupes = D.listeDocuments(baseDocs({ adminJournal: [] }), tout);
  const cibles = new Set(["admin-engagement-ag", "admin-engagement-reports", "admin-analytics", "admin-comptabilite", "admin-sauvegarde", "admin-membres", "admin-interclubs", "admin-tshirts", "admin-helloasso", "admin-rules", "admin-journal"]);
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
  assert.match(lire("src/components/admin/MembresAdmin.tsx"), /telechargerTableurAdherents\(liste\)/);
  const panneau = lire("src/components/admin/AdminPanel.tsx");
  for (const f of ["ouvrirQuestionsAg(db)", "ouvrirBilanFinancier(db)", "telechargerCommandeTshirts(db)", "telechargerTableurAdherents(db.membres)", "telechargerRapportAg(db", "telechargerFicheSite(db", "exporterResultatsPdf(t)", "exporterScoresPdf(t)", "imprimerQrCodes(t)"]) {
    assert.ok(panneau.includes(f), f);
  }
});

// 🧪 Pastilles et tableau de bord de l'admin
import { test } from "node:test";
import assert from "node:assert/strict";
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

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

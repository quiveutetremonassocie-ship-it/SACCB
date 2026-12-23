// ↩️ Se désinscrire d'un tournoi (fausses données, rien ne part).
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { demarrer, appeler, avancerHorloge, etat, mailsIntercepte } from "./outils/fauxServeur.mjs";
import { baseDeTest, chiffrer } from "./outils/donnees.mjs";

const J = 86_400_000;
// (avancerHorloge ne change que Date.now : « aujourd'hui » reste la vraie date)
const jour = (n) => new Date(new Date().getTime() + n * J).toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
const mailsA = (email) => mailsIntercepte().filter((m) => m.to.some((t) => (t.email ?? t) === email));
before(async () => { await demarrer(); });
beforeEach(() => { avancerHorloge(13 * 3_600_000); etat.base = baseDeTest(); etat.appelsExterieurs = []; etat.mailsReussis = true; etat.externe = null; });

// ─── Désinscription d'un tournoi ───
const fiche = (id, nom, email) => ({ id, nom, email, code: chiffrer("CodeTest42"), tel: "0600000000", ok: true, date: "2026-09-02", type: "Adulte" });
const session = async (id, email) => ({ email, membreId: id, jeton: (await appeler({ action: "verify_membre", email, code: "CodeTest42" })).json.jeton });
const preparer = async () => {
  etat.base.membres.push(fiche("m-l", "Lea Essai", "lea@exemple.fr"), fiche("m-t", "Tom Essai", "tom@exemple.fr"), fiche("m-z", "Zoe Essai", "zoe@exemple.fr"));
  etat.base.config_tournois = [{ id: "t1", name: "Tournoi Test", date: jour(40), dateLimit: jour(30), quota: 1 }];
  etat.base.inscrits_tournoi = [{ id: "i1", tournoiId: "t1", joueurs: "Tom Essai / Lea Essai" }];
  etat.base.attenteTournois = [{ id: "a1", tournoiId: "t1", membreId: "m-z", joueurs: "Zoe Essai / Max Dehors", le: "2026-12-01T10:00:00Z" }];
  const s = { lea: await session("m-l", "lea@exemple.fr"), zoe: await session("m-z", "zoe@exemple.fr") };
  etat.appelsExterieurs = [];
  return s;
};

test("désinscription : par l'un des deux joueurs ; l'autre et le premier de la liste d'attente sont prévenus", async () => {
  const { lea } = await preparer();
  const r = await appeler({ action: "tournoi_retrait", ...lea, inscritId: "i1" });
  assert.deepEqual([r.json?.ok, r.json?.partenairePrevenu], [true, true], r.texte);
  assert.equal(etat.base.inscrits_tournoi.length, 0);
  assert.match(mailsA("tom@exemple.fr")[0].subject, /n'est plus inscrit/);
  assert.match(mailsA("zoe@exemple.fr")[0].subject, /place s'est libérée/);
  assert.equal(mailsA("lea@exemple.fr").length, 0);
  assert.match(JSON.stringify(etat.base.adminJournal), /désinscrit par un joueur : Tom Essai \/ Lea Essai/);
});

test("désinscription : les deux mails sont partis avant la réponse", async () => {
  const { lea } = await preparer();
  const retenir = globalThis.EdgeRuntime.waitUntil;
  globalThis.EdgeRuntime.waitUntil = () => {};
  etat.externe = async () => { await new Promise((r) => setTimeout(r, 60)); return null; };
  try {
    assert.equal((await appeler({ action: "tournoi_retrait", ...lea, inscritId: "i1" })).json.ok, true);
    assert.deepEqual((etat.base.emailHistory ?? []).map((h) => h.type).sort(), ["binome_retire", "place_liberee"]);
  } finally { globalThis.EdgeRuntime.waitUntil = retenir; etat.externe = null; }
});

test("désinscription refusée : pas son binôme, sans session, date limite passée", async () => {
  const { lea, zoe } = await preparer();
  assert.equal((await appeler({ action: "tournoi_retrait", ...zoe, inscritId: "i1" })).status, 404);
  assert.equal((await appeler({ action: "tournoi_retrait", ...lea, jeton: "faux", inscritId: "i1" })).status, 401);
  etat.base.config_tournois[0].dateLimit = jour(-1);
  assert.equal((await appeler({ action: "tournoi_retrait", ...lea, inscritId: "i1" })).status, 403);
  assert.equal(etat.base.inscrits_tournoi.length, 1);
  assert.equal(mailsIntercepte().length, 0);
});

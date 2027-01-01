// 🏛️ Assemblée générale : la convocation, les réponses, les pouvoirs, la feuille de présence (fausses données, rien ne part).
import { test, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { demarrer, appeler, etat, mailsIntercepte } from "./outils/fauxServeur.mjs";
import { ADMIN, baseDeTest, chiffrer } from "./outils/donnees.mjs";

const fiche = (p, plus = {}) => ({ id: `m-${p}`, nom: `${p} Essai`, email: `${p.toLowerCase()}@exemple.fr`, code: chiffrer(`Code${p}42`), tel: "0600000000", ok: true, date: "2026-09-02", type: "Adulte", ...plus });
const PDF = Buffer.from("%PDF-1.3 convocation de test").toString("base64");
const AG = { genre: "ordinaire", date: "2027-06-12", heure: "19:00", lieu: "Salle Paul Vatine", ordre: ["Bilan de la saison", "2. Comptes", "- Élection du bureau", "  "], mot: "", maxPouvoirs: 2, quorum: 0, tous: false };
const MAI = "2027-05-20T18:00:00+02:00";
const jetons = {};
/** Tout ce qui suit se passe à cette date ; les pauses entre deux mails passent tout de suite */
const a = async (quand, faire) => {
  const vrai = globalThis.setTimeout;
  mock.timers.enable({ apis: ["Date"], now: new Date(quand) });
  globalThis.setTimeout = (f, ms, ...x) => vrai(f, ms === 600 ? 0 : ms, ...x);
  try { return await faire(); } finally { mock.timers.reset(); globalThis.setTimeout = vrai; }
};
const qui = (p) => ({ email: `${p.toLowerCase()}@exemple.fr`, membreId: `m-${p}`, jeton: jetons[p] });
const connecter = async (...gens) => { for (const p of gens) jetons[p] = (await appeler({ action: "verify_membre", email: qui(p).email, code: `Code${p}42` })).json.jeton; };
const voir = async (p) => { mock.timers.tick(6_000); return (await appeler({ action: "fetch_public", ...(p ? qui(p) : {}) })).json.assemblees; };
const repondre = async (p, choix, aQui, ag = etat.base.assemblees[0].id) => (await appeler({ action: "ag_repondre", ...qui(p), ag, choix, a: aQui })).json;
const admin = async (op, plus = {}) => (await appeler({ action: "admin_convocation_ag", adminEmail: ADMIN.email, adminCode: ADMIN.code, op, ...plus })).json;
const page = async () => (await appeler({ action: "admin_ag_voir", adminEmail: ADMIN.email, adminCode: ADMIN.code })).json;
const preparer = async (plus = {}) => { const r = await admin("enregistrer", { ag: { ...AG, ...plus } }); assert.equal(r.ok, true, r.reason); return r.id; };
/** Comme l'écran de l'admin : paquet après paquet, jusqu'au bout */
async function envoyer(id, op = "envoyer", plus = {}) {
  let r;
  for (let i = 0; i < 30; i++) { r = await admin(op, { id, pdf: PDF, debut: i === 0, ...(i === 0 ? plus : {}) }); if (!r.ok || !r.reste) break; }
  return r;
}
const destinataires = () => mailsIntercepte().map((m) => { const t = m.to[0]; return t.email ?? t; }).sort();
const ligne = (p, nom) => p.assemblees[0].lignes.find((x) => x.nom === nom);

before(async () => { await demarrer(); });
beforeEach(async () => {
  etat.base = baseDeTest();
  etat.base.membres.push(fiche("Lea", { news: false }), fiche("Tom"), fiche("Zoe"), fiche("Nonpaye", { ok: false }), fiche("Attente", { ok: false, enAttente: true }));
  etat.mailsReussis = true; etat.externe = null;
  await a("2027-05-20T12:00:00+02:00", () => connecter("Lea", "Tom", "Zoe", "Nonpaye"));
  etat.appelsExterieurs = [];
});

test("préparer n'envoie rien et ne montre rien aux adhérents ; les erreurs du formulaire sont expliquées", () => a(MAI, async () => {
  for (const [faux, raison] of [[{ date: "" }, /date/], [{ date: "2027-02-30" }, /date/], [{ date: "2027-05-19" }, /passée/], [{ date: "2037-01-01" }, /loin/], [{ heure: "25:00" }, /heure/], [{ lieu: " " }, /lieu/], [{ ordre: ["", " "] }, /ordre du jour/]]) {
    const r = await admin("enregistrer", { ag: { ...AG, ...faux } });
    assert.equal(r.ok, false); assert.match(r.reason, raison);
  }
  await preparer({ lieu: "<b>Salle</b>" });
  const [ag] = etat.base.assemblees;
  assert.deepEqual(ag.ordre, ["Bilan de la saison", "Comptes", "Élection du bureau"], "numéros et tirets tapés à la main retirés : le PDF numérote lui-même");
  assert.equal(ag.lieu, "bSalle/b");
  assert.equal(ag.saison, "2026-2027");
  assert.deepEqual(await voir("Lea"), []);
  assert.equal((await repondre("Lea", "viens")).ok, false);
  assert.equal(mailsIntercepte().length, 0);
  assert.equal((await page()).assemblees[0].mails, 5, "les cinq adhérents à jour");
}));

test("l'essai ne part qu'à l'admin qui clique, et ne lance pas l'envoi", () => a(MAI, async () => {
  const id = await preparer();
  assert.equal((await admin("essai", { id, pdf: PDF })).ok, true);
  const [m] = mailsIntercepte();
  assert.deepEqual(destinataires(), [ADMIN.email]);
  assert.match(m.subject, /^\[Essai\] Assemblée générale du SACCB, samedi 12 juin 2027 à 19 h$/);
  assert.equal(etat.base.envoisAG, undefined);
  for (const mauvais of ["", "PHNjcmlwdD4=", "JVBERi<script>"]) assert.equal((await admin("essai", { id, pdf: mauvais })).ok, false, "seulement un vrai PDF");
}));

test("l'envoi : tous les adhérents à jour, même sans les nouvelles, une seule fois chacun, avec le PDF", () => a(MAI, async () => {
  for (let i = 0; i < 14; i++) etat.base.membres.push(fiche(`Plus${i}`));
  etat.base.membres.push(fiche("Max", { email: "tom@exemple.fr" })); // même adresse que Tom
  const id = await preparer();
  const r = await envoyer(id);
  assert.equal(r.ok, true, r.reason); assert.equal(r.reste, 0);
  const d = destinataires();
  assert.equal(d.length, 19); assert.equal(new Set(d).size, 19, "une adresse, un mail");
  assert.ok(d.includes("lea@exemple.fr") && !d.includes("nonpaye@exemple.fr") && !d.includes("attente@exemple.fr"));
  const deTom = mailsIntercepte().find((m) => (m.to[0].email ?? m.to[0]) === "tom@exemple.fr"), html = deTom.htmlContent ?? deTom.html;
  assert.match(html, /Bonjour Tom et Max,/); assert.match(html, /chacun répond pour soi/);
  assert.match(html, /\/\?member=1&amp;ouvrir=ag/); assert.match(html, /<li[^>]*>Comptes<\/li>/);
  assert.equal((deTom.attachments ?? deTom.attachment)[0].content, PDF);
  const e = etat.base.envoisAG[id];
  assert.equal(e.partis.length, 19); assert.equal(e.fini, true); assert.equal(e.enCours, undefined);
  etat.appelsExterieurs = [];
  await envoyer(id);
  assert.equal(mailsIntercepte().length, 0, "un deuxième clic n'envoie rien de plus");
  // Un nouvel adhérent, arrivé après : lui seul la reçoit
  etat.base.membres.push(fiche("Nina"));
  assert.equal((await page()).assemblees[0].envoi.reste, 1);
  await envoyer(id);
  assert.deepEqual(destinataires(), ["nina@exemple.fr"]);
}));

test("coupure au milieu d'un paquet : pas de doublon ; ceux dont on n'est pas sûr sont montrés au bureau", () => a(MAI, async () => {
  const id = await preparer(); await envoyer(id);
  etat.appelsExterieurs = [];
  etat.base.envoisAG[id] = { le: new Date().toISOString(), contenu: etat.base.envoisAG[id].contenu, partis: ["tom@exemple.fr"], rates: [], enCours: { le: new Date(Date.now() - 60_000).toISOString(), emails: ["lea@exemple.fr"] } };
  const r = await admin("envoyer", { id, pdf: PDF });
  assert.equal(r.ok, false); assert.match(r.reason, /déjà en cours/);
  etat.base.envoisAG[id].enCours.le = new Date(Date.now() - 10 * 60_000).toISOString();
  const s = await admin("envoyer", { id, pdf: PDF });
  assert.equal(s.ok, true, s.reason);
  assert.deepEqual(s.assemblees[0].envoi.rates, ["Lea Essai"]);
  assert.ok(!destinataires().includes("tom@exemple.fr") && !destinataires().includes("lea@exemple.fr"));
  etat.appelsExterieurs = [];
  assert.deepEqual((await envoyer(id, "envoyer", { reessayer: true })).assemblees[0].envoi.rates, []);
  assert.deepEqual(destinataires(), ["lea@exemple.fr"]);
}));

test("service de mail en panne : rien n'est noté comme reçu, et on peut reprendre", () => a(MAI, async () => {
  const id = await preparer();
  etat.mailsReussis = false;
  const r = await envoyer(id);
  assert.equal(r.ok, false); assert.equal(r.panne, true);
  assert.deepEqual(etat.base.envoisAG[id].partis, []); assert.deepEqual(etat.base.envoisAG[id].rates, []);
  etat.mailsReussis = true; etat.appelsExterieurs = [];
  assert.equal((await envoyer(id)).assemblees[0].envoi.partis, 5);
}));

test("chacun répond pour soi ; les visiteurs et les non-convoqués ne voient rien", () => a(MAI, async () => {
  const id = await preparer(); await envoyer(id);
  assert.deepEqual(await voir(), [], "visiteur"); assert.deepEqual(await voir("Nonpaye"), [], "pas à jour : pas convoqué");
  const [vue] = await voir("Lea");
  assert.equal(vue.choix, ""); assert.equal(vue.ouverte, true);
  assert.ok(vue.possibles.includes("Tom Essai") && !vue.possibles.includes("Lea Essai") && !vue.possibles.includes("Nonpaye Essai"));
  assert.ok(!JSON.stringify(vue).includes("@exemple.fr"), "des noms, jamais d'adresse");
  assert.equal((await repondre("Lea", "viens")).assemblees[0].choix, "viens");
  assert.equal((await repondre("Lea", "absent")).assemblees[0].choix, "absent");
  assert.equal(etat.base.reponsesAG.length, 1, "changer d'avis remplace la réponse");
  assert.equal((await repondre("Nonpaye", "viens")).ok, false);
  assert.equal((await repondre("Lea", "peut-être")).ok, false);
  assert.equal((await appeler({ action: "ag_repondre", ...qui("Tom"), jeton: jetons.Lea, ag: id, choix: "viens" })).json.ok, false, "pas à la place d'un autre");
  assert.equal(ligne(await page(), "Lea Essai").choix, "absent");
}));

test("les pouvoirs : à un adhérent convoqué, pas à soi, pas au-delà du maximum", () => a(MAI, async () => {
  const id = await preparer({ maxPouvoirs: 1 }); await envoyer(id);
  assert.match((await repondre("Lea", "pouvoir", "Lea Essai")).reason, /autre que toi/);
  assert.match((await repondre("Lea", "pouvoir", "Jean Inconnu")).reason, /dans la liste/);
  assert.match((await repondre("Lea", "pouvoir", "Nonpaye Essai")).reason, /dans la liste/);
  const r = await repondre("Lea", "pouvoir", "Zoe Essai");
  assert.equal(r.ok, true); assert.equal(r.assemblees[0].a, "Zoe Essai"); assert.equal(r.assemblees[0].perdu, "");
  assert.match((await repondre("Tom", "pouvoir", "Zoe Essai")).reason, /maximum/);
  assert.ok(!(await voir("Tom"))[0].possibles.includes("Zoe Essai"), "complète : plus proposée");
  assert.deepEqual((await voir("Zoe"))[0].recus, ["Lea Essai"]);
  assert.equal((await repondre("Lea", "pouvoir", "Zoe Essai")).ok, true, "redonner à la même personne reste possible");
  assert.match((await repondre("Tom", "pouvoir", "Lea Essai")).reason, /a donné son pouvoir/);
}));

test("la personne qui a le pouvoir ne vient plus : le pouvoir ne compte plus, et ça se voit des deux côtés", () => a(MAI, async () => {
  const id = await preparer(); await envoyer(id);
  await repondre("Lea", "pouvoir", "Zoe Essai"); await repondre("Zoe", "absent");
  assert.equal((await voir("Lea"))[0].perdu, "ne vient pas");
  assert.equal(ligne(await page(), "Lea Essai").perdu, "ne vient pas");
  await repondre("Zoe", "viens");
  assert.equal((await voir("Lea"))[0].perdu, "", "elle revient : le pouvoir aussi");
  etat.base.membres = etat.base.membres.filter((m) => m.id !== "m-Zoe");
  assert.match((await voir("Lea"))[0].perdu, /adhérent/);
}));

test("le rappel : seulement à ceux qu'on attend encore, et pas deux fois le même jour", async () => {
  const id = await a(MAI, async () => {
    const x = await preparer(); await envoyer(x);
    await repondre("Lea", "viens"); await repondre("Tom", "pouvoir", "Zoe Essai"); await repondre("Zoe", "absent");
    etat.appelsExterieurs = [];
    assert.equal((await page()).assemblees[0].aRelancer, 3);
    const r = await envoyer(x, "relancer");
    assert.equal(r.ok, true, r.reason);
    assert.deepEqual(destinataires(), [ADMIN.email, "marie.secrete@exemple.fr", "tom@exemple.fr"], "Tom aussi : son pouvoir ne compte plus");
    assert.match(mailsIntercepte()[0].subject, /^Votre réponse pour l'assemblée générale/);
    etat.appelsExterieurs = [];
    assert.match((await envoyer(x, "relancer")).reason, /déjà parti aujourd'hui/);
    assert.equal(mailsIntercepte().length, 0);
    return x;
  });
  await a("2027-06-01T18:00:00+02:00", async () => { assert.equal((await envoyer(id, "relancer")).ok, true); assert.equal(mailsIntercepte().length, 3); });
});

test("date changée après l'envoi : le bureau est prévenu, la convocation corrigée repart à tous, les réponses restent", () => a(MAI, async () => {
  const id = await preparer(); await envoyer(id); await repondre("Lea", "viens");
  await admin("enregistrer", { id, ag: { ...AG, quorum: 10 } });
  assert.equal((await page()).assemblees[0].envoi.modifiee, false, "le minimum de présents n'est pas écrit dans la convocation");
  await admin("enregistrer", { id, ag: { ...AG, date: "2027-06-19" } });
  assert.equal((await page()).assemblees[0].envoi.modifiee, true);
  etat.appelsExterieurs = [];
  const r = await envoyer(id);
  assert.equal(mailsIntercepte().length, 5);
  assert.match(mailsIntercepte()[0].subject, /^Convocation corrigée : assemblée générale du SACCB, samedi 19 juin 2027/);
  assert.match(mailsIntercepte()[0].htmlContent ?? mailsIntercepte()[0].html, /remplace la précédente/);
  assert.equal(r.assemblees[0].envoi.modifiee, false);
  assert.equal((await voir("Lea"))[0].choix, "viens");
}));

test("annuler : un brouillon s'efface ; une convocation envoyée reste, marquée annulée, et se remet", () => a(MAI, async () => {
  const b = await preparer(); await admin("annuler", { id: b });
  assert.deepEqual(etat.base.assemblees, []);
  const id = await preparer(); await envoyer(id); await repondre("Lea", "viens");
  await admin("annuler", { id });
  assert.equal((await voir("Lea"))[0].annulee, true);
  assert.equal((await repondre("Lea", "absent")).ok, false);
  assert.equal((await envoyer(id)).ok, false);
  await admin("remettre", { id });
  assert.equal((await voir("Lea"))[0].choix, "viens");
}));

test("l'agenda montre l'assemblée dès l'envoi, plus après l'annulation", () => a(MAI, async () => {
  const agenda = async () => (await appeler({ action: "check_session", ...qui("Lea") })).json.agenda?.events?.map((e) => e.titre) ?? [];
  const id = await preparer();
  assert.deepEqual(await agenda(), []);
  await envoyer(id);
  assert.deepEqual(await agenda(), ["Assemblée générale"]);
  await admin("annuler", { id });
  assert.deepEqual(await agenda(), []);
}));

test("les réponses ferment à l'heure de l'assemblée ; le lendemain, la feuille garde les noms même si un adhérent part", async () => {
  const id = await a(MAI, async () => { const x = await preparer(); await envoyer(x); await repondre("Lea", "pouvoir", "Tom Essai"); return x; });
  await a("2027-06-12T18:55:00+02:00", async () => { await connecter("Lea", "Tom"); assert.equal((await repondre("Tom", "viens")).ok, true); });
  await a("2027-06-12T19:05:00+02:00", async () => { assert.match((await repondre("Lea", "viens")).reason, /closes/); assert.equal((await voir("Lea"))[0].ouverte, false); });
  await a("2027-06-13T10:00:00+02:00", async () => {
    await appeler({ action: "check_reminders", heure: 10, secret: "secret-taches-test" });
    assert.deepEqual(etat.base.reponsesAG, []);
    etat.base.membres = etat.base.membres.filter((m) => m.id !== "m-Lea");
    const p = await page();
    assert.equal(p.assemblees[0].id, id); assert.equal(p.assemblees[0].passee, true);
    assert.deepEqual(ligne(p, "Lea Essai"), { nom: "Lea Essai", choix: "pouvoir", a: "Tom Essai" });
    assert.deepEqual(await voir("Tom"), []);
  });
});

test("assemblée de rentrée : on peut aussi convoquer ceux qui n'ont pas encore payé, jamais ceux mis de côté", () => a(MAI, async () => {
  const id = await preparer({ tous: true }); await envoyer(id);
  assert.ok(destinataires().includes("nonpaye@exemple.fr") && !destinataires().includes("attente@exemple.fr"));
  assert.equal((await repondre("Nonpaye", "viens")).ok, true);
}));

test("annuler dans le Journal ne fait jamais repartir la convocation, et une restauration garde les réponses", () => a(MAI, async () => {
  const vieille = structuredClone(etat.base);
  const id = await preparer(); await envoyer(id); await repondre("Lea", "viens");
  etat.appelsExterieurs = [];
  const r = (await appeler({ action: "admin_import_backup", adminEmail: ADMIN.email, adminCode: ADMIN.code, confirmRestore: true, backupData: vieille })).json;
  assert.equal(r.ok, true, r.reason);
  assert.equal(etat.base.assemblees.length, 1); assert.equal(etat.base.reponsesAG.length, 1); assert.equal(etat.base.envoisAG[id].partis.length, 5);
  await envoyer(id);
  assert.equal(mailsIntercepte().length, 0);
}));

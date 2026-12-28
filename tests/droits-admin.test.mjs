// 🔒 Blocage des comptes, essais du code reçu par mail, et droits des admins limités à une rubrique (fausses données, rien ne part).
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { demarrer, appeler, avancerHorloge, etat, mailsIntercepte } from "./outils/fauxServeur.mjs";
import { ADMIN, baseDeTest, chiffrer } from "./outils/donnees.mjs";
import { RACINE } from "./outils/compiler.mjs";

const PROPRIO = { email: "gabin.binay@gmail.com", code: "CodeProprio77" };
const lire = (f) => fs.readFileSync(path.join(RACINE, f), "utf8").replace(/\r\n/g, "\n");
const source = lire("supabase/functions/public-api/index.ts");

before(async () => { await demarrer(); });
beforeEach(() => {
  avancerHorloge(3_700_000);
  etat.base = { ...baseDeTest(), require2FA: true, adminEmails: [ADMIN.email, PROPRIO.email] };
  etat.base.adminCredentials.push({ email: PROPRIO.email, code: chiffrer(PROPRIO.code) });
  etat.appelsExterieurs = []; etat.fichiers = {}; etat.mailsReussis = true;
});

const connexion = (qui, plus = {}) => appeler({ action: "verify_membre", email: qui.email, code: qui.code, ...plus });
const codesDesMails = () => mailsIntercepte().map((m) => String(m.subject).match(/admin SACCB : (\d{6})/)?.[1]).filter(Boolean);
async function verifier(qui) {
  await connexion(qui);
  const r = await connexion(qui, { code2fa: codesDesMails().at(-1) });
  assert.equal(r.json.ok, true, r.texte);
  return r.json.trustToken;
}
const admin = (qui, action, plus = {}) => appeler({ action, email: qui.email, code: qui.code, adminEmail: qui.email, adminCode: qui.code, ...plus });
/** Admin limité à ces rubriques (sans double vérification, pour ne tester que les droits) */
function limiter(...permissions) {
  etat.base.require2FA = false;
  etat.base.adminEmails = [{ email: ADMIN.email, permissions }, PROPRIO.email];
}
const enregistrer = (changement) => admin(ADMIN, "admin_save", { base: structuredClone(etat.base), data: { ...structuredClone(etat.base), ...changement } });
const REFUS = /pas accès à cette partie/;

// ─── Blocage après 5 faux mots de passe ───

test("un inconnu qui tape des faux mots de passe ne ferme pas l'administration à l'admin sur son appareil habituel", async () => {
  const preuve = await verifier(PROPRIO);
  for (let i = 0; i < 6; i++) await connexion({ email: PROPRIO.email, code: "faux" + i });
  assert.equal((await connexion(PROPRIO)).status, 429, "appareil inconnu : bloqué, même avec le bon mot de passe");
  assert.equal((await connexion(PROPRIO, { trustToken: "inventee" })).status, 429, "une preuve inventée ne sert à rien");
  assert.equal((await connexion(PROPRIO, { trustToken: preuve })).json.ok, true, "son appareil se connecte");
  assert.equal((await admin(PROPRIO, "admin_fetch", { trustToken: preuve })).json.ok, true);
  assert.equal((await admin(PROPRIO, "admin_drafts_list", { trustToken: preuve })).json.ok, true);
  assert.equal((await admin(PROPRIO, "admin_save", { trustToken: preuve, data: { ...structuredClone(etat.base), quota: 71 } })).json.ok, true);
  assert.equal(etat.base.quota, 71);
  assert.equal((await connexion(PROPRIO)).status, 429, "l'inconnu, lui, reste bloqué");
});

test("un appareil déjà vérifié n'a pas des essais sans fin : 5 faux mots de passe le bloquent, lui seul", async () => {
  const preuve = await verifier(PROPRIO);
  for (let i = 0; i < 5; i++) await connexion({ email: PROPRIO.email, code: "faux" + i }, { trustToken: preuve });
  assert.equal((await connexion(PROPRIO, { trustToken: preuve })).status, 429);
  assert.notEqual((await admin(PROPRIO, "admin_fetch", { trustToken: preuve })).json?.ok, true);
  assert.equal((await connexion(PROPRIO)).json.requires2FA, true, "un autre appareil peut toujours demander un code par mail");
  assert.ok(!JSON.stringify((await admin(ADMIN, "admin_list_locked_accounts", { trustToken: await verifier(ADMIN) })).json).includes("appareil:"));
});

test("la preuve d'un admin ne lève pas le blocage d'un autre compte", async () => {
  const preuve = await verifier(ADMIN);
  for (let i = 0; i < 5; i++) await connexion({ email: PROPRIO.email, code: "faux" + i }, { trustToken: preuve });
  assert.equal((await connexion(PROPRIO, { trustToken: preuve })).status, 429);
});

test("code reçu par mail : 5 essais ratés bloquent le compte, même avec le bon mot de passe et de nouveaux codes", async () => {
  for (const qui of [PROPRIO, ADMIN]) { // (compte admin à part, et admin qui est aussi adhérent)
    for (let i = 0; i < 5; i++) {
      await connexion(qui); // redemande un code à chaque fois
      assert.notEqual((await connexion(qui, { code2fa: "000000" })).json.ok, true);
    }
    assert.equal((await connexion(qui)).status, 429, qui.email);
    assert.equal((await connexion(qui, { code2fa: codesDesMails().at(-1) })).status, 429, "même le bon code est refusé");
  }
});

test("code reçu par mail : 10 mails par heure au plus", async () => {
  for (let i = 0; i < 14; i++) await connexion(PROPRIO, { resend2FA: true });
  assert.equal(codesDesMails().length, 10);
  assert.equal((await connexion(PROPRIO)).status, 429);
  avancerHorloge(3_700_000);
  assert.equal((await connexion(PROPRIO)).json.requires2FA, true);
  assert.equal(codesDesMails().length, 11);
});

// ─── Admin limité à certaines rubriques ───

test("chaque action admin a une rubrique, ou fait son propre contrôle", () => {
  const table = source.slice(source.indexOf("const SECTIONS_DE_L_ACTION"), source.indexOf("};", source.indexOf("const SECTIONS_DE_L_ACTION")));
  const debuts = [...source.matchAll(/\n {2}if \(\(?action === "([^"]+)"[^\n]*/g)];
  const sansRegle = debuts.filter((m, i) => {
    const bloc = source.slice(m.index, debuts[i + 1]?.index ?? source.length);
    const noms = [...m[0].matchAll(/action === "([^"]+)"/g)].map((x) => x[1]);
    return /checkAdminAuth\(/.test(bloc) && !/droitsAdmin\(|sectionInterdite\(|JOURNAL_PROPRIETAIRE\)/.test(bloc) && !noms.every((n) => table.includes(`${n}: [`) || n.startsWith("admin_alertes_"));
  }).map((m) => m[1]);
  assert.deepEqual(sansRegle, []);
  const inventees = [...table.matchAll(/(\w+): \[/g)].map((m) => m[1]).filter((a) => !source.includes(`action === "${a}"`));
  assert.deepEqual(inventees, []);
});

test("chaque donnée de la base a sa rubrique (une nouvelle clé oubliée bloquerait les admins limités)", () => {
  const types = lire("src/lib/types.ts");
  const corps = types.slice(types.indexOf("export type DB = {"));
  let prof = 0; const cles = [];
  for (const l of corps.split("\n").slice(1)) {
    if (prof === 0 && l.startsWith("}")) break;
    const m = prof === 0 && l.match(/^ {2}([a-zA-Z_0-9]+)\??:/);
    if (m) cles.push(m[1]);
    const code = l.replace(/\/\/.*|\/\*.*?\*\//g, "");
    prof += (code.match(/[{[(]/g) || []).length - (code.match(/[}\])]/g) || []).length;
  }
  assert.ok(cles.length > 80, String(cles.length));
  const bloc = (nom) => source.slice(source.indexOf(`const ${nom}`), source.indexOf("\n};", source.indexOf(`const ${nom}`)));
  const lignes = ["CLES_DU_SERVEUR", "LISTES_DU_SERVEUR", "CLES_POUR_TOUS"].map((n) => source.match(new RegExp(`const ${n} = .*`))[0]).join("\n");
  // Tenues par le serveur, jamais changées depuis un écran : l'accès complet suffit
  const JAMAIS_A_L_ECRAN = ["actualitesReservees", "whatsappEnabled", "analyticsDaily", "adminLoginLog", "adminJournal", "securiteBlocages"];
  assert.deepEqual(cles.filter((c) => !JAMAIS_A_L_ECRAN.includes(c) && !lignes.includes(`"${c}"`) && !new RegExp(`\\b${c}: \\[`).test(bloc("SECTION_DE_LA_CLE"))), []);
});

test("admin limité aux tournois : il fait ses tournois, et rien d'autre", async () => {
  limiter("tournois");
  assert.equal((await enregistrer({ config_tournois: [{ id: "t1", name: "Tournoi de mars" }] })).json.ok, true);
  assert.equal(etat.base.config_tournois.length, 1);
  assert.equal((await enregistrer({ adminNotes: [{ id: "n1", content: "note" }] })).json.ok, true, "les notes sont pour tous");
  for (const [cle, valeur] of Object.entries({
    actualites: [], polls: [], faqItems: [], tshirtPrice: 1, clubRules: "pirate", bureauMembers: [{ id: "x", nom: "Pirate" }], whatsappLink: "https://pirate.test",
    ribPdfUrl: "https://pirate.test/rib.pdf", smashUrl: "https://pirate.test", factures: [], recettes: [{ id: "r" }], membres: [], quota: 1, archives: undefined, officialDocs: [{ id: "d" }], reportPrecedent: 9, clePirate: "x", constructor: "x",
  })) {
    if (cle === "archives") continue; // (les tournois passés y sont rangés)
    const avant = JSON.stringify(etat.base[cle] ?? null);
    const r = await enregistrer({ [cle]: valeur });
    assert.match(String(r.json?.reason), REFUS, cle);
    assert.equal(JSON.stringify((Object.hasOwn(etat.base, cle) ? etat.base[cle] : null) ?? null), Object.hasOwn(etat.base, cle) ? avant : "null", cle);
  }
});

test("admin limité : aucune action d'une autre rubrique, même en parlant directement au serveur", async () => {
  const table = [...source.slice(source.indexOf("const SECTIONS_DE_L_ACTION"), source.indexOf("};", source.indexOf("const SECTIONS_DE_L_ACTION"))).matchAll(/(\w+): \[([^\]]*)\]/g)];
  assert.ok(table.length > 35, String(table.length));
  limiter("rules"); // aucune action ne dépend de cette rubrique
  const avant = JSON.stringify(etat.base);
  for (const [, action] of table) {
    const r = await admin(ADMIN, action, { membreId: "m-marie", targetEmail: "marie.secrete@exemple.fr", orderId: "o1", messageId: "m1", questionId: "q1", tournoiId: "t1", id: "x", ids: ["x"], subject: "Bonjour", message: "Bonjour à tous", titre: "t", bucket: "factures", path: "a.pdf", base64: "eA==", recipients: ["x@exemple.fr"] });
    assert.notEqual(r.json?.ok, true, action);
  }
  assert.equal(JSON.stringify(etat.base), avant);
  assert.deepEqual(mailsIntercepte(), []);
  for (const plus of [{ op: "url", path: "f1/a.pdf" }, { op: "delete", path: "f1/a.pdf" }, { op: "url", path: "m-marie/a.pdf", bucket: "justificatifs" }]) assert.match(String((await admin(ADMIN, "admin_facture_file", plus)).json?.reason), REFUS);
  assert.match(String((await admin(ADMIN, "upload_image", { bucket: "factures", fileData: "JVBERi0xLjQ=", contentType: "application/pdf", fileName: "a.pdf" })).json?.reason), REFUS);
});

test("la sauvegarde complète par mail et la remise de fichiers : accès complet seulement", async () => {
  limiter("saison", "membres", "comptabilite", "tournois", "actualites", "inscriptions", "engagement", "rules", "bureau", "emailing");
  assert.notEqual((await admin(ADMIN, "send_backup_email")).json?.ok, true);
  assert.notEqual((await admin(ADMIN, "admin_restaurer_fichier", { bucket: "reports", path: "a.html", base64: "eA==", type: "text/html" })).json?.ok, true);
  assert.deepEqual(mailsIntercepte(), []);
  etat.base.adminEmails = [ADMIN.email, PROPRIO.email];
  assert.equal((await admin(ADMIN, "admin_restaurer_fichier", { bucket: "reports", path: "a.pdf", base64: "eA==", type: "application/pdf" })).json.ok, true);
});

test("un admin ne peut pas s'enlever ses propres limites", async () => {
  limiter("saison");
  for (const adminEmails of [[ADMIN.email, PROPRIO.email], [{ email: ADMIN.email, permissions: ["saison", "comptabilite"] }, PROPRIO.email], [{ email: ADMIN.email, permissions: ["saison"] }, { email: PROPRIO.email, readOnly: true }]]) {
    assert.match(String((await enregistrer({ adminEmails })).json.reason), /super-administrateur/);
  }
  assert.deepEqual(etat.base.adminEmails, [{ email: ADMIN.email, permissions: ["saison"] }, PROPRIO.email]);
  assert.equal((await enregistrer({ quota: 66 })).json.ok, true, "le reste de sa rubrique marche");
  // le super-administrateur, lui, change les droits
  const r = await admin(PROPRIO, "admin_save", { base: structuredClone(etat.base), data: { ...structuredClone(etat.base), adminEmails: [{ email: ADMIN.email, permissions: ["saison", "tournois"] }, PROPRIO.email] } });
  assert.equal(r.json.ok, true, r.texte);
});

test("mots de passe : un admin limité ne change celui de personne, et un admin simple ne touche pas à la fiche d'un autre admin", async () => {
  limiter("tournois");
  const avec = (id, plus) => etat.base.membres.map((m) => (m.id === id ? { ...m, ...plus } : m));
  assert.match(String((await enregistrer({ membres: avec("m-paul", { code: "PirateCode1" }) })).json.reason), REFUS);
  limiter("membres");
  etat.base.membres.push({ id: "m-gabin", nom: "Gabin Test", email: PROPRIO.email, tel: "0600000009", code: chiffrer("CodeFiche99"), type: "Adulte", ok: true, date: "2026-09-01" });
  assert.equal((await enregistrer({ membres: avec("m-paul", { code: "NouveauCode1" }) })).json.ok, true, "un adhérent : oui");
  for (const plus of [{ code: "PirateCode1" }, { email: "pirate@exemple.fr" }]) assert.match(String((await enregistrer({ membres: avec("m-gabin", plus) })).json.reason), /super-administrateur/);
  assert.match(String((await enregistrer({ membres: avec("m-paul", { email: PROPRIO.email }) })).json.reason), /super-administrateur/, "ni donner l'adresse d'un admin à une autre fiche");
  assert.match(String((await admin(ADMIN, "admin_reset_code", { membreId: "m-gabin" })).json.reason), /super-administrateur/);
  assert.equal((await admin(ADMIN, "admin_reset_code", { membreId: "m-paul" })).json.ok, true);
  assert.equal((await enregistrer({ membres: avec("m-gabin", { tel: "0600000010" }) })).json.ok, true, "le reste de la fiche : oui");
});

test("une liste de la base ne peut pas être remplacée par autre chose, même par un admin complet", async () => {
  etat.base.require2FA = false; etat.base.adminEmails = [ADMIN.email];
  for (const [cle, v] of [["membres", {}], ["adminEmails", 5], ["polls", "x"], ["actualites", true]]) assert.equal((await enregistrer({ [cle]: v })).status, 400, cle);
  assert.equal(etat.base.membres.length, 3);
});

// ─── Divers ───

test("documents du club : envoyés aux adhérents connectés, pas aux visiteurs", async () => {
  etat.base.officialDocs = [{ id: "d1", title: "DOC-RESERVE", url: "https://exemple.fr/doc.pdf" }];
  const jeton = async (email, code) => (await appeler({ action: "verify_membre", email, code })).json;
  for (const [email, code] of [["marie.secrete@exemple.fr", "CodeMarieXy"], ["paul.attente@exemple.fr", "CodePaul"]]) {
    await jeton(email, code); const s = await jeton(email, code); // (1re fois : ancien mot de passe re-chiffré)
    assert.ok(s.jeton, email);
    const vu = await appeler({ action: "fetch_public", email, membreId: s.membre.id, jeton: s.jeton });
    assert.ok(vu.texte.includes("DOC-RESERVE"), email);
    assert.ok(!(await appeler({ action: "fetch_public" })).texte.includes("DOC-RESERVE"), "la version d'un adhérent n'est jamais servie aux visiteurs");
  }
});

test("l'écran admin ne reçoit pas les empreintes des liens « code oublié »", async () => {
  etat.base.require2FA = false;
  etat.base.membres[1].resetTokenHash = "EMPREINTE-LIEN"; etat.base.membres[1].resetTokenExpires = Date.now() + 9e5;
  const r = await admin(ADMIN, "admin_fetch");
  assert.equal(r.json.ok, true);
  assert.ok(!r.texte.includes("EMPREINTE-LIEN"));
  await admin(ADMIN, "admin_save", { base: r.json.data, data: { ...r.json.data, quota: 67 } });
  assert.equal(etat.base.quota, 67);
  assert.equal(etat.base.membres[1].resetTokenHash, "EMPREINTE-LIEN", "un enregistrement ne casse pas le lien en cours");
});

test("un envoi énorme est refusé avant d'être lu", async () => {
  const r = await appeler({ action: "contact" }, undefined, { "content-length": "90000000" });
  assert.equal(r.status, 413);
});

test("formulaire de contact : 50 messages par jour toutes connexions réunies, puis il se repose ; le propriétaire est prévenu", async () => {
  const ecrire = (i) => appeler({ action: "contact", name: "Visiteur", email: `v${i}@exemple.fr`, message: "Bonjour, une question" });
  etat.base.contactMessages = Array.from({ length: 49 }, (_, i) => ({ id: "c" + i, createdAt: new Date(Date.now() - 3_600_000).toISOString(), message: "x" }));
  assert.equal((await ecrire(1)).json.ok, true);
  const avant = mailsIntercepte().length;
  assert.equal((await ecrire(2)).status, 429);
  assert.equal(etat.base.contactMessages.length, 50);
  assert.ok(mailsIntercepte().slice(avant).every((m) => !/Message de/.test(m.subject)));
  avancerHorloge(86_400_000);
  assert.equal((await ecrire(3)).json.ok, true);
});

test("la bibliothèque du serveur a une version exacte (pas de mise à jour surprise)", () => {
  assert.match(source, /^import \{ createClient \} from "https:\/\/esm\.sh\/@supabase\/supabase-js@\d+\.\d+\.\d+";/);
});

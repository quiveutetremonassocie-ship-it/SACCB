// 🗝️ Clé de session : ce que le navigateur garde à la place du mot de passe (fausses données, rien ne part).
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { demarrer, appeler, avancerHorloge, etat } from "./outils/fauxServeur.mjs";
import { ADMIN, baseDeTest, chiffrer } from "./outils/donnees.mjs";
import { RACINE } from "./outils/compiler.mjs";

const LEA = { email: "lea.famille@exemple.fr", code: "CodeLea4242" };
const FORME = /^s1\.[0-9a-z]{5,8}\.(?:[\w-]{12}){1,8}\.[\w-]{32}$/;
const lire = (f) => fs.readFileSync(path.join(RACINE, f), "utf8").replace(/\r\n/g, "\n");
const source = lire("supabase/functions/public-api/index.ts");

before(async () => { await demarrer(); });
beforeEach(() => {
  avancerHorloge(3_700_000);
  etat.base = baseDeTest();
  etat.base.adminEmails = [ADMIN.email];
  etat.base.membres.push(
    { id: "m-lea", nom: "Léa Famille", email: LEA.email, code: chiffrer(LEA.code, "a"), type: "Adulte", ok: true },
    { id: "m-tom", nom: "Tom Famille", email: LEA.email, code: chiffrer(LEA.code, "b"), type: "Adulte", ok: true },
    { id: "m-zoe", nom: "Zoé Famille", email: LEA.email, code: chiffrer("AutreCode99", "c"), type: "Adulte", ok: true },
  );
  etat.appelsExterieurs = []; etat.mailsReussis = true;
});
const connexion = async (qui) => (await appeler({ action: "verify_membre", email: qui.email, code: qui.code })).json;
/** Une action d'adhérent toute simple : les actus réservées */
const FICHE = { [LEA.email]: "m-lea", [ADMIN.email]: "m-admin", "marie.secrete@exemple.fr": "m-marie" };
const actus = (email, code) => appeler({ action: "fetch_private_actualites", email, code, membreId: FICHE[email] });
const voitLesActus = async (email, code) => JSON.stringify((await actus(email, code)).json).includes("Actu réservée");

test("à la connexion, l'adhérent reçoit une clé qui remplace son mot de passe dans l'espace adhérent", async () => {
  const r = await connexion(LEA);
  assert.match(r.cle, FORME);
  assert.ok(r.cle.length <= 200, "passe le nettoyage des textes");
  assert.ok(!r.cle.includes(LEA.code));
  assert.equal(await voitLesActus(LEA.email, r.cle), true);
  assert.equal(await voitLesActus(LEA.email, LEA.code), true, "le mot de passe marche toujours (anciennes versions du site)");
  const q = await appeler({ action: "membre_question_poser", email: LEA.email, code: r.cle, membreId: "m-lea", texte: "Une question avec la clé", publique: false });
  assert.equal(q.json.ok, true, q.texte);
  assert.ok(!JSON.stringify(etat.base).includes(r.cle), "la clé n'est écrite nulle part dans la base");
});

test("famille : la clé ouvre les fiches qui ont ce mot de passe, pas celle qui en a un autre", async () => {
  const { cle } = await connexion(LEA);
  const profil = (membreId) => appeler({ action: "changer_profil", email: LEA.email, code: cle, membreId, versId: membreId, cible: membreId });
  const news = (membreId) => appeler({ action: "update_news_optin", email: LEA.email, code: cle, membreId, newsOptIn: false });
  assert.equal((await news("m-tom")).json.ok, true);
  assert.equal(etat.base.membres.find((m) => m.id === "m-tom").newsOptIn, false);
  await news("m-zoe"); await profil("m-zoe");
  assert.notEqual(etat.base.membres.find((m) => m.id === "m-zoe").newsOptIn, false, "Zoé a son propre mot de passe");
});

test("la clé n'ouvre JAMAIS l'administration, même celle d'un admin", async () => {
  const { cle, trustToken } = await connexion(ADMIN);
  assert.match(cle, FORME);
  assert.equal(await voitLesActus(ADMIN.email, cle), true, "un admin est aussi adhérent");
  const actions = [...new Set([...source.matchAll(/action === "([a-z_0-9]+)"/g)].map((m) => m[1]))];
  // Avec le vrai mot de passe ces actions sont ouvertes à l'admin : avec la clé, aucune
  const admin = actions.filter((a) => a.startsWith("admin_") || /^(send_|notify_|sync_sheets|mark_paid|clear_email_history|delete_email_log|toggle_presentation|upload_image|check_backup_email|cleanup_expired|cron_classement_bwf|mails_de_test)/.test(a));
  assert.ok(admin.length > 60, String(admin.length));
  const avant = JSON.stringify({ ...etat.base, adminJournal: 0, securiteBlocages: 0 });
  for (const action of admin) {
    const r = await appeler({ action, email: ADMIN.email, code: cle, adminEmail: ADMIN.email, adminCode: cle, trustToken, data: { ...etat.base, quota: 5 } });
    assert.notEqual(r.json?.ok, true, `${action} : ${r.texte.slice(0, 200)}`);
  }
  assert.equal(JSON.stringify({ ...etat.base, adminJournal: 0, securiteBlocages: 0 }), avant, "rien n'a changé dans la base");
  assert.equal(etat.appelsExterieurs.length, 0, "aucun mail");
});

test("la clé ne permet ni de se connecter, ni de changer le mot de passe, ni d'en devenir un", async () => {
  const { cle } = await connexion(LEA);
  assert.notEqual((await connexion({ email: LEA.email, code: cle })).ok, true);
  assert.notEqual((await appeler({ action: "change_code", email: LEA.email, membreId: "m-lea", oldCode: cle, newCode: "NouveauCode88" })).json.ok, true);
  assert.notEqual((await appeler({ action: "change_code", email: LEA.email, membreId: "m-lea", oldCode: LEA.code, newCode: cle })).json.ok, true);
  assert.notEqual((await appeler({ action: "echanger_code", email: LEA.email, code: cle })).json.ok, true, "une clé n'en donne pas une neuve");
  await appeler({ action: "add_membre", nom: "Nina Neuve", email: "nina@exemple.fr", tel: "0612345678", sexe: "F", type: "Adulte", code: cle, conditionsAcceptees: true });
  assert.ok(!etat.base.membres.some((m) => m.email === "nina@exemple.fr"));
  assert.equal((await connexion(LEA)).ok, true, "le mot de passe n'a pas bougé");
});

test("mot de passe changé : l'ancienne clé ne vaut plus rien, la nouvelle marche tout de suite", async () => {
  const { cle } = await connexion(LEA);
  const r = await appeler({ action: "change_code", email: LEA.email, membreId: "m-lea", oldCode: LEA.code, newCode: "NouveauCode88" });
  assert.equal(r.json.ok, true, r.texte);
  assert.match(r.json.cle, FORME);
  assert.equal(await voitLesActus(LEA.email, cle), false, "un appareil volé est coupé");
  assert.equal(await voitLesActus(LEA.email, r.json.cle), true);
});

test("clé trafiquée, prolongée, d'un autre compte ou périmée : refusée", async () => {
  const { cle, jeton } = await connexion(LEA), [v, fin, empreintes, signature] = cle.split(".");
  const plusTard = (parseInt(fin, 36) + 500_000).toString(36);
  const marie = (await connexion({ email: "marie.secrete@exemple.fr", code: "CodeMarieXy" })).cle;
  assert.match(marie, FORME, "même quand son mot de passe vient d'être rechiffré à cette connexion");
  for (const fausse of [
    `${v}.${plusTard}.${empreintes}.${signature}`,
    `${v}.${fin}.${empreintes}.${"A".repeat(32)}`,
    `${v}.${fin}.${marie.split(".")[2]}.${signature}`,
    `${v}.${fin}.${empreintes}${empreintes.slice(0, 12)}.${signature}`,
    marie, String(jeton).slice(0, 190),
  ]) assert.equal(await voitLesActus(LEA.email, fausse), false, fausse);
  assert.equal(await voitLesActus("marie.secrete@exemple.fr", cle), false);
  avancerHorloge(60 * 86_400_000);
  assert.equal(await voitLesActus(LEA.email, cle), true, "valable le temps d'une session (60 jours)");
  avancerHorloge(2 * 86_400_000);
  assert.equal(await voitLesActus(LEA.email, cle), false);
});

test("un inconnu qui bloque le compte n'empêche pas l'adhérent déjà connecté d'utiliser le site", async () => {
  const { cle } = await connexion(LEA);
  for (let i = 0; i < 6; i++) await connexion({ email: LEA.email, code: "faux" + i });
  assert.equal(await voitLesActus(LEA.email, LEA.code), false, "le mot de passe est bloqué un moment");
  assert.equal(await voitLesActus(LEA.email, cle), true);
});

test("glisser une clé à côté d'un essai ne donne pas des essais sans fin", async () => {
  const { cle } = await connexion(LEA);
  for (let i = 0; i < 6; i++) await appeler({ action: "admin_drafts_list", adminEmail: ADMIN.email, adminCode: "faux" + i, email: ADMIN.email, code: cle });
  const r = await appeler({ action: "admin_drafts_list", adminEmail: ADMIN.email, adminCode: ADMIN.code, code: cle });
  assert.notEqual(r.json.ok, true, "bloqué comme d'habitude");
  avancerHorloge(3_700_000);
  for (let i = 0; i < 6; i++) await appeler({ action: "change_code", email: LEA.email, membreId: "m-lea", oldCode: "faux" + i, newCode: "NouveauCode88", code: cle });
  assert.notEqual((await appeler({ action: "change_code", email: LEA.email, membreId: "m-lea", oldCode: LEA.code, newCode: "NouveauCode88", code: cle })).json.ok, true);
});

test("ancien appareil : le mot de passe gardé est échangé contre une clé ; un faux est refusé et compté", async () => {
  const r = await appeler({ action: "echanger_code", email: LEA.email, code: LEA.code });
  assert.equal(r.json.ok, true); assert.match(r.json.cle, FORME);
  assert.equal(await voitLesActus(LEA.email, r.json.cle), true);
  assert.match((await appeler({ action: "echanger_code", email: ADMIN.email, code: ADMIN.code })).json.cle, FORME);
  for (let i = 0; i < 6; i++) assert.notEqual((await appeler({ action: "echanger_code", email: LEA.email, code: "faux" + i })).json.ok, true);
  const bloque = await appeler({ action: "echanger_code", email: LEA.email, code: LEA.code });
  assert.equal(bloque.status, 429); assert.equal(bloque.json.attendre, true, "le site réessaiera plus tard, sans rien effacer");
});

test("le site n'écrit plus jamais le mot de passe sur l'appareil", () => {
  for (const f of ["src/components/modals/MemberLoginModal.tsx", "src/app/admin/page.tsx", "src/components/MemberPanel.tsx", "src/components/TournoisInternes.tsx", "src/components/Site.tsx"]) {
    const s = lire(f);
    assert.ok(!/setItem\(\s*["']saccb_member_code/.test(s), f);
    assert.ok(!/memberCode:\s*(code|newCode|c)\b|adminCode:\s*(code|newCode|r\.isAdmin)/.test(s), f);
  }
  assert.match(lire("src/components/Site.tsx"), /rendreMotDePasse\(\)/);
});

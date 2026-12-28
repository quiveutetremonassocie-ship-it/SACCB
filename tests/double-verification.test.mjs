// 🔐 Double vérification exigée par le serveur, clé du PC de sauvegarde, essais ratés (fausses données, rien ne part).
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { demarrer, appeler, avancerHorloge, etat, mailsIntercepte, ENV } from "./outils/fauxServeur.mjs";
import { ADMIN, baseDeTest, chiffrer } from "./outils/donnees.mjs";
import { RACINE } from "./outils/compiler.mjs";

const PROPRIO = { email: "gabin.binay@gmail.com", code: "CodeProprio77" };
const J = 86_400_000;
const REFUS = /pas vérifié/;
const source = fs.readFileSync(path.join(RACINE, "supabase/functions/public-api/index.ts"), "utf8");

before(async () => { await demarrer(); });
beforeEach(() => {
  avancerHorloge(3_600_000); // les blocages du test précédent sont finis
  etat.base = { ...baseDeTest(), require2FA: true, adminEmails: [ADMIN.email, PROPRIO.email] };
  etat.base.adminCredentials.push({ email: PROPRIO.email, code: chiffrer(PROPRIO.code) });
  etat.appelsExterieurs = []; etat.fichiers = {}; etat.mailsReussis = true;
});

const connexion = (qui, plus = {}) => appeler({ action: "verify_membre", email: qui.email, code: qui.code, ...plus });
const codeDuMail = () => mailsIntercepte().map((m) => String(m.subject).match(/admin SACCB : (\d{6})/)?.[1]).filter(Boolean).at(-1);
/** Se connecte comme sur le site : mot de passe, code du mail, et renvoie la preuve de l'appareil */
async function verifier(qui) {
  assert.equal((await connexion(qui)).json.requires2FA, true);
  const r = await connexion(qui, { code2fa: codeDuMail() });
  assert.equal(r.json.ok, true, r.texte);
  assert.ok(r.json.trustToken);
  return r.json.trustToken;
}
const admin = (qui, action, plus = {}) => appeler({ action, email: qui.email, code: qui.code, adminEmail: qui.email, adminCode: qui.code, ...plus });
const sansVersion = (b) => { const { _rev, tfaTrusted, twoFAPending, securiteBlocages, ...r } = b; return JSON.stringify(r); };

test("un mot de passe admin volé ne donne accès à RIEN sans le code du mail : aucune des actions admin, même en parlant directement au serveur", async () => {
  const actions = [...new Set([...source.matchAll(/action === "([a-z_0-9]+)"/g)].map((m) => m[1]))].filter((a) => a.startsWith("admin_")
    || ["notify_membres", "notify_new_season", "notify_new_poll", "notify_engagement_open", "send_report_to_members", "send_backup_email", "sync_sheets", "clear_email_history", "delete_email_log", "send_confirmation", "send_welcome", "upload_image"].includes(a));
  assert.ok(actions.length > 50, String(actions.length));
  const avant = sansVersion(etat.base);
  for (const action of actions) for (const preuve of [undefined, "inventee", "x".repeat(300)]) {
    if (action === "admin_export_backup") continue; // (la sauvegarde du PC a son propre test)
    const r = await admin(PROPRIO, action, {
      trustToken: preuve, op: "creer", actif: true, membreId: "m-marie", targetEmail: "x@exemple.fr", confirmRestore: true, backupData: { membres: [] }, data: { ...structuredClone(etat.base), quota: 1 },
      fileData: "iVBORw0KGgo=", contentType: "image/png", newCode: "NouveauCode99", titre: "t", texte: "t",
    });
    assert.notEqual(r.json?.ok, true, `${action} : ${r.texte.slice(0, 200)}`);
    assert.ok(!/marie\.secrete|FACTURE-SECRETE|JOURNAL-SECRET/.test(r.texte), action);
  }
  assert.equal(sansVersion(etat.base), avant, "rien n'a changé dans la base");
  assert.deepEqual(mailsIntercepte(), [], "aucun mail");
});

test("aucune action du serveur n'est ouverte sans contrôle, sauf celles faites pour les visiteurs", () => {
  const VISITEURS = ["fetch_public", "track_view", "contact", "forgot_code", "reset_code_token", "prevenir_reouverture", "desabonner", "mark_paid",
    "interclub_get", "interclub_live", "cron_send_scheduled_drafts"]; // (inter-clubs : lien secret du club ; mark_paid ne fait que lire ; cron_send… ne fait plus rien)
  const s = source.replace(/\r\n/g, "\n");
  const actions = [...s.matchAll(/\n {2}if \(\(?action === "([^"]+)"[^\n]*/g)];
  assert.ok(actions.length > 90, String(actions.length));
  const vues = new Set(actions.flatMap((m) => [...m[0].matchAll(/action === "([^"]+)"/g)].map((x) => x[1])));
  const oubliees = [...s.matchAll(/action === "([^"]+)"/g)].map((m) => m[1]).filter((a) => !vues.has(a));
  assert.deepEqual(oubliees, [], "action écrite autrement : ce contrôle ne la voit pas");
  const ouvertes = actions.filter((m, i) => !VISITEURS.includes(m[1])
    && !/checkAdminAuth\(|refusAppareil\(|membreDeSession\(|findMembreOuAdmin\(|resolveTshirtMembre\(|verifyCode\(|CRON_SECRET|PRESENTATION_SECRET/.test(s.slice(m.index, actions[i + 1]?.index ?? s.length)));
  assert.deepEqual(ouvertes.map((m) => m[1]), []);
});

test("après le code du mail, l'admin marche ; la preuve vaut pour ce compte seulement", async () => {
  const preuve = await verifier(PROPRIO);
  assert.equal((await admin(PROPRIO, "admin_fetch", { trustToken: preuve })).json.ok, true);
  const r = await admin(PROPRIO, "admin_save", { trustToken: preuve, data: { ...structuredClone(etat.base), quota: 70 } });
  assert.equal(r.json.ok, true, r.texte);
  assert.equal(etat.base.quota, 70);
  assert.match((await admin(ADMIN, "admin_fetch", { trustToken: preuve })).json.reason, REFUS);
});

test("plusieurs appareils restent reconnus en même temps ; la base ne garde que des empreintes", async () => {
  const pc = await verifier(PROPRIO), tel = await verifier(PROPRIO);
  for (const p of [pc, tel]) assert.equal((await admin(PROPRIO, "admin_fetch", { trustToken: p })).json.ok, true);
  assert.ok(!JSON.stringify(etat.base).includes(pc));
  for (let i = 0; i < 9; i++) { avancerHorloge(16 * 60_000); await verifier(PROPRIO); }
  assert.equal(etat.base.tfaTrusted.length, 8, "8 appareils au plus, les plus anciens sortent");
});

test("la preuve dure 14 jours, et une session ouverte ne se coupe pas en plein travail", async () => {
  const preuve = await verifier(PROPRIO);
  avancerHorloge(13 * J);
  assert.equal((await connexion(PROPRIO, { trustToken: preuve })).json.ok, true, "pas de nouveau code avant 14 jours");
  avancerHorloge(1.2 * J);
  assert.equal((await connexion(PROPRIO, { trustToken: preuve })).json.requires2FA, true, "la connexion redemande un code");
  assert.equal((await admin(PROPRIO, "admin_fetch", { trustToken: preuve })).json.ok, true, "la session déjà ouverte continue");
  avancerHorloge(1 * J);
  assert.match((await admin(PROPRIO, "admin_fetch", { trustToken: preuve })).json.reason, REFUS);
});

test("les preuves, les codes en cours et la clé du PC ne sortent jamais (admin, sauvegardes, Google Sheets)", async () => {
  const preuve = await verifier(PROPRIO);
  await connexion(ADMIN); // un code en attente
  const { cle } = (await admin(PROPRIO, "admin_cle_pc", { op: "creer", trustToken: preuve })).json;
  const fuites = [etat.base.clePC.empreinte, etat.base.tfaTrusted[0].empreinte, etat.base.twoFAPending[0].codeHash, cle];
  const vue = await admin(PROPRIO, "admin_fetch", { trustToken: preuve });
  assert.deepEqual([vue.json.data.clePC.creee, vue.json.data.tfaTrusted, vue.json.data.twoFAPending], [true, undefined, undefined]);
  const export1 = await admin(PROPRIO, "admin_export_backup", { trustToken: preuve });
  for (const [nom, t] of [["admin", vue.texte], ["sauvegarde", export1.texte]]) for (const f of fuites) assert.ok(!t.includes(f), nom);
  const autre = await verifier(ADMIN);
  assert.equal((await admin(ADMIN, "admin_fetch", { trustToken: autre })).json.data.clePC, undefined, "les autres admins ne voient même pas ses dates");
});

test("enregistrer ou restaurer ne peut ni ajouter un appareil, ni couper la double vérification, ni se donner des droits", async () => {
  const preuve = await verifier(ADMIN);
  const pirate = { ...structuredClone(etat.base), tfaTrusted: [{ email: PROPRIO.email, token: "pirate", expires: Date.now() + J }], clePC: { empreinte: "x" } };
  assert.equal((await admin(ADMIN, "admin_save", { trustToken: preuve, data: pirate })).json.ok, true);
  assert.ok(!JSON.stringify([etat.base.tfaTrusted, etat.base.clePC ?? null]).includes("pirate"));
  assert.equal(etat.base.clePC, undefined);
  const coupe = await admin(ADMIN, "admin_save", { trustToken: preuve, data: { ...structuredClone(etat.base), require2FA: false } });
  assert.match(coupe.json.reason, /super-administrateur/);
  const compte = await admin(ADMIN, "admin_save", { trustToken: preuve, data: { ...structuredClone(etat.base), adminCredentials: [...etat.base.adminCredentials, { email: "pirate@exemple.fr", code: "UnLongMotDePasse" }] } });
  assert.match(compte.json.reason, /super-administrateur/);
  const r = await admin(ADMIN, "admin_import_backup", { trustToken: preuve, confirmRestore: true, backupData: { ...structuredClone(etat.base), require2FA: false, adminEmails: ["pirate@exemple.fr"], tfaTrusted: pirate.tfaTrusted } });
  assert.equal(r.json.ok, true, r.texte);
  assert.equal(etat.base.require2FA, true);
  assert.deepEqual(etat.base.adminEmails, [ADMIN.email, PROPRIO.email]);
  assert.ok(!JSON.stringify(etat.base).includes("pirate"));
});

test("un admin limité à certaines rubriques ne peut pas restaurer une sauvegarde", async () => {
  etat.base.adminEmails = [{ email: ADMIN.email, permissions: ["tournois"] }, PROPRIO.email];
  const r = await admin(ADMIN, "admin_import_backup", { trustToken: await verifier(ADMIN), confirmRestore: true, backupData: { membres: [] } });
  assert.equal(r.status, 403);
  assert.equal(etat.base.membres.length, 3);
});

test("le propriétaire peut couper la double vérification, et il en est averti", async () => {
  const r = await admin(PROPRIO, "admin_save", { trustToken: await verifier(PROPRIO), data: { ...structuredClone(etat.base), require2FA: false } });
  assert.equal(r.json.ok, true, r.texte);
  assert.equal(etat.base.require2FA, false);
  assert.equal((await admin(ADMIN, "admin_fetch")).json.ok, true);
});

test("changer le mot de passe d'un admin : impossible sans appareil vérifié, 10 caractères, et les autres appareils sont oubliés", async () => {
  const change = (plus) => appeler({ action: "change_code", email: PROPRIO.email, oldCode: PROPRIO.code, newCode: "TresLongNouveau1", ...plus });
  assert.match((await change()).json.reason, REFUS);
  const vieux = await verifier(PROPRIO), actuel = await verifier(PROPRIO);
  assert.match((await change({ trustToken: actuel, newCode: "Court9car" })).json.reason, /10 caractères/);
  assert.equal((await change({ trustToken: actuel })).json.ok, true);
  const nouveau = { email: PROPRIO.email, code: "TresLongNouveau1" };
  assert.equal((await admin(nouveau, "admin_fetch", { trustToken: actuel })).json.ok, true);
  assert.match((await admin(nouveau, "admin_fetch", { trustToken: vieux })).json.reason, REFUS);
});

test("code du mail : 5 essais, puis il ne vaut plus rien ; et si le mail ne part pas, l'écran le dit", async () => {
  await connexion(PROPRIO);
  const bon = codeDuMail(), faux = bon === "111111" ? "222222" : "111111";
  for (let i = 0; i < 4; i++) assert.match((await connexion(PROPRIO, { code2fa: faux })).json.reason, /incorrect/);
  assert.equal(etat.base.twoFAPending[0].essais, 4);
  await connexion(PROPRIO, { code2fa: faux });
  assert.deepEqual(etat.base.twoFAPending, []);
  avancerHorloge(3_600_000);
  etat.mailsReussis = false;
  assert.match((await connexion(PROPRIO)).json.reason, /n'est pas parti/);
});

// ─── Clé du PC ───

const exporter = (code, plus = {}, entetes = {}) => appeler({ action: "admin_export_backup", adminEmail: PROPRIO.email, adminCode: code, ...plus }, undefined, entetes);

test("PC de sauvegarde : l'ancienne méthode marche jusqu'à la première sauvegarde avec la clé, puis plus jamais", async (t) => {
  // (la date limite de l'ancienne méthode est le 10 janvier 2027 : ce test se place toujours avant)
  const ecart = Date.parse("2027-01-02T00:00:00Z") - Date.now();
  avancerHorloge(ecart); t.after(() => avancerHorloge(-ecart));
  // (retour en arrière : le blocage du test « 5 essais » serait encore devant nous)
  etat.base.require2FA = false; await admin(ADMIN, "admin_unlock_account", { targetEmail: PROPRIO.email }); etat.base.require2FA = true;
  assert.equal((await exporter(PROPRIO.code)).json?.ok, true, "le PC n'a pas encore sa clé : la sauvegarde de nuit n'est pas perdue");
  assert.match((await exporter(PROPRIO.code, {}, { origin: "https://saccb.fr" })).json.reason, REFUS, "depuis un navigateur : refusé");
  const { cle } = (await admin(PROPRIO, "admin_cle_pc", { op: "creer", trustToken: await verifier(PROPRIO) })).json;
  assert.match(cle, /^sauv_[\w-]{40,}$/);
  assert.equal((await exporter(PROPRIO.code)).json?.ok, true, "clé créée mais pas encore installée");
  etat.base.sauvegardePC = undefined;
  const r = await exporter(cle);
  assert.equal(r.json?.ok, true, r.texte.slice(0, 200));
  assert.equal(r.json.data.membres.length, 3);
  assert.ok(r.json.data.adminJournal, "sauvegarde complète, journal compris");
  assert.ok(etat.base.sauvegardePC && etat.base.clePC.utiliseeLe);
  assert.match((await exporter(PROPRIO.code)).json.reason, REFUS, "le mot de passe seul ne sert plus");
  // Nouvelle clé, ou clé supprimée : l'ancienne méthode ne se rouvre pas
  const preuve = await verifier(PROPRIO);
  const cle2 = (await admin(PROPRIO, "admin_cle_pc", { op: "creer", trustToken: preuve })).json.cle;
  assert.notEqual((await exporter(cle)).json?.ok, true, "l'ancienne clé ne marche plus");
  assert.match((await exporter(PROPRIO.code)).json.reason, REFUS);
  assert.equal((await exporter(cle2)).json?.ok, true);
  await admin(PROPRIO, "admin_cle_pc", { op: "supprimer", trustToken: preuve });
  assert.notEqual((await exporter(cle2)).json?.ok, true);
  assert.match((await exporter(PROPRIO.code)).json.reason, REFUS);
});

test("la clé du PC ne sert qu'à la sauvegarde, et seul le propriétaire peut en créer une", async () => {
  const { cle } = (await admin(PROPRIO, "admin_cle_pc", { op: "creer", trustToken: await verifier(PROPRIO) })).json;
  for (const action of ["admin_fetch", "admin_save", "admin_import_backup", "admin_cle_pc", "verify_membre"]) {
    assert.notEqual((await admin({ email: PROPRIO.email, code: cle }, action, { op: "creer", data: { membres: [] } })).json?.ok, true, action);
    avancerHorloge(3_600_000);
  }
  assert.equal((await admin(ADMIN, "admin_cle_pc", { op: "creer", trustToken: await verifier(ADMIN) })).status, 403);
});

test("l'ancienne méthode du PC se ferme toute seule à la date prévue", async () => {
  const fin = Date.parse(source.match(/FIN_SAUVEGARDE_SANS_CLE = Date\.parse\("([^"]+)"\)/)[1]);
  if (Date.now() < fin) avancerHorloge(fin - Date.now() + 1000);
  assert.match((await exporter(PROPRIO.code)).json.reason, REFUS);
});

// ─── Essais ratés, mots de passe ───

test("5 mots de passe admin faux : bloqué partout, même avec le bon, et le blocage est retenu si le serveur redémarre", async () => {
  etat.base.require2FA = false;
  for (let i = 0; i < 5; i++) await admin({ email: PROPRIO.email, code: "faux" + i }, "admin_fetch");
  for (const action of ["admin_fetch", "admin_save", "admin_drafts_list", "verify_membre", "upload_image"]) {
    assert.notEqual((await admin(PROPRIO, action, { data: { membres: [] }, fileData: "iVBORw0KGgo=", contentType: "image/png" })).json?.ok, true, action);
  }
  const range = JSON.parse(new TextDecoder().decode(etat.fichiers.serveur["securite/echecs.json"]));
  assert.ok(range[PROPRIO.email].lockUntil > Date.now());
});

test("un compte bloqué par un autre exemplaire du serveur est bloqué ici aussi ; l'admin peut le débloquer", async () => {
  etat.base.require2FA = false;
  etat.fichiers.serveur = { "securite/echecs.json": new TextEncoder().encode(JSON.stringify({ "marie.secrete@exemple.fr": { fails: 5, lockUntil: Date.now() + 600_000, firstFail: Date.now() } })) };
  const marie = () => appeler({ action: "member_contact", email: "marie.secrete@exemple.fr", code: "CodeMarieXy", membreId: "m-marie" });
  assert.notEqual((await marie()).json?.ok, true);
  assert.deepEqual((await admin(ADMIN, "admin_list_locked_accounts")).json.locked.map((l) => l.email), ["marie.secrete@exemple.fr"]);
  await admin(ADMIN, "admin_unlock_account", { targetEmail: "marie.secrete@exemple.fr" });
  assert.equal((await marie()).json?.ok, true);
  assert.ok(!new TextDecoder().decode(etat.fichiers.serveur["securite/echecs.json"]).includes("marie"));
});

test("nouveaux mots de passe : 8 caractères ; les anciens plus courts marchent toujours, y compris pour renouveler", async () => {
  etat.base.validationInscriptions = false;
  const inscrire = (nom, email, code) => appeler({ action: "add_membre", conditionsAcceptees: true, nom, email, tel: "0633445566", type: "Adulte", paymentMethod: "virement", code });
  assert.match((await inscrire("Nina Nouvelle", "nina.n@exemple.fr", "Court7c")).json.reason, /8 caractères/);
  assert.equal((await inscrire("Nina Nouvelle", "nina.n@exemple.fr", "AssezLong8")).json.ok, true);
  etat.base.membres[2].code = chiffrer("P4ul"); // un ancien mot de passe de 4 caractères
  assert.equal((await appeler({ action: "verify_membre", email: "paul.attente@exemple.fr", code: "P4ul" })).json.ok, true);
  const renouvelle = await inscrire("Paul Attente", "paul.attente@exemple.fr", "P4ul");
  assert.equal(renouvelle.json.ok, true, renouvelle.texte);
  const change = await appeler({ action: "change_code", email: "marie.secrete@exemple.fr", oldCode: "CodeMarieXy", newCode: "Petit7c" });
  assert.match(change.json.reason, /8 caractères/);
});

// ─── Code provisoire donné par le bureau ───

test("code provisoire : demandé à CHAQUE connexion tant qu'il n'est pas changé, même après un enregistrement admin ; ensuite plus jamais", async () => {
  const preuve = { trustToken: await verifier(ADMIN) };
  const ecranOuvertAvant = (await admin(ADMIN, "admin_fetch", preuve)).json.data;
  const { id, email } = etat.base.membres.find((m) => m.email === "marie.secrete@exemple.fr");
  assert.equal((await connexion({ email, code: "CodeMarieXy" })).json.codeJustReset, false, "connexion normale : rien à changer");
  assert.equal((await admin(ADMIN, "admin_reset_code", { ...preuve, membreId: id })).json.ok, true);
  const html = mailsIntercepte().map((m) => m.htmlContent ?? m.html).at(-1);
  assert.match(html, /Il est provisoire : à votre prochaine connexion, vous choisirez votre propre code/);
  const provisoire = html.match(/>(\d{6})</)[1];
  const marie = { email, code: provisoire };
  assert.equal((await connexion(marie)).json.codeJustReset, true);
  assert.equal((await connexion(marie)).json.codeJustReset, true, "fenêtre fermée sans changer : redemandé");
  // Un admin enregistre depuis un écran ouvert avant la réinitialisation (avec, puis sans, la version de départ)
  for (const base of [ecranOuvertAvant, undefined]) {
    const r = await admin(ADMIN, "admin_save", { ...preuve, base, data: { ...structuredClone(ecranOuvertAvant), quota: 71 } });
    assert.equal(r.json.ok, true, r.texte);
    assert.equal((await connexion(marie)).json.codeJustReset, true, "la marque reste");
  }
  assert.match((await appeler({ action: "change_code", email, oldCode: provisoire, newCode: "123456" })).json.reason, /8 caractères/);
  assert.equal((await connexion(marie)).json.codeJustReset, true, "changement refusé : toujours provisoire");
  assert.equal((await appeler({ action: "change_code", email, oldCode: provisoire, newCode: "VolantBleu8" })).json.ok, true);
  assert.equal((await connexion({ email, code: "VolantBleu8" })).json.codeJustReset, false);
  assert.equal((await connexion(marie)).json.ok, false, "le code provisoire ne marche plus");
});

test("code provisoire : un adhérent ajouté à la main doit aussi choisir le sien, avec ou sans mail de bienvenue", async () => {
  const preuve = { trustToken: await verifier(ADMIN) };
  const base = (await admin(ADMIN, "admin_fetch", preuve)).json.data;
  const nouvelle = { id: "m-ajoutee", nom: "Alix Ajout", email: "alix@exemple.fr", tel: "0600000009", type: "Adulte", paymentMethod: "virement", code: "734512", ok: true, newsOptIn: false };
  assert.equal((await admin(ADMIN, "admin_save", { ...preuve, base, data: { ...structuredClone(base), membres: [...base.membres, nouvelle] } })).json.ok, true);
  assert.equal((await connexion({ email: "alix@exemple.fr", code: "734512" })).json.codeJustReset, true, "code donné de vive voix");
  assert.ok(etat.base.membres.filter((m) => m.id !== "m-ajoutee").every((m) => m.codeJustReset === undefined), "les autres ne sont pas touchés");
  assert.equal((await admin(ADMIN, "send_welcome", { ...preuve, membreId: "m-ajoutee" })).json.ok, true);
  const html = mailsIntercepte().map((m) => m.htmlContent ?? m.html).at(-1);
  assert.match(html, /Choisissez votre propre code \(8 caractères ou plus\)/);
  const alix = { email: "alix@exemple.fr", code: html.match(/letter-spacing: 8px[^>]*>(\d{6})</)[1] };
  assert.equal((await connexion(alix)).json.codeJustReset, true, "code du mail de bienvenue");
  assert.equal((await appeler({ action: "change_code", email: alix.email, oldCode: alix.code, newCode: "MonVolant27" })).json.ok, true);
  assert.equal((await connexion({ email: alix.email, code: "MonVolant27" })).json.codeJustReset, false);
});

test("code provisoire : « Code oublié » le remplace aussi, et un admin n'est jamais bloqué par cette étape", async () => {
  const marie = etat.base.membres.find((m) => m.email === "marie.secrete@exemple.fr");
  marie.codeJustReset = true;
  await appeler({ action: "forgot_code", email: marie.email });
  const jeton = mailsIntercepte().at(-1).html.match(/reset=([0-9a-f]{64})/)[1];
  assert.equal((await appeler({ action: "reset_code_token", token: jeton, newCode: "NouveauMdp8" })).json.ok, true);
  assert.equal((await connexion({ email: marie.email, code: "NouveauMdp8" })).json.codeJustReset, false);
  Object.assign(etat.base.membres[2], { codeJustReset: true, code: chiffrer("CodePaul") });
  etat.base.adminEmails.push(etat.base.membres[2].email);
  etat.base.require2FA = false;
  const paul = (await connexion({ email: etat.base.membres[2].email, code: "CodePaul" })).json;
  assert.deepEqual([paul.ok, paul.isAdmin, paul.codeJustReset], [true, true, false]);
});

// ─── Personne ne peut deviner si une adresse est inscrite ───

test("code oublié : le mail part PENDANT la demande, même si le travail après la réponse est coupé ; et la durée est la même pour tous", async () => {
  const retenir = globalThis.EdgeRuntime.waitUntil;
  globalThis.EdgeRuntime.waitUntil = () => {}; // rien n'est garanti après la réponse
  ENV.ATTENTE_CODE_OUBLIE_MS = "1000"; // (marges larges : la machine de GitHub est parfois très lente)
  try {
    for (const [email, mails] of [["personne@exemple.fr", 0], ["marie.secrete@exemple.fr", 1]]) {
      const t = performance.now();
      assert.equal((await appeler({ action: "forgot_code", email })).texte, '{"ok":true}');
      const d = performance.now() - t;
      assert.ok(d >= 995 && d < 6000, `${email} : ${d}`);
      assert.equal(mailsIntercepte().length, mails, email);
    }
  } finally { globalThis.EdgeRuntime.waitUntil = retenir; ENV.ATTENTE_CODE_OUBLIE_MS = "0"; }
  assert.match(source, /ATTENTE_CODE_OUBLIE_MS"\) \?\? 2500/);
});

test("code oublié : même réponse et même trace publique que l'adresse soit inscrite ou non, même avec un service de mail très lent", async () => {
  const retenir = globalThis.EdgeRuntime.waitUntil;
  const demander = async (email) => {
    const apres = [], avant = etat.base._rev || 0;
    globalThis.EdgeRuntime.waitUntil = (p) => apres.push(p);
    let ouvrir; const porte = new Promise((r) => { ouvrir = r; });
    etat.externe = async () => { await porte; return null; }; // un service de mail très lent
    try {
      const r = await appeler({ action: "forgot_code", email });
      ouvrir(); // la réponse est arrivée AVANT que le service de mail réponde (sinon on resterait bloqué à la ligne du dessus)
      await Promise.all(apres);
      return { reponse: r.texte, status: r.status, ecritures: etat.base._rev - avant };
    } finally { globalThis.EdgeRuntime.waitUntil = retenir; etat.externe = null; }
  };
  // On compare seulement ce qu'un visiteur peut voir. Savoir si le mail part juste avant ou juste après la réponse dépend
  // de la vitesse de la machine : ça a bloqué une mise en ligne pour rien le 2026-12-23.
  const inconnue = await demander("personne@exemple.fr");
  assert.equal(mailsIntercepte().length, 0);
  const inscrite = await demander("marie.secrete@exemple.fr");
  assert.deepEqual(inscrite, inconnue);
  assert.deepEqual([inscrite.reponse, inscrite.ecritures], ['{"ok":true}', 1]);
  assert.equal(mailsIntercepte().length, 1, "le mail part bien");
  assert.match(mailsIntercepte()[0].html, /8 caractères ou plus/);
  assert.match(mailsIntercepte()[0].subject, /SACCB \(\d{2}:\d{2}\)$/, "objet différent à chaque demande (Gmail cacherait le bouton)");
  assert.equal(etat.base.emailHistory.at(-1).type, "code_forgot");
  const jeton = mailsIntercepte()[0].html.match(/\?reset=([0-9a-f]{64})/)[1];
  assert.equal((await appeler({ action: "reset_code_token", token: jeton, newCode: "NouveauMdp8" })).json.ok, true, "et son lien marche");
});

test("mauvais mot de passe : refusé au bout du même temps, adresse inscrite ou non ; une bonne connexion n'attend pas", async () => {
  const duree = async (email, code) => { const t = performance.now(); const r = await appeler({ action: "verify_membre", email, code }); return [performance.now() - t, r.json]; };
  ENV.REFUS_MS = "2000";
  try {
    const [inconnue, a] = await duree("personne@exemple.fr", "faux12345");
    const [inscrite, b] = await duree("marie.secrete@exemple.fr", "faux12345");
    assert.deepEqual(a, b);
    for (const d of [inconnue, inscrite]) assert.ok(d >= 1995 && d < 8000, String(d));
    const [bonne, c] = await duree("marie.secrete@exemple.fr", "CodeMarieXy");
    assert.equal(c.ok, true);
    assert.ok(bonne < 1995, String(bonne));
  } finally { ENV.REFUS_MS = "0"; }
  assert.match(source, /REFUS_MS"\) \?\? 600/);
});

test("vérifier une session ne dit pas quelles adresses sont celles d'un admin", async () => {
  const voir = async (email, membreId) => (await appeler({ action: "check_session", email, membreId })).texte;
  for (const id of ["m-invente", (e) => `admin-${e}`]) {
    const reponses = await Promise.all([PROPRIO.email, ADMIN.email, "marie.secrete@exemple.fr", "personne@exemple.fr"].map((e) => voir(e, typeof id === "string" ? id : id(e))));
    assert.equal(new Set(reponses).size, 1, reponses.join(" "));
  }
});

test("Google Sheets ne reçoit ni mots de passe, ni accès admin, ni journal", () => {
  assert.equal((source.match(/fetch\(sheetsWebhook(Sync)?, \{/g) || []).length, (source.match(/JSON\.stringify\(pourSheets\(/g) || []).length);
});

// ─── 📱 Téléphone de confiance (propriétaire) ───
const IPHONE = { "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)" };
const codeTel = () => mailsIntercepte().map((m) => String(m.subject).match(/téléphone de confiance : (\d{6})/)?.[1]).filter(Boolean).at(-1);
const tel = (preuve, op, plus = {}, qui = PROPRIO) => appeler({ action: "admin_tel_confiance", email: qui.email, code: qui.code, trustToken: preuve, op, ...plus }, undefined, IPHONE);
/** Se connecte, et dit quels mails de connexion sont partis */
async function mailsDeConnexion(trustToken, telConfiance, entetes = IPHONE) {
  etat.appelsExterieurs = [];
  const r = await appeler({ action: "verify_membre", email: PROPRIO.email, code: PROPRIO.code, trustToken, telConfiance }, undefined, entetes);
  assert.equal(r.json.ok, true, r.texte);
  return mailsIntercepte().map((m) => String(m.subject)).filter((x) => /Connexion à ton compte|mail du mois/.test(x));
}

test("téléphone de confiance : choisi avec un code reçu par mail, puis un seul mail par mois ; les autres appareils préviennent toujours", async () => {
  let preuve = await verifier(PROPRIO);
  assert.equal((await mailsDeConnexion(preuve)).length, 1, "avant : un mail à chaque connexion");
  assert.equal((await tel(preuve, "demander")).json.ok, true);
  const envoye = mailsIntercepte().at(-1);
  assert.ok(JSON.stringify(envoye).includes(PROPRIO.email) && !JSON.stringify(envoye).includes(ADMIN.email));
  const code = codeTel();
  assert.ok(!JSON.stringify(etat.base).includes(code), "le code n'est jamais écrit dans la base");
  const fait = (await tel(preuve, "valider", { codeMail: code })).json;
  assert.equal(fait.tel.nom, "iPhone");
  assert.ok(!JSON.stringify(etat.base).includes(fait.preuve), "la base ne garde que l'empreinte");
  assert.equal((await tel(preuve, "valider", { codeMail: code })).json.ok, false, "le code ne sert qu'une fois");
  assert.ok(etat.base.adminJournal[0].actions[0].includes("Téléphone de confiance choisi : iPhone"));

  for (let i = 0; i < 4; i++) { avancerHorloge(3 * J); assert.deepEqual(await mailsDeConnexion(preuve, fait.preuve), [], "aucun mail depuis ce téléphone"); }
  assert.equal((await mailsDeConnexion(preuve, "x".repeat(43), {})).length, 1, "une fausse preuve ne fait pas taire le mail");
  assert.equal((await mailsDeConnexion(preuve, undefined, { "user-agent": "Ordinateur" })).length, 1, "un autre appareil prévient tout de suite");
  avancerHorloge(17 * J);
  preuve = await verifier(PROPRIO); // (la double vérification, elle, revient toutes les deux semaines comme avant)
  avancerHorloge(2 * J);
  assert.deepEqual(await mailsDeConnexion(preuve, fait.preuve), ["📱 Ton iPhone de confiance : le mail du mois"]);
  assert.match(JSON.stringify(mailsIntercepte()), /s'est connecté 5 fois/);
  assert.deepEqual(await mailsDeConnexion(preuve, fait.preuve), [], "puis plus rien pendant un mois");
  assert.ok(etat.base.adminLoginLog.length >= 8, "le journal garde toutes les connexions");
});

test("téléphone de confiance : il n'ouvre aucun accès, reste privé, et se change ou s'enlève", async () => {
  const preuve = await verifier(PROPRIO);
  // Le mauvais code : cinq essais, puis il en faut un nouveau
  await tel(preuve, "demander");
  const bon = codeTel(), faux = bon === "111111" ? "222222" : "111111";
  for (let i = 0; i < 5; i++) assert.equal((await tel(preuve, "valider", { codeMail: faux })).json.ok, false);
  assert.equal((await tel(preuve, "valider", { codeMail: bon })).json.ok, false, "après cinq essais, même le bon ne marche plus");
  // Dix minutes, pas plus ; et un code de connexion ne marche pas à la place
  await tel(preuve, "demander");
  const vieux = codeTel(); avancerHorloge(11 * 60_000);
  assert.equal((await tel(preuve, "valider", { codeMail: vieux })).json.ok, false);
  await appeler({ action: "admin_tel_confiance", email: PROPRIO.email, code: PROPRIO.code, trustToken: preuve, op: "demander" }, undefined, { "user-agent": "Mozilla/5.0 (Linux; Android 15)" });
  assert.match(JSON.stringify(mailsIntercepte().at(-1)), /choisir ce téléphone Android comme/);
  await connexion(PROPRIO);
  assert.equal((await tel(preuve, "valider", { codeMail: codeDuMail() })).json.ok, false);
  assert.equal(etat.base.telConfiance, undefined);

  await tel(preuve, "demander");
  const premier = (await tel(preuve, "valider", { codeMail: codeTel() })).json;
  // La preuve du téléphone ne remplace ni le mot de passe, ni le code par mail
  assert.equal((await connexion(PROPRIO, { telConfiance: premier.preuve })).json.requires2FA, true);
  assert.equal((await appeler({ action: "verify_membre", email: PROPRIO.email, code: "mauvais", telConfiance: premier.preuve })).json.ok, false);
  assert.match((await admin(PROPRIO, "admin_fetch", { trustToken: premier.preuve })).json.reason, REFUS);
  // Personne d'autre ne le voit ni ne le change
  const sien = await verifier(ADMIN);
  assert.equal((await tel(sien, "demander", {}, ADMIN)).status, 403);
  assert.equal((await tel(sien, "enlever", {}, ADMIN)).status, 403);
  const vueAutre = (await admin(ADMIN, "admin_fetch", { trustToken: sien })).json.data;
  assert.equal(vueAutre.telConfiance, undefined);
  await admin(ADMIN, "admin_save", { trustToken: sien, base: vueAutre, data: { ...structuredClone(vueAutre), quota: 72, telConfiance: { empreinte: "x" } } });
  assert.equal(etat.base.quota, 72);
  assert.equal(etat.base.telConfiance.id, premier.tel.id);
  assert.deepEqual((await admin(PROPRIO, "admin_fetch", { trustToken: preuve })).json.data.telConfiance, premier.tel);
  assert.ok(!(await admin(PROPRIO, "admin_export_backup", { trustToken: preuve })).texte.includes(etat.base.telConfiance.empreinte));
  // Nouveau téléphone : l'ancien envoie de nouveau un mail
  await tel(preuve, "demander");
  const second = (await tel(preuve, "valider", { codeMail: codeTel() })).json;
  assert.ok(etat.base.adminJournal[0].actions[0].includes("changé"));
  assert.equal((await mailsDeConnexion(preuve, premier.preuve)).length, 1);
  assert.deepEqual(await mailsDeConnexion(preuve, second.preuve), []);
  // Enlevé : tout redevient comme avant
  await tel(preuve, "enlever");
  assert.equal(etat.base.telConfiance, undefined);
  avancerHorloge(6 * 60_000);
  assert.equal((await mailsDeConnexion(preuve, second.preuve)).length, 1);
});

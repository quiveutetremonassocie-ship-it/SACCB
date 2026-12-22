// 📬 Tests des mails : aucun ne doit ressembler à un spam (fausses données, rien ne part).
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import ts from "typescript";
import { demarrer, appeler, etat, mailsIntercepte } from "./outils/fauxServeur.mjs";
import { tousLesMails } from "./outils/tousLesMails.mjs";
import { RACINE } from "./outils/compiler.mjs";
import { ADMIN, baseDeTest } from "./outils/donnees.mjs";

const PROPRIO = "gabin.binay@gmail.com";
const ADM = { adminEmail: ADMIN.email, adminCode: ADMIN.code };
const CRON = { secret: "secret-taches-test" };
let serveur, tous;
before(async () => { serveur = await demarrer(); tous = await tousLesMails(); });
beforeEach(() => { etat.base = baseDeTest(); etat.ecritures = 0; etat.appelsExterieurs = []; etat.fichiers = {}; etat.mailsReussis = true; etat.externe = null; });

const recus = () => mailsIntercepte().map((c) => (typeof c === "string" ? JSON.parse(c) : c));
const jour = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

test("chaque mail du site part, et l'action qui l'envoie va jusqu'au bout", () => {
  assert.ok(tous.length >= 50, `${tous.length} mails`);
  assert.deepEqual(tous.filter((m) => m.manquant).map((m) => m.nom), [], "mails qui ne partent plus");
  assert.deepEqual(tous.filter((m) => m.reponse?.json?.ok === false && m.nom !== "code de connexion").map((m) => `${m.nom} : ${m.reponse.json.reason}`), [], "actions en erreur");
});

test("chaque mail est complet : vraie page HTML, version texte, rien d'illisible ni d'invisible", () => {
  for (const m of tous) {
    assert.match(m.html, /^<!DOCTYPE html>\n<html lang="fr">[\s\S]*<title>[^<]+<\/title>[\s\S]*<\/html>$/, `${m.nom} : page HTML`);
    assert.ok(m.texte.trim().length > 30, `${m.nom} : version texte`);
    assert.ok(!/<\/?(p|div|br|a|strong|table)\b/i.test(m.texte), `${m.nom} : pas de balise dans la version texte`);
    assert.ok(!/undefined|NaN|\[object|\{\{/.test(m.sujet + m.html + m.texte), `${m.nom} : pas de texte cassé`);
    assert.ok(!/background:\s*linear-gradient/i.test(m.html), `${m.nom} : une couleur unie sous le dégradé (Outlook)`);
    assert.ok(!/font-size:\s*([0-9]|10)px/.test(m.html), `${m.nom} : pas de texte minuscule`);
    assert.ok(!/href="https?:[^"]*(@|%40)/.test(m.html), `${m.nom} : pas d'adresse mail dans un lien`);
    assert.ok(!/gap:[^>]*>\s*<img/.test(m.html), `${m.nom} : Gmail ignore « gap » (logo collé au texte), mettre une marge à l'image`);
  }
});

test("aucun mail aux adhérents ne crie « URGENT » ou « dernière chance »", () => {
  for (const m of tous.filter((x) => !x.bureau)) assert.ok(!/URGENT|🚨|dernière chance/i.test(m.sujet + m.texte), `${m.nom} : ${m.sujet}`);
});

test("les objets gardent leurs petits emojis (souhait du bureau), sans ✅ : à côté du nom de l'expéditeur, il imite un compte vérifié", () => {
  const sujets = tous.filter((m) => !m.bureau).map((m) => m.sujet);
  for (const debut of ["📝 Votre inscription", "📝 Votre renouvellement", "🏸 Votre paiement", "🎉 Votre paiement", "🎉 Bienvenue", "💬 Le bureau a répondu", "🔑 Réinitialiser", "🔑 Votre code", "💳 ", "⏰ Sacha, pensez", "📢 Sacha, votre adhésion", "⏰ Sacha, votre adhésion", "🎉 Tarif", "📌 Important"])
    assert.ok(sujets.some((s) => s.startsWith(debut)), `plus d'objet « ${debut}… »`);
  assert.deepEqual(sujets.filter((s) => s.includes("✅")), []);
});

test("se désabonner : lien personnel dans l'en-tête de chaque mail, et visible en bas des nouvelles du club seulement", () => {
  for (const m of tous.filter((x) => !x.bureau && !x.parResend)) {
    assert.match(m.entetes["List-Unsubscribe"], /^<http[^>]+\?desabonner=[\w-]{20,}>, <mailto:/, `${m.nom} : en-tête`);
    assert.equal(m.entetes["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click", m.nom);
    const lien = /https:\/\/saccb\.fr\/desabonnement\/\?t=[\w-]{20,}/;
    assert.equal(lien.test(m.html) && lien.test(m.texte), m.groupe, `${m.nom} : lien visible = ${m.groupe}`);
  }
});

test("Resend (secours) : pas de bouton « se désabonner » sur un mail personnel, mais présent sur les nouvelles du club", async () => {
  etat.mailsReussis = false; // le faux Brevo est en panne → Resend
  const versResend = () => etat.appelsExterieurs.filter((a) => a.url.includes("resend.com")).map((a) => a.corps);
  await appeler({ action: "forgot_code", email: "paul.attente@exemple.fr" });
  assert.equal(versResend().length, 1);
  assert.equal(versResend()[0].headers, undefined);
  assert.match(versResend()[0].html, /^<!DOCTYPE html>/);
  etat.appelsExterieurs = [];
  await appeler({ action: "notify_new_poll", ...ADM, pollId: "p1" });
  assert.match(versResend()[0].headers["List-Unsubscribe"], /desabonner=/);
});

test("code oublié : par Resend d'abord (Brevo remplacerait le lien par le sien), et par Brevo si Resend est en panne", async () => {
  const services = () => etat.appelsExterieurs.map((a) => new URL(a.url).hostname);
  const demander = () => appeler({ action: "forgot_code", email: ADMIN.email });
  assert.deepEqual(tous.filter((m) => m.parResend).map((m) => m.nom), ["code oublié"], "les autres mails partent par Brevo");
  etat.mailsReussis = true;
  await demander();
  assert.deepEqual(services(), ["api.resend.com"]);
  assert.match(recus()[0].html, /href="https:\/\/saccb\.fr\/\?reset=[0-9a-f]{64}"/);
  etat.appelsExterieurs = [];
  etat.externe = (url) => (url.includes("resend.com") ? new Response("{}", { status: 429 }) : null);
  await demander();
  assert.deepEqual(services(), ["api.resend.com", "api.brevo.com"]);
});

test("version texte : un texte tapé par quelqu'un ne peut pas la faire planter", () => {
  const t = serveur.texteDepuisHtml;
  assert.equal(t("a &#999999999; &#x110000; &inconnu; &amp;lt; &#233; &euro;"), "a &#999999999; &#x110000; &inconnu; &lt; é €");
  assert.equal(t(`<p>Un</p><p>Deux<br/>Trois</p><ul><li>x</li></ul><a href="https://saccb.fr/a?b=1&amp;c=2">Voir →</a><table><tr><td>Nom</td><td>Zoé</td></tr></table>`),
    "Un\n\nDeux\nTrois\n\n- x\n\nVoir : https://saccb.fr/a?b=1&c=2\n\nNom Zoé");
  assert.equal(t(`<div style="white-space: pre-wrap;">Ligne 1\nLigne 2</div>`), "Ligne 1\nLigne 2");
  assert.equal(t(""), "");
});

test("nouvelle saison : l'envoi va au bout (avant, le serveur plantait après le dernier mail) et reste noté dans l'historique", async () => {
  const r = await appeler({ action: "notify_new_season", ...ADM });
  assert.equal(r.json?.ok, true, r.texte);
  assert.equal(recus().length, 3);
  assert.equal(etat.base.emailHistory.at(-1)?.subject ?? etat.base.emailHistory[0].subject, "Nouvelle saison 2026–2027");
});

test("aucune variable inconnue dans le serveur (une seule suffit à le faire planter en pleine action)", () => {
  const f = path.join(RACINE, "supabase/functions/public-api/index.ts");
  const prog = ts.createProgram([f], { noEmit: true, skipLibCheck: true, noResolve: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"], types: [] });
  const src = prog.getSourceFile(f);
  const inconnues = prog.getSemanticDiagnostics(src)
    .filter((d) => [2304, 2552, 18004].includes(d.code))
    .map((d) => `ligne ${src.getLineAndCharacterOfPosition(d.start).line + 1} : ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`)
    .filter((t) => !t.includes("'Deno'"));
  assert.deepEqual(inconnues, []);
});

test("dates des mails : lisibles, avec « 1er » le premier du mois", async () => {
  etat.base.config_tournois = [{ id: "t1", name: "Tournoi", date: "12 octobre 2027", dateLimit: "2027-10-01", type: "Mixte" }];
  await appeler({ action: "notify_membres", ...ADM, tournoiId: "t1", tournoiName: "Tournoi" });
  assert.match(recus()[0].textContent, /Date limite d'inscription : 1er octobre 2027/);
});

// ─── Code oublié ───

test("code oublié : le lien ne contient pas l'adresse, marche une seule fois, et les anciens liens marchent encore", async () => {
  const marie = () => etat.base.membres.find((m) => m.id === "m-marie");
  const demander = async () => {
    etat.appelsExterieurs = [];
    await appeler({ action: "forgot_code", email: "marie.secrete@exemple.fr" });
    const [m] = recus();
    assert.ok(!/marie\.secrete/.test(m.html + m.text), "l'adresse n'est pas dans le mail");
    return m.text.match(/\?reset=([0-9a-f]{64})(?=\s)/)[1];
  };
  const choisir = (x) => appeler({ action: "reset_code_token", ...x });
  const jeton = await demander();
  // Refusés : jeton faux, code trop simple (le lien reste valable), adresse de quelqu'un d'autre
  assert.notEqual((await choisir({ token: "a".repeat(64), newCode: "Badminton27" })).json?.ok, true);
  assert.notEqual((await choisir({ token: "", newCode: "Badminton27" })).json?.ok, true);
  assert.notEqual((await choisir({ token: jeton, newCode: "1234" })).json?.ok, true);
  assert.notEqual((await choisir({ token: jeton, email: "paul.attente@exemple.fr", newCode: "Badminton27" })).json?.ok, true);
  // Le jeton seul suffit
  const ok = await choisir({ token: jeton, newCode: "Badminton27" });
  assert.equal(ok.json?.ok, true, ok.texte);
  assert.equal(marie().resetTokenHash, undefined);
  assert.equal((await appeler({ action: "verify_membre", email: "marie.secrete@exemple.fr", code: "Badminton27" })).json?.ok, true);
  assert.notEqual((await choisir({ token: jeton, newCode: "Badminton28" })).json?.ok, true, "une seule fois");
  // Lien d'avant (avec l'adresse)
  const ancien = await demander();
  assert.equal((await choisir({ token: ancien, email: "Marie.Secrete@exemple.fr", newCode: "Badminton29" })).json?.ok, true);
  // Lien de plus d'une heure
  const vieux = await demander();
  marie().resetTokenExpires = Date.now() - 1000;
  assert.notEqual((await choisir({ token: vieux, newCode: "Badminton30" })).json?.ok, true, "expiré");
});

// ─── T-shirt arrivé ───

test("t-shirt arrivé : le mail contient le bon de retrait, sans montant", () => {
  const m = tous.find((x) => x.nom === "t-shirt arrivé");
  for (const attendu of ["arrivé chez Intersport Montivilliers", "BON DE RETRAIT", "Nom : Camille Test", "Taille : M", "Coupe : Femme", "Couleur : Bleu", "« CAMILLE »", "Payé le : 02/12/2026"]) {
    assert.ok(m.texte.includes(attendu), `le mail contient « ${attendu} »`);
  }
  assert.match(m.html, /Bon de retrait/);
  assert.ok(!/15 ?€/.test(m.texte + m.html), "pas de montant");
});

test("t-shirt arrivé : une commande cochée « payée » sans date ne montre pas de fausse date", async () => {
  etat.base.tshirtOrders = [{ id: "ts1", membreId: "m-marie", prenom: "Marie", nom: "Secrète", taille: "M", sexe: "F", createdAt: "2026-11-01T00:00:00Z", paid: true }];
  const r = await appeler({ action: "admin_tshirt_arrivee", ...ADM });
  assert.equal(r.json?.sent, 1, r.texte);
  assert.ok(!recus()[0].textContent.includes("Payé le"));
});

// ─── Date limite d'inscription ───

test("date limite : le dernier jour compte, personne n'est retiré avant le lendemain", async () => {
  etat.base.insc_close_date = jour(0);
  const r = await appeler({ action: "cleanup_expired", ...CRON });
  assert.equal(r.json?.ok, true, r.texte);
  assert.ok(etat.base.membres.some((m) => m.id === "m-paul"), "le jour J, on peut encore payer");
  etat.base.insc_close_date = jour(-1);
  await appeler({ action: "cleanup_expired", ...CRON });
  assert.ok(!etat.base.membres.some((m) => m.id === "m-paul"));
  assert.ok(etat.base.formerMembers.some((m) => m.email === "paul.attente@exemple.fr"), "sa fiche est gardée dans les anciens adhérents");
});

// ─── Mails de test ───

test("mails de test : seulement avec le secret, seulement au propriétaire, sans rien écrire dans la base", async () => {
  const mails = [
    { sujet: "Essai Brevo", html: "<p>Bonjour</p>", texte: "Bonjour", to: ["quelquun@exemple.fr"], a: "quelquun@exemple.fr" },
    { sujet: "Essai Resend", html: "<p>Bonjour</p>", texte: "Bonjour {{lien_desabonnement}}", resend: true },
  ];
  assert.equal((await appeler({ action: "mails_de_test", mails })).status, 401);
  assert.equal((await appeler({ action: "mails_de_test", mails, ...ADM })).status, 401);
  assert.deepEqual(etat.appelsExterieurs, []);
  etat.externe = (url) => url.includes("resend.com") ? new Response("{}", { status: 200 })
    : url.includes("blockedContacts") ? new Response(JSON.stringify({ count: 1, contacts: [{ email: "bloque@exemple.fr", reason: { code: "hardBounce" }, blockedAt: "2026-12-01T10:00:00Z" }] }), { status: 200 }) : null;
  const r = await appeler({ action: "mails_de_test", mails, to: "quelquun@exemple.fr", bloques: true, ...CRON });
  assert.deepEqual(r.json, { ok: true, statuts: [201, 200], bloques: 1 });
  assert.ok(!r.texte.includes("bloque@"), "la réponse (visible dans GitHub) ne donne aucune adresse");
  const envois = etat.appelsExterieurs.filter((a) => a.corps);
  assert.equal(envois.length, 3);
  for (const e of envois) assert.deepEqual(e.corps.to.map((d) => d.email ?? d), [PROPRIO]);
  assert.deepEqual(envois.map((e) => new URL(e.url).hostname), ["api.brevo.com", "api.resend.com", "api.brevo.com"]);
  assert.match(envois[1].corps.headers["List-Unsubscribe"], /desabonner=/);
  assert.match(envois[2].corps.textContent, /bloque@exemple\.fr : adresse qui n'existe pas ou plus \(01\/12\/2026\)/);
  assert.equal(etat.ecritures, 0);
});

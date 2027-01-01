// 📬 Tests des mails : aucun ne doit ressembler à un spam (fausses données, rien ne part).
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import ts from "typescript";
import { demarrer, appeler, etat, mailsIntercepte } from "./outils/fauxServeur.mjs";
import { tousLesMails } from "./outils/tousLesMails.mjs";
import { RACINE, compiler } from "./outils/compiler.mjs";
import { ADMIN, baseDeTest, jourParis as jour } from "./outils/donnees.mjs";

const PROPRIO = "gabin.binay@gmail.com";
const ADM = { adminEmail: ADMIN.email, adminCode: ADMIN.code };
const CRON = { secret: "secret-taches-test" };
let serveur, tous;
before(async () => { serveur = await demarrer(); tous = await tousLesMails(); });
beforeEach(() => { etat.base = baseDeTest(); etat.ecritures = 0; etat.appelsExterieurs = []; etat.fichiers = {}; etat.mailsReussis = true; etat.externe = null; });

const recus = () => mailsIntercepte().map((c) => (typeof c === "string" ? JSON.parse(c) : c));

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

test("haut des mails : même décor que le site, tous les jours jusqu'en 2032, et l'image existe", async () => {
  const site = await import(compiler("src/lib/saison.ts", "saison.mjs"));
  const mail = await import(compiler("supabase/functions/public-api/decorMail.ts", "decorMail.mjs"));
  const images = new Set();
  for (let t = Date.UTC(2026, 11, 23); t < Date.UTC(2033, 0, 1); t += 864e5) {
    const jourIso = new Date(t).toISOString().slice(0, 10), [a, m, j] = jourIso.split("-").map(Number);
    const d = mail.decorDuJour(jourIso);
    assert.deepEqual(d, site.decorDuJour(a, m, j), jourIso);
    images.add(`decor-${d.saison}${d.fete ? "-" + d.fete : ""}.jpg`);
  }
  assert.ok(images.size >= 19, `${images.size} décors`);
  for (const f of images) assert.ok(fs.statSync(path.join(RACINE, "public/mail", f)).size < 120_000, `${f} : absente ou trop lourde`);
});

test("haut des mails : le paysage remplace le bandeau, le titre et le contenu restent ; les mails simples l'ont au-dessus", async () => {
  const { habillerMail } = await import(compiler("supabase/functions/public-api/decorMail.ts", "decorMail.mjs"));
  const mail = (couleur, titre) => `<div style="max-width: 600px;"><div style="background: ${couleur}; padding: 24px; border-radius: 12px 12px 0 0; display: flex;"><img src="https://saccb.fr/logo.png" alt="SACCB" /><div><h1>SACCB</h1><p>${titre}</p></div></div><div style="color: #1e3a5f;">Bonjour <a href="https://saccb.fr/#tournois" style="background: #b91c1c;">Voir</a></div></div>`;
  const noel = habillerMail(mail("#1e3a5f", "Sainte-Adresse Club Compétition Badminton"), "2026-12-24");
  assert.match(noel, /^<div style="max-width: 600px;"><img src="https:\/\/saccb\.fr\/mail\/decor-hiver-noel\.jpg" alt="SACCB, Sainte-Adresse Club Compétition Badminton" width="600"[^>]*\/><div style="color: #234f8a;">Bonjour <a href="https:\/\/saccb\.fr\/#tournois" style="background: #b91c1c;">Voir<\/a><\/div><\/div>$/);
  assert.match(habillerMail(mail("#dc2626", "⚠️ Rappel cotisation"), "2027-07-20"), /decor-ete\.jpg"[^>]*\/><div style="background-color: #0b6283;[^>]*><p[^>]*>⚠️ Rappel cotisation<\/p><\/div><div style="color: #0b6283;">/);
  assert.equal(habillerMail(noel, "2027-07-20"), noel, "jamais habillé deux fois");
  assert.match(habillerMail('<div style="max-width: 480px; margin: auto;">Votre code : 1234</div>', "2027-04-12"), /^<div style="max-width: 480px; margin: 0 auto 18px;"><img src="[^"]*decor-printemps\.jpg"[^>]*\/><\/div>\n<div style="max-width: 480px; margin: auto;">Votre code : 1234<\/div>$/);
  const largeur = (cadre) => Number(habillerMail(`<div style="${cadre}">Bonjour</div>`, "2026-12-24").match(/^<div style="max-width: (\d+)px; margin: 0 0 18px;"><img/)[1]);
  assert.deepEqual(["max-width: 560px;", "max-width:480px;padding:24px;border:1px solid #eee", "max-width: 500px; padding: 30px 20px;", "max-width: 600px; padding: 24px;", ""].map(largeur), [560, 530, 540, 600, 600], "aussi large que le cadre du mail");
  for (const abime of ["Bonjour", '<div style="border-radius: 12px 12px 0 0">pas fermé']) assert.ok(habillerMail(abime, "2026-12-24").endsWith(abime), "rien n'est perdu");

  for (const m of tous) {
    const nb = (r) => (m.html.match(r) || []).length;
    assert.ok(!/<div style="[^"]*border-radius: ?12px 12px 0 0/.test(m.html), `${m.nom} : plus de vieux bandeau`);
    assert.equal(nb(/\/mail\/decor-/g), m.nom.startsWith("fête : ") ? 0 : 1, `${m.nom} : un seul paysage (Noël et bonne année ont leur propre décor)`);
    assert.equal(nb(/<div\b/g), nb(/<\/div>/g), `${m.nom} : blocs bien fermés`);
  }
  assert.match(tous.find((m) => m.nom === "compte-rendu").html, />Compte-rendu de réunion<\/p><\/div>/);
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

test("t-shirt arrivé : ni « est arrivé » ni « Bonne nouvelle », que Gmail range dans « Promotions »", () => {
  const m = tous.find((x) => x.nom === "t-shirt arrivé");
  assert.equal(m.sujet, "Camille, ton t-shirt t'attend");
  assert.ok(!/est arrivé|bonne nouvelle/i.test(m.sujet + m.html + m.texte));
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
  assert.deepEqual(tous.filter((m) => m.parResend).map((m) => m.nom).filter((n) => !n.startsWith("fête : ") && !n.startsWith("assemblée générale : ")), ["code oublié"], "les autres mails partent par Brevo");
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
  const fichiers = ["index.ts", "bonPdf.ts", "decorMail.ts"].map((f) => path.join(RACINE, "supabase/functions/public-api", f));
  const prog = ts.createProgram(fichiers, { noEmit: true, skipLibCheck: true, noResolve: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"], types: [] });
  const inconnues = fichiers.flatMap((f) => prog.getSemanticDiagnostics(prog.getSourceFile(f)))
    .filter((d) => [2304, 2552, 18004].includes(d.code))
    .map((d) => `${path.basename(d.file.fileName)} ligne ${d.file.getLineAndCharacterOfPosition(d.start).line + 1} : ${ts.flattenDiagnosticMessageText(d.messageText, " ")}`)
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

test("t-shirt : les deux mails disent de présenter le bon joint, sans le recopier et sans montant", () => {
  for (const [nom, phrase] of [["t-shirt arrivé", "Présente au magasin le bon de retrait joint à ce mail (le PDF)"], ["t-shirt payé (bon de retrait)", "Garde bien le bon de retrait joint à ce mail (le PDF)"]]) {
    const m = tous.find((x) => x.nom === nom);
    for (const t of [m.texte, m.html]) {
      assert.ok(t.includes(phrase), `${nom} : « ${phrase} »`);
      assert.ok(t.includes("chez Intersport Montivilliers") || t.includes("chez <strong>Intersport Montivilliers</strong>"), `${nom} : le magasin`);
      assert.ok(!/Taille|Flocage|BON DE RETRAIT|écrit plus bas|15 ?€/.test(t), `${nom} : le bon n'est plus écrit dans le mail`);
    }
  }
});

test("t-shirt : si le PDF ne peut pas être fabriqué, le bon est écrit dans le mail", async () => {
  etat.base.tshirtOrders = [{ id: "ts1", membreId: "m-marie", prenom: "Marie", nom: "Secrète", taille: "M", sexe: "F", nomFloque: "MARIE", createdAt: "2026-11-01T00:00:00Z", paid: true }];
  const vrai = globalThis.atob; // sert seulement à lire le logo et la police du PDF
  globalThis.atob = () => { throw new Error("essai"); };
  try {
    const r = await appeler({ action: "admin_tshirt_arrivee", ...ADM });
    assert.equal(r.json?.sent, 1, r.texte);
  } finally { globalThis.atob = vrai; }
  const [m] = recus();
  assert.equal(m.attachment, undefined);
  assert.match(m.textContent, /bon de retrait écrit plus bas[\s\S]*BON DE RETRAIT[\s\S]*Nom : Marie Secrète\nTaille : M\nCoupe : Femme\nFlocage : « MARIE »\nPayé\n/);
  assert.match(m.htmlContent, /Nom : <strong>Marie Secrète<\/strong>/);
});

// ─── Bon de retrait en PDF ───

/** Relit le PDF comme le fait un lecteur : chaque morceau doit être à la place annoncée. Renvoie les textes écrits, avec leur place. */
function relirePdf({ filename, content }) {
  assert.equal(filename, "bon-de-retrait-tshirt-saccb.pdf");
  const f = Buffer.from(content, "base64").toString("latin1");
  assert.match(f, /^%PDF-1\.4\n/);
  const table = Number(f.match(/startxref\n(\d+)\n%%EOF\n$/)[1]);
  assert.ok(f.startsWith("xref\n0 ", table), "la table est à la place annoncée");
  const places = [...f.slice(table).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  assert.equal(places.length, 11);
  places.forEach((p, i) => assert.ok(f.startsWith(`${i + 1} 0 obj\n`, p), `morceau ${i + 1} à sa place`));
  for (const m of f.matchAll(/\/Length (\d+) >>\nstream\n/g)) assert.ok(f.startsWith("\nendstream", m.index + m[0].length + Number(m[1])), "longueur juste");
  assert.ok(!/NaN|undefined|Infinity/.test(f.slice(places[3], places[4])), "dessin sans nombre cassé");
  // Les lettres sont écrites en numéros : on les retraduit avec les tables du PDF
  const lettres = Object.fromEntries([...f.matchAll(/^<([0-9a-f]{4})> <([0-9a-f]{4})>$/gm)].map((m) => [m[1], String.fromCharCode(parseInt(m[2], 16))]));
  const largeurs = Object.fromEntries([...f.match(/\/W \[(.*)\] >>/)[1].matchAll(/(\d+) \[(\d+)\]/g)].map((m) => [m[1], Number(m[2])]));
  const ecrits = [...f.matchAll(/\/B ([\d.]+) Tf ([\d.-]+) [\d.-]+ Td <([0-9a-f]*)> Tj/g)].map((m) => {
    const codes = m[3].match(/.{4}/g) ?? [];
    return { taille: Number(m[1]), x: Number(m[2]), texte: codes.map((k) => lettres[k]).join(""), largeur: codes.reduce((t, k) => t + largeurs[parseInt(k, 16)], 0) / 1000 * Number(m[1]) };
  });
  return { f, ecrits, textes: ecrits.map((e) => e.texte) };
}

test("bon en PDF : joint aux deux mails t-shirt, avec les mêmes informations, le cachet du club et sans montant", () => {
  for (const [nom, attendus] of [
    ["t-shirt arrivé", ["Bon de retrait", "Intersport Montivilliers", "Camille Test", "T-shirt payé le 02/12/2026", "M", "Femme", "Noir", "CAMILLE", "« CAMILLE »", "SACCB", "PAYÉ", "02/12/2026", "Pour l'association,"]],
    ["t-shirt payé (bon de retrait)", ["Bon de retrait", "Intersport Montivilliers", "Sacha Essai", "L", "Femme", "Blanc", "Sans flocage", "SACCB", "PAYÉ", "Pour l'association,"]],
  ]) {
    const m = tous.find((x) => x.nom === nom);
    assert.equal(m.pieces.length, 1, `${nom} : une pièce jointe`);
    const { f, textes } = relirePdf(m.pieces[0]);
    for (const a of attendus) assert.ok(textes.includes(a), `${nom} : le PDF contient « ${a} » (${textes})`);
    assert.ok(f.includes("/DCTDecode"), `${nom} : logo`);
    assert.ok(!textes.join(" ").includes("€"), `${nom} : pas de montant`);
    assert.ok(Buffer.from(m.pieces[0].content, "base64").length < 60_000, `${nom} : pièce jointe légère`);
  }
});

test("bon en PDF : noms très longs, parenthèses, emoji et lettres rares ne cassent rien et ne débordent pas", async () => {
  etat.base.tshirtLieuRetrait = "Magasin de sport du Grand Centre commercial (rez-de-chaussée)";
  etat.base.tshirtOrders = [{ id: "ts1", membreId: "m-marie", prenom: "Marie-Clémentine Łucja", nom: "MONTMORENCY-WAMBERGUE DE LA MOTTE", taille: "3XL", sexe: "F", couleur: "Bleu 🏸", nomFloque: "L'ŒIL (7) \\o/", createdAt: "2026-11-01T00:00:00Z", paid: true, paidAt: "2026-12-02T10:00:00Z" }];
  const r = await appeler({ action: "admin_tshirt_arrivee", ...ADM });
  assert.equal(r.json?.sent, 1, r.texte);
  const [p] = recus()[0].attachment;
  const { ecrits, textes } = relirePdf({ filename: p.name, content: p.content });
  for (const a of ["Marie-Clémentine Lucja MONTMORENCY-WAMBERGUE DE LA MOTTE", "Bleu", "« L'ŒIL (7) \\o/ »"]) assert.ok(textes.includes(a), `« ${a} » dans ${JSON.stringify(textes)}`);
  for (const e of ecrits) {
    // Textes centrés (t-shirt, cachet) : x négatif ; les autres partent de la marge et s'arrêtent avant le bord
    assert.ok(e.x < 0 ? e.largeur <= 97 : e.x + e.largeur <= 378, `« ${e.texte} » reste dans le cadre (${e.x} + ${e.largeur})`);
    assert.ok(e.taille >= 8, `« ${e.texte} » reste lisible (taille ${e.taille})`);
  }
});

test("bon en PDF : une commande presque vide donne un bon correct, avec la couleur si une seule est proposée", async () => {
  etat.base.tshirtColors = ["Noir"];
  etat.base.tshirtOrders = [{ id: "ts1", membreId: "m-marie", prenom: "", nom: "", createdAt: "2026-11-01T00:00:00Z", paid: true }];
  const r = await appeler({ action: "admin_tshirt_arrivee", ...ADM });
  assert.equal(r.json?.sent, 1, r.texte);
  const [p] = recus()[0].attachment;
  const { textes } = relirePdf({ filename: p.name, content: p.content });
  assert.ok(textes.includes("T-shirt payé") && textes.includes("Noir") && !textes.some((t) => /undefined|null|Invalid/.test(t)), textes.join(" | "));
});

test("bon en PDF : le logo et la police rangés dans le code sont entiers", async () => {
  const { LOGO, POLICE } = await import(compiler("supabase/functions/public-api/bonPdfDonnees.ts", "bonPdfDonnees.mjs"));
  const b = Buffer.from(LOGO, "base64");
  assert.equal(b.toString("hex", 0, 2), "ffd8");
  let i = 2;
  while (!(b[i + 1] >= 0xc0 && b[i + 1] <= 0xc3)) i += 2 + b.readUInt16BE(i + 2);
  assert.deepEqual([b[i + 1], b.readUInt16BE(i + 7), b.readUInt16BE(i + 5), b[i + 9]], [0xc0, 240, 240, 3], "logo : JPEG simple, 240 × 240, en couleurs");
  const ttf = zlib.inflateSync(Buffer.from(POLICE.ttf, "base64"));
  assert.equal(ttf.length, POLICE.taille);
  const table = (nom) => { for (let k = 0; k < ttf.readUInt16BE(4); k++) if (ttf.toString("latin1", 12 + 16 * k, 16 + 16 * k) === nom) return ttf.readUInt32BE(20 + 16 * k); };
  const derniere = ttf.readUInt16BE(table("hhea") + 34) - 1;
  for (const [k, [num, largeur]] of Object.entries(POLICE.lettres)) assert.equal(ttf.readUInt16BE(table("hmtx") + 4 * Math.min(num, derniere)), largeur, `largeur de « ${k} »`);
  for (const k of "ABCXYZabcxyz0123456789éèàçêîôûÉÈÀÇŒœ'’-«» .,()/") assert.ok(POLICE.lettres[k], `la police a « ${k} »`);
});

// ─── Date limite d'inscription ───

test("date limite : le dernier jour compte, personne n'est retiré avant le lendemain", async () => {
  etat.base.insc_close_date = jour(0);
  const r = await appeler({ action: "cleanup_expired", ...CRON });
  assert.equal(r.json?.ok, true, r.texte);
  assert.ok(etat.base.membres.some((m) => m.id === "m-paul"), "le jour J, on peut encore payer");
  etat.base.insc_close_date = jour(-2); // (le serveur compte ici à l'heure universelle : une ou deux heures plus tard que Paris)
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

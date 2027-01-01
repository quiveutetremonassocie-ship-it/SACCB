// 🧪 Envoie au propriétaire du site (et à personne d'autre) des exemplaires de contrôle, avec des personnes inventées,
// pour voir s'ils arrivent dans les spams. Lancé par .github/workflows/mails-de-test.yml ; la liste est dans .github/mails-de-test.txt.
// Les mails sont fabriqués ici avec la fausse base ; le destinataire est écrit en dur dans le serveur (action mails_de_test).
import fs from "node:fs";
import path from "node:path";
import { RACINE } from "./compiler.mjs";

const vraiFetch = globalThis.fetch; // demarrer() le remplace par un faux
const { demarrer } = await import("./fauxServeur.mjs");
const { tousLesMails } = await import("./tousLesMails.mjs");

await demarrer();
// (les mails du propriétaire en dernier : pour une action qui en envoie deux, c'est celui de l'adhérent qu'on veut voir)
const tous = (await tousLesMails()).filter((m) => !m.manquant).sort((a, b) => Number(a.bureau) - Number(b.bureau));
const lignes = fs.readFileSync(path.join(RACINE, ".github/mails-de-test.txt"), "utf8").split(/\r?\n/).map((l) => l.trim());
const bloques = lignes.includes("Adresses bloquées");

// « Brevo : t-shirt arrivé » ; pour essayer une autre phrase : « Brevo : t-shirt arrivé | phrase actuelle => autre phrase »
const envois = lignes.flatMap((ligne) => {
  const [, service, reste] = ligne.match(/^(Brevo|Resend) : (.+)$/) ?? [];
  if (!service) return [];
  const [nom, ...options] = reste.split(" | ");
  // « | dans 5 min » : envoi programmé, comme les mails de Noël et de bonne année à minuit ; « | sans décor » : sans le paysage de la saison
  const dansMinutes = Number(options.map((o) => o.match(/^dans (\d+) min$/)?.[1]).find(Boolean) ?? 0);
  const essais = options.filter((o) => o.includes("=>"));
  const m = tous.find((x) => x.nom === nom);
  if (!m) { console.log(`✗ Mail inconnu, ignoré : ${nom}`); return []; } // (un vieux nom dans la liste ne bloque pas les autres)
  const preparer = (texte) => {
    // Le vrai serveur remet un vrai lien personnel à la place du faux
    let t = texte.replace(/https:\/\/saccb\.fr\/desabonnement\/\?t=[\w-]+/g, "{{lien_desabonnement}}");
    for (const e of essais) { const [avant, apres] = e.split("=>").map((x) => x.trim()); t = t.replaceAll(avant, apres); }
    // Par Resend, la personne inventée s'appelle toujours « Dominique » : on reconnaît ces mails dans la boîte
    return service === "Resend" ? t.replace(/\b(Camille|Sacha|Lou)\b/g, "Dominique").replaceAll("CAMILLE", "DOMINIQUE") : t;
  };
  return [{ resend: service === "Resend", dansMinutes, sansDecor: options.includes("sans décor"), sujet: preparer(m.sujet), html: preparer(m.html), texte: preparer(m.texte),
    // Seul le bon de retrait est un vrai PDF (les autres pièces jointes sont inventées, donc illisibles)
    pieces: m.pieces.map((p) => ({ ...p, content: fs.readFileSync(path.join(RACINE, ".github/convocation-essai.pdf")).toString("base64") })) }];
});
if (!envois.length) throw new Error("Aucun mail dans .github/mails-de-test.txt");

const { SERVEUR, CRON_SECRET, SUPABASE_ANON_KEY } = process.env;
if (!SERVEUR || !CRON_SECRET) {
  console.log(`Essai à blanc (rien n'est envoyé) : ${envois.length} mails prêts${bloques ? " + la liste des adresses bloquées" : ""}`);
  for (const m of envois) console.log(`- ${m.resend ? "[Resend] " : "[Brevo]  "}${m.sujet}${m.pieces.length ? ` (+ ${m.pieces[0].filename})` : ""}${m.dansMinutes ? ` (dans ${m.dansMinutes} min)` : ""}`);
  process.exit(0);
}
let rates = 0;
for (const [i, m] of envois.entries()) {
  const dernier = i === envois.length - 1;
  const r = await vraiFetch(SERVEUR, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY || "", Authorization: `Bearer ${SUPABASE_ANON_KEY || ""}` },
    body: JSON.stringify({ action: "mails_de_test", secret: CRON_SECRET, mails: [m], bloques: bloques && dernier }),
  });
  const rep = await r.json().catch(() => ({}));
  console.log(`${rep.ok ? "✓" : "✗"} ${m.resend ? "[Resend]" : "[Brevo] "} ${m.sujet} (${r.status} ${JSON.stringify(rep.statuts ?? rep.reason ?? "")})`);
  if (bloques && dernier) console.log(`Adresses bloquées chez Brevo : ${rep.bloques ?? "Brevo n'a pas répondu"} (liste envoyée au propriétaire)`);
  if (!rep.ok) rates++;
  // Pas tout d'un coup : une rafale vers une seule boîte fausserait le résultat
  if (!dernier) await new Promise((f) => setTimeout(f, 8000));
}
process.exit(rates ? 1 : 0);

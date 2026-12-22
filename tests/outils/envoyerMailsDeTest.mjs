// 🧪 Envoie au propriétaire du site (et à personne d'autre) un exemplaire des principaux mails, avec des personnes inventées,
// pour voir s'ils arrivent dans les spams. Lancé par .github/workflows/mails-de-test.yml.
// Les mails sont fabriqués ici avec la fausse base ; le destinataire est écrit en dur dans le serveur (action mails_de_test).
const vraiFetch = globalThis.fetch; // demarrer() le remplace par un faux
const { demarrer } = await import("./fauxServeur.mjs");
const { tousLesMails } = await import("./tousLesMails.mjs");

const PRINCIPAUX = ["inscription", "paiement confirmé (HelloAsso)", "code oublié", "relance cotisation (bouton)", "rappel cotisation J-5",
  "réponse à une question", "t-shirts ouverts", "t-shirt payé (bon de retrait)", "t-shirt arrivé", "nouveau tournoi", "sondage", "mail du bureau à tous (default)"];
// Les mêmes par Resend, le service de secours : la personne inventée s'appelle « Dominique » pour les reconnaître
const PAR_RESEND = ["code oublié", "t-shirt arrivé", "nouveau tournoi"];

await demarrer();
const tous = (await tousLesMails()).filter((m) => !m.bureau && !m.manquant);
const prendre = (nom) => {
  const m = tous.find((x) => x.nom === nom);
  if (!m) throw new Error(`Mail introuvable : ${nom}`);
  // Le vrai serveur remet un vrai lien personnel à la place du faux
  const vraiLien = (t) => t.replace(/https:\/\/saccb\.fr\/desabonnement\/\?t=[\w-]+/g, "{{lien_desabonnement}}");
  return { sujet: m.sujet, html: vraiLien(m.html), texte: vraiLien(m.texte) };
};
const envois = [
  ...PRINCIPAUX.map(prendre),
  ...PAR_RESEND.map(prendre).map((m) => ({ ...m, resend: true, ...Object.fromEntries(["sujet", "html", "texte"].map((k) => [k, m[k].replaceAll("Camille", "Dominique").replaceAll("CAMILLE", "DOMINIQUE")])) })),
];

const { SERVEUR, CRON_SECRET, SUPABASE_ANON_KEY } = process.env;
if (!SERVEUR || !CRON_SECRET) {
  console.log(`Essai à blanc (rien n'est envoyé) : ${envois.length} mails prêts`);
  for (const m of envois) console.log(`- ${m.resend ? "[Resend] " : "[Brevo]  "}${m.sujet}`);
  process.exit(0);
}
let rates = 0;
for (const [i, m] of envois.entries()) {
  const r = await vraiFetch(SERVEUR, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY || "", Authorization: `Bearer ${SUPABASE_ANON_KEY || ""}` },
    body: JSON.stringify({ action: "mails_de_test", secret: CRON_SECRET, mails: [m], bloques: i === envois.length - 1 }),
  });
  const rep = await r.json().catch(() => ({}));
  console.log(`${rep.ok ? "✓" : "✗"} ${m.resend ? "[Resend]" : "[Brevo] "} ${m.sujet} (${r.status} ${JSON.stringify(rep.statuts ?? rep.reason ?? "")})`);
  if (i === envois.length - 1) console.log(`Adresses bloquées chez Brevo : ${rep.bloques ?? "Brevo n'a pas répondu"} (liste envoyée au propriétaire)`);
  if (!rep.ok) rates++;
  // Pas tout d'un coup : une rafale vers une seule boîte fausserait le résultat
  if (i < envois.length - 1) await new Promise((f) => setTimeout(f, 8000));
}
process.exit(rates ? 1 : 0);

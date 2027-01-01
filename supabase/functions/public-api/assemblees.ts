// 🏛️ ASSEMBLÉES GÉNÉRALES : la convocation, les réponses (« je viens », « je donne mon pouvoir à… ») et la feuille de présence.
// Ici, seulement les règles et le mail ; les actions (lecture, enregistrement, envois) sont dans index.ts.
//  d.assemblees = [{ id, genre, date, heure, lieu, ordre: [...], mot, maxPouvoirs, quorum, tous, saison, creeLe, annulee?, bilan? }]
//  d.reponsesAG = [{ id: "<assemblée>|<adhérent>", choix: "viens" | "pouvoir" | "absent", a?: adhérent qui a le pouvoir, le }]
//  d.envoisAG   = { <assemblée>: { le, contenu, partis: [adresses], rates: [adresses], enCours?, fini?, rappel?: { la même chose } } }
// Les envois sont à part : annuler une modification dans le Journal ne fait jamais repartir un mail déjà reçu.
import { isPlainObject } from "./retourArriere.ts";

type Obj = Record<string, unknown>;
export type Ligne = { nom: string; choix: "viens" | "pouvoir" | "absent" | ""; a?: string; /** ce pouvoir ne vaut plus : pourquoi */ perdu?: string };
export type AG = {
  id: string; genre: "ordinaire" | "extraordinaire"; date: string; heure: string; lieu: string; ordre: string[]; mot: string;
  maxPouvoirs: number; quorum: number; tous: boolean; saison: string; creeLe: string; annulee?: string; bilan?: { le: string; lignes: Ligne[] };
};
/** enCours : le paquet qui est en train de partir. S'il en reste un (coupure au milieu), on ne sait pas qui l'a reçu : ces adresses passent dans « rates » */
type Suivi = { le: string; partis: string[]; rates: string[]; enCours?: { le: string; emails: string[] }; fini?: boolean };
export type EnvoiAG = Suivi & { contenu: string; corrigee?: boolean; rappel?: Suivi };

const liste = (d: Obj, cle: string) => (Array.isArray(d[cle]) ? d[cle] : []) as Obj[];
export const assembleesDe = (d: Obj) => liste(d, "assemblees") as unknown as AG[];
export const envoisDe = (d: Obj) => (isPlainObject(d.envoisAG) ? d.envoisAG : {}) as Record<string, EnvoiAG>;

/** À Paris, en ce moment : « 2027-06-12T18:59 » (se compare avec la date et l'heure de l'assemblée) */
const instantParis = () => new Date(Date.now()).toLocaleString("sv-SE", { timeZone: "Europe/Paris" }).replace(" ", "T").slice(0, 16);
const passee = (ag: AG) => ag.date < instantParis().slice(0, 10);
/** Les réponses restent possibles jusqu'à l'heure de l'assemblée */
const ouverte = (ag: AG) => !ag.annulee && instantParis() < `${ag.date}T${ag.heure}`;

/** Les adhérents convoqués : ceux à jour de cotisation. « tous » : aussi ceux qui n'ont pas encore payé (assemblée de rentrée), sauf les mis de côté */
export const convoques = (d: Obj, ag: Pick<AG, "tous">) => liste(d, "membres").filter((m) => m.ok === true || (ag.tous && m.enAttente !== true));

// ─── Les réponses ───
type Reponse = { choix: Ligne["choix"]; a: string };
function reponsesDe(d: Obj, ag: AG): Map<string, Reponse> {
  const out = new Map<string, Reponse>();
  for (const r of liste(d, "reponsesAG")) {
    const [assemblee, membre] = String(r.id).split("|");
    if (assemblee === ag.id && ["viens", "pouvoir", "absent"].includes(String(r.choix))) out.set(membre, { choix: r.choix as Ligne["choix"], a: String(r.a || "") });
  }
  return out;
}
/** Pourquoi ce pouvoir ne vaut plus ("" : il est bon). La personne qui l'a reçu doit être convoquée, et ne pas être absente elle-même. */
function pouvoirPerdu(rep: Map<string, Reponse>, ids: Set<string>, a: string): string {
  if (!ids.has(a)) return "n'est plus adhérent à jour";
  const r = rep.get(a)?.choix;
  return r === "absent" ? "ne vient pas" : r === "pouvoir" ? "a donné son pouvoir aussi" : "";
}
/** Une ligne par adhérent convoqué, dans l'ordre alphabétique. Après l'assemblée : celles gardées ce jour-là. */
export function lignesAG(d: Obj, ag: AG): Ligne[] {
  if (ag.bilan) return ag.bilan.lignes;
  const membres = convoques(d, ag), rep = reponsesDe(d, ag), ids = new Set(membres.map((m) => String(m.id)));
  const noms = new Map(liste(d, "membres").map((m) => [String(m.id), String(m.nom || "")]));
  return membres.map((m) => {
    const r = rep.get(String(m.id));
    if (!r) return { nom: String(m.nom || ""), choix: "" as const };
    const perdu = r.choix === "pouvoir" ? pouvoirPerdu(rep, ids, r.a) : "";
    return { nom: String(m.nom || ""), choix: r.choix, ...(r.choix === "pouvoir" ? { a: noms.get(r.a) || "?" } : {}), ...(perdu ? { perdu } : {}) };
  }).sort((x, y) => x.nom.localeCompare(y.nom, "fr"));
}

/** Ce que voit un adhérent : les assemblées à venir où il est convoqué, sa réponse, et qui peut recevoir son pouvoir */
export function vueAssemblees(d: Obj, moi: Obj) {
  return assembleesDe(d).filter((ag) => envoisDe(d)[ag.id] && !passee(ag) && convoques(d, ag).includes(moi)).sort((a, b) => (a.date + a.heure < b.date + b.heure ? -1 : 1)).map((ag) => {
    const base = { id: ag.id, genre: ag.genre, date: ag.date, heure: ag.heure, lieu: ag.lieu, saison: ag.saison };
    if (ag.annulee) return { ...base, annulee: true as const };
    const membres = convoques(d, ag), rep = reponsesDe(d, ag), ids = new Set(membres.map((m) => String(m.id))), id = String(moi.id);
    const nom = (x: string) => String(liste(d, "membres").find((m) => String(m.id) === x)?.nom || "?");
    const mien = rep.get(id);
    const recus = [...rep].filter(([de, r]) => r.choix === "pouvoir" && r.a === id && ids.has(de)).map(([de]) => nom(de));
    return {
      ...base, ordre: ag.ordre, mot: ag.mot, maxPouvoirs: ag.maxPouvoirs, ouverte: ouverte(ag), choix: mien?.choix ?? "",
      ...(mien?.choix === "pouvoir" ? { a: nom(mien.a), perdu: pouvoirPerdu(rep, ids, mien.a) } : {}),
      recus, // les pouvoirs qu'on m'a donnés
      possibles: membres.filter((m) => !refusPouvoir(d, ag, id, String(m.id))).map((m) => String(m.nom || "")).sort((x, y) => x.localeCompare(y, "fr")),
    };
  });
}
/** Pourquoi cette personne ne peut pas recevoir le pouvoir ("" : elle peut) */
function refusPouvoir(d: Obj, ag: AG, de: string, a: string): string {
  if (a === de) return "Choisis quelqu'un d'autre que toi.";
  const rep = reponsesDe(d, ag), membres = convoques(d, ag), ids = new Set(membres.map((m) => String(m.id)));
  const perdu = pouvoirPerdu(rep, ids, a);
  if (perdu) return `Cette personne ${perdu} : choisis quelqu'un d'autre.`;
  const deja = [...rep].filter(([x, r]) => x !== de && ids.has(x) && r.choix === "pouvoir" && r.a === a).length;
  return ag.maxPouvoirs > 0 && deja >= ag.maxPouvoirs ? `Cette personne a déjà ${deja} pouvoir${deja > 1 ? "s" : ""}, c'est le maximum : choisis quelqu'un d'autre.` : "";
}
/** La réponse d'un adhérent, rangée dans la base. Renvoie "" si c'est fait, sinon la raison du refus. */
export function repondreAG(d: Obj, moi: Obj, agId: string, choix: string, a: string, memeNom: (x: unknown, y: unknown) => boolean): string {
  const ag = assembleesDe(d).find((x) => x.id === agId);
  if (!ag || !envoisDe(d)[ag.id] || ag.annulee || !convoques(d, ag).includes(moi)) return "Cette assemblée n'est plus ouverte aux réponses.";
  if (!ouverte(ag)) return "L'assemblée a commencé : les réponses sont closes.";
  if (!["viens", "pouvoir", "absent"].includes(choix)) return "Réponse inconnue.";
  const de = String(moi.id);
  let vers = "";
  if (choix === "pouvoir") {
    const memes = convoques(d, ag).filter((m) => memeNom(m.nom, a));
    if (memes.length === 0) return "Choisis un adhérent dans la liste.";
    const refus = memes.map((m) => refusPouvoir(d, ag, de, String(m.id))); // (deux personnes du même nom : la première qui peut)
    const i = refus.indexOf("");
    if (i < 0) return refus[0];
    vers = String(memes[i].id);
  }
  const id = `${ag.id}|${de}`;
  d.reponsesAG = [...liste(d, "reponsesAG").filter((r) => r.id !== id), { id, choix, ...(vers ? { a: vers } : {}), le: new Date(Date.now()).toISOString() }];
  return "";
}

/** Le lendemain : les réponses deviennent une liste de noms gardée avec l'assemblée (les adhérents partent, la feuille de présence reste juste) */
export function rangerAssemblees(d: Obj): number {
  const finies = assembleesDe(d).filter((ag) => passee(ag) && !ag.bilan && envoisDe(d)[ag.id]);
  if (finies.length === 0) return 0;
  const bilans = new Map(finies.map((ag) => [ag.id, { le: new Date(Date.now()).toISOString(), lignes: lignesAG(d, ag) }]));
  d.assemblees = assembleesDe(d).map((ag) => (bilans.has(ag.id) ? { ...ag, bilan: bilans.get(ag.id)! } : ag));
  d.reponsesAG = liste(d, "reponsesAG").filter((r) => !bilans.has(String(r.id).split("|")[0]));
  return finies.length;
}

// ─── Ce que le bureau enregistre ───
const propre = (v: unknown, max: number) => String(v ?? "").replace(/[<>]/g, "").replace(/\r/g, "").trim().slice(0, max);
const entier = (v: unknown, max: number) => Math.min(max, Math.max(0, Math.floor(Number(v) || 0)));
/** Vérifie le formulaire. Renvoie la raison du refus, ou les informations propres. */
export function lireFormulaire(f: unknown): string | Omit<AG, "id" | "saison" | "creeLe"> {
  const x = (isPlainObject(f) ? f : {}) as Obj;
  const date = String(x.date || ""), heure = String(x.heure || ""), lieu = propre(x.lieu, 200).replace(/\s+/g, " ");
  const ordre = (Array.isArray(x.ordre) ? x.ordre : []).map((p) => propre(p, 300).replace(/\s+/g, " ").replace(/^(\d{1,2}\s*[.)/-]|[-•*])\s*/, "")).filter(Boolean);
  const t = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(`${date}T12:00:00Z`) : NaN;
  if (isNaN(t) || new Date(t).toISOString().slice(0, 10) !== date) return "Choisis la date de l'assemblée.";
  if (date < instantParis().slice(0, 10)) return "Cette date est déjà passée.";
  if (t > Date.now() + 400 * 86_400_000) return "Cette date est trop loin : vérifie l'année.";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(heure)) return "Choisis l'heure de l'assemblée.";
  if (!lieu) return "Écris le lieu de l'assemblée.";
  if (ordre.length === 0) return "Écris au moins un point à l'ordre du jour.";
  if (ordre.length > 30) return "30 points au plus dans l'ordre du jour.";
  return { genre: x.genre === "extraordinaire" ? "extraordinaire" : "ordinaire", date, heure, lieu, ordre, mot: propre(x.mot, 1500), maxPouvoirs: entier(x.maxPouvoirs, 20), quorum: entier(x.quorum, 500), tous: x.tous === true };
}
/** Ce qui est écrit dans la convocation : si ça change après l'envoi, il faut en envoyer une corrigée */
export const contenuAG = (ag: AG) => JSON.stringify([ag.genre, ag.date, ag.heure, ag.lieu, ag.ordre, ag.mot, ag.maxPouvoirs]);

// ─── À qui écrire ───
export type Destinataire = { email: string; prenoms: string[] };
/** Un mail par adresse, même si deux personnes la partagent. sansReponse : seulement ceux qu'on attend encore (ou dont le pouvoir ne vaut plus) */
export function destinatairesAG(d: Obj, ag: AG, prenom: (nom: string) => string, sansReponse = false): Destinataire[] {
  const rep = reponsesDe(d, ag), membres = convoques(d, ag), ids = new Set(membres.map((m) => String(m.id)));
  const par = new Map<string, string[]>();
  for (const m of membres) {
    const email = String(m.email || "").toLowerCase().trim(), r = rep.get(String(m.id));
    if (!email || (sansReponse && r && !(r.choix === "pouvoir" && pouvoirPerdu(rep, ids, r.a)))) continue;
    par.set(email, [...(par.get(email) || []), prenom(String(m.nom || ""))]);
  }
  return [...par].map(([email, prenoms]) => ({ email, prenoms: prenoms.filter(Boolean) })).sort((a, b) => (a.email < b.email ? -1 : 1));
}

/** Ce que voit le bureau pour une assemblée */
export function vueBureau(d: Obj, ag: AG, prenom: (nom: string) => string) {
  const envoi = envoisDe(d)[ag.id], tous = envoi && !ag.bilan ? destinatairesAG(d, ag, prenom) : [];
  const nomsDe = (emails: string[]) => emails.map((e) => liste(d, "membres").filter((m) => String(m.email || "").toLowerCase().trim() === e).map((m) => String(m.nom || "")).join(", ") || e);
  const { bilan, ...reste } = ag;
  return {
    ...reste, passee: passee(ag), rangee: !!bilan, lignes: lignesAG(d, ag),
    mails: destinatairesAG(d, ag, prenom).length, aRelancer: ag.bilan || !envoi ? 0 : destinatairesAG(d, ag, prenom, true).length,
    ...(envoi ? { envoi: {
      le: envoi.le, partis: envoi.partis.length, rates: nomsDe(envoi.rates), corrigee: envoi.corrigee === true,
      reste: tous.filter((x) => !envoi.partis.includes(x.email) && !envoi.rates.includes(x.email)).length,
      modifiee: !ag.bilan && envoi.contenu !== contenuAG(ag),
      ...(envoi.rappel ? { rappel: { le: envoi.rappel.le, partis: envoi.rappel.partis.length, rates: nomsDe(envoi.rappel.rates), fini: envoi.rappel.fini === true } } : {}),
    } } : {}),
  };
}

// ─── Le mail ───
const h = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export const heureFr = (x: string) => `${Number(x.slice(0, 2))} h${x.slice(3) === "00" ? "" : ` ${x.slice(3)}`}`;
/** Objet tout simple (ni emoji, ni majuscules) et aucun lien « se désabonner » : c'est ce qui l'amène dans la boîte principale, et non dans « Promotions » */
export function mailConvocation(ag: AG, prenoms: string[], sorte: "convocation" | "corrigee" | "rappel", jour: string, signature: string): { subject: string; html: string } {
  const quoi = `assemblée générale${ag.genre === "extraordinaire" ? " extraordinaire" : ""}`, quand = `${jour} à ${heureFr(ag.heure)}`;
  const qui = prenoms.length > 1 ? `${prenoms.slice(0, -1).join(", ")} et ${prenoms.at(-1)}` : prenoms[0] || "";
  const p = (t: string, plus = "") => `<p style="margin: 0 0 14px;${plus}">${t}</p>`;
  const debut = sorte === "rappel" ? `L'${quoi} du SACCB a lieu <strong>${h(quand)}</strong>, et nous n'avons pas encore votre réponse.`
    : sorte === "corrigee" ? `La convocation à l'${quoi} du SACCB a changé. <strong>Celle-ci remplace la précédente.</strong> Si vous aviez déjà répondu, votre réponse est gardée : vérifiez qu'elle est toujours bonne.`
    : `Le bureau vous convoque à l'${quoi} du SACCB.`;
  const html = [
    p(`Bonjour${qui ? ` ${h(qui)}` : ""},`), p(debut),
    `<div style="background: #f1f5f9; border-radius: 10px; padding: 16px 18px; margin: 0 0 18px; color: #1e293b;">
      <p style="margin: 0 0 4px; font-size: 18px; font-weight: 700;">${h(quand.charAt(0).toUpperCase() + quand.slice(1))}</p>
      <p style="margin: 0;">${h(ag.lieu)}</p>
    </div>`,
    ...(ag.mot && sorte !== "rappel" ? [`<div style="white-space: pre-wrap; margin: 0 0 18px;">${h(ag.mot)}</div>`] : []),
    p("<strong>Ordre du jour</strong>", " color: #1e293b; margin-bottom: 6px;"),
    `<ol style="margin: 0 0 18px; padding-left: 22px;">${ag.ordre.map((o) => `<li style="margin: 0 0 5px;">${h(o)}</li>`).join("")}</ol>`,
    p("<strong>Serez-vous là ?</strong> Répondez en un instant dans votre espace adhérent. Si vous ne pouvez pas venir, vous pouvez y donner votre pouvoir à un autre adhérent, qui votera à votre place."),
    ...(prenoms.length > 1 ? [p(`Vous partagez la même adresse mail : chacun répond pour soi, en touchant son prénom en haut de l'espace adhérent.`)] : []),
    `<p style="margin: 20px 0;"><a href="https://saccb.fr/?member=1&amp;ouvrir=ag" style="display: inline-block; background: #1e3a5f; color: white; padding: 13px 24px; border-radius: 8px; text-decoration: none; font-weight: 700; font-size: 15px;">Je réponds</a></p>`,
    p("La convocation officielle est jointe à ce mail, en PDF."),
    p(h(signature).replace(/\n/g, "<br>"), " margin-bottom: 0;"),
  ].join("\n      ");
  const objet = `${sorte === "rappel" ? "Votre réponse pour l'" : sorte === "corrigee" ? "Convocation corrigée : " : ""}${quoi} du SACCB, ${quand}`;
  return { subject: objet.charAt(0).toUpperCase() + objet.slice(1), html };
}

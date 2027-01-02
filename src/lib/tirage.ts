// 🎲 Tirage au sort des binômes d'un tournoi interne (entre adhérents)
import { InterClub, Membre } from "./types";

type Personne = Pick<Membre, "id" | "nom" | "sexe">;
export type Tirage<P> = { binomes: [P, P][]; restent: P[] };

/** Peut jouer dans ce type de tournoi ? (double mixte : il faut savoir si c'est une fille ou un garçon) */
export function peutJouer(type: string | undefined, sexe: Membre["sexe"]): boolean {
  if (type === "Hommes") return sexe === "H";
  if (type === "Femmes") return sexe === "F";
  if (type === "Mixte") return sexe === "H" || sexe === "F";
  return true;
}

/** Personnes qui attendent le tirage : toujours adhérentes et pas déjà dans un binôme */
export function auTirage(t: Pick<InterClub, "clubs" | "aTirer">, membres: Membre[]): Membre[] {
  const pris = new Set(t.clubs.flatMap((c) => c.binomes.flatMap((b) => b.membres || [])));
  const parId = new Map(membres.filter((m) => !m.enAttente && !pris.has(m.id)).map((m) => [m.id, m]));
  return (t.aTirer || []).flatMap((x) => parId.get(x.id) ?? []).sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
}

/** Mélange équitable (chaque ordre a la même chance) */
function melanger<T>(liste: T[], hasard: () => number): T[] {
  const l = [...liste];
  for (let i = l.length - 1; i > 0; i--) {
    const j = Math.floor(hasard() * (i + 1));
    [l[i], l[j]] = [l[j], l[i]];
  }
  return l;
}

/** Forme les binômes au hasard. Double mixte : une fille et un garçon. « restent » : ceux pour qui il n'y a plus de partenaire. */
export function tirerBinomes<P extends Personne>(personnes: P[], type?: string, hasard: () => number = Math.random): Tirage<P> {
  const joueurs = melanger(personnes.filter((p) => peutJouer(type, p.sexe)), hasard);
  const restent = personnes.filter((p) => !peutJouer(type, p.sexe));
  const binomes: [P, P][] = [];
  if (type === "Mixte") {
    const filles = joueurs.filter((p) => p.sexe === "F"), garcons = joueurs.filter((p) => p.sexe === "H");
    const n = Math.min(filles.length, garcons.length);
    for (let i = 0; i < n; i++) binomes.push([filles[i], garcons[i]]);
    restent.push(...filles.slice(n), ...garcons.slice(n));
  } else {
    for (let i = 0; i + 1 < joueurs.length; i += 2) binomes.push([joueurs[i], joueurs[i + 1]]);
    if (joueurs.length % 2) restent.push(joueurs[joueurs.length - 1]);
  }
  return { binomes, restent };
}

const pl = (n: number, mot: string) => `${n} ${mot}${n > 1 ? "s" : ""}`;
/** « 7 filles et 5 garçons : 5 binômes, 2 personnes sans partenaire » */
export function resumeTirage(personnes: Personne[], type?: string): string {
  const { binomes, restent } = tirerBinomes(personnes, type);
  const nb = (sexe: "F" | "H") => personnes.filter((p) => p.sexe === sexe).length;
  const qui = type === "Mixte" && nb("F") + nb("H") > 0
    ? [nb("F") && pl(nb("F"), "fille"), nb("H") && pl(nb("H"), "garçon")].filter(Boolean).join(" et ")
    : pl(personnes.length, "personne");
  if (!binomes.length) return `${qui} sans partenaire`;
  return `${qui} : ${pl(binomes.length, "binôme")}${restent.length ? `, ${pl(restent.length, "personne")} sans partenaire` : ""}`;
}

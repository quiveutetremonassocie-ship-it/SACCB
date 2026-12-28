// 📊 Affluence des séances, d'après les réponses au sondage de la semaine : les calculs, pour l'écran (AffluenceSaison) et le PDF (pdfAffluence)
export type SeancePassee = { id: string; date: string; nb: number };
const JOURS = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"];
const JOUR_MS = 86_400_000;
const temps = (iso: string) => Date.parse(iso + "T12:00:00Z");
export const rangJour = (iso: string) => (new Date(temps(iso)).getUTCDay() + 6) % 7; // lundi = 0
export const semaineDe = (iso: string) => Math.round((temps(iso) - rangJour(iso) * JOUR_MS) / (7 * JOUR_MS));
/** Le lundi d'une semaine */
export const lundiDe = (semaine: number) => new Date((semaine * 7 - 3) * JOUR_MS + JOUR_MS / 2);
/** Saison d'une date : d'août à juillet */
const saisonDe = (iso: string) => { const a = Number(iso.slice(0, 4)); return Number(iso.slice(5, 7)) >= 8 ? a : a - 1; };
export const personnes = (n: number) => (n === 0 ? "personne" : `${n} personne${n > 1 ? "s" : ""}`);
export const enChiffre = (n: number) => (n < 10 ? Math.round(n * 10) / 10 : Math.round(n)).toLocaleString("fr-FR");

/** Les saisons où il y a des séances, la plus récente d'abord (2026 = saison 2026-2027) */
export const saisonsAffluence = (seances: SeancePassee[]) => [...new Set(seances.map((x) => saisonDe(x.date)))].sort((a, b) => b - a);

/** Tout ce qu'il faut pour dessiner une saison : une ligne par jour de la semaine, une place par semaine. null : rien cette saison-là */
export function affluence(seances: SeancePassee[], saison: number) {
  const liste = seances.filter((x) => saisonDe(x.date) === saison).sort((a, b) => (a.id < b.id ? -1 : 1));
  if (liste.length === 0) return null;
  const debut = semaineDe(liste[0].date), nbSemaines = Math.max(10, semaineDe(liste[liste.length - 1].date) - debut + 1);
  const semaines = Array.from({ length: nbSemaines }, (_, i) => debut + i);
  const lignes = JOURS.map((nom, jour) => ({ nom, jour, l: liste.filter((x) => rangJour(x.date) === jour) })).filter((x) => x.l.length > 0)
    .map((x) => ({ ...x, moy: x.l.reduce((n, y) => n + y.nb, 0) / x.l.length }));
  // Le jour le plus plein et le plus calme, seulement quand il y a assez de séances pour le dire
  const surs = lignes.filter((x) => x.l.length >= 3).sort((a, b) => b.moy - a.moy);
  const parler = surs.length > 1 && enChiffre(surs[0].moy) !== enChiffre(surs[surs.length - 1].moy);
  // Les mois, sous les barres : un nom quand le mois change, s'il y a la place (une saison entière : un mois sur deux)
  let dernier = -nbSemaines;
  const mois = semaines.map((s, i) => ({ i, date: new Date(lundiDe(s).getTime() + 3 * JOUR_MS) })).filter((x, i, tous) => {
    if (i > 0 && tous[i - 1].date.getUTCMonth() === x.date.getUTCMonth()) return false;
    if (i - dernier < nbSemaines / 7 || nbSemaines - i < nbSemaines / 9) return false;
    dernier = i;
    return true;
  }).map((x) => ({ i: x.i, nom: x.date.toLocaleDateString("fr-FR", { month: "short", timeZone: "UTC" }) }));
  return { saison, liste, debut, nbSemaines, semaines, lignes, mois, max: Math.max(1, ...liste.map((x) => x.nb)), extremes: parler ? { plein: surs[0].nom.toLowerCase(), calme: surs[surs.length - 1].nom.toLowerCase() } : null };
}

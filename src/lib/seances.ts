import { ScheduleSlot } from "./types";
import { premierDuMois } from "./premierDuMois";

const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

/** Prochaines séances du club, de demain à dans 3 semaines (le serveur vérifie la même chose : seanceValide) */
export function prochainesSeances(horaires: ScheduleSlot[], depuis = new Date()): { date: string; texte: string }[] {
  const out: { date: string; texte: string }[] = [];
  for (let n = 1; n <= 21; n++) {
    const d = new Date(depuis.getFullYear(), depuis.getMonth(), depuis.getDate() + n, 12);
    const creneau = horaires.find((h) => h.jour.toLowerCase().includes(JOURS[d.getDay()]));
    if (!creneau) continue;
    const jour = premierDuMois(d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }));
    const debut = creneau.heure.split(/→|-|–/)[0].trim();
    out.push({
      date: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
      texte: `${jour.charAt(0).toUpperCase()}${jour.slice(1)}${debut ? `, ${debut}` : ""}`,
    });
  }
  return out;
}

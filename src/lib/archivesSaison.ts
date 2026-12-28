// 🗂️ Changement de saison : TOUT ce qui appartient à la saison qui se termine est rangé dans son archive.
// Rien n'est supprimé. Ce qui est encore à venir (tournois, inter-clubs, événements d'agenda) reste dans la
// nouvelle saison et sera archivé à son tour l'année suivante.
// Fonction pure (aucun appel réseau, aucune date implicite) : testée dans tests/admin.test.mjs.
import type { DB, SeasonArchive } from "./types";

/** Date d'un tournoi / événement en AAAA-MM-JJ (formats acceptés : 2027-03-14, 14/03/2027, « 14 mars 2027 ») ; null si illisible */
export function dateISO(texte: string | undefined | null): string | null {
  if (!texte) return null;
  const s = String(texte).trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const fr = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (fr) return `${fr[3]}-${fr[2].padStart(2, "0")}-${fr[1].padStart(2, "0")}`;
  const mois: Record<string, number> = {
    janvier: 1, fevrier: 2, février: 2, mars: 3, avril: 4, mai: 5, juin: 6,
    juillet: 7, aout: 8, août: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12, décembre: 12,
  };
  const m = s.toLowerCase().match(/(\d{1,2})(?:er|e|ème)?\s+([a-zéûô]+)\s+(\d{4})/);
  if (m && mois[m[2]]) return `${m[3]}-${String(mois[m[2]]).padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

/** Range par date, quelle que soit l'écriture (les dépenses sont notées « 15/10/2026 ») ; date illisible → à la fin */
export const parDate = (a: { date?: string }, b: { date?: string }) => (dateISO(a.date) ?? "9999").localeCompare(dateISO(b.date) ?? "9999");

/** Passé = date lisible strictement avant aujourd'hui. Date illisible → on ne sait pas : on le garde dans la saison en cours. */
export const estPasse = (texte: string | undefined | null, aujourdhui: string) => {
  const d = dateISO(texte);
  return d !== null && d < aujourdhui;
};

/** Ajoute à une liste les éléments d'une autre sans doublon (même id) */
function fusion<T extends { id?: string }>(a: T[] | undefined, b: T[] | undefined): T[] {
  const deja = new Set((a ?? []).map((x) => x.id).filter(Boolean));
  return [...(a ?? []), ...(b ?? []).filter((x) => !x.id || !deja.has(x.id))];
}

export type PhotoSaison = {
  adherents: NonNullable<SeasonArchive["adherents"]>;
  prix: NonNullable<SeasonArchive["prix"]>;
};

/**
 * Archive de la saison qui se termine + ce qui reste dans la nouvelle saison.
 * Si une archive de cette saison existe déjà (tournois archivés à la main pendant l'année),
 * on la COMPLÈTE (avant : elle était remplacée et ce qui y était rangé était perdu).
 */
export function archiverSaison(db: DB, aujourdhui: string, photo: PhotoSaison): { archive: SeasonArchive; autresArchives: SeasonArchive[]; reste: Partial<DB> } {
  const tournoisPasses = (db.config_tournois ?? []).filter((t) => estPasse(t.date, aujourdhui));
  const idsPasses = new Set(tournoisPasses.map((t) => t.id));
  const interclubsPasses = (db.interclubs ?? []).filter((t) => estPasse(t.date, aujourdhui));
  const agendaPasse = (db.agendaEvents ?? []).filter((e) => estPasse(e.date, aujourdhui));

  const existante = (db.archives ?? []).find((a) => a.y1 === db.y1 && a.y2 === db.y2);
  const autresArchives = (db.archives ?? []).filter((a) => !(a.y1 === db.y1 && a.y2 === db.y2));

  const archive: SeasonArchive = {
    ...(existante ?? {}),
    y1: db.y1, y2: db.y2,
    membresCount: (db.membres ?? []).filter((m) => m.ok).length,
    archiveeLe: aujourdhui,
    config_tournois: fusion(existante?.config_tournois, tournoisPasses),
    inscrits_tournoi: fusion(existante?.inscrits_tournoi, (db.inscrits_tournoi ?? []).filter((i) => idsPasses.has(i.tournoiId))),
    interclubs: fusion(existante?.interclubs, interclubsPasses),
    tshirtOrders: fusion(existante?.tshirtOrders, db.tshirtOrders),
    agendaEvents: fusion(existante?.agendaEvents, agendaPasse),
    reunionReports: fusion(existante?.reunionReports, db.reunionReports),
    factures: fusion(existante?.factures, db.factures),
    recettes: fusion(existante?.recettes, db.recettes),
    polls: fusion(existante?.polls, db.polls),
    agItems: fusion(existante?.agItems, db.agItems),
    adherents: photo.adherents,
    prix: photo.prix,
    reportPrecedent: db.reportPrecedent ?? 0,
  };

  const reste: Partial<DB> = {
    config_tournois: (db.config_tournois ?? []).filter((t) => !idsPasses.has(t.id)),
    inscrits_tournoi: (db.inscrits_tournoi ?? []).filter((i) => !idsPasses.has(i.tournoiId)),
    interclubs: (db.interclubs ?? []).filter((t) => !estPasse(t.date, aujourdhui)),
    agendaEvents: (db.agendaEvents ?? []).filter((e) => !estPasse(e.date, aujourdhui)),
    tshirtOrders: [],
    tshirtOpen: false,
    factures: [],
    recettes: [],
    polls: [],
    agItems: [],
    reunionReports: [],
  };
  return { archive, autresArchives, reste };
}

/** Archives de la plus récente à la plus ancienne */
export const archivesTriees = (db: DB) => [...(db.archives ?? [])].sort((a, b) => b.y1 - a.y1);

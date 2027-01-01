// 🏛️ Assemblée générale : les mots et les dates, écrits partout pareil (accueil, espace adhérent, admin, PDF).
// Petit fichier à part : l'accueil n'a pas besoin de charger tout ce qui fabrique les PDF.
import { premierDuMois } from "@/lib/premierDuMois";

/** « assemblée générale » ou « assemblée générale extraordinaire » */
export const nomAG = (ag: { genre: string }) => `assemblée générale${ag.genre === "extraordinaire" ? " extraordinaire" : ""}`;
/** « 19:30 » → « 19 h 30 » */
export const heureFr = (h: string) => `${Number(h.slice(0, 2))} h${h.slice(3) === "00" ? "" : ` ${h.slice(3)}`}`;
/** « samedi 12 juin 2027 » */
export const jourComplet = (iso: string) => premierDuMois(new Date(iso + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }));

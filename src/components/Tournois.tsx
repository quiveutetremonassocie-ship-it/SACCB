"use client";

import { ChevronDown, ChevronUp, CalendarPlus, Car, MapPin, Phone, BellOff, Bell, Lock } from "lucide-react";
import { useEffect, useState } from "react";
import { DB, Tournoi, InscritTournoi, joueursCourts, nomJoueurSaisi } from "@/lib/types";
import { publicRegisterTournoiWithCovoiturage, memberToggleTournoiIgnored, memberListeAttente, memberRetirerBinome, ListesTournois } from "@/lib/db";
import { Partenaires, MonAttente, estMoi } from "./ListesTournoi";
import { Vague } from "./decor/Paysage";
import { MemberSession, accesReserve } from "@/lib/useMemberSession";
import ChampAdherent from "./ChampAdherent";
import { premierDuMois } from "@/lib/premierDuMois";

const today = new Date().toISOString().slice(0, 10);

function parseTournoiDate(dateStr: string): string | null {
  if (!dateStr) return null;
  // Format ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  // Autre format : tentative de parsing natif
  const d = new Date(dateStr);
  if (!isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return null;
}

// Clé de tri chronologique (dates en texte libre "25 mai 2026" comprises) ; date illisible → à la fin
function tournoiTime(t: Tournoi): number {
  const d = parseFreeDate(t.date);
  return d ? d.getTime() : Number.MAX_SAFE_INTEGER;
}

function isTermine(t: Tournoi) {
  const free = parseFreeDate(t.date);
  const parsed = free ? `${free.getFullYear()}-${String(free.getMonth() + 1).padStart(2, "0")}-${String(free.getDate()).padStart(2, "0")}` : parseTournoiDate(t.date);
  // Si la date est parsable, comparer avec aujourd'hui
  if (parsed) return parsed < today;
  // Date en texte libre non parsable → on ne sait pas, on considère "à venir" par défaut
  return false;
}


function getDaysLeft(dateLimit: string | null | undefined): number | null {
  if (!dateLimit) return null;
  let date: Date;
  if (dateLimit.includes("/")) {
    const [d, m, y] = dateLimit.split("/");
    date = new Date(`${y}-${m}-${d}`);
  } else {
    date = new Date(dateLimit);
  }
  if (isNaN(date.getTime())) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  date.setHours(0, 0, 0, 0);
  return Math.floor((date.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

// 📅 Helpers pour le download d'un fichier iCal (.ics) ajoutable dans tout agenda
function parseFreeDate(input: string): Date | null {
  if (!input) return null;
  const s = input.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  }
  if (/^\d{1,2}\/\d{1,2}\/\d{4}/.test(s)) {
    const [dd, mm, yyyy] = s.split("/");
    const d = new Date(`${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`);
    return isNaN(d.getTime()) ? null : d;
  }
  const months: Record<string, number> = {
    janvier: 0, fevrier: 1, février: 1, mars: 2, avril: 3, mai: 4, juin: 5,
    juillet: 6, aout: 7, août: 7, septembre: 8, octobre: 9, novembre: 10, decembre: 11, décembre: 11,
  };
  const m = s.toLowerCase().match(/(\d{1,2})(?:er|e|ème)?\s+([a-zéû]+)\s+(\d{4})/i);
  if (m) {
    const day = parseInt(m[1]);
    const month = months[m[2]];
    const year = parseInt(m[3]);
    if (month !== undefined) {
      return new Date(year, month, day);
    }
  }
  return null;
}

function downloadIcs(t: Tournoi) {
  const startDate = parseFreeDate(t.date);
  if (!startDate) {
    alert("La date du tournoi est dans un format non reconnu, impossible de l'ajouter au calendrier.");
    return;
  }
  // Si on peut extraire une heure dans le champ date (ex: "31 mai 2026 (8:30)" ou "...8h30"), on l'utilise
  const hourMatch = t.date.match(/(\d{1,2})[h:](\d{2})/);
  if (hourMatch) {
    startDate.setHours(parseInt(hourMatch[1]), parseInt(hourMatch[2]));
  } else {
    startDate.setHours(9, 0); // défaut 9h
  }
  // Fin = +6h par défaut (tournoi typique)
  const endDate = new Date(startDate.getTime() + 6 * 60 * 60 * 1000);

  function fmt(d: Date): string {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`;
  }
  function escapeIcs(s: string): string {
    return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
  }

  const uid = `tournoi-${t.id}@saccb.fr`;
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//SACCB//Tournoi//FR",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${fmt(new Date())}`,
    `DTSTART:${fmt(startDate)}`,
    `DTEND:${fmt(endDate)}`,
    `SUMMARY:🏸 ${escapeIcs(t.name)}`,
    `DESCRIPTION:${escapeIcs(`Tournoi de badminton SACCB${t.type ? ` (Double ${t.type})` : ""}. Plus d'infos sur https://saccb.fr/#tournois`)}`,
    "LOCATION:Sainte-Adresse",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");

  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `tournoi-${t.name.replace(/[^a-z0-9]/gi, "-").toLowerCase()}.ics`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(link.href);
}


/** Jour et mois courts d'un tournoi pour la colonne date (« 28 » / « nov. ») */
function jourEtMois(t: Tournoi): { jour: string; mois: string } {
  const d = parseFreeDate(t.date);
  if (!d) return { jour: "?", mois: "" };
  const jour = d.getDate() === 1 ? "1er" : String(d.getDate());
  return { jour, mois: d.toLocaleDateString("fr-FR", { month: "short" }) };
}

/** Date limite lisible : « 28 novembre » */
function limiteLisible(dateLimit?: string | null): string {
  if (!dateLimit) return "";
  const d = parseFreeDate(dateLimit);
  if (!d) return dateLimit;
  return d.getDate() === 1
    ? `1er ${d.toLocaleDateString("fr-FR", { month: "long" })}`
    : premierDuMois(d.toLocaleDateString("fr-FR", { day: "numeric", month: "long" }));
}

export default function Tournois({
  db,
  memberSession,
  onLoginRequest,
  membreNoms = [],
  readOnly = false,
  titrePrincipal = false,
  etat = "ok",
}: {
  etat?: "ok" | "chargement" | "erreur"; // tant que la liste n'est pas arrivée, on ne dit pas « aucun tournoi »
  titrePrincipal?: boolean; // page dédiée : ce titre est le titre principal de la page (h1, pour Google et les lecteurs d'écran)
  db: DB;
  memberSession: MemberSession | null;
  onLoginRequest: () => void;
  membreNoms?: string[];
  readOnly?: boolean;
}) {
  const tournois = db.config_tournois ?? [];
  // 📅 À venir : le plus proche en premier · Passés : le plus récent en premier
  const upcoming = tournois.filter((t) => !isTermine(t)).sort((a, b) => tournoiTime(a) - tournoiTime(b));
  const done = tournois.filter((t) => isTermine(t)).sort((a, b) => tournoiTime(b) - tournoiTime(a));
  const archives = db.archives ?? [];

  const hasPast = done.length > 0 || archives.length > 0;
  const [tab, setTab] = useState<"avenir" | "passes">("avenir");
  const [openArchive, setOpenArchive] = useState<string | null>(null);
  // 🤝 Partenaires et liste d'attente : la réponse du serveur remplace la version chargée avec la page
  const [maj, setMaj] = useState<ListesTournois | null>(null);
  useEffect(() => { setMaj(null); }, [db.cherchePartenaire, db.attenteTournois]);
  const listes: ListesTournois = maj ?? db;

  return (
    <section id="tournois" className="qs-bande clair" aria-labelledby="titre-tournois">
      <Vague couleur="clair" />
      <div className="qs-w">
        <div className="text-center mb-9">
          <h2 id="titre-tournois" className="qs-h2">
            {tab === "avenir" ? "Les prochains tournois" : "Les tournois passés"}
          </h2>
          {hasPast && (
            <button
              onClick={() => setTab(tab === "avenir" ? "passes" : "avenir")}
              className="btn-ghost mt-5"
            >
              {tab === "avenir" ? "Voir les tournois passés et le palmarès" : `Voir les tournois à venir${upcoming.length ? ` (${upcoming.length})` : ""}`}
            </button>
          )}
        </div>

        {/* ── Tournois à venir : feuille de matchs ── */}
        {tab === "avenir" && (
          upcoming.length === 0 ? (
            <div className="bg-white rounded-3xl p-8 text-center text-lg">
              {etat === "ok" ? "Aucun tournoi à venir pour le moment. Les prochains seront annoncés ici et par mail."
                : etat === "erreur" ? "Les tournois n'arrivent pas à se charger. Nouvel essai automatique dans quelques secondes…"
                : "Chargement des tournois…"}
            </div>
          ) : (
            <div className="grid gap-4">
              {upcoming.map((t) => {
                const inscrits = (db.inscrits_tournoi ?? []).filter((i) => i.tournoiId === t.id);
                return <TournoiLigne key={t.id} t={t} inscrits={inscrits} memberSession={memberSession} onLoginRequest={onLoginRequest} membreNoms={membreNoms} readOnly={readOnly} listes={listes} onMaj={setMaj} />;
              })}
            </div>
          )
        )}

        {/* ── Tournois passés (saison en cours) ── */}
        {tab === "passes" && done.length > 0 && (
          <div className="grid gap-4">
            {done.map((t) => {
              const inscrits = (db.inscrits_tournoi ?? []).filter((i) => i.tournoiId === t.id);
              return <TournoiTermineLigne key={t.id} t={t} inscrits={inscrits} memberSession={memberSession} onLoginRequest={onLoginRequest} />;
            })}
          </div>
        )}

        {/* ── Saisons précédentes ── */}
        {tab === "passes" && archives.length > 0 && (
          <div className="mt-10">
            <h3 className="text-3xl mb-4 text-center">Tournois archivés</h3>
            <div className="grid gap-3">
              {[...archives].reverse().map((archive) => {
                const key = `${archive.y1}-${archive.y2}`;
                const isOpen = openArchive === key;
                const nb = (archive.config_tournois ?? []).length;
                const hasResults = (archive.inscrits_tournoi ?? []).some((i) => i.resultat);
                return (
                  <div key={key} className="bg-white rounded-3xl px-6">
                    <button
                      onClick={() => setOpenArchive(isOpen ? null : key)}
                      aria-expanded={isOpen}
                      className="w-full flex items-center justify-between gap-3 py-4 min-h-[56px] text-left hover:text-fort"
                    >
                      <span className="flex flex-wrap items-baseline gap-x-3">
                        <span className="font-display font-bold text-2xl">Saison {archive.y1}-{archive.y2}</span>
                        <span className="text-slate-600">{nb ? `${nb} tournoi${nb > 1 ? "s" : ""}` : "Aucun tournoi"}{hasResults ? ", classements disponibles" : ""}</span>
                      </span>
                      {isOpen ? <ChevronUp className="w-5 h-5 shrink-0" /> : <ChevronDown className="w-5 h-5 shrink-0" />}
                    </button>
                    {isOpen && (
                      <div className="pb-5">
                        {!accesReserve(memberSession) ? (
                          <p className="text-slate-600 flex flex-wrap items-center gap-3">
                            {memberSession ? "Les détails des saisons passées sont réservés aux adhérents à jour de leur cotisation." : "Les détails des saisons passées sont réservés aux adhérents."}
                            {!memberSession && <button onClick={onLoginRequest} className="btn-primary">Se connecter</button>}
                          </p>
                        ) : nb ? (
                          <div className="grid gap-1">
                            {archive.config_tournois.map((t) => {
                              const inscrits = (archive.inscrits_tournoi ?? []).filter((i) => i.tournoiId === t.id);
                              return <TournoiTermineLigne key={t.id} t={t} inscrits={inscrits} memberSession={memberSession} onLoginRequest={onLoginRequest} />;
                            })}
                          </div>
                        ) : (
                          <p className="text-slate-600">Aucun tournoi enregistré pour cette saison.</p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

/** Liste des binômes inscrits (noms courts « Prénom N. ») */
function ListeBinomes({ inscrits, avecResultat = false }: { inscrits: InscritTournoi[]; avecResultat?: boolean }) {
  return (
    <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-1 mt-2">
      {/* (juste après la connexion, les noms arrivent une seconde après le reste) */}
      {inscrits.filter((i) => i.joueurs).map((i) => (
        <li key={i.id} className="flex items-baseline gap-2 text-slate-700">
          <span className="text-[#157A55] font-bold" aria-hidden="true">✓</span>
          <span>{joueursCourts(i.joueurs)}</span>
          {avecResultat && i.resultat && <span className="ml-auto text-slate-500 tabular-nums">{i.resultat}</span>}
        </li>
      ))}
    </ul>
  );
}

// ── Ligne d'un tournoi terminé (classement) ──────────────────────
function TournoiTermineLigne({ t, inscrits, memberSession, onLoginRequest }: {
  t: Tournoi; inscrits: InscritTournoi[];
  memberSession: MemberSession | null;
  onLoginRequest: () => void;
}) {
  const { jour, mois } = jourEtMois(t);
  const classement = inscrits.filter((i) => i.resultat).sort((a, b) => {
    const ra = parseInt(a.resultat?.split("/")[0] ?? "99");
    const rb = parseInt(b.resultat?.split("/")[0] ?? "99");
    return ra - rb;
  });

  return (
    <article className="grid grid-cols-[4.5rem_1fr] sm:grid-cols-[7rem_1fr] gap-x-4 sm:gap-x-7 bg-white rounded-3xl p-5 sm:p-7">
      <div className="text-center text-slate-500">
        <span className="block text-5xl sm:text-6xl font-bold leading-none tracking-tight">{jour}</span>
        <span className="text-lg font-bold">{mois}</span>
      </div>
      <div className="min-w-0">
        <h3 className="font-bold text-lg leading-snug">{t.name}</h3>
        <p className="text-slate-600">
          {t.type ? `Double ${t.type}, ` : ""}{inscrits.length} binôme{inscrits.length > 1 ? "s" : ""}, terminé
        </p>
        {!accesReserve(memberSession) ? (
          <p className="mt-2 text-slate-600">
            {memberSession ? "Résultats réservés aux adhérents à jour de leur cotisation." : <>Résultats réservés aux adhérents. <button onClick={onLoginRequest} className="font-bold text-fort underline underline-offset-4">Se connecter</button></>}
          </p>
        ) : classement.length > 0 ? (
          <ol className="mt-2 space-y-1">
            {classement.map((i) => {
              const rang = parseInt(i.resultat!.split("/")[0]);
              return (
                <li key={i.id} className="flex items-baseline gap-2">
                  <span className="font-display font-bold text-xl w-8 text-fort tabular-nums">{rang}<sup className="text-xs">{rang === 1 ? "er" : "e"}</sup></span>
                  <span className="text-slate-800">{joueursCourts(i.joueurs)}</span>
                  <span className="ml-auto text-slate-500 tabular-nums">{i.resultat}</span>
                </li>
              );
            })}
          </ol>
        ) : inscrits.length > 0 ? (
          <ListeBinomes inscrits={inscrits} />
        ) : null}
      </div>
    </article>
  );
}

// ── Ligne d'un tournoi à venir (feuille de matchs) ───────────────
function TournoiLigne({ t, inscrits, memberSession, onLoginRequest, membreNoms = [], readOnly = false, listes, onMaj }: {
  t: Tournoi; inscrits: InscritTournoi[]; memberSession: MemberSession | null; onLoginRequest: () => void; membreNoms?: string[]; readOnly?: boolean;
  listes: ListesTournois; onMaj: (l: ListesTournois) => void;
}) {
  const attente = (listes.attenteTournois ?? []).filter((e) => e.tournoiId === t.id && (!e.jusqua || new Date(e.jusqua) > new Date()));
  const cherchent = (listes.cherchePartenaire ?? []).filter((c) => c.tournoiId === t.id);
  const monAttente = attente.find((e) => estMoi(e, memberSession));
  const enAttente = !!monAttente;
  const monBinome = memberSession ? inscrits.find((i) => (i.joueurs || "").split(" / ").some((n) => n.trim() === memberSession.nom.trim())) : undefined;
  const dejaInscrit = !!monBinome;
  // Une place libérée est gardée pour la liste d'attente : pour les autres, le tournoi reste complet
  const isFull = !!(t.quota && inscrits.length + attente.length >= t.quota);
  const [ouvert, setOuvert] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showCovoiturage, setShowCovoiturage] = useState(false);
  const [covoSeats, setCovoSeats] = useState("");
  const [covoDepart, setCovoDepart] = useState("");
  const [covoContact, setCovoContact] = useState("");
  // Noms COMPLETS envoyés au serveur ; affichés « Prénom N. » dans les champs
  const [joueur1, setJoueur1] = useState(memberSession?.nom || "");
  const [joueur2, setJoueur2] = useState("");
  useEffect(() => { setJoueur1(memberSession?.nom || ""); }, [memberSession?.nom]);
  const daysLeft = getDaysLeft(t.dateLimit);
  const inscriptionsClosed = t.closed === true || (daysLeft !== null && daysLeft < 0);
  const { jour, mois } = jourEtMois(t);
  // 🔕 Le membre a-t-il dit "pas intéressé" pour ce tournoi ?
  const [ignored, setIgnored] = useState<boolean>(!!memberSession?.tournoisIgnored?.includes(t.id));
  const [togglingIgnored, setTogglingIgnored] = useState(false);
  const panneauId = `inscription-${t.id}`;

  async function toggleIgnoredFn() {
    if (!memberSession) return;
    const code = memberSession.memberCode || memberSession.adminCode || sessionStorage.getItem("saccb_member_code") || "";
    if (!code) {
      alert("Reconnectez-vous à votre espace adhérent pour modifier vos préférences.");
      return;
    }
    setTogglingIgnored(true);
    const r = await memberToggleTournoiIgnored(memberSession.email, code, memberSession.membreId, t.id, !ignored);
    setTogglingIgnored(false);
    if (r.ok) setIgnored(!ignored);
    else alert("Erreur : " + (r.reason || "inconnue"));
  }

  // ↩️ Retirer mon binôme (jusqu'à la date limite)
  async function seDesinscrire() {
    if (!memberSession || !monBinome || readOnly) return;
    const autre = monBinome.joueurs.split(" / ").find((n) => n.trim() !== memberSession.nom.trim()) ?? "ton partenaire";
    if (!confirm(`Désinscrire ton binôme de ${t.name} ?\n\n${joueursCourts(autre)} ne sera plus inscrit(e) non plus.`)) return;
    setSubmitting(true);
    const r = await memberRetirerBinome(memberSession, monBinome.id);
    setSubmitting(false);
    if (!r.ok) { alert(r.reason || "Erreur."); return; }
    alert(r.partenairePrevenu ? `C'est fait. ${joueursCourts(autre)} est prévenu(e) par mail.` : `C'est fait. Pense à prévenir ${joueursCourts(autre)}.`);
    window.location.reload();
  }

  // Offres de covoiturage pour ce tournoi
  const covoiturageOffers = inscrits.filter((i) => i.covoiturage && i.covoiturage.seats > 0);

  async function regT(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!memberSession) return;
    setSubmitting(true);
    if (!joueur1.trim() || !joueur2.trim()) { alert("Choisis les deux joueurs."); setSubmitting(false); return; }
    const p1 = nomJoueurSaisi(joueur1, membreNoms, true);
    const p2 = nomJoueurSaisi(joueur2, membreNoms, true);
    if (!p1 || !p2) { alert(`« ${(p1 ? joueur2 : joueur1).trim()} » : choisis la personne dans la liste, ou écris son prénom et son nom.`); setSubmitting(false); return; }
    const code = memberSession.memberCode || memberSession.adminCode || sessionStorage.getItem("saccb_member_code") || "";
    if (!code && !isFull) {
      alert("Vous devez être connecté à votre espace adhérent pour vous inscrire à un tournoi.");
      setSubmitting(false);
      return;
    }
    if (isFull) {
      const r = await memberListeAttente(memberSession, t.id, "inscrire", { p1, p2 });
      setSubmitting(false);
      if (!r.ok) { alert(r.reason || "Erreur."); return; }
      setOuvert(false);
      onMaj(r);
      return;
    }
    const covo = showCovoiturage && covoSeats && parseInt(covoSeats) > 0
      ? { seats: parseInt(covoSeats), depart: covoDepart || undefined, contact: covoContact || undefined }
      : null;
    try {
      const r = await publicRegisterTournoiWithCovoiturage(t.id, p1, p2, memberSession.email, code, covo);
      if (r.ok) { alert(`Inscription enregistrée pour ${t.name} !`); (e.target as HTMLFormElement).reset(); window.location.reload(); }
      else alert(r.reason || "Erreur.");
    } finally { setSubmitting(false); }
  }

  // État des inscriptions, en une phrase (couleur selon l'urgence)
  const etat = monAttente?.jusqua && !inscriptionsClosed
    ? { texte: "Une place t'attend", couleur: "text-[#157A55]" }
    : isFull
    ? { texte: attente.length > 0 ? `Complet, ${attente.length} binôme${attente.length > 1 ? "s" : ""} en attente` : "Complet", couleur: "text-[#C62828]" }
    : inscriptionsClosed
    ? { texte: "Inscriptions fermées", couleur: "text-[#C62828]" }
    : daysLeft === 0
    ? { texte: "Dernier jour pour s'inscrire", couleur: "text-[#C62828]" }
    : daysLeft !== null && daysLeft <= 3
    ? { texte: `Plus que ${daysLeft} jour${daysLeft > 1 ? "s" : ""} pour s'inscrire`, couleur: "text-[#B45309]" }
    : t.dateLimit
    ? { texte: `Inscriptions jusqu'au ${limiteLisible(t.dateLimit)}`, couleur: "text-[#157A55]" }
    : { texte: "Inscriptions ouvertes", couleur: "text-[#157A55]" };

  return (
    <article className="bg-white rounded-3xl p-5 sm:p-8">
      <div className="grid grid-cols-[4.5rem_1fr] sm:grid-cols-[7rem_1fr_auto] gap-x-4 sm:gap-x-8 gap-y-4 items-start">
        <div className="text-center text-fort">
          <span className="block text-6xl sm:text-8xl font-bold leading-[.85] tracking-tight">{jour}</span>
          <span className="text-xl sm:text-2xl font-bold">{mois}</span>
        </div>
        <div className="min-w-0">
          <h3 className="text-2xl sm:text-[1.9rem] leading-tight mb-1">{t.name}</h3>
          <p className="text-slate-600">
            {[t.type ? `Double ${t.type}` : "", t.quota ? `${inscrits.length} / ${t.quota} binômes` : inscrits.length === 0 ? "aucun binôme inscrit pour l'instant" : `${inscrits.length} binôme${inscrits.length > 1 ? "s" : ""} inscrit${inscrits.length > 1 ? "s" : ""}`].filter(Boolean).join(", ")}
          </p>
          <p className={`font-bold text-lg ${etat.couleur}`}>{etat.texte}</p>
          {/* Une pastille par place : pleine = prise */}
          {!!t.quota && t.quota <= 20 && (
            <span className="flex flex-wrap gap-1.5 mt-2" aria-hidden="true">
              {Array.from({ length: t.quota }, (_, i) => <i key={i} className={`w-5 h-5 rounded-full border-[3px] border-fort ${i < inscrits.length ? "bg-fort" : ""}`} />)}
            </span>
          )}
          {t.description && <p className="mt-2 text-slate-700 whitespace-pre-line max-w-[62ch]">{t.description}</p>}

          {/* Offres de covoiturage */}
          {accesReserve(memberSession) && covoiturageOffers.length > 0 && (
            <div className="mt-3">
              <p className="font-bold mb-2 flex items-center gap-2"><Car className="w-4 h-4 text-fort" aria-hidden="true" /> Covoiturage proposé</p>
              <ul className="space-y-1">
                {covoiturageOffers.map((i) => (
                  <li key={i.id} className="flex flex-wrap gap-x-4 text-slate-700">
                    <span className="font-bold text-fort">{i.covoiturage!.seats} place{i.covoiturage!.seats > 1 ? "s" : ""}</span>
                    <span>{joueursCourts(i.joueurs)}</span>
                    {i.covoiturage!.depart && <span className="inline-flex items-center gap-1 text-slate-600"><MapPin className="w-3.5 h-3.5" /> {i.covoiturage!.depart}</span>}
                    {i.covoiturage!.contact && <span className="inline-flex items-center gap-1 text-slate-600"><Phone className="w-3.5 h-3.5" /> {i.covoiturage!.contact}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {/* 👥 Binômes déjà inscrits */}
          {inscrits.length > 0 && (
            accesReserve(memberSession) ? (
              <div className="mt-3">
                <p className="font-bold text-sm text-slate-700">Déjà inscrits</p>
                <ListeBinomes inscrits={inscrits} />
                {monBinome && !inscriptionsClosed && (
                  <button type="button" onClick={seDesinscrire} disabled={submitting} className="text-slate-600 underline underline-offset-4 min-h-[44px]">Désinscrire mon binôme</button>
                )}
              </div>
            ) : (
              <p className="mt-3 text-sm text-slate-600">{memberSession ? "La liste des binômes inscrits est visible par les adhérents à jour de leur cotisation." : "La liste des binômes inscrits est visible par les adhérents connectés."}</p>
            )
          )}
          {memberSession && accesReserve(memberSession) && !inscriptionsClosed && (
            <>
              <MonAttente t={t} moi={memberSession} liste={attente} readOnly={readOnly} onMaj={onMaj} />
              {!enAttente && (
                <Partenaires t={t} moi={memberSession} liste={cherchent} inscrit={dejaInscrit} noms={membreNoms} readOnly={readOnly} onMaj={onMaj}
                  onChoisir={(nom) => { setJoueur2(nom); setOuvert(true); setTimeout(() => document.getElementById(panneauId)?.scrollIntoView({ behavior: "smooth", block: "center" }), 50); }} />
              )}
            </>
          )}
        </div>
        <div className="col-span-2 sm:col-span-1 sm:col-start-3 sm:row-start-1 sm:self-center max-sm:[&>button]:w-full">
          {enAttente ? null : isFull && (inscriptionsClosed || dejaInscrit) ? (
            <span className="inline-flex items-center gap-2 font-bold text-[#C62828] min-h-[48px]"><Lock className="w-4 h-4" /> Complet</span>
          ) : isFull ? (
            <button onClick={memberSession ? () => setOuvert((o) => !o) : onLoginRequest} aria-expanded={ouvert} aria-controls={panneauId} className="btn-ghost">{ouvert ? "Fermer" : "Liste d'attente"}</button>
          ) : inscriptionsClosed ? (
            <button onClick={() => setOuvert((o) => !o)} aria-expanded={ouvert} aria-controls={panneauId} className="btn-ghost">Me renseigner</button>
          ) : !memberSession ? (
            <button onClick={onLoginRequest} className="btn-primary !px-6">S&apos;inscrire</button>
          ) : (
            <button onClick={() => setOuvert((o) => !o)} aria-expanded={ouvert} aria-controls={panneauId} className={ouvert ? "btn-ghost !px-6" : "btn-primary !px-6"}>
              {ouvert ? "Fermer" : "S'inscrire"}
            </button>
          )}
        </div>
      </div>

      {ouvert && (
        <div id={panneauId} className="mt-5 pt-5 border-t-2 border-clair space-y-4">
          {inscriptionsClosed ? (
            <p className="text-slate-700">
              <strong>Vous souhaitez participer à ce tournoi ?</strong> Contactez un membre du bureau : il est peut-être encore possible de vous inscrire.
            </p>
          ) : memberSession && memberSession.paid !== true ? (
            <p className="text-slate-700">
              <strong>Adhésion à finaliser pour s&apos;inscrire.</strong> Renouvelez votre adhésion de la saison depuis votre espace adhérent pour pouvoir vous inscrire aux tournois.
            </p>
          ) : memberSession ? (
            <form onSubmit={readOnly ? (e: React.FormEvent) => { e.preventDefault(); alert("Mode présentation : les inscriptions sont désactivées."); } : regT} className="space-y-4">
              {isFull && <p className="text-slate-700"><strong>Ce tournoi est complet.</strong> Inscris ton binôme sur la liste d&apos;attente : si une place se libère, tu reçois un mail et elle vous est gardée 48 h.</p>}
              {/* La liste des adhérents s'ouvre sous le champ : évite les fautes de frappe */}
              <div className="grid sm:grid-cols-2 gap-3 items-start">
                <div>
                  <span className="label">Joueur 1</span>
                  <ChampAdherent className="input w-full" noms={membreNoms} placeholder="Joueur 1" value={joueur1} onChange={setJoueur1} />
                </div>
                <div>
                  <span className="label">Joueur 2 (partenaire)</span>
                  <ChampAdherent className="input w-full" noms={membreNoms} placeholder="Tape le prénom de ton partenaire" value={joueur2} onChange={setJoueur2} />
                </div>
              </div>

              {/* Covoiturage */}
              {!isFull && <div>
                <label className="inline-flex items-center gap-3 cursor-pointer min-h-[44px]">
                  <input type="checkbox" checked={showCovoiturage} onChange={(e) => setShowCovoiturage(e.target.checked)} className="w-5 h-5 rounded border-slate-400" />
                  <Car className="w-5 h-5 text-fort" aria-hidden="true" />
                  <span className="font-bold">Je propose des places en covoiturage</span>
                </label>
                {showCovoiturage && (
                  <div className="mt-2 grid sm:grid-cols-[6rem_1fr_1fr] gap-3">
                    <label className="block"><span className="label">Places</span><input className="input" type="number" min="1" max="7" required value={covoSeats} onChange={(e) => setCovoSeats(e.target.value)} placeholder="2" /></label>
                    <label className="block"><span className="label">Départ depuis</span><input className="input" value={covoDepart} onChange={(e) => setCovoDepart(e.target.value)} placeholder="Sainte-Adresse" /></label>
                    <label className="block"><span className="label">Contact (facultatif)</span><input className="input" value={covoContact} onChange={(e) => setCovoContact(e.target.value)} placeholder="Téléphone ou WhatsApp" /></label>
                  </div>
                )}
              </div>}

              <div className="flex flex-wrap items-center gap-3">
                <button type="submit" className="btn-primary !px-6" disabled={submitting}>{submitting ? "Envoi…" : isFull ? "Rejoindre la liste d'attente" : "Valider l'inscription"}</button>
                <button type="button" onClick={() => downloadIcs(t)} className="btn-ghost" title="Fichier à ouvrir avec Google Agenda, iPhone ou Outlook">
                  <CalendarPlus className="w-4 h-4" /> Ajouter à mon agenda
                </button>
              </div>

              {/* 🔕 « Pas intéressé(e) » : plus de rappel pour ce tournoi */}
              {!readOnly && (
                ignored ? (
                  <p className="text-slate-700 flex flex-wrap items-center gap-3">
                    Vous ne recevrez pas de rappel pour ce tournoi.
                    <button type="button" onClick={toggleIgnoredFn} disabled={togglingIgnored} className="btn-ghost"><Bell className="w-4 h-4" /> Réactiver les rappels</button>
                  </p>
                ) : (
                  <button type="button" onClick={toggleIgnoredFn} disabled={togglingIgnored} className="text-slate-600 underline underline-offset-4 inline-flex items-center gap-2 min-h-[44px]">
                    <BellOff className="w-4 h-4" /> {togglingIgnored ? "…" : "Pas intéressé(e), ne plus me rappeler ce tournoi"}
                  </button>
                )
              )}
            </form>
          ) : null}

        </div>
      )}
    </article>
  );
}

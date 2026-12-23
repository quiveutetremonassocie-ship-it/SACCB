"use client";

import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, CalendarPlus, MapPin, Clock, Plus, Pencil, Trash2, X, EyeOff, Eye, Smartphone, Copy, Check } from "lucide-react";
import type { AgendaEvent } from "@/lib/types";
import { EvenementAgenda, lienGoogle, telechargerIcs } from "@/lib/agenda";
import { premierDuMois } from "@/lib/premierDuMois";
import { Vague } from "./decor/Paysage";

const JOURS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
const COULEUR: Record<EvenementAgenda["genre"], { fond: string; nom: string }> = {
  tournoi: { fond: "var(--t1)", nom: "Tournoi" },
  interclub: { fond: "var(--t2)", nom: "Inter-clubs" },
  interne: { fond: "var(--t3)", nom: "Tournoi interne" },
  club: { fond: "var(--t4)", nom: "Vie du club" },
};

/**
 * 📲 Abonnement à l'agenda du club depuis le téléphone (lien personnel de l'adhérent).
 * Une fois abonné, les nouvelles dates apparaissent toutes seules dans l'appli Calendrier.
 */
function AbonnementAgenda({ lien }: { lien: string }) {
  const [ouvert, setOuvert] = useState(false);
  const [copie, setCopie] = useState(false);
  const webcal = lien.replace(/^https?:\/\//, "webcal://");
  const google = "https://calendar.google.com/calendar/render?cid=" + encodeURIComponent(webcal);
  async function copier() {
    try { await navigator.clipboard.writeText(lien); } catch { window.prompt("Copie ce lien :", lien); return; }
    setCopie(true);
    setTimeout(() => setCopie(false), 2500);
  }
  const bouton = "inline-flex items-center justify-center gap-1.5 text-base font-semibold px-4 min-h-[46px] rounded-full bg-white hover:bg-encre hover:text-white transition-colors";
  return (
    <div className="mt-6 max-w-xl mx-auto text-center">
      {!ouvert ? (
        <button onClick={() => setOuvert(true)} className="btn-accent">
          <Smartphone className="w-5 h-5" aria-hidden="true" /> Avoir les dates du club dans mon téléphone
        </button>
      ) : (
        <div className="bg-clair rounded-3xl p-5 sm:p-7 text-left">
          <div className="flex items-start justify-between gap-2">
            <p className="font-semibold text-encre">Les dates du club dans ton agenda</p>
            <button onClick={() => setOuvert(false)} className="p-1 -m-1 rounded-lg hover:bg-slate-100 text-slate-400" aria-label="Fermer"><X className="w-4 h-4" /></button>
          </div>
          <p className="text-sm text-slate-500 mt-1">Une seule fois : ensuite, les nouveaux tournois et événements s&apos;ajoutent tout seuls dans ton téléphone.</p>
          <div className="flex flex-wrap gap-2 mt-3">
            <a href={webcal} className={bouton}><CalendarPlus className="w-4 h-4" /> iPhone / Mac</a>
            <a href={google} target="_blank" rel="noopener noreferrer" className={bouton}><CalendarPlus className="w-4 h-4" /> Android / Google Agenda</a>
            <button onClick={copier} className={bouton}>{copie ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />} {copie ? "Lien copié" : "Copier le lien"}</button>
          </div>
          <p className="text-[12.5px] text-slate-400 mt-3">Ce lien est personnel : ne le partage pas. Google Agenda peut mettre quelques heures à afficher une nouvelle date.</p>
        </div>
      )}
    </div>
  );
}

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const joliJour = (d: string) => premierDuMois(new Date(d + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }));

/**
 * 📅 Agenda du club.
 * - Public : on clique sur un jour pour voir ses événements et les ajouter à son agenda (Google ou .ics).
 * - Admin (onChange fourni) : on clique sur un jour pour y ajouter un événement ; les événements « vie du club » se modifient/suppriment.
 */
export default function Agenda({
  evenements,
  clubEvents,
  onChange,
  onMasquer,
  onAdmin,
  sansTitre,
  lienAbonnement,
}: {
  evenements: EvenementAgenda[];
  clubEvents?: AgendaEvent[];
  onChange?: (next: AgendaEvent[]) => void | Promise<void>;
  onMasquer?: (id: string, masquer: boolean) => void | Promise<void>; // admin : retirer / remettre un tournoi dans l'agenda
  onAdmin?: () => void; // admin connecté sur le site : lien vers la gestion de l'agenda
  sansTitre?: boolean;
  lienAbonnement?: string; // 📲 adhérent : lien personnel pour abonner son téléphone à l'agenda du club
}) {
  const aujourdhui = iso(new Date());
  const [mois, setMois] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [jour, setJour] = useState<string | null>(null);
  const [form, setForm] = useState<AgendaEvent | null>(null);
  const admin = !!onChange;

  const parJour = useMemo(() => {
    const m = new Map<string, EvenementAgenda[]>();
    for (const e of evenements) m.set(e.date, [...(m.get(e.date) || []), e]);
    return m;
  }, [evenements]);

  // Grille du mois (semaines commençant le lundi)
  const cases = useMemo(() => {
    const premier = new Date(mois);
    const decalage = (premier.getDay() + 6) % 7;
    const debut = new Date(premier);
    debut.setDate(1 - decalage);
    const nbJours = new Date(mois.getFullYear(), mois.getMonth() + 1, 0).getDate();
    const total = Math.ceil((decalage + nbJours) / 7) * 7;
    return Array.from({ length: total }, (_, i) => { const d = new Date(debut); d.setDate(debut.getDate() + i); return d; });
  }, [mois]);

  const aVenir = evenements.filter((e) => e.date >= aujourdhui).slice(0, 30);
  const liste = jour ? parJour.get(jour) || [] : aVenir;

  function changerMois(n: number) {
    setMois(new Date(mois.getFullYear(), mois.getMonth() + n, 1));
    setJour(null);
  }

  async function enregistrer() {
    if (!form || !onChange) return;
    if (!form.titre.trim() || !form.date) { alert("Donne au moins un titre et une date."); return; }
    const propre: AgendaEvent = {
      id: form.id, titre: form.titre.trim().slice(0, 120), date: form.date,
      ...(form.heureDebut ? { heureDebut: form.heureDebut } : {}),
      ...(form.heureFin ? { heureFin: form.heureFin } : {}),
      ...(form.lieu?.trim() ? { lieu: form.lieu.trim().slice(0, 200) } : {}),
      ...(form.description?.trim() ? { description: form.description.trim().slice(0, 1000) } : {}),
    };
    const autres = (clubEvents || []).filter((e) => e.id !== form.id);
    await onChange([...autres, propre]);
    setJour(propre.date);
    setForm(null);
  }

  async function supprimer(id: string) {
    if (!onChange) return;
    const e = (clubEvents || []).find((x) => x.id === id);
    if (!e || !confirm(`Supprimer « ${e.titre} » de l'agenda ?`)) return;
    await onChange((clubEvents || []).filter((x) => x.id !== id));
  }

  const nouveau = (date: string): AgendaEvent => ({ id: "ev-" + Date.now().toString(36), titre: "", date });

  const carte = (e: EvenementAgenda) => (
        <li key={e.id} className={`rounded-3xl bg-white p-5 ${e.masque ? "opacity-60" : ""}`}>
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <span className="inline-block text-base font-semibold px-3 py-0.5 rounded-full text-encre" style={{ background: COULEUR[e.genre].fond, boxShadow: "inset 0 0 0 2px var(--ink)" }}>{COULEUR[e.genre].nom}</span>
              {e.masque && <span className="ml-1.5 inline-block text-[12px] uppercase tracking-wider font-semibold px-1.5 py-0.5 rounded border bg-slate-100 text-slate-600 border-slate-300">Retiré de l&apos;agenda</span>}
              <p className="font-bold text-xl leading-tight mt-2 [overflow-wrap:anywhere]">{e.titre}</p>
              <p className="text-base mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
                {!jour && <span className="first-letter:uppercase">{joliJour(e.date)}</span>}
                {e.heureDebut && <span className="inline-flex items-center gap-1"><Clock className="w-3 h-3" />{e.heureDebut.replace(":", "h")}{e.heureFin ? ` → ${e.heureFin.replace(":", "h")}` : ""}</span>}
                {e.lieu && <span className="inline-flex items-center gap-1"><MapPin className="w-3 h-3" />{e.lieu}</span>}
              </p>
              {e.description && <p className="text-base mt-1 whitespace-pre-line [overflow-wrap:anywhere]">{e.description}</p>}
            </div>
            {admin && e.modifiable && (
              <div className="flex gap-1 shrink-0">
                <button onClick={() => { const c = (clubEvents || []).find((x) => x.id === e.id); if (c) setForm({ ...c }); }} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500" title="Modifier"><Pencil className="w-4 h-4" /></button>
                <button onClick={() => supprimer(e.id)} className="p-1.5 rounded-lg hover:bg-red-50 text-red-500" title="Supprimer"><Trash2 className="w-4 h-4" /></button>
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2 mt-2">
            <a href={lienGoogle(e)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-base font-semibold px-4 min-h-[44px] rounded-full bg-clair hover:bg-encre hover:text-white transition-colors">
              <CalendarPlus className="w-3.5 h-3.5" /> Google Agenda
            </a>
            <button onClick={() => telechargerIcs(e)} className="inline-flex items-center gap-1.5 text-base font-semibold px-4 min-h-[44px] rounded-full bg-clair hover:bg-encre hover:text-white transition-colors">
              <CalendarPlus className="w-3.5 h-3.5" /> iPhone / Outlook
            </button>
          </div>
          {admin && !e.modifiable && (
            <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
              <p className="text-[12.5px] text-slate-400">{e.masque ? "Les adhérents ne le voient plus dans l'agenda (le tournoi existe toujours)." : "Ajouté automatiquement : se modifie dans la rubrique du tournoi."}</p>
              {onMasquer && (
                <button onClick={() => onMasquer(e.id, !e.masque)} className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-lg border border-slate-300 text-slate-600 hover:bg-slate-100">
                  {e.masque ? <><Eye className="w-3.5 h-3.5" /> Remettre dans l&apos;agenda</> : <><EyeOff className="w-3.5 h-3.5" /> Retirer de l&apos;agenda</>}
                </button>
              )}
            </div>
          )}
        </li>
  );

  const contenu = (
    <div className="grid lg:grid-cols-[1.15fr_1fr] gap-5 text-left">
      {/* ── Calendrier du mois ── */}
      <div className="min-w-0 bg-clair rounded-3xl p-4 sm:p-7">
        <div className="flex items-center justify-between mb-3">
          <button onClick={() => changerMois(-1)} className="w-12 h-12 rounded-full bg-white hover:bg-encre hover:text-white flex items-center justify-center" aria-label="Mois précédent"><ChevronLeft className="w-5 h-5" /></button>
          <p className="font-bold text-2xl capitalize">{mois.toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}</p>
          <button onClick={() => changerMois(1)} className="w-12 h-12 rounded-full bg-white hover:bg-encre hover:text-white flex items-center justify-center" aria-label="Mois suivant"><ChevronRight className="w-5 h-5" /></button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center">
          {JOURS.map((j) => <div key={j} className="text-base font-semibold py-1">{j}</div>)}
          {cases.map((d) => {
            const k = iso(d);
            const evs = parJour.get(k) || [];
            const horsMois = d.getMonth() !== mois.getMonth();
            const choisi = jour === k;
            return (
              <button
                key={k}
                onClick={() => { setJour(choisi ? null : k); setForm(null); }}
                className={`relative aspect-square w-full max-w-[60px] mx-auto rounded-full flex items-center justify-center text-lg transition
                  ${choisi ? "!bg-encre !text-white font-bold" : evs.length ? "font-bold" : "hover:bg-white"}
                  ${horsMois && !choisi ? "text-slate-500 !text-base" : ""}`}
                style={choisi ? undefined : evs.length ? { background: COULEUR[evs[0].genre].fond, boxShadow: `inset 0 0 0 ${k === aujourdhui ? 4 : 2}px var(--ink)` } : k === aujourdhui ? { background: "#fff", boxShadow: "inset 0 0 0 3px var(--fort)" } : undefined}
                aria-pressed={choisi}
                aria-label={`${joliJour(k)}${evs.length ? `, ${evs.map((e) => e.titre).join(", ")}` : ""}`}
              >
                <span>{d.getDate()}</span>
                {evs.length > 1 && <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-encre text-white text-[12px] font-bold flex items-center justify-center" aria-hidden="true">{evs.length}</span>}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-4 text-base">
          {(Object.keys(COULEUR) as EvenementAgenda["genre"][]).map((g) => (
            <span key={g} className="inline-flex items-center gap-1.5"><span className="w-4 h-4 rounded-full" style={{ background: COULEUR[g].fond, boxShadow: "inset 0 0 0 2px var(--ink)" }} />{COULEUR[g].nom}</span>
          ))}
        </div>
      </div>

      {/* ── Événements du jour choisi (ou prochains événements) ── */}
      <div className="min-w-0 bg-clair rounded-3xl p-4 sm:p-7 flex flex-col">
        <div className="flex items-center justify-between gap-2 mb-3">
          <p className="font-bold text-2xl first-letter:uppercase">{jour ? joliJour(jour) : "Prochain événement"}</p>
          {jour && <button onClick={() => { setJour(null); setForm(null); }} className="text-base font-semibold underline underline-offset-4 min-h-[44px]">Tout voir</button>}
        </div>

        {form ? (
          <div className="space-y-2">
            <input className="input w-full !text-sm" placeholder="Titre (ex. Soirée de Noël, AG, stage jeunes…)" value={form.titre} onChange={(e) => setForm({ ...form, titre: e.target.value })} autoFocus />
            <div className="grid grid-cols-3 gap-2">
              <label className="text-[12.5px] text-slate-500">Date<input type="date" className="input w-full !text-sm" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
              <label className="text-[12.5px] text-slate-500">Début<input type="time" className="input w-full !text-sm" value={form.heureDebut || ""} onChange={(e) => setForm({ ...form, heureDebut: e.target.value })} /></label>
              <label className="text-[12.5px] text-slate-500">Fin<input type="time" className="input w-full !text-sm" value={form.heureFin || ""} onChange={(e) => setForm({ ...form, heureFin: e.target.value })} /></label>
            </div>
            <input className="input w-full !text-sm" placeholder="Lieu (facultatif)" value={form.lieu || ""} onChange={(e) => setForm({ ...form, lieu: e.target.value })} />
            <textarea className="input w-full !text-sm" rows={3} placeholder="Détails (facultatif)" value={form.description || ""} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            <div className="flex gap-2">
              <button onClick={enregistrer} className="btn-primary !text-sm flex-1">Enregistrer</button>
              <button title="Annuler" onClick={() => setForm(null)} className="btn-ghost !text-sm"><X className="w-4 h-4" /></button>
            </div>
            <p className="text-[12.5px] text-slate-400">Laisse les heures vides pour un événement sur toute la journée.</p>
          </div>
        ) : (
          <>
            {liste.length === 0 ? (
              <p className="text-lg bg-white rounded-3xl p-5">{jour ? "Rien de prévu ce jour-là." : "Aucun événement à venir pour l'instant."}</p>
            ) : (
              <ul className="space-y-3">
                {(jour ? liste : liste.slice(0, 1)).map(carte)}
              </ul>
            )}
            {/* Les autres événements à venir restent repliés pour ne pas répéter la rubrique Tournois */}
            {!jour && liste.length > 1 && (
              <details className="group mt-3">
                <summary className="list-none cursor-pointer select-none inline-flex items-center gap-1.5 text-base font-semibold px-4 min-h-[46px] rounded-full bg-white [&::-webkit-details-marker]:hidden">
                  <ChevronRight className="w-4 h-4 transition-transform group-open:rotate-90" />
                  <span className="group-open:hidden">Voir les {liste.length - 1} autres événements à venir</span>
                  <span className="hidden group-open:inline">Masquer les autres événements</span>
                </summary>
                <ul className="space-y-3 mt-3">{liste.slice(1).map(carte)}</ul>
              </details>
            )}
            {admin && (
              <button onClick={() => setForm(nouveau(jour || aujourdhui))} className="mt-4 inline-flex items-center justify-center gap-1.5 text-sm font-semibold px-3 py-2 rounded-xl border-2 border-dashed border-emerald-300 text-emerald-700 hover:bg-emerald-50">
                <Plus className="w-4 h-4" /> Ajouter un événement{jour ? " ce jour-là" : ""}
              </button>
            )}
            {!admin && onAdmin && (
              <button onClick={onAdmin} className="mt-4 text-xs text-slate-500 hover:text-encre underline self-start">➕ Ajouter un événement (admin)</button>
            )}
          </>
        )}
      </div>
    </div>
  );

  if (sansTitre) return contenu;
  return (
    <section id="agenda" className="qs-bande blanc">
      <Vague couleur="blanc" />
      <div className="qs-w">
        <h2 className="qs-h2">Les dates du club</h2>
        <p className="qs-intro mb-9">Tournois, rencontres et vie du club. Clique sur une date pour l&apos;ajouter à ton agenda.</p>
        {contenu}
        {lienAbonnement && <AbonnementAgenda lien={lienAbonnement} />}
      </div>
    </section>
  );
}

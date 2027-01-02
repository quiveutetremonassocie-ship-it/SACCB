"use client";

import { useEffect, useRef, useState } from "react";
import { Search, Shuffle, Undo2, Users } from "lucide-react";
import { InterClub, InterClubBinome, Membre } from "@/lib/types";
import { auTirage, peutJouer, resumeTirage, tirerBinomes, Tirage } from "@/lib/tirage";

const uid = () => (typeof crypto.randomUUID === "function" ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2));
const bouton = "text-xs font-semibold rounded-lg px-3 py-2 border flex flex-nowrap-keep items-center gap-1.5 disabled:opacity-50";
const vert = `${bouton} text-emerald-700 bg-emerald-50 border-emerald-200 hover:bg-emerald-100`;
const gris = `${bouton} text-slate-600 bg-white border-slate-300 hover:bg-slate-50`;

/** 🎲 On coche les personnes qui jouent, le site forme les binômes au hasard. Rien n'est inscrit avant « Garder ces binômes ». */
export default function TirageAuSort({
  t, membres, type, quota, court, onSave, onRefresh,
}: {
  t: InterClub;
  membres: Membre[];
  type?: string; // type choisi dans la fiche, même pas encore enregistré
  quota: number;
  court: (nom: string) => string;
  onSave: (binomes: InterClubBinome[], aTirer: { id: string }[]) => Promise<void>;
  onRefresh?: () => Promise<void>;
}) {
  // La dernière version : un adhérent a pu s'inscrire pendant que le tirage est à l'écran
  const actuel = useRef({ t, membres, onSave });
  actuel.current = { t, membres, onSave };
  const [choix, setChoix] = useState<Set<string> | null>(null); // liste ouverte pour cocher
  const [cherche, setCherche] = useState("");
  const [niveau, setNiveau] = useState("");
  const [tirage, setTirage] = useState<Tirage<Membre> | null>(null);
  const [montres, setMontres] = useState(0);
  const [busy, setBusy] = useState(false);

  // Les binômes apparaissent l'un après l'autre (4 secondes au plus)
  const nb = tirage?.binomes.length ?? 0;
  useEffect(() => {
    if (!tirage || montres >= nb) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { setMontres(nb); return; }
    const x = setTimeout(() => setMontres((n) => n + 1), Math.min(450, 4000 / nb));
    return () => clearTimeout(x);
  }, [tirage, montres, nb]);

  const binomes = t.clubs.flatMap((c) => c.binomes);
  const pris = new Set(binomes.flatMap((b) => b.membres || []));
  const libres = membres.filter((m) => !pris.has(m.id) && !m.enAttente).sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  const proposes = libres.filter((m) => peutJouer(type, m.sexe));
  const aCompleter = libres.filter((m) => !m.sexe && !peutJouer(type, m.sexe)).map((m) => court(m.nom));
  const coches = choix ? proposes.filter((m) => choix.has(m.id)).length : 0;
  const liste = auTirage(t, membres);
  const places = quota - binomes.length;
  const prevus = tirerBinomes(liste, type).binomes.length;
  const tires = binomes.filter((b) => b.tire);
  const ids = (l: Membre[]) => l.map((m) => ({ id: m.id }));
  const noms = (l: Membre[]) => l.map((m) => court(m.nom)).join(", ");

  async function enregistrer(b: InterClubBinome[], aTirer: { id: string }[]) {
    setBusy(true);
    try { await actuel.current.onSave(b, aTirer); return true; } catch { return false; } finally { setBusy(false); }
  }

  async function garderListe() {
    if (!choix) return;
    const voulus = proposes.filter((m) => choix.has(m.id));
    const memes = voulus.length === liste.length && liste.every((m) => choix.has(m.id));
    if (memes || await enregistrer(binomes, ids(voulus))) { setChoix(null); setCherche(""); }
  }

  function tirer() {
    setMontres(0);
    setTirage(tirerBinomes(liste, type));
  }

  async function garderTirage() {
    if (!tirage) return;
    setBusy(true);
    try {
      if (onRefresh) await Promise.race([onRefresh().catch(() => {}), new Promise((r) => setTimeout(r, 6000))]);
      await new Promise((r) => setTimeout(r, 60)); // le temps que l'écran prenne la nouvelle version
    } finally { setBusy(false); }
    const { t: la, membres: gens } = actuel.current;
    if (la.live) { alert("Le tournoi vient d'être lancé : le tirage n'est pas gardé."); setTirage(null); return; }
    const attendent = new Set(auTirage(la, gens).map((m) => m.id));
    const tirees = tirage.binomes.flat();
    const parties = tirees.filter((m) => !attendent.has(m.id));
    if (parties.length) { alert(`La liste vient de changer (${noms(parties)}) : refais le tirage.`); setTirage(null); return; }
    const deja = la.clubs.flatMap((c) => c.binomes);
    if (deja.length + tirage.binomes.length > quota) { alert(`Il ne reste plus assez de places (${quota} binômes max). Augmente « Binômes max », puis garde le tirage.`); return; }
    const createdAt = new Date().toISOString();
    const partis = new Set(tirees.map((m) => m.id));
    const nv = t.niveaux.length === 1 ? t.niveaux[0] : t.niveaux.includes(niveau) ? niveau : "";
    const fait = await enregistrer(
      [...deja, ...tirage.binomes.map(([a, b]) => ({ id: uid(), joueur1: a.nom, joueur2: b.nom, niveau: nv, membres: [a.id, b.id], tire: true, createdAt }))],
      (la.aTirer || []).filter((x) => !partis.has(x.id)),
    );
    if (fait) setTirage(null);
  }

  async function defaire() {
    const gens = tires.flatMap((b) => b.membres || []);
    if (!confirm(`Défaire ${tires.length > 1 ? `les ${tires.length} binômes tirés` : "le binôme tiré"} au sort ?\n\nLes ${gens.length} personnes reviennent dans la liste : tu pourras refaire un tirage.`)) return;
    await enregistrer(binomes.filter((b) => !b.tire), [...(t.aTirer || []).filter((x) => !gens.includes(x.id)), ...gens.map((id) => ({ id }))]);
  }

  const sansAccent = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const visibles = proposes.filter((m) => sansAccent(m.nom).includes(sansAccent(cherche.trim())));
  const finis = tirage && montres >= nb;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-3">
      <div>
        <p className="text-sm font-bold text-slate-800">🎲 Tirage au sort</p>
        <p className="text-[12.5px] text-slate-500">
          Coche toutes les personnes qui jouent, le site forme les binômes au hasard{type === "Mixte" ? " (une fille et un garçon)" : ""}.
        </p>
      </div>

      {choix ? (
        <div className="space-y-2">
          {proposes.length > 10 && (
            <label className="relative block">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input className="input w-full !text-sm !pl-9" value={cherche} onChange={(e) => setCherche(e.target.value)} placeholder="Chercher un prénom" aria-label="Chercher un prénom" />
            </label>
          )}
          <div className="flex items-center justify-between gap-2 text-[12.5px]">
            <span className="text-slate-600 font-semibold">{coches} personne{coches > 1 ? "s" : ""} cochée{coches > 1 ? "s" : ""}</span>
            <span className="flex flex-nowrap-keep gap-3">
              <button type="button" onClick={() => setChoix(new Set([...choix, ...visibles.map((m) => m.id)]))} className="text-blue-700 hover:underline py-1">Tout cocher</button>
              <button type="button" onClick={() => setChoix(new Set())} className="text-blue-700 hover:underline py-1">Tout décocher</button>
            </span>
          </div>
          <div className="max-h-72 overflow-y-auto rounded-lg border border-slate-200 grid sm:grid-cols-2">
            {visibles.map((m) => (
              <label key={m.id} className="flex flex-nowrap-keep items-center gap-2.5 px-3 py-2.5 text-sm text-slate-700 cursor-pointer hover:bg-slate-50 border-b border-slate-100">
                <input
                  type="checkbox" className="w-4 h-4" checked={choix.has(m.id)}
                  onChange={() => { const n = new Set(choix); if (n.has(m.id)) n.delete(m.id); else n.add(m.id); setChoix(n); }}
                />
                <span className="min-w-0 truncate">{court(m.nom)}</span>
              </label>
            ))}
            {visibles.length === 0 && <p className="text-sm text-slate-500 px-3 py-3">{proposes.length ? "Personne à ce nom." : "Personne à proposer pour ce type de tournoi."}</p>}
          </div>
          {aCompleter.length > 0 && (
            <p className="text-[12.5px] text-amber-700">
              Pas proposé{aCompleter.length > 1 ? "s" : ""}, car « fille / garçon » n&apos;est pas rempli sur leur fiche : {aCompleter.slice(0, 6).join(", ")}{aCompleter.length > 6 ? ` et ${aCompleter.length - 6} autre${aCompleter.length > 7 ? "s" : ""}` : ""}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={garderListe} disabled={busy} className={vert}>{busy ? "Enregistrement…" : "Enregistrer la liste"}</button>
            <button type="button" onClick={() => { setChoix(null); setCherche(""); }} disabled={busy} className={gris}>Annuler</button>
          </div>
        </div>
      ) : tirage ? (
        <div className="space-y-3">
          <ol className="rounded-lg border border-emerald-200 bg-emerald-50 divide-y divide-emerald-100" aria-label="Binômes tirés au sort">
            {tirage.binomes.map(([a, b], i) => (
              <li key={a.id} className="flex flex-nowrap-keep items-center gap-2 px-3 py-2 text-sm text-slate-800">
                <span className="w-5 shrink-0 text-[12.5px] text-slate-500 font-semibold">{i + 1}.</span>
                <span className="flex-1 min-w-0 truncate font-semibold">{i < montres ? `${court(a.nom)} / ${court(b.nom)}` : <span className="text-slate-400">…</span>}</span>
              </li>
            ))}
          </ol>
          {finis && tirage.restent.length > 0 && (
            <p className="text-[12.5px] text-amber-700">Sans partenaire ({tirage.restent.length > 1 ? "restent" : "reste"} dans la liste) : {noms(tirage.restent)}</p>
          )}
          <p className="sr-only" aria-live="polite">{finis ? "Tirage terminé" : ""}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={garderTirage} disabled={busy || !finis} className={vert}>{busy ? "Enregistrement…" : "Garder ces binômes"}</button>
            <button type="button" onClick={tirer} disabled={busy || !finis} className={gris}><Shuffle className="w-3.5 h-3.5" /> Refaire le tirage</button>
            <button type="button" onClick={() => setTirage(null)} disabled={busy} className={gris}>Annuler</button>
          </div>
        </div>
      ) : (
        <>
          {liste.length > 0 && (
            <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2">
              <p className="text-sm font-semibold text-slate-800">{resumeTirage(liste, type)}</p>
              <p className="text-[12.5px] text-slate-600">{noms(liste)}</p>
            </div>
          )}
          {prevus > 0 && t.niveaux.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12.5px] text-slate-500">Niveau de ces binômes :</span>
              {["", ...t.niveaux].map((n) => (
                <button key={n} type="button" onClick={() => setNiveau(n)} aria-pressed={niveau === n}
                  className={`text-xs px-3 py-1 rounded-full border font-semibold ${niveau === n ? "bg-encre text-white border-encre" : "bg-white text-slate-600 border-slate-300"}`}>
                  {n || "Mélangé"}
                </button>
              ))}
            </div>
          )}
          {prevus > places && (
            <p className="text-[12.5px] text-amber-700">
              {places > 0 ? `Il ne reste que ${places} place${places > 1 ? "s" : ""} pour ${prevus} binômes` : "Le tournoi est complet"} : augmente « Binômes max » juste au-dessus.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {prevus > 0 && (
              <button type="button" onClick={tirer} disabled={busy || prevus > places} className={`${bouton} text-white bg-emerald-700 border-emerald-700 hover:bg-emerald-800`}>
                <Shuffle className="w-3.5 h-3.5" /> Tirer au sort {prevus > 1 ? `les ${prevus} binômes` : "le binôme"}
              </button>
            )}
            <button type="button" onClick={() => setChoix(new Set(liste.map((m) => m.id)))} disabled={busy} className={liste.length ? gris : vert}>
              <Users className="w-3.5 h-3.5" /> {liste.length ? "Modifier la liste" : "Choisir les personnes"}
            </button>
            {tires.length > 0 && (
              <button type="button" onClick={defaire} disabled={busy} className={gris}>
                <Undo2 className="w-3.5 h-3.5" /> Défaire le tirage ({tires.length} binôme{tires.length > 1 ? "s" : ""})
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

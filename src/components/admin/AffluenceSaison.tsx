"use client";

import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { affluence, enChiffre, personnes, rangJour, saisonsAffluence, semaineDe, type SeancePassee } from "@/lib/affluence";
import { pdfAffluence } from "@/lib/pdfAffluence";
import { jourDeSeance } from "../SondageSemaine";

/** 📊 Affluence de la saison, d'après les réponses au sondage : une ligne par jour de la semaine, une barre par séance */
export default function AffluenceSaison({ seances }: { seances: SeancePassee[] }) {
  const saisons = useMemo(() => saisonsAffluence(seances), [seances]);
  const [choix, setChoix] = useState<number | null>(null);
  const [vue, setVue] = useState<{ jour: number; semaine: number } | null>(null); // la barre touchée
  const [enCours, setEnCours] = useState(false);
  const saison = choix !== null && saisons.includes(choix) ? choix : saisons[0];
  const a = useMemo(() => affluence(seances, saison), [seances, saison]);
  if (!a) return null;
  const { liste, debut, nbSemaines, semaines, lignes, mois, max, extremes } = a;
  const touchees = vue ? liste.filter((x) => rangJour(x.date) === vue.jour && semaineDe(x.date) === vue.semaine) : [];

  /** Au doigt ou à la souris : la séance la plus proche sur la ligne (les barres sont trop fines pour être visées) */
  const viser = (e: React.PointerEvent<HTMLDivElement>, jour: number, l: SeancePassee[]) => {
    const r = e.currentTarget.getBoundingClientRect(), ici = debut + ((e.clientX - r.left) / r.width) * nbSemaines - 0.5;
    const s = l.map((x) => semaineDe(x.date)).reduce((a, b) => (Math.abs(b - ici) < Math.abs(a - ici) ? b : a));
    if (vue?.jour !== jour || vue.semaine !== s) setVue({ jour, semaine: s });
  };

  return (
    <div className="mt-3 bg-white rounded-2xl px-4 py-3 text-encre">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <h5 className="font-bold text-lg leading-tight">Affluence de la saison</h5>
        {saisons.length > 1 && (
          <select aria-label="Saison à regarder" className="input !w-auto" value={saison} onChange={(e) => { setChoix(Number(e.target.value)); setVue(null); }}>
            {saisons.map((a) => <option key={a} value={a}>{a}-{a + 1}</option>)}
          </select>
        )}
      </div>
      {extremes && <p className="mt-1">Le plus de monde : <b>le {extremes.plein}</b>. Le plus calme : <b>le {extremes.calme}</b>.</p>}
      <p className="mt-1 text-sm text-slate-600 min-h-[42px] sm:min-h-[21px]" aria-live="polite">
        {touchees.length > 0
          ? <span className="font-semibold text-encre">{jourDeSeance(touchees[0].date)} : {touchees.map((x) => personnes(x.nb)).join(", puis ")}</span>
          : "D'après les réponses au sondage. Touche une barre pour voir le jour."}
      </p>

      {lignes.map(({ nom, jour, l, moy }) => (
        <div key={jour} className="mt-3">
          <p className="flex items-baseline justify-between gap-3"><b>{nom}</b><span className="text-sm"><b className="text-base">{enChiffre(moy)}</b> en moyenne</span></p>
          <div role="img" aria-label={`${nom} : ${enChiffre(moy)} en moyenne, ${l.length} séance${l.length > 1 ? "s" : ""}, au plus ${personnes(Math.max(...l.map((x) => x.nb)))}`}
            className="mt-1 h-14 flex border-b border-slate-300 cursor-pointer" style={{ touchAction: "pan-y" }}
            onPointerDown={(e) => viser(e, jour, l)} onPointerMove={(e) => viser(e, jour, l)} onPointerLeave={(e) => { if (e.pointerType === "mouse") setVue(null); }}>
            {semaines.map((s) => (
              <span key={s} className="h-full flex-1 min-w-0 flex items-end justify-center px-px">
                {l.filter((x) => semaineDe(x.date) === s).map((x) => (
                  <span key={x.id} className={`block flex-1 ${vue?.jour === jour && vue.semaine === s ? "bg-acc" : x.nb === 0 ? "bg-slate-500" : "bg-fort"}`}
                    style={{ height: x.nb === 0 ? 2 : `${Math.max(6, (x.nb / max) * 100)}%`, maxWidth: 24, borderRadius: x.nb === 0 ? 0 : "4px 4px 0 0" }} />
                ))}
              </span>
            ))}
          </div>
        </div>
      ))}
      <div aria-hidden="true" className="relative h-5 mt-1 text-xs text-slate-600">
        {mois.map((x) => <span key={x.i} className="absolute top-0 whitespace-nowrap" style={{ left: `${(x.i / nbSemaines) * 100}%` }}>{x.nom}</span>)}
      </div>

      {liste.some((x) => x.nb === 0) && <p className="text-sm text-slate-600">Un petit trait : personne ce jour-là.</p>}

      <button type="button" className="btn-primary mt-3 !min-h-[44px] !py-2 !px-4 flex flex-nowrap-keep items-center gap-2" disabled={enCours} onClick={async () => {
        setEnCours(true);
        try { await pdfAffluence(seances, saison); } catch { alert("Impossible de créer le PDF. Réessaie dans un instant."); }
        setEnCours(false);
      }}><Download className="w-4 h-4 shrink-0" aria-hidden="true" />{enCours ? "Création…" : "PDF à imprimer"}</button>

      <details className="mt-1">
        <summary className="cursor-pointer min-h-[44px] flex items-center font-semibold text-fort underline underline-offset-4">Voir séance par séance</summary>
        <ul className="pb-1">
          {[...liste].reverse().map((x) => <li key={x.id} className="flex justify-between gap-3 py-1 border-b border-slate-200"><span>{jourDeSeance(x.date)}</span><b>{x.nb}</b></li>)}
        </ul>
      </details>
    </div>
  );
}

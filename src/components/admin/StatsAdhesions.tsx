"use client";

import { TrendingUp } from "lucide-react";
import { Membre, repartitionHommesFemmes } from "@/lib/types";

const BLEU = "#3b82f6", VERT = "#10b981", ROSE = "#ec4899";

export default function StatsAdhesions({
  totals,
  membres,
}: {
  totals: { totalRecolte: number; aPayes: number; aTotal: number; ePayes: number; eTotal: number; reste: number };
  membres: Membre[];
}) {
  const total = totals.aTotal + totals.eTotal;
  const adultePct = total > 0 ? Math.round((totals.aTotal / total) * 100) : 0;
  const etudiantPct = total > 0 ? 100 - adultePct : 0;
  const hf = repartitionHommesFemmes(membres);

  return (
    <div className="glass p-4 md:p-6 border border-blue-200 text-center">
      <div className="flex flex-nowrap-keep items-center justify-center gap-3 mb-4">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-cyan-500 flex items-center justify-center shrink-0">
          <TrendingUp className="w-5 h-5 text-white" />
        </div>
        <h3 className="font-display text-xl md:text-2xl tracking-wider text-slate-800">Stats Adhésions</h3>
      </div>
      <p className="text-4xl md:text-5xl font-display text-emerald-600 my-3">{totals.totalRecolte}&euro;</p>
      <div className="grid grid-cols-2 gap-3">
        <Pill label="Adultes payés" value={`${totals.aPayes} / ${totals.aTotal}`} />
        <Pill label="Étudiants payés" value={`${totals.ePayes} / ${totals.eTotal}`} />
        {hf.connus > 0 && <Pill label="Hommes payés" value={`${hf.hPayes} / ${hf.hTotal}`} />}
        {hf.connus > 0 && <Pill label="Femmes payées" value={`${hf.fPayes} / ${hf.fTotal}`} />}
      </div>

      {/* Camemberts : adultes / étudiants, puis hommes / femmes */}
      {total > 0 && (
        <div className="mt-5 flex flex-col sm:flex-row items-center justify-center gap-5 sm:gap-12">
          <Repartition a={{ nom: "Adultes", pct: adultePct, couleur: BLEU }} b={{ nom: "Étudiants", pct: etudiantPct, couleur: VERT }} />
          {hf.connus > 0 && (
            <Repartition a={{ nom: "Hommes", pct: hf.hPct, couleur: BLEU }} b={{ nom: "Femmes", pct: hf.fPct, couleur: ROSE }} />
          )}
        </div>
      )}
      {hf.sans > 0 && (
        <p className="text-[12.5px] text-slate-500 mt-4">
          {hf.sans} adhérent{hf.sans > 1 ? "s" : ""} sans homme / femme renseigné : à compléter sur {hf.sans > 1 ? "leur" : "sa"} fiche, dans Adhérents.
        </p>
      )}

      <p className="text-xs text-slate-400 mt-4">Reste à percevoir : {totals.reste}&euro;</p>
    </div>
  );
}

function Pill({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-slate-50 rounded-xl p-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-xl text-blue-600 font-bold">{value}</p>
    </div>
  );
}

type Part = { nom: string; pct: number; couleur: string };

function Repartition({ a, b }: { a: Part; b: Part }) {
  return (
    <div className="flex items-center justify-center gap-6">
      <PieChart a={a} b={b} />
      <div className="text-left space-y-2 w-28">
        {[a, b].map((p) => (
          <div key={p.nom} className="flex flex-nowrap-keep items-center gap-2">
            <span className="w-3 h-3 rounded-full shrink-0" style={{ background: p.couleur }} />
            <span className="text-xs text-slate-600">{p.nom} <strong className="text-slate-800">{p.pct}%</strong></span>
          </div>
        ))}
      </div>
    </div>
  );
}

function PieChart({ a, b }: { a: Part; b: Part }) {
  const r = 40;
  const c = 2 * Math.PI * r;
  const longueur = (a.pct / 100) * c;

  return (
    <svg width="90" height="90" viewBox="0 0 100 100" className="shrink-0" role="img" aria-label={`${a.nom} ${a.pct} %, ${b.nom} ${b.pct} %`}>
      {/* Cercle du fond : la deuxième part */}
      <circle cx="50" cy="50" r={r} fill="none" stroke={b.couleur} strokeWidth="18" />
      {/* Arc de la première part (bouts droits : la longueur dessinée est la vraie) */}
      {a.pct > 0 && (
        <circle
          cx="50" cy="50" r={r}
          fill="none"
          stroke={a.couleur}
          strokeWidth="18"
          strokeDasharray={`${longueur} ${c - longueur}`}
          strokeDashoffset={c / 4}
          className="transition-all duration-1000"
        />
      )}
      {/* Texte central */}
      <text x="50" y="50" textAnchor="middle" dominantBaseline="central" className="fill-slate-700 text-xs font-bold" fontSize="14">
        {a.pct}%
      </text>
    </svg>
  );
}

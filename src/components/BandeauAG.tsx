"use client";

import type { AssembleeAdherent } from "@/lib/db";
import { heureFr, jourComplet, nomAG } from "@/lib/assemblee";

/** 🏛️ En haut des pages, tant que la personne connectée n'a pas répondu à la convocation */
export default function BandeauAG({ ag, onRepondre }: { ag: AssembleeAdherent; onRepondre: () => void }) {
  return (
    <div className="mx-auto mb-5 max-w-xl rounded-3xl bg-[#FFE0A6] text-[#3A2400] px-5 py-4 flex flex-wrap items-center justify-center gap-3 text-center">
      <span className="text-lg font-bold">{nomAG(ag).replace(/^a/, "A")} {jourComplet(ag.date).replace(/ \d{4}$/, "")} à {heureFr(ag.heure)}</span>
      <button type="button" onClick={onRepondre} className="btn bg-[#3A2400] text-white">Dire si je viens</button>
    </div>
  );
}

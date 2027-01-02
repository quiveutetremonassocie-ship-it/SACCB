"use client";

import { useState } from "react";
import { Check, Copy, Phone } from "lucide-react";
import { lireTel } from "@/lib/telephone";

/** ☎️ « Un problème ? » en haut de l'espace adhérent : sur un téléphone le bouton appelle, sur un ordinateur il copie le numéro */
export default function Astreinte({ tel, note }: { tel?: string; note?: string }) {
  const [surTelephone] = useState(() => window.matchMedia?.("(pointer: coarse)").matches === true);
  const [copie, setCopie] = useState(false);
  const numero = lireTel(tel);
  if (!numero) return null;

  async function copier() {
    try { await navigator.clipboard.writeText(numero!.affiche); } catch { window.prompt("Copie ce numéro :", numero!.affiche); return; }
    setCopie(true);
    setTimeout(() => setCopie(false), 2500);
  }

  const gros = "w-full min-h-[52px] flex items-center justify-center gap-2.5 rounded-2xl bg-red-600 hover:bg-red-700 text-white font-bold text-lg px-4";
  return (
    <section aria-labelledby="titre-astreinte" className="mb-6 rounded-3xl border-2 border-red-200 bg-red-50 p-4">
      <h3 id="titre-astreinte" className="font-bold text-lg text-slate-800">Un problème ? Appelle l&apos;astreinte</h3>
      <div className="mt-2">
        {surTelephone ? (
          <>
            <a href={`tel:${numero.lien}`} className={gros}><Phone className="w-5 h-5 shrink-0" aria-hidden="true" /> {numero.affiche}</a>
            <button type="button" onClick={copier} className="w-full min-h-[44px] mt-1 flex items-center justify-center gap-2 font-semibold text-red-700 underline underline-offset-4">
              {copie ? <Check className="w-4 h-4" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />} {copie ? "Numéro copié" : "Copier le numéro"}
            </button>
          </>
        ) : (
          <button type="button" onClick={copier} className={gros} title="Copier le numéro">
            <Phone className="w-5 h-5 shrink-0" aria-hidden="true" /> {copie ? "Numéro copié" : numero.affiche} {copie ? <Check className="w-5 h-5" aria-hidden="true" /> : <Copy className="w-5 h-5" aria-hidden="true" />}
          </button>
        )}
      </div>
      {note && <p className="text-slate-700 mt-2 text-center">{note}</p>}
      <p className="text-sm text-slate-700 mt-2 text-center">Accident grave : appelle d&apos;abord le <a href="tel:15" className="font-bold underline underline-offset-4">15</a> ou le <a href="tel:112" className="font-bold underline underline-offset-4">112</a>.</p>
      <span className="sr-only" role="status">{copie ? "Numéro copié" : ""}</span>
    </section>
  );
}

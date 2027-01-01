"use client";

import { useState } from "react";
import type { MemberSession } from "@/lib/useMemberSession";
import { memberRepondreAG, type AssembleeAdherent, type ChoixAG } from "@/lib/db";
import { nomsCourtsUniques } from "@/lib/types";
import { heureFr, jourComplet, nomAG } from "@/lib/assemblee";
import { pdfConvocation, pdfProcuration } from "@/lib/pdfDocuments";
import ChampAdherent from "./ChampAdherent";

/** 🏛️ Espace adhérent : la convocation à l'assemblée générale et la réponse (je viens, je donne mon pouvoir, je ne viens pas) */
export default function ConvocationAG({ ag, session, y1, y2, president, onAssemblees }: {
  ag: AssembleeAdherent;
  session: MemberSession;
  y1: number;
  y2: number;
  president?: string;
  onAssemblees: (liste: AssembleeAdherent[]) => void;
}) {
  const [qui, setQui] = useState<string | null>(null); // on est en train de choisir à qui donner son pouvoir
  const [envoi, setEnvoi] = useState(false);
  const [info, setInfo] = useState<{ ok: boolean; texte: string } | null>(null);
  const jour = jourComplet(ag.date), quand = `${jour} à ${heureFr(ag.heure)}`;

  if (ag.annulee) {
    return (
      <section id="mp-ag" className="mb-6 rounded-3xl bg-clair p-5 text-encre scroll-mt-24">
        <h3 className="text-xl font-bold leading-tight">L&apos;{nomAG(ag)} du {jour} est annulée</h3>
        <p className="mt-1">Tu n&apos;as rien à faire.</p>
      </section>
    );
  }

  const courts = nomsCourtsUniques([...ag.possibles, ...ag.recus, ...(ag.a ? [ag.a] : [])]);
  const court = (n: string) => (courts.get(n.trim()) ?? n).replace(/ /g, "\u00a0");
  async function repondre(choix: ChoixAG, a = "") {
    if (envoi) return;
    setEnvoi(true);
    setInfo(null);
    const r = await memberRepondreAG(session, ag.id, choix, a);
    setEnvoi(false);
    if (r.assemblees) onAssemblees(r.assemblees);
    if (r.ok) setQui(null);
    setInfo(r.ok ? { ok: true, texte: "Ta réponse est enregistrée. Tu peux encore la changer jusqu'au début de l'assemblée." } : { ok: false, texte: r.reason || "Ta réponse n'est pas partie. Réessaie dans un instant." });
  }
  const choisi = qui !== null ? "pouvoir" : ag.choix;
  const choix: [ChoixAG, string][] = [["viens", "Je viens"], ["pouvoir", "Je donne mon pouvoir"], ["absent", "Je ne viens pas"]];

  return (
    <section id="mp-ag" aria-labelledby={`titre-${ag.id}`} className="mb-6 rounded-3xl bg-clair p-5 text-encre scroll-mt-24">
      <h3 id={`titre-${ag.id}`} className="text-xl font-bold leading-tight">{nomAG(ag).replace(/^a/, "A")}</h3>
      <p className="mt-1 text-lg font-semibold leading-snug">{quand.charAt(0).toUpperCase() + quand.slice(1)}</p>
      <p>{ag.lieu}</p>
      <details className="mt-1">
        <summary className="cursor-pointer min-h-[44px] flex items-center font-semibold text-fort underline underline-offset-4">Voir l&apos;ordre du jour</summary>
        {ag.mot && <p className="whitespace-pre-wrap mb-3">{ag.mot}</p>}
        <ol className="list-decimal pl-6 space-y-1">{ag.ordre.map((x, i) => <li key={i}>{x}</li>)}</ol>
        <button type="button" className="min-h-[44px] text-left font-semibold text-fort underline underline-offset-4" onClick={() => pdfConvocation({ ...ag, president })}>Télécharger la convocation (PDF)</button>
      </details>

      {ag.ouverte ? (
        <div role="group" aria-label="Ta réponse" className="mt-2 space-y-2">
          {choix.map(([id, texte]) => (
            <button key={id} type="button" aria-pressed={choisi === id} disabled={envoi}
              onClick={() => { setInfo(null); if (id === "pouvoir") setQui(ag.a && !ag.perdu ? ag.a : ""); else { setQui(null); if (ag.choix !== id) void repondre(id); } }}
              className={`flex items-center gap-3 w-full min-h-[52px] px-4 rounded-2xl text-left font-semibold transition disabled:opacity-60 ${choisi === id ? "bg-encre text-white" : "bg-white hover:shadow-[inset_0_0_0_2px_var(--ink)]"}`}>
              <span aria-hidden="true" className={`shrink-0 w-6 h-6 rounded-full border-2 flex items-center justify-center text-sm ${choisi === id ? "border-white" : "border-encre"}`}>{choisi === id ? "✓" : ""}</span>
              {texte}{id === "pouvoir" && ag.choix === "pouvoir" && ag.a && qui === null ? ` à ${court(ag.a)}` : ""}
            </button>
          ))}
        </div>
      ) : <p className="mt-3 font-semibold">{ag.choix === "viens" ? "Tu as répondu que tu venais." : ag.choix === "pouvoir" ? `Tu as donné ton pouvoir à ${court(ag.a || "")}.` : ag.choix === "absent" ? "Tu as répondu que tu ne venais pas." : "L'assemblée a commencé : les réponses sont closes."}</p>}

      {ag.ouverte && qui !== null && (
        <form className="mt-2 rounded-2xl bg-white p-4" onSubmit={(e) => { e.preventDefault(); void repondre("pouvoir", qui); }}>
          <p className="font-semibold mb-1">À qui ? Cette personne votera à ta place.</p>
          <ChampAdherent value={qui} onChange={setQui} noms={ag.possibles} placeholder="Écris son prénom" className="input w-full" />
          <p className="text-sm text-slate-600 mt-2">Demande-lui d&apos;abord si elle vient bien.{ag.maxPouvoirs > 0 ? ` Une même personne peut avoir ${ag.maxPouvoirs} pouvoir${ag.maxPouvoirs > 1 ? "s" : ""} au plus : celles qui en ont assez ne sont plus dans la liste.` : ""}</p>
          <div className="flex flex-wrap gap-2 mt-3">
            <button type="submit" className="btn-primary" disabled={envoi || !ag.possibles.includes(qui.trim())}>Donner mon pouvoir</button>
            <button type="button" className="min-h-[44px] px-4 font-semibold text-fort underline underline-offset-4" onClick={() => setQui(null)}>Annuler</button>
          </div>
        </form>
      )}

      {ag.perdu && qui === null && (
        <div className="mt-3 rounded-2xl bg-[#FFE0A6] text-[#3A2400] px-4 py-3">
          <p className="font-semibold">Ton pouvoir ne compte plus : {court(ag.a || "")} {ag.perdu}.</p>
          {ag.ouverte && <p>Touche « Je donne mon pouvoir » pour choisir quelqu&apos;un d&apos;autre.</p>}
        </div>
      )}
      <p role="status" className={info ? `mt-3 rounded-2xl px-4 py-3 font-semibold ${info.ok ? "bg-white" : "bg-[#FFE0A6] text-[#3A2400]"}` : "sr-only"}>{info?.texte}</p>
      {ag.choix === "pouvoir" && ag.a && !ag.perdu && qui === null && (
        <button type="button" className="min-h-[44px] mt-1 text-left font-semibold text-fort underline underline-offset-4"
          onClick={() => pdfProcuration({ nomComplet: session.nom, mandataire: ag.a!, agDate: ag.date, y1, y2 })}>Télécharger ma procuration remplie (PDF)</button>
      )}
      {ag.recus.length > 0 && (
        <p className="mt-3">
          {ag.recus.length > 1 ? "Ces personnes t'ont donné leur pouvoir" : "Cette personne t'a donné son pouvoir"} : <b>{ag.recus.map(court).join(", ")}</b>.
          {ag.choix === "absent" || ag.choix === "pouvoir" ? " Comme tu ne viens pas, préviens-les : elles doivent choisir quelqu'un d'autre." : " Tu voteras aussi à leur place."}
        </p>
      )}
    </section>
  );
}

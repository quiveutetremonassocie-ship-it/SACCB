"use client";

import { useState } from "react";
import { memberChangerProfil, type ProfilCompte } from "@/lib/db";
import { sessionDurationMs, setMemberSession, type MemberSession } from "@/lib/useMemberSession";

/** 👥 Plusieurs personnes avec le même mail : choisir de qui on ouvre l'espace */
export default function ChoixPersonne({ profils, session, code, onChange }: { profils: ProfilCompte[]; session: MemberSession; code: string; onChange: (s: MemberSession) => void }) {
  const [enCours, setEnCours] = useState("");
  const [erreur, setErreur] = useState("");
  const prenom = (nom: string) => nom.trim().split(/\s+/)[0];
  const texte = (p: ProfilCompte) => (profils.filter((x) => prenom(x.nom) === prenom(p.nom)).length > 1 ? p.nom : prenom(p.nom));

  async function choisir(p: ProfilCompte) {
    if (p.id === session.membreId || enCours) return;
    setEnCours(p.id);
    setErreur("");
    const r = await memberChangerProfil(session, p.id, code);
    setEnCours("");
    if (!r.ok || !r.membre) { setErreur(r.reason || "Ça n'a pas marché. Réessaie."); return; }
    const m = r.membre;
    const suivante: MemberSession = {
      ...session, membreId: m.id, nom: m.nom, type: m.type, email: m.email, paid: r.paid === true, jeton: r.jeton,
      newsOptIn: m.newsOptIn, tournoisIgnored: m.tournoisIgnored, renewalSkippedFor: m.renewalSkippedFor,
      expiry: Date.now() + sessionDurationMs(session.isAdmin === true),
    };
    setMemberSession(suivante);
    onChange(suivante);
  }

  return (
    <div className="mb-4" role="group" aria-labelledby="titre-personne">
      <p id="titre-personne" className="text-sm font-semibold text-slate-700 mb-2">Tu es :</p>
      <div className="flex flex-wrap gap-2">
        {profils.map((p) => {
          const actif = p.id === session.membreId;
          return (
            <button key={p.id} type="button" aria-pressed={actif} disabled={!!enCours} onClick={() => choisir(p)}
              className={`min-h-[44px] px-5 rounded-xl border-2 font-bold ${actif ? "bg-[#0F1B26] border-[#0F1B26] text-white" : "bg-white border-slate-300 text-slate-700 hover:border-[#0F1B26]"}`}>
              {enCours === p.id ? "Un instant…" : texte(p)}
            </button>
          );
        })}
      </div>
      {erreur && <p role="alert" className="mt-2 text-sm text-red-700">{erreur}</p>}
    </div>
  );
}

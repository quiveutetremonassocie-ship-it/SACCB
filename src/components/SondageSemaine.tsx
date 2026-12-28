"use client";

import { useState } from "react";
import type { MemberSession } from "@/lib/useMemberSession";
import { memberRepondreSondage, type SondageSemaine as Sondage } from "@/lib/db";
import { nomsCourtsUniques } from "@/lib/types";

/** « 2026-12-31 » → « Jeudi 31 », avec le mois quand on en change dans la semaine : « Samedi 2 janvier » */
export function jourDeSeance(date: string, avecMois: boolean): string {
  const d = new Date(`${date}T12:00:00`);
  const t = d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", ...(avecMois ? { month: "long" } : {}) }).replace(/ 1( |$)/, " 1er$1");
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** 🏸 Sondage de la semaine : à la place des horaires de l'accueil, quand le bureau l'a allumé (Admin → Sondages & AG) */
export default function SondageSemaine({ sondage, session, onSondage, onConnexion }: {
  sondage: Sondage;
  session: MemberSession | null;
  onSondage: (s: Sondage | null) => void;
  onConnexion: () => void;
}) {
  const [envoi, setEnvoi] = useState("");
  const [info, setInfo] = useState<{ ok: boolean; texte: string } | null>(null);
  const [noms, setNoms] = useState(false);
  const { seances } = sondage;
  const peutRepondre = session?.paid === true;
  const max = Math.max(1, ...seances.map((s) => s.nb));
  const premierMois = seances[0]?.date.slice(0, 7);
  const courts = nomsCourtsUniques(seances.flatMap((s) => s.noms ?? []));

  async function repondre(id: string, oui: boolean, jour: string) {
    if (!session || envoi) return;
    setEnvoi(id);
    setInfo(null);
    const r = await memberRepondreSondage(session, id, oui);
    setEnvoi("");
    if (r.sondage !== undefined) onSondage(r.sondage);
    setInfo(r.ok ? { ok: true, texte: oui ? `C'est noté, tu viens ${jour.toLowerCase()}.` : `C'est noté, tu ne viens plus ${jour.toLowerCase()}.` } : { ok: false, texte: r.reason || "Ta réponse n'est pas partie. Réessaie dans un instant." });
  }

  return (
    <div className="qs-sondage" role="group" aria-labelledby="titre-sondage">
      <h2 id="titre-sondage">{sondage.question}</h2>
      <ul>
        {seances.map((s) => {
          const jour = jourDeSeance(s.date, s.date.slice(0, 7) !== premierMois);
          const ligne = (
            <>
              <span className="coche" aria-hidden="true">{s.moi ? "✓" : ""}</span>
              <span className="quand"><b>{jour}</b> {s.heure && <span>{s.heure}</span>}</span>
              <span className="nb"><span className="sr-only">{s.nb > 1 ? "Personnes qui viennent : " : "Personne qui vient : "}</span>{s.nb}</span>
              <span className="barre" aria-hidden="true"><i style={{ width: `${(s.nb / max) * 100}%` }} /></span>
            </>
          );
          return (
            <li key={s.id} className={`${s.passee ? "passee" : ""} ${s.moi ? "moi" : ""}`}>
              {peutRepondre && !s.passee
                ? <button type="button" className="jour" aria-pressed={s.moi} aria-busy={envoi === s.id} onClick={() => repondre(s.id, !s.moi, jour)}>{ligne}</button>
                : <div className="jour">{ligne}</div>}
              {/* Qui sera là : au clic sur « Voir qui vient » (le serveur n'envoie les noms qu'aux adhérents à jour) */}
              {noms && s.noms && <p className="qui">{s.noms.length ? s.noms.map((n) => courts.get(n.trim()) ?? n).join(", ") : "Personne pour le moment"}</p>}
            </li>
          );
        })}
      </ul>
      <p role="status" className={info ? `info${info.ok ? "" : " non"}` : "sr-only"}>{info?.texte}</p>
      <div className="bas">
        {peutRepondre ? <span>Touche les jours où tu viens.</span>
          : session ? <span>Pour répondre, ton adhésion doit être à jour.</span>
          : <button type="button" className="lien" onClick={onConnexion}>Répondre et voir qui vient</button>}
        {seances.some((s) => s.noms?.length) && (
          <button type="button" className="voir" aria-expanded={noms} onClick={() => setNoms(!noms)}>{noms ? "Cacher les prénoms" : "Voir qui vient"}</button>
        )}
      </div>
    </div>
  );
}

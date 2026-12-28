"use client";

import { useCallback, useEffect, useState } from "react";
import { adminSondageSemaine, type SondageSemaineAdmin as Donnees } from "@/lib/db";
import { nomsCourtsUniques } from "@/lib/types";
import { jourDeSeance } from "../SondageSemaine";

const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];

/** 🏸 Sondage de la semaine : un bouton pour l'allumer ou l'éteindre, les réponses, et un jour à retirer si la salle est fermée */
export default function SondageSemaineAdmin({ adminEmail, adminCode, readOnly }: { adminEmail?: string; adminCode?: string; readOnly?: boolean }) {
  const [s, setS] = useState<Donnees | null>(null);
  const [question, setQuestion] = useState("");
  const [occupe, setOccupe] = useState(false);
  const [info, setInfo] = useState("");

  const appeler = useCallback(async (op: "voir" | "regler", plus: Parameters<typeof adminSondageSemaine>[3] = {}) => {
    if (!adminEmail || !adminCode) return false;
    setOccupe(true);
    const r = await adminSondageSemaine(adminEmail, adminCode, op, plus);
    setOccupe(false);
    if (!r.ok) { setInfo(r.reason || "Pas de connexion. Réessaie dans un instant."); return false; }
    setS(r);
    setQuestion(r.question);
    return true;
  }, [adminEmail, adminCode]);
  useEffect(() => { appeler("voir"); }, [appeler]);

  const regler = async (plus: Parameters<typeof adminSondageSemaine>[3], texte: string) => { if (await appeler("regler", plus)) setInfo(texte); };
  const courts = nomsCourtsUniques((s?.seances ?? []).flatMap((x) => x.noms ?? []));
  const mois = s?.seances[0]?.date.slice(0, 7);
  const bloque = occupe || readOnly;

  return (
    <section className="rounded-2xl bg-clair p-4 mb-4" aria-labelledby="titre-sondage-semaine">
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="text-2xl">🏸</span>
        <div className="flex-1 min-w-0">
          <h4 id="titre-sondage-semaine" className="font-bold text-lg leading-tight text-encre">Sondage de la semaine</h4>
          <p className="text-sm text-slate-600">{!s ? "Chargement…" : s.actif ? "Allumé : il est en haut de la page d'accueil." : "Éteint : la page d'accueil montre les horaires, comme d'habitude."}</p>
        </div>
        <button type="button" role="switch" aria-checked={s?.actif === true} aria-label="Afficher le sondage de la semaine sur l'accueil" disabled={!s || bloque}
          onClick={() => regler({ actif: !s!.actif }, s!.actif ? "Le sondage est éteint. Les réponses sont gardées." : "Le sondage est allumé, il est en ligne tout de suite.")}
          className={`relative shrink-0 w-14 h-8 !min-h-0 rounded-full transition-colors disabled:opacity-60 ${s?.actif ? "bg-emerald-600" : "bg-slate-500"}`}>
          <span className={`absolute top-1 left-1 w-6 h-6 bg-white rounded-full transition-transform ${s?.actif ? "translate-x-6" : ""}`} />
        </button>
      </div>
      <p role="status" className={info ? "mt-3 rounded-xl bg-white text-encre font-semibold px-4 py-3" : "sr-only"}>{info}</p>

      {s?.actif && (
        <>
          <ul className="mt-3 space-y-2">
            {s.seances.map((x) => {
              const jour = jourDeSeance(x.date, x.date.slice(0, 7) !== mois);
              return (
                <li key={x.id} className="bg-white rounded-2xl px-4 py-3">
                  <div className="flex items-baseline justify-between gap-3 text-encre">
                    <p className={`font-bold ${x.fermee ? "line-through opacity-70" : ""}`}>{jour} <span className="font-normal">{x.heure}</span></p>
                    {!x.fermee && <p className="shrink-0 font-bold">{x.nb} personne{x.nb > 1 ? "s" : ""}</p>}
                  </div>
                  {!x.fermee && !!x.noms?.length && <p className="text-sm text-slate-600">{x.noms.map((n) => courts.get(n.trim()) ?? n).join(", ")}</p>}
                  {!x.passee && !readOnly && (
                    <button type="button" disabled={bloque} className="min-h-[44px] -mb-2 font-semibold text-fort underline underline-offset-4"
                      onClick={() => regler({ date: x.date, ferme: !x.fermee }, x.fermee ? `${jour} est de nouveau dans le sondage.` : `${jour} n'est plus dans le sondage. Les réponses sont gardées.`)}>
                      {x.fermee ? "Remettre" : "Pas de séance"}<span className="sr-only"> {jour}</span>
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
          {s.seances.length === 0 && <p className="mt-3 text-encre">Aucun jour trouvé : écris les jours (« Lundi », « Jeudi »…) dans Paramètres saison → horaires.</p>}

          <details className="mt-3">
            <summary className="cursor-pointer min-h-[44px] flex items-center font-semibold text-fort underline underline-offset-4">Réglages et semaines passées</summary>
            <label className="block font-semibold text-encre" htmlFor="question-sondage">La question</label>
            <div className="flex flex-wrap gap-2 mt-1">
              <input id="question-sondage" className="input flex-1 min-w-[200px]" maxLength={120} value={question} disabled={readOnly} onChange={(e) => setQuestion(e.target.value)} />
              <button type="button" className="btn-primary" disabled={bloque || !question.trim() || question.trim() === s.question} onClick={() => regler({ question }, "La question est enregistrée.")}>Enregistrer</button>
            </div>
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <label className="font-semibold text-encre">Nouveau sondage chaque
                <select className="input w-full mt-1" value={s.jour} disabled={bloque} onChange={(e) => regler({ jour: Number(e.target.value) }, "C'est enregistré.")}>
                  {JOURS.map((j, i) => <option key={j} value={i}>{j}</option>)}
                </select>
              </label>
              <label className="font-semibold text-encre">à
                <select className="input w-full mt-1" value={s.heure} disabled={bloque} onChange={(e) => regler({ heure: Number(e.target.value) }, "C'est enregistré.")}>
                  {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{h} h</option>)}
                </select>
              </label>
            </div>
            <p className="text-sm text-slate-600 mt-3">Les jours et les heures viennent de Paramètres saison → horaires.</p>
            {s.passees.length > 0 && (
              <ul className="mt-3 text-encre">
                {s.passees.map((x) => <li key={x.id}>{jourDeSeance(x.date, true)} : <b>{x.nb}</b></li>)}
              </ul>
            )}
          </details>
        </>
      )}
    </section>
  );
}

"use client";

import { useState } from "react";
import { Check, X } from "lucide-react";
import { DB, DemandeEssai } from "@/lib/types";
import { adminEssaiDecision } from "@/lib/db";

const jourFr = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
const aujourdhui = () => new Date().toLocaleDateString("sv-SE");
/** Demandes d'essai sans réponse (la date n'est pas encore passée) */
export const essaisATraiter = (db: DB) => (db.demandesEssai ?? []).filter((x) => !x.accepteLe && x.date >= aujourdhui());

/** 🏸 Séances d'essai : répondre aux demandes, et voir qui vient */
export function SeancesEssai({ db, onRefresh, adminEmail, adminCode, readOnly }: { db: DB; onRefresh: () => Promise<void>; adminEmail?: string; adminCode?: string; readOnly?: boolean }) {
  const [reponse, setReponse] = useState<{ id: string; accepter: boolean } | null>(null);
  const [message, setMessage] = useState("");
  const [enCours, setEnCours] = useState(false);
  const attente = essaisATraiter(db).sort((a, b) => a.date.localeCompare(b.date));
  const prevus = (db.demandesEssai ?? []).filter((x) => x.accepteLe && x.date >= aujourdhui()).sort((a, b) => a.date.localeCompare(b.date));
  if (attente.length + prevus.length === 0) return null;

  async function envoyer(x: DemandeEssai, accepter: boolean) {
    if (!adminEmail || !adminCode) { alert("Reconnecte-toi à l'admin pour répondre."); return; }
    setEnCours(true);
    const r = await adminEssaiDecision(adminEmail, adminCode, x.id, accepter, message.trim());
    setEnCours(false);
    if (!r.ok) { alert(r.reason || "Erreur, réessaie."); return; }
    setReponse(null);
    setMessage("");
    await onRefresh();
    if (!r.mailEnvoye) alert(`C'est enregistré, mais le mail n'a pas pu partir. Préviens ${x.nom} toi-même.`);
  }
  const contact = (x: DemandeEssai) => (
    <p className="text-sm text-slate-600 break-words"><a href={`mailto:${x.email}`} className="underline underline-offset-4">{x.email}</a>{x.tel && <>, <a href={`tel:${x.tel}`} className="underline underline-offset-4">{x.tel}</a></>}</p>
  );

  return (
    <section className="mb-4 rounded-xl border-2 border-[#00B0F0] bg-sky-50/60 p-3" aria-labelledby="titre-essais">
      <h3 id="titre-essais" className="font-bold text-[#0F1B26]">Séances d&apos;essai</h3>
      <ul className="mt-2 space-y-3">
        {attente.map((x) => (
          <li key={x.id} className="bg-white rounded-xl border border-[#D3DEE6] p-3">
            <p className="font-bold text-[#0F1B26]">{x.nom}</p>
            <p className="text-sm text-slate-700">Veut essayer le <strong>{jourFr(x.date)}</strong></p>
            {x.mot && <p className="text-sm text-slate-700">« {x.mot} »</p>}
            {contact(x)}
            {!readOnly && (reponse?.id === x.id ? (
              <div className="mt-3 border-t border-[#E3EBF1] pt-3">
                <label className="block text-sm font-semibold text-slate-700" htmlFor={`essai-${x.id}`}>Un mot à ajouter au mail (facultatif)</label>
                <textarea id={`essai-${x.id}`} className="input w-full mt-1 min-h-[70px]" maxLength={500} placeholder={reponse.accepter ? "Ex : demande Hernan en arrivant." : "Ex : la salle est fermée ce soir-là, venez plutôt jeudi."} value={message} onChange={(e) => setMessage(e.target.value)} />
                <div className="mt-3 flex flex-wrap gap-2">
                  <button disabled={enCours} onClick={() => envoyer(x, reponse.accepter)} className={`${reponse.accepter ? "btn-primary" : "btn-danger"} !text-sm disabled:opacity-50`}>{enCours ? "Envoi…" : reponse.accepter ? "Accepter et envoyer le mail" : "Refuser et envoyer le mail"}</button>
                  <button disabled={enCours} onClick={() => setReponse(null)} className="btn-ghost !text-sm">Annuler</button>
                </div>
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button onClick={() => { setReponse({ id: x.id, accepter: true }); setMessage(""); }} className="min-h-[44px] rounded-[10px] bg-[#157A55] hover:bg-[#0F6144] text-white font-bold flex items-center justify-center gap-2"><Check className="w-4 h-4" aria-hidden="true" /> Accepter</button>
                <button onClick={() => { setReponse({ id: x.id, accepter: false }); setMessage(""); }} className="min-h-[44px] rounded-[10px] bg-white border-2 border-[#C62828] text-[#C62828] font-bold flex items-center justify-center gap-2"><X className="w-4 h-4" aria-hidden="true" /> Refuser</button>
              </div>
            ))}
          </li>
        ))}
        {prevus.map((x) => (
          <li key={x.id} className="bg-white rounded-xl border border-[#D3DEE6] p-3">
            <p className="text-[#0F1B26]"><strong>{x.nom}</strong> vient essayer le <strong>{jourFr(x.date)}</strong></p>
            {x.mot && <p className="text-sm text-slate-700">« {x.mot} »</p>}
            {contact(x)}
          </li>
        ))}
      </ul>
    </section>
  );
}

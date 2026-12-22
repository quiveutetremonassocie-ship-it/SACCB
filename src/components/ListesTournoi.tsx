"use client";

import { useState } from "react";
import { Hourglass, Phone, UserPlus } from "lucide-react";
import { AttenteTournoi, CherchePartenaire, joueursCourts, nomsCourtsUniques } from "@/lib/types";
import { ListesTournois, memberChercherPartenaire, memberListeAttente } from "@/lib/db";
import { MemberSession } from "@/lib/useMemberSession";

type Geste = { t: { id: string; name: string }; moi: MemberSession; readOnly: boolean; onMaj: (l: ListesTournois) => void };

/** Copie admin (non filtrée) : « moi » n'est pas indiqué par le serveur, on le retrouve avec l'identifiant */
export const estMoi = (x: { moi?: boolean; membreId?: string }, s: MemberSession | null) => x.moi === true || (!!s && !!x.membreId && x.membreId === s.membreId);
const quand = (iso: string) => new Date(iso).toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "numeric" });

/** 🤝 Adhérents qui cherchent un partenaire pour ce tournoi, et le bouton pour s'ajouter */
export function Partenaires({ t, moi, liste, inscrit, noms, readOnly, onMaj, onChoisir }: Geste & {
  liste: CherchePartenaire[]; inscrit: boolean; noms: string[]; onChoisir: (nom: string) => void;
}) {
  const [saisie, setSaisie] = useState(false);
  const [contact, setContact] = useState("");
  const [mot, setMot] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const courts = nomsCourtsUniques(noms);
  const mienne = liste.find((c) => estMoi(c, moi));

  async function agir(op: "chercher" | "retirer") {
    if (readOnly) { alert("Mode présentation : désactivé."); return; }
    setEnvoi(true);
    const r = await memberChercherPartenaire(moi, t.id, op, op === "chercher" ? { contact: contact.trim(), mot: mot.trim() } : {});
    setEnvoi(false);
    if (!r.ok) { alert(r.reason || "Erreur."); return; }
    setSaisie(false);
    onMaj(r);
  }

  if (inscrit && liste.length === 0) return null;
  return (
    <div className="mt-3">
      {liste.length > 0 && (
        <>
          <p className="font-bold text-sm text-slate-700">Cherchent un partenaire</p>
          <ul className="mt-1 divide-y divide-[#D3DEE6]">
            {liste.map((c) => (
              <li key={c.id} className="py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-slate-700">
                <span className="min-w-0">
                  <span className="font-bold">{courts.get(c.nom.trim()) ?? joueursCourts(c.nom)}</span>{estMoi(c, moi) ? " (toi)" : ""}
                  <span className="inline-flex items-center gap-1 ml-3 text-slate-600"><Phone className="w-3.5 h-3.5" aria-hidden="true" /> {c.contact}</span>
                  {c.mot && <span className="block text-slate-600">{c.mot}</span>}
                </span>
                {estMoi(c, moi) ? (
                  <button type="button" onClick={() => agir("retirer")} disabled={envoi} className="text-slate-600 underline underline-offset-4 min-h-[44px]">Retirer mon annonce</button>
                ) : !inscrit ? (
                  <button type="button" onClick={() => onChoisir(c.nom)} className="font-bold text-[#007DB0] underline underline-offset-4 min-h-[44px]">Jouer ensemble</button>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}
      {!mienne && !inscrit && !saisie && (
        <button type="button" onClick={() => setSaisie(true)} className="font-bold text-[#007DB0] underline underline-offset-4 inline-flex items-center gap-2 min-h-[44px]">
          <UserPlus className="w-4 h-4" aria-hidden="true" /> Je cherche un partenaire
        </button>
      )}
      {!mienne && saisie && (
        <form onSubmit={(e) => { e.preventDefault(); agir("chercher"); }} className="mt-2 bg-white border border-[#D3DEE6] rounded-xl p-4 space-y-3">
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="block"><span className="label">Comment te joindre</span><input className="input w-full" required minLength={3} maxLength={60} value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Téléphone ou WhatsApp" /></label>
            <label className="block"><span className="label">Un mot (facultatif)</span><input className="input w-full" maxLength={120} value={mot} onChange={(e) => setMot(e.target.value)} placeholder="Ex : niveau débutant" /></label>
          </div>
          <p className="text-sm text-slate-600">Visible seulement par les adhérents. Ton annonce s&apos;enlève toute seule quand tu es inscrit(e).</p>
          <div className="flex flex-wrap gap-3">
            <button type="submit" disabled={envoi} className="btn-primary !px-6">{envoi ? "Envoi…" : "Publier"}</button>
            <button type="button" onClick={() => setSaisie(false)} className="btn-ghost">Annuler</button>
          </div>
        </form>
      )}
    </div>
  );
}

/** ⏳ Mon binôme sur la liste d'attente : son rang, ou la place gardée pour lui */
export function MonAttente({ t, moi, liste, readOnly, onMaj }: Geste & { liste: AttenteTournoi[] }) {
  const [envoi, setEnvoi] = useState(false);
  const rang = liste.findIndex((e) => estMoi(e, moi));
  if (rang < 0) return null;
  const e = liste[rang];

  async function agir(op: "prendre" | "quitter") {
    if (readOnly) return;
    if (op === "quitter" && !confirm(e.jusqua ? "Laisser la place au binôme suivant ?" : "Quitter la liste d'attente ?")) return;
    setEnvoi(true);
    const r = await memberListeAttente(moi, t.id, op);
    setEnvoi(false);
    if (!r.ok) { alert(r.reason || "Erreur."); return; }
    if (op === "prendre") { alert(`C'est fait, vous êtes inscrits à ${t.name} !`); window.location.reload(); return; }
    onMaj(r);
  }

  return (
    <div className="mt-3 bg-white border border-[#D3DEE6] rounded-xl p-4">
      <p className="font-bold flex items-center gap-2"><Hourglass className="w-4 h-4 text-[#007DB0]" aria-hidden="true" /> {e.jusqua ? "Une place s'est libérée pour vous !" : `Sur la liste d'attente : n°\u00a0${rang + 1}`}</p>
      <p className="text-slate-700">{joueursCourts(e.joueurs)}</p>
      <p className="text-slate-600">{e.jusqua ? `Elle est gardée jusqu'au ${quand(e.jusqua)}.` : "Un mail part tout seul dès qu'une place se libère pour vous."}</p>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        {e.jusqua && <button type="button" onClick={() => agir("prendre")} disabled={envoi} className="btn-primary !px-6">Prendre la place</button>}
        <button type="button" onClick={() => agir("quitter")} disabled={envoi} className="text-slate-600 underline underline-offset-4 min-h-[44px]">{e.jusqua ? "Laisser la place" : "Quitter la liste"}</button>
      </div>
    </div>
  );
}

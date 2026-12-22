"use client";

import { useState } from "react";
import { ScheduleSlot } from "@/lib/types";
import { publicDemanderEssai } from "@/lib/db";
import { prochainesSeances } from "@/lib/seances";

/** 🏸 « Venir essayer » : choisir un soir, le bureau répond par mail */
export default function SeanceEssai({ horaires }: { horaires: ScheduleSlot[] }) {
  const [ouvert, setOuvert] = useState(false);
  const [f, setF] = useState({ nom: "", email: "", tel: "", mot: "", date: "", website: "" });
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState("");
  const [fait, setFait] = useState(false);
  const change = (cle: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [cle]: e.target.value });

  async function envoyer(e: React.FormEvent) {
    e.preventDefault();
    setEnCours(true);
    setErreur("");
    const r = await publicDemanderEssai(f);
    setEnCours(false);
    if (r.ok) setFait(true);
    else setErreur(r.reason || "Ça n'a pas marché. Réessayez dans un instant.");
  }

  if (fait) return <p role="status" className="font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">C&apos;est envoyé ! Le bureau vous répond par mail. Attendez sa réponse avant de venir.</p>;
  if (!ouvert) return <button type="button" onClick={() => setOuvert(true)} className="btn-primary !px-6">Demander une séance d&apos;essai</button>;
  return (
    <form onSubmit={envoyer} className="bg-[#F2F6F9] border border-[#D3DEE6] rounded-xl p-4 space-y-3" aria-labelledby="titre-essai">
      <h3 id="titre-essai" className="font-bold text-lg">Demander une séance d&apos;essai</h3>
      <div style={{ position: "absolute", left: "-9999px", width: 1, height: 1, overflow: "hidden" }} aria-hidden="true">
        <label>Ne pas remplir : <input type="text" tabIndex={-1} autoComplete="off" value={f.website} onChange={change("website")} /></label>
      </div>
      <label className="block"><span className="label">Quel jour ?</span>
        <select className="input w-full" required value={f.date} onChange={change("date")}>
          <option value="">Choisir une date</option>
          {prochainesSeances(horaires).map((s) => <option key={s.date} value={s.date}>{s.texte}</option>)}
        </select>
      </label>
      <label className="block"><span className="label">Prénom et nom</span><input className="input w-full" required minLength={3} maxLength={80} autoComplete="name" value={f.nom} onChange={change("nom")} /></label>
      <label className="block"><span className="label">Adresse mail</span><input className="input w-full" type="email" required autoComplete="email" value={f.email} onChange={change("email")} /></label>
      <label className="block"><span className="label">Téléphone (facultatif)</span><input className="input w-full" type="tel" maxLength={20} autoComplete="tel" value={f.tel} onChange={change("tel")} /></label>
      <label className="block"><span className="label">Un mot (facultatif)</span><input className="input w-full" maxLength={300} placeholder="Ex : je débute, nous serons deux" value={f.mot} onChange={change("mot")} /></label>
      {erreur && <p role="alert" className="text-sm text-red-700">{erreur}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="submit" className="btn-primary !px-6" disabled={enCours}>{enCours ? "Envoi…" : "Envoyer"}</button>
        <button type="button" className="btn-ghost" onClick={() => setOuvert(false)}>Annuler</button>
      </div>
      <p className="text-xs text-slate-600">Vos informations servent seulement à organiser cet essai. Elles sont effacées après.</p>
    </form>
  );
}

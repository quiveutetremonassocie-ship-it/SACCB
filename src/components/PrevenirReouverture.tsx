"use client";

import { useState } from "react";
import { Bell } from "lucide-react";
import { publicPrevenirReouverture } from "@/lib/db";

/** 🔔 Inscriptions fermées : laisser son adresse pour recevoir un seul mail à la réouverture */
export default function PrevenirReouverture() {
  const [email, setEmail] = useState("");
  const [piege, setPiege] = useState(""); // 🛡️ anti-robot (doit rester vide)
  const [enCours, setEnCours] = useState(false);
  const [retour, setRetour] = useState<{ ok: boolean; texte: string } | null>(null);

  async function envoyer(e: React.FormEvent) {
    e.preventDefault();
    setEnCours(true);
    setRetour(null);
    const r = await publicPrevenirReouverture(email.trim(), piege);
    setEnCours(false);
    setRetour(!r.ok
      ? { ok: false, texte: r.reason || "Ça n'a pas marché. Réessayez dans un instant." }
      : { ok: true, texte: r.ouvertes ? "Les inscriptions viennent de rouvrir : actualisez la page pour vous inscrire." : "C'est noté : vous recevrez un mail dès que les inscriptions rouvriront." });
  }

  if (retour?.ok) return <p role="status" className="mt-6 text-sm font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-3">{retour.texte}</p>;

  return (
    <form onSubmit={envoyer} className="mt-6 text-left bg-slate-50 border border-slate-200 rounded-xl p-4">
      <label htmlFor="mail-reouverture" className="flex items-center gap-2 font-semibold text-slate-800">
        <Bell className="w-4 h-4 text-[#007DB0]" aria-hidden="true" /> Me prévenir à la réouverture
      </label>
      <div style={{ position: "absolute", left: "-9999px", width: 1, height: 1, overflow: "hidden" }} aria-hidden="true">
        <label>Ne pas remplir : <input type="text" tabIndex={-1} autoComplete="off" value={piege} onChange={(e) => setPiege(e.target.value)} /></label>
      </div>
      <div className="mt-2 flex flex-col sm:flex-row gap-2">
        <input id="mail-reouverture" className="input flex-1" type="email" autoComplete="email" required placeholder="Votre adresse mail" value={email} onChange={(e) => setEmail(e.target.value)} aria-describedby="note-reouverture" />
        <button type="submit" className="btn-primary" disabled={enCours}>{enCours ? "Envoi…" : "Me prévenir"}</button>
      </div>
      {retour && <p role="alert" className="mt-2 text-sm text-red-700">{retour.texte}</p>}
      <p id="note-reouverture" className="mt-2 text-xs text-slate-500">Votre adresse sert seulement à ce mail, puis elle est effacée.</p>
    </form>
  );
}

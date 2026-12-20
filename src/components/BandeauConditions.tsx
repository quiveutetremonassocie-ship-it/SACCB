"use client";
import { useState } from "react";

const lien = "underline text-blue-600 hover:text-blue-700";

/** 📜 Bandeau de l'espace adhérent : accepter CGU / CGV / règlement en un clic (adhérents sans acceptation enregistrée cette saison) */
export default function BandeauConditions({ fait, lienReglement = "", onAccepter }: {
  fait: boolean;
  lienReglement?: string;
  onAccepter: () => Promise<{ ok: boolean; reason?: string }>;
}) {
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState("");
  async function accepter() {
    setEnvoi(true);
    setErreur("");
    const r = await onAccepter();
    setEnvoi(false);
    if (!r.ok) setErreur(r.reason || "Erreur, réessayez.");
  }
  if (fait) {
    return (
      <p role="status" className="mb-5 bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs text-emerald-700">
        ✅ Merci, c&apos;est enregistré.
      </p>
    );
  }
  return (
    <div className="mb-5 bg-blue-50 border border-blue-200 rounded-xl p-4">
      <p className="text-slate-800 font-semibold text-sm mb-1">📜 Conditions de l&apos;adhésion</p>
      <p className="text-xs text-slate-600 leading-relaxed mb-3">
        Merci de lire et d&apos;accepter les{" "}
        <a href="/cgu" target="_blank" rel="noopener noreferrer" className={lien}>CGU</a>, les{" "}
        <a href="/cgv" target="_blank" rel="noopener noreferrer" className={lien}>CGV</a>
        {lienReglement && <>, le <a href={lienReglement} target="_blank" rel="noopener noreferrer" className={lien}>règlement intérieur</a></>}
        {" "}et la <a href="/politique-confidentialite" target="_blank" rel="noopener noreferrer" className={lien}>politique de confidentialité</a>.
        La cotisation n&apos;est pas remboursable.
      </p>
      {erreur && <p role="alert" className="text-xs font-semibold text-red-500 mb-2">{erreur}</p>}
      <button onClick={accepter} disabled={envoi} className="w-full text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-xl py-2.5 disabled:opacity-50">
        {envoi ? "Enregistrement…" : "J'ai lu et j'accepte"}
      </button>
    </div>
  );
}

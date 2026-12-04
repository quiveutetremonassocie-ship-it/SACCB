"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { desabonnerNouvelles } from "@/lib/db";

/**
 * 🔕 Désinscription des nouvelles du club, depuis le lien d'un mail.
 * Un bouton à confirmer (les antivirus des messageries ouvrent les liens tout seuls :
 * ouvrir la page ne désinscrit donc jamais personne).
 */
export default function Desabonnement() {
  const [jeton, setJeton] = useState<string | null>(null);
  const [etat, setEtat] = useState<"attente" | "envoi" | "fait" | "erreur">("attente");
  const [message, setMessage] = useState("");

  useEffect(() => {
    setJeton(new URLSearchParams(window.location.search).get("t"));
  }, []);

  async function confirmer() {
    if (!jeton) return;
    setEtat("envoi");
    const r = await desabonnerNouvelles(jeton);
    if (r.ok) setEtat("fait");
    else { setEtat("erreur"); setMessage(r.reason || "Une erreur est survenue, réessaie plus tard."); }
  }

  return (
    <main className="min-h-screen pt-24 pb-24 px-6 bg-slate-50">
      <div className="max-w-md mx-auto bg-white rounded-2xl border border-slate-200 p-6 md:p-8 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="SACCB" className="w-20 h-20 mx-auto rounded-xl mb-4" />
        {etat === "fait" ? (
          <>
            <h1 className="font-display text-3xl text-[#0F1B26] mb-3">C&apos;est fait</h1>
            <p className="text-slate-700">Tu ne recevras plus les nouvelles du club (tournois, t-shirts, annonces).</p>
            <p className="text-sm text-slate-500 mt-3">
              Les mails qui te concernent directement (paiement, inscription, rappels de tes tournois) continuent d&apos;arriver.
              Tu peux te réabonner à tout moment dans ton espace adhérent.
            </p>
          </>
        ) : jeton === "" || (jeton === null && etat !== "attente") ? (
          <p className="text-slate-700">Ce lien est incomplet. Utilise le lien reçu dans le mail du club.</p>
        ) : (
          <>
            <h1 className="font-display text-3xl text-[#0F1B26] mb-3">Ne plus recevoir les nouvelles du club ?</h1>
            <p className="text-slate-700 mb-5">Tu ne recevras plus les mails d&apos;information du SACCB : tournois, t-shirts, annonces.</p>
            <button onClick={confirmer} disabled={!jeton || etat === "envoi"} className="btn-primary w-full disabled:opacity-50">
              {etat === "envoi" ? "Un instant…" : "Me désabonner"}
            </button>
            {etat === "erreur" && <p className="text-sm text-red-700 mt-3">{message}</p>}
          </>
        )}
        <Link href="/" className="inline-block mt-6 text-sm font-semibold text-[#007DB0] underline underline-offset-4">Retour au site</Link>
      </div>
    </main>
  );
}

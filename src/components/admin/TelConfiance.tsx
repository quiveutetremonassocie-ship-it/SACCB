"use client";

import { useEffect, useState } from "react";
import { adminTelConfiance, garderTelDeConfiance, telDeConfianceIci } from "@/lib/db";
import type { DB } from "@/lib/types";

/** 📱 Téléphone de confiance (propriétaire) : un seul mail de connexion par mois depuis ce téléphone. Un code reçu par mail protège le choix. */
export default function TelConfiance({ tel, adminEmail, adminCode, onRefresh }: { tel: DB["telConfiance"]; adminEmail?: string; adminCode?: string; onRefresh?: () => void | Promise<void> }) {
  const [ici, setIci] = useState({ id: "", nom: "", safari: false }); // ce téléphone (vide sur un ordinateur)
  const [etape, setEtape] = useState<"" | "code">("");
  const [codeMail, setCodeMail] = useState("");
  const [occupe, setOccupe] = useState(false);
  const [info, setInfo] = useState("");

  useEffect(() => {
    const ua = navigator.userAgent, ios = /iPhone|iPad/.test(ua);
    setIci({
      id: telDeConfianceIci()?.id ?? "",
      nom: /iPhone/.test(ua) ? "cet iPhone" : /iPad/.test(ua) ? "cet iPad" : /Android|Mobile/.test(ua) ? "ce téléphone" : "",
      safari: ios && !matchMedia("(display-mode: standalone)").matches && !(navigator as { standalone?: boolean }).standalone,
    });
  }, [tel?.id]);

  const cestLui = !!tel && tel.id === ici.id;
  const depuis = tel ? new Date(tel.depuis).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }).replace(/^1 /, "1er ") : "";

  async function appeler(op: "demander" | "valider" | "enlever", code?: string) {
    if (!adminEmail || !adminCode) { setInfo("Reconnecte-toi pour changer ce réglage."); return null; }
    setOccupe(true);
    setInfo("");
    const r = await adminTelConfiance(adminEmail, adminCode, op, code);
    setOccupe(false);
    if (!r.ok) { setInfo(r.reason || "Pas de connexion. Réessaie dans un instant."); return null; }
    return r;
  }
  async function demander() {
    if (await appeler("demander")) { setEtape("code"); setCodeMail(""); setInfo("Un code est parti sur ta boîte mail."); }
  }
  async function valider() {
    const r = await appeler("valider", codeMail);
    if (!r?.preuve || !r.tel || !adminEmail) return;
    const garde = garderTelDeConfiance({ email: adminEmail.toLowerCase().trim(), id: r.tel.id, preuve: r.preuve });
    setEtape("");
    setInfo(garde ? "C'est fait : un seul mail de connexion par mois depuis ce téléphone." : "Ce téléphone refuse de garder le réglage (navigation privée ?). Tu recevras encore un mail à chaque connexion.");
    await onRefresh?.();
  }
  async function enlever() {
    if (!confirm("Enlever le téléphone de confiance ?\n\nTu recevras de nouveau un mail à chaque connexion.")) return;
    if (!await appeler("enlever")) return;
    garderTelDeConfiance(null);
    setInfo("C'est enlevé : tu reçois de nouveau un mail à chaque connexion.");
    await onRefresh?.();
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-encre" aria-labelledby="titre-tel-confiance">
      <h4 id="titre-tel-confiance" className="font-bold">📱 Téléphone de confiance</h4>
      <p className="text-sm mt-1">
        {cestLui ? `✅ C'est ${ici.nom || "cet appareil"}, depuis le ${depuis}. Quand tu te connectes avec, tu reçois un seul mail par mois.`
          : tel ? `C'est un autre appareil${tel.nom === "appareil" ? "" : ` (${tel.nom})`}, depuis le ${depuis}. Tu as changé de téléphone ? Mets le nouveau à la place.`
          : "Tu reçois un mail à chaque connexion à ton compte admin. Depuis ton téléphone de confiance, tu n'en reçois plus qu'un par mois."}
      </p>
      <p role="status" className={info ? "mt-2 rounded-xl bg-clair font-semibold px-4 py-3" : "sr-only"}>{info}</p>

      {etape === "code" ? (
        <form className="mt-2" onSubmit={(e) => { e.preventDefault(); valider(); }}>
          <label className="block font-semibold" htmlFor="code-tel">Le code reçu par mail</label>
          <input id="code-tel" className="input w-full max-w-[220px] mt-1" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codeMail} onChange={(e) => setCodeMail(e.target.value.replace(/\D/g, ""))} />
          <p className="text-sm text-slate-600 mt-1">Valable 10 minutes.</p>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1">
            <button type="submit" className="btn-primary" disabled={occupe || codeMail.length !== 6}>Valider</button>
            <button type="button" className="min-h-[44px] font-semibold text-fort underline underline-offset-4" disabled={occupe} onClick={demander}>Renvoyer un code</button>
            <button type="button" className="min-h-[44px] font-semibold text-fort underline underline-offset-4" onClick={() => { setEtape(""); setInfo(""); }}>Annuler</button>
          </div>
        </form>
      ) : (
        <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
          {!cestLui && ici.nom && <button type="button" className="btn-primary mt-1" disabled={occupe} onClick={demander}>{tel ? `Mettre ${ici.nom} à la place` : `Choisir ${ici.nom}`}</button>}
          {tel && <button type="button" className="min-h-[44px] font-semibold text-fort underline underline-offset-4" disabled={occupe} onClick={enlever}>Enlever</button>}
        </div>
      )}
      {!cestLui && !ici.nom && <p className="text-sm font-semibold mt-2">Pour le choisir, ouvre cette page avec ton téléphone.</p>}
      {!cestLui && ici.safari && !etape && <p className="text-sm mt-2">Tu ouvres le site avec l&apos;icône SACCB de ton écran d&apos;accueil ? Fais ce réglage depuis l&apos;icône, pas depuis Safari.</p>}
      <p className="text-sm text-slate-600 mt-2">Ton mot de passe et le code par mail restent demandés comme avant. Un autre appareil te prévient toujours.</p>
    </section>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import { adminMailsFetes, type MailFeteAdmin } from "@/lib/db";

const dateLongue = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

const quand = (m: MailFeteAdmin) => m.quand || `le ${dateLongue(m.date)}`;

/** 🎄 Mails de fête (Noël, bonne année…) : allumés d'office, le bureau éteint ceux qu'il ne veut pas. Textes et envoi : serveur (MAILS_FETES). */
export default function MailsFetes({ adminEmail, adminCode, readOnly }: { adminEmail: string; adminCode: string; readOnly: boolean }) {
  const [mails, setMails] = useState<MailFeteAdmin[] | null>(null);
  const [nombre, setNombre] = useState(0);
  const [ouvert, setOuvert] = useState("");
  const [mot, setMot] = useState("");
  const [occupe, setOccupe] = useState(false);
  const [info, setInfo] = useState("");

  const appeler = useCallback(async (op: "voir" | "regler" | "essai", id = "", plus: { actif?: boolean; mot?: string } = {}) => {
    setOccupe(true);
    const r = await adminMailsFetes(adminEmail, adminCode, op, id, plus);
    setOccupe(false);
    if (!r.ok) { setInfo(r.reason || "Pas de connexion. Réessaie dans un instant."); return false; }
    if (r.mails) { setMails(r.mails); setNombre(r.destinataires ?? 0); }
    return true;
  }, [adminEmail, adminCode]);
  useEffect(() => { if (!readOnly) appeler("voir"); }, [appeler, readOnly]);

  if (readOnly) return null;

  const basculer = async (m: MailFeteAdmin) => {
    if (await appeler("regler", m.id, { actif: !m.actif }))
      setInfo(m.actif ? `« ${m.nom} » est éteint : il ne partira pas.` : `« ${m.nom} » est allumé : il partira tout seul ${quand(m)}.`);
  };

  return (
    <section className="glass p-4 md:p-6 mt-6" aria-labelledby="titre-fetes">
      <h3 id="titre-fetes" className="font-display text-2xl text-encre">🎄 Mails de fête</h3>
      <p className="text-sm text-slate-600 mt-1">
        Écrits d&apos;avance, ils partent tout seuls à minuit, chaque année. Pour en arrêter un, éteins-le au moins 3 jours avant : après, il est déjà prêt à partir.
        {mails && ` Aujourd'hui, ${nombre} adresse${nombre > 1 ? "s les recevraient" : " les recevrait"} (tous les adhérents à jour, même sans les news : ce sont des vœux).`}
      </p>
      <p role="status" className={info ? "mt-3 rounded-xl bg-clair text-encre font-semibold px-4 py-3" : "sr-only"}>{info}</p>
      {!mails && !info && <p className="text-slate-600 mt-4">Chargement…</p>}
      <ul className="mt-4 space-y-2">
        {(mails ?? []).map((m) => (
          <li key={m.id} className="rounded-2xl bg-clair px-4 py-3">
            <div className="flex items-center gap-3">
              <span aria-hidden="true" className="text-2xl">{m.emoji}</span>
              <div className="flex-1 min-w-0">
                <p className="font-bold text-lg leading-tight text-encre">{m.nom}</p>
                <p className="text-sm text-slate-600">{m.programme ? "✅ Prêt, il part tout seul " : m.actif ? "Partira tout seul " : "Éteint : il ne partira pas "}{quand(m)}</p>
              </div>
              <button type="button" role="switch" aria-checked={m.actif} aria-label={`Envoyer le mail « ${m.nom} »`} disabled={occupe || m.programme} onClick={() => basculer(m)}
                className={`relative shrink-0 w-14 h-8 !min-h-0 rounded-full transition-colors disabled:opacity-60 ${m.actif ? "bg-emerald-600" : "bg-slate-500"}`}>
                <span className={`absolute top-1 left-1 w-6 h-6 bg-white rounded-full transition-transform ${m.actif ? "translate-x-6" : ""}`} />
              </button>
            </div>
            <button type="button" aria-expanded={ouvert === m.id} onClick={() => { setOuvert(ouvert === m.id ? "" : m.id); setMot(m.mot); setInfo(""); }}
              className="mt-1 min-h-[44px] font-semibold text-fort underline underline-offset-4">
              {ouvert === m.id ? "Fermer" : "Voir le mail"}
            </button>
            {ouvert === m.id && (
              <div className="pb-2">
                <div className="bg-white rounded-2xl p-4">
                  <p className="font-bold text-encre mb-3">{m.objet}</p>
                  {/* Texte fabriqué par le serveur ; le mot du bureau y est mis sans aucune balise */}
                  <div className="[&_p]:mb-3 [&_img]:inline" dangerouslySetInnerHTML={{ __html: m.html }} />
                </div>
                <label className="block mt-4 font-semibold text-encre" htmlFor={`mot-${m.id}`}>Ajouter un mot du bureau (facultatif)</label>
                <textarea id={`mot-${m.id}`} className="input w-full min-h-[90px] mt-1" maxLength={600} disabled={m.programme} value={mot} onChange={(e) => setMot(e.target.value)}
                  placeholder="Exemple : la salle est fermée jusqu'au lundi 4 janvier." />
                <div className="flex flex-wrap gap-2 mt-2">
                  <button type="button" className="btn-primary" disabled={occupe || m.programme || mot.trim() === m.mot}
                    onClick={async () => { if (await appeler("regler", m.id, { mot })) setInfo("Le mot du bureau est enregistré."); }}>Enregistrer le mot</button>
                  <button type="button" className="btn-ghost" disabled={occupe}
                    onClick={async () => { if (await appeler("essai", m.id)) setInfo(`Un essai est parti à ${adminEmail}, et à personne d'autre.`); }}>M&apos;envoyer un essai</button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

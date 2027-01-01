"use client";

import { useState } from "react";
import { Lock, Users, Send, Trash2, CheckCircle2 } from "lucide-react";
import type { DB, QuestionBureau } from "@/lib/types";
import { adminQuestionRepondre } from "@/lib/db";
import { premierDuMois } from "@/lib/premierDuMois";

const jour = (d?: string) => (d ? premierDuMois(new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })) : "");
const aTraiter = (q: QuestionBureau) => !(q.reponse || "").trim() && q.traitee !== true;

/**
 * ❓ Admin → Sondages & AG → Questions au bureau.
 * Répondre (et envoyer la réponse par mail à l'adhérent), passer une question en perso / pour tous,
 * la marquer traitée ou la supprimer.
 */
export default function QuestionsBureauAdmin({
  db,
  onPersist,
  adminEmail,
  adminCode,
  readOnly,
}: {
  db: DB;
  onPersist: (db: DB) => Promise<void>;
  adminEmail?: string;
  adminCode?: string;
  readOnly?: boolean;
}) {
  const liste = db.questionsBureau ?? [];
  const triees = [...liste].sort((a, b) => Number(aTraiter(b)) - Number(aTraiter(a)) || b.createdAt.localeCompare(a.createdAt));
  const [enCours, setEnCours] = useState<string | null>(null);
  const [texte, setTexte] = useState("");
  const [mail, setMail] = useState(true);
  const [envoi, setEnvoi] = useState(false);

  const remplacer = (q: QuestionBureau) => onPersist({ ...db, questionsBureau: liste.map((x) => (x.id === q.id ? q : x)) });

  function ouvrir(q: QuestionBureau) {
    setEnCours(q.id);
    setTexte(q.reponse || "");
    setMail(!q.reponseEnvoyeeLe); // déjà envoyée une fois : pas de 2e mail par défaut
  }

  async function enregistrer(q: QuestionBureau) {
    if (readOnly || texte.trim().length < 2) return;
    if (!adminEmail || !adminCode) { alert("Reconnecte-toi à l'admin pour répondre."); return; }
    setEnvoi(true);
    const r = await adminQuestionRepondre(adminEmail, adminCode, q.id, texte.trim(), mail);
    setEnvoi(false);
    if (!r.ok || !r.question) { alert(r.reason || "La réponse n'a pas pu être enregistrée."); return; }
    await remplacer(r.question);
    setEnCours(null);
    setTexte("");
    if (mail && !r.mailEnvoye) alert(r.sansAdresse ? "Réponse enregistrée, mais cet adhérent n'a pas d'adresse mail : il la verra sur le site." : "Réponse enregistrée, mais le mail n'a pas pu partir (vérifie l'historique des mails).");
  }

  async function basculerVisibilite(q: QuestionBureau) {
    if (readOnly) return;
    const vers = q.publique ? "perso (seul l'adhérent la verra)" : "pour tous (visible par les adhérents, sans son nom, une fois répondue)";
    if (!confirm(`Passer cette question en ${vers} ?`)) return;
    await remplacer({ ...q, publique: !q.publique });
  }

  async function basculerTraitee(q: QuestionBureau) {
    if (readOnly) return;
    await remplacer({ ...q, traitee: !q.traitee });
  }

  async function supprimer(q: QuestionBureau) {
    if (readOnly) return;
    if (!confirm(`Supprimer la question de ${q.auteurNom || "cet adhérent"} ?`)) return;
    await onPersist({ ...db, questionsBureau: liste.filter((x) => x.id !== q.id) });
  }

  if (liste.length === 0) {
    return (
      <div className="card p-6 text-center text-sm text-slate-500">
        Aucune question pour l&apos;instant. Les adhérents posent leurs questions depuis le site (rubrique « Une question au bureau ? », visible quand ils sont connectés).
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500">
        <Lock className="w-3 h-3 inline" /> Perso : seuls l&apos;adhérent et le bureau la voient. <Users className="w-3 h-3 inline ml-2" /> Pour tous : visible par les adhérents (sans le nom), avec la réponse en dessous, dès que tu as répondu.
      </p>
      {triees.map((q) => (
        <div key={q.id} data-ligne={q.id} className={`rounded-xl border p-4 ${aTraiter(q) ? "border-red-200 bg-red-50/40" : "border-slate-200 bg-white"}`}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            {aTraiter(q) && <span className="px-2 py-0.5 rounded-full bg-red-500 text-white font-bold">Nouvelle</span>}
            <span className="font-semibold text-slate-800">{q.auteurNom || "Adhérent"}</span>
            <span className="text-slate-400">{jour(q.createdAt)}</span>
            <button
              onClick={() => basculerVisibilite(q)}
              disabled={readOnly}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border font-semibold ${q.publique ? "bg-sky-50 text-sky-800 border-sky-200" : "bg-slate-100 text-slate-700 border-slate-300"} ${readOnly ? "" : "hover:opacity-80"}`}
              title={readOnly ? undefined : "Changer qui peut la voir"}
            >
              {q.publique ? <><Users className="w-3 h-3" /> Pour tous</> : <><Lock className="w-3 h-3" /> Perso</>}
            </button>
            {!readOnly && (
              <span className="ml-auto flex gap-1">
                {!q.reponse && (
                  <button onClick={() => basculerTraitee(q)} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-slate-500 hover:bg-slate-100" title="Réglé autrement (de vive voix…), sans réponse écrite">
                    <CheckCircle2 className="w-3.5 h-3.5" /> {q.traitee ? "Remettre à traiter" : "Traitée"}
                  </button>
                )}
                <button onClick={() => supprimer(q)} className="p-1.5 rounded-lg text-red-500 hover:bg-red-50" title="Supprimer"><Trash2 className="w-3.5 h-3.5" /></button>
              </span>
            )}
          </div>
          <p className="text-sm text-slate-800 whitespace-pre-wrap mt-2">{q.texte}</p>

          {q.reponse && enCours !== q.id && (
            <div className="mt-3 rounded-lg bg-sky-50 border-l-4 border-sky-400 px-3 py-2">
              <p className="text-xs font-semibold text-sky-800">Réponse du bureau · {jour(q.reponseDate)}</p>
              <p className="text-sm text-slate-800 whitespace-pre-wrap mt-0.5">{q.reponse}</p>
              <p className="text-xs mt-1 text-slate-500">{q.reponseEnvoyeeLe ? <span className="text-emerald-700">✉️ Envoyée par mail le {jour(q.reponseEnvoyeeLe)}</span> : "Pas envoyée par mail"}</p>
              {!readOnly && <button onClick={() => ouvrir(q)} className="text-xs text-blue-600 hover:text-blue-800 mt-1 font-medium">Modifier la réponse</button>}
            </div>
          )}

          {!readOnly && enCours === q.id && (
            <div className="mt-3 space-y-2">
              <textarea className="input w-full min-h-[90px]" placeholder="Réponse du bureau…" value={texte} onChange={(e) => setTexte(e.target.value)} autoFocus />
              <label className="flex flex-nowrap-keep items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={mail} onChange={(e) => setMail(e.target.checked)} />
                Envoyer la réponse par mail à {q.auteurNom?.split(" ")[0] || "l'adhérent"}
              </label>
              <div className="flex gap-2">
                <button onClick={() => enregistrer(q)} disabled={envoi || texte.trim().length < 2} className="btn-primary !text-xs flex-1 disabled:opacity-60">
                  <Send className="w-3.5 h-3.5" /> {envoi ? "Enregistrement…" : mail ? "Enregistrer et envoyer" : "Enregistrer"}
                </button>
                <button onClick={() => { setEnCours(null); setTexte(""); }} className="text-xs text-slate-500 px-3">Annuler</button>
              </div>
            </div>
          )}

          {!readOnly && !q.reponse && enCours !== q.id && (
            <button onClick={() => ouvrir(q)} className="text-xs text-blue-600 hover:text-blue-800 mt-2 font-medium">+ Répondre</button>
          )}
        </div>
      ))}
    </div>
  );
}

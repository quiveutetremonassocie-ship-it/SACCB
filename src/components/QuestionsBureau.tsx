"use client";

import { useState } from "react";
import { Lock, Users, Send, ChevronDown, ChevronUp, Clock } from "lucide-react";
import { membreQuestionPoser, type QuestionAdherent } from "@/lib/db";
import type { MemberSession } from "@/lib/useMemberSession";
import { premierDuMois } from "@/lib/premierDuMois";
import { Vague } from "./decor/Paysage";

const jour = (d?: string) => (d ? premierDuMois(new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "long" })) : "");

/** Une question et, si le bureau a répondu, sa réponse juste en dessous */
function CarteQuestion({ q }: { q: QuestionAdherent }) {
  return (
    <li>
     <div className="bg-white rounded-[28px] rounded-bl-lg px-6 py-4 mr-6">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base">
        {q.mienne && <span className="font-semibold text-fort">Ta question</span>}
        {q.mienne && (
          <span className="inline-flex items-center gap-1">
            {q.publique ? <><Users className="w-3 h-3" /> Pour tous</> : <><Lock className="w-3 h-3" /> Perso</>}
          </span>
        )}
        <span>{jour(q.createdAt)}</span>
      </div>
      <p className="text-lg leading-snug whitespace-pre-wrap mt-1">{q.texte}</p>
     </div>
      {q.reponse ? (
        <div className="mt-1.5 ml-6 rounded-[28px] rounded-br-lg bg-fort text-white px-6 py-4">
          <p className="text-base font-semibold">Réponse du bureau{q.reponseDate ? ` · ${jour(q.reponseDate)}` : ""}</p>
          <p className="text-lg leading-snug whitespace-pre-wrap mt-0.5">{q.reponse}</p>
        </div>
      ) : (
        q.mienne && (
          <p className="mt-2 inline-flex items-center gap-1 text-base text-amber-800">
            <Clock className="w-3 h-3" /> {q.traitee ? "Le bureau l'a lue" : "En attente de réponse du bureau"}
          </p>
        )
      )}
    </li>
  );
}

/**
 * ❓ Questions au bureau (espace adhérent, toute l'année).
 * L'adhérent choisit « Perso » (seul le bureau voit) ou « Pour tous » (question + réponse visibles par
 * les adhérents, sans son nom, une fois que le bureau a répondu). La réponse arrive aussi par mail.
 */
export default function QuestionsBureau({
  session,
  questions,
  onNouvelle,
}: {
  session: MemberSession;
  questions: QuestionAdherent[];
  onNouvelle: (q: QuestionAdherent) => void;
}) {
  const [texte, setTexte] = useState("");
  const [publique, setPublique] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; texte: string } | null>(null);
  const [toutVoir, setToutVoir] = useState(false);

  const miennes = questions.filter((q) => q.mienne);
  const autres = questions.filter((q) => !q.mienne && q.reponse);
  const autresVisibles = toutVoir ? autres : autres.slice(0, 3);

  async function envoyer(e: React.FormEvent) {
    e.preventDefault();
    if (texte.trim().length < 5) { setMessage({ ok: false, texte: "Ta question est trop courte." }); return; }
    let code = session.memberCode || session.adminCode || "";
    try { code = code || sessionStorage.getItem("saccb_member_code") || ""; } catch { /* ignore */ }
    if (!code) { setMessage({ ok: false, texte: "Reconnecte-toi à ton espace adhérent pour envoyer ta question." }); return; }
    setEnvoi(true);
    setMessage(null);
    const r = await membreQuestionPoser(session.email, code, session.membreId, texte.trim(), publique);
    setEnvoi(false);
    if (!r.ok || !r.question) { setMessage({ ok: false, texte: r.reason || "La question n'a pas pu partir, réessaie." }); return; }
    onNouvelle(r.question);
    setTexte("");
    setPublique(false);
    setMessage({ ok: true, texte: "Question envoyée. Tu recevras la réponse du bureau par mail." });
  }

  const choix = (actif: boolean) =>
    `flex-1 text-left rounded-[20px] border-2 px-4 py-3 transition ${actif ? "border-fort bg-clair ring-2 ring-fort" : "border-slate-400 bg-white hover:border-encre"}`;

  return (
    <section id="questions" className="qs-bande clair">
      <Vague couleur="clair" />
      <div className="qs-w">
        <h2 className="qs-h2">Une question au bureau ?</h2>
        <p className="qs-intro mb-9">Pose ta question ici, à tout moment de l&apos;année. Le bureau te répond par mail.</p>

        <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-5 text-left max-w-5xl mx-auto">
          {/* ── Poser une question ── */}
          <form onSubmit={envoyer} className="bg-white rounded-3xl p-5 sm:p-8 self-start">
            <label htmlFor="question-bureau" className="font-bold text-xl">Ta question</label>
            <textarea
              id="question-bureau"
              className="input w-full min-h-[110px] mt-2"
              placeholder="Ex. : Est-ce qu'on peut venir essayer avec un ami ?"
              value={texte}
              maxLength={1500}
              onChange={(e) => setTexte(e.target.value)}
            />
            <fieldset className="mt-3">
              <legend className="text-lg font-semibold mb-2">Qui peut la voir ?</legend>
              <div className="flex flex-col sm:flex-row gap-2">
                <button type="button" aria-pressed={!publique} onClick={() => setPublique(false)} className={choix(!publique)}>
                  <span className="flex items-center gap-1.5 font-bold text-lg"><Lock className="w-4 h-4" /> Perso</span>
                  <span className="block text-base leading-snug mt-0.5">Seul le bureau la voit.</span>
                </button>
                <button type="button" aria-pressed={publique} onClick={() => setPublique(true)} className={choix(publique)}>
                  <span className="flex items-center gap-1.5 font-bold text-lg"><Users className="w-4 h-4" /> Pour tous</span>
                  <span className="block text-base leading-snug mt-0.5">Elle peut servir aux autres : visible par les adhérents avec la réponse, sans ton nom.</span>
                </button>
              </div>
            </fieldset>
            {message && (
              <p className={`text-sm mt-3 ${message.ok ? "text-emerald-700" : "text-red-600"}`} role="status">{message.texte}</p>
            )}
            <button type="submit" disabled={envoi} className="btn-primary mt-4 disabled:opacity-60">
              <Send className="w-4 h-4" /> {envoi ? "Envoi…" : "Envoyer ma question"}
            </button>
          </form>

          {/* ── Mes questions + questions des adhérents ── */}
          <div className="space-y-5">
            {miennes.length > 0 && (
              <div>
                <p className="font-bold text-2xl mb-3">Mes questions</p>
                <ul className="space-y-3">{miennes.map((q) => <CarteQuestion key={q.id} q={q} />)}</ul>
              </div>
            )}
            <div>
              <p className="font-bold text-2xl mb-3">Les questions des adhérents</p>
              {autres.length === 0 ? (
                <p className="text-lg bg-white rounded-3xl p-5">Aucune question « pour tous » pour l&apos;instant. Les questions des autres adhérents et les réponses du bureau s&apos;afficheront ici.</p>
              ) : (
                <>
                  <ul className="space-y-3">{autresVisibles.map((q) => <CarteQuestion key={q.id} q={q} />)}</ul>
                  {autres.length > 3 && (
                    <button type="button" onClick={() => setToutVoir(!toutVoir)} className="mt-3 btn-ghost">
                      {toutVoir ? <><ChevronUp className="w-4 h-4" /> Voir moins</> : <><ChevronDown className="w-4 h-4" /> Voir les {autres.length - 3} autres questions</>}
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

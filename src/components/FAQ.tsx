"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronUp, Search, MessageCircleQuestion, Send, CheckCircle2, Eye, EyeOff } from "lucide-react";
import type { FaqItem } from "@/lib/types";
import type { MemberSession } from "@/lib/useMemberSession";
import { memberAskFaqQuestion } from "@/lib/db";
import { Vague } from "./decor/Paysage";
import GuideTelephone, { QUESTION_TELEPHONE, texteDorigine } from "./GuideTelephone";

/** « ? », « : », « » » restent collés au mot : jamais seuls à la ligne sur un petit téléphone */
const colle = (t: string) => t.replace(/ ([?!:;»€])/g, "\u00a0$1").replace(/« /g, "«\u00a0");

export default function FAQ({
  items,
  mode = "preview",
  memberSession,
}: {
  items: FaqItem[];
  // preview = section sur la home (5 questions max + lien)
  // full = page dédiée /faq (toutes les questions + recherche + catégories)
  mode?: "preview" | "full";
  memberSession?: MemberSession | null;
}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [activeCat, setActiveCat] = useState<string | "all">("all");

  // Tri par ordre puis par question
  const sorted = useMemo(() => {
    return [...items].sort((a, b) => {
      const oa = a.order ?? 999, ob = b.order ?? 999;
      if (oa !== ob) return oa - ob;
      return (a.question || "").localeCompare(b.question || "");
    });
  }, [items]);

  // Lien direct saccb.fr/faq/#telephone (à envoyer aux adhérents) : la question s'ouvre toute seule
  const charge = sorted.some((i) => i.id === QUESTION_TELEPHONE);
  useEffect(() => {
    if (mode !== "full" || !charge || window.location.hash !== "#telephone") return;
    setOpenId(QUESTION_TELEPHONE);
    const t = setTimeout(() => document.getElementById("telephone")?.scrollIntoView({ block: "start" }), 150);
    return () => clearTimeout(t);
  }, [mode, charge]);

  // Catégories uniques
  const categories = useMemo(() => {
    const set = new Set<string>();
    sorted.forEach((i) => { if (i.category) set.add(i.category); });
    return Array.from(set).sort();
  }, [sorted]);

  // Filtrage selon la recherche et la catégorie active
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sorted.filter((i) => {
      if (activeCat !== "all" && i.category !== activeCat) return false;
      if (!q) return true;
      return (
        i.question.toLowerCase().includes(q) ||
        i.answer.toLowerCase().includes(q)
      );
    });
  }, [sorted, query, activeCat]);

  // En preview, on limite à 5 questions
  const displayed = mode === "preview" ? filtered.slice(0, 5) : filtered;

  if (sorted.length === 0 && mode === "preview") return null;

  return (
    <section id="faq" className={`qs-bande ${mode === "full" ? "clair" : "blanc"}`} aria-label="Questions fréquentes">
      <Vague couleur="blanc" />
      <div className="qs-w !max-w-4xl">
        {/* Page Aide : le titre principal est dans le paysage du haut ; sur l'accueil : sous-titre (h2) */}
        {mode === "preview" && (
          <div className="mb-9">
            <h2 className="qs-h2">Questions fréquentes</h2>
            <p className="qs-intro">Tout ce qu&apos;il faut savoir pour vivre ta saison sereinement.</p>
          </div>
        )}

        {/* Recherche + catégories — uniquement en mode full */}
        {mode === "full" && (
          <>
            <div className="relative mb-4">
              <Search className="w-5 h-5 text-fort absolute left-5 top-1/2 -translate-y-1/2" aria-hidden="true" />
              <input
                type="text"
                placeholder="Rechercher une question…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Rechercher une question"
                className="input !rounded-full !pl-14 !min-h-[60px] text-lg"
              />
            </div>
            {categories.length > 0 && (
              <div className="flex flex-wrap gap-2 mb-6">
                <CategoryPill active={activeCat === "all"} onClick={() => setActiveCat("all")}>
                  Toutes
                </CategoryPill>
                {categories.map((cat) => (
                  <CategoryPill key={cat} active={activeCat === cat} onClick={() => setActiveCat(cat)}>
                    {cat}
                  </CategoryPill>
                ))}
              </div>
            )}
          </>
        )}

        {/* Liste des questions */}
        {displayed.length === 0 ? (
          <p className="text-center text-slate-400 italic py-8">
            {query.trim() ? `Aucune question ne correspond à « ${query} »` : "Aucune question pour le moment."}
          </p>
        ) : (
          <div className="max-w-3xl mx-auto space-y-2">
            {displayed.map((item) => {
              const isOpen = openId === item.id;
              return (
                <div
                  key={item.id}
                  id={item.id === QUESTION_TELEPHONE && mode === "full" ? "telephone" : undefined}
                  className={`${mode === "full" ? "bg-white" : "bg-clair"} rounded-3xl overflow-hidden scroll-mt-28`}
                >
                  <button
                    onClick={() => setOpenId(isOpen ? null : item.id)}
                    aria-expanded={isOpen}
                    className="w-full text-left px-6 py-4 min-h-[60px] flex items-center gap-3"
                  >
                    <p className="flex-1 text-lg md:text-xl font-semibold leading-snug">
                      {colle(item.question)}
                    </p>
                    {isOpen ? <ChevronUp className="w-6 h-6 text-fort shrink-0" /> : <ChevronDown className="w-6 h-6 text-fort shrink-0" />}
                  </button>
                  {isOpen && (
                    <div className="px-6 pb-6">
                      {item.id === QUESTION_TELEPHONE && mode === "full" && texteDorigine(item.answer)
                        ? <GuideTelephone />
                        : <p className="text-lg leading-relaxed whitespace-pre-wrap">{colle(item.answer)}</p>}
                      {item.category && (
                        <span className="inline-block mt-3 text-base font-semibold bg-clair rounded-full px-4 py-1">
                          {item.category}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Lien vers la page complète en mode preview */}
        {mode === "preview" && filtered.length > displayed.length && (
          <div className="text-center mt-8">
            <Link
              href="/faq"
              className="btn-accent"
            >
              Voir toutes les questions
            </Link>
          </div>
        )}

        {/* Formulaire "poser une question" — uniquement mode full + membre connecté */}
        {mode === "full" && (
          <AskQuestionBlock memberSession={memberSession} />
        )}
      </div>
    </section>
  );
}

// 💬 Bloc "Poser une question" — visible sur /faq pour les membres connectés
function AskQuestionBlock({ memberSession }: { memberSession?: MemberSession | null }) {
  const [question, setQuestion] = useState("");
  const [code, setCode] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  // Pré-remplit le code si on a une session valide avec code en mémoire.
  // Priorité : memberCode persistant (survit aux nouveaux onglets) > adminCode > sessionStorage
  const cachedCode = typeof window !== "undefined"
    ? (memberSession?.memberCode || memberSession?.adminCode || sessionStorage.getItem("saccb_member_code") || "")
    : "";

  if (!memberSession) {
    return (
      <div className="mt-10 bg-white rounded-3xl p-8 text-center">
        <MessageCircleQuestion className="w-8 h-8 text-slate-400 mx-auto mb-2" />
        <p className="text-2xl font-bold mb-1">Vous avez une autre question ?</p>
        <p className="text-lg mb-5">Connectez-vous à votre espace adhérent pour la poser au bureau.</p>
        <Link href="/?member=1" className="btn-accent">
          Se connecter
        </Link>
      </div>
    );
  }
  if (memberSession.paid === false) {
    return (
      <div className="mt-12 bg-amber-50 border border-amber-200 rounded-2xl p-5 text-center">
        <p className="text-sm text-amber-800">⏳ Votre adhésion doit être validée pour poser une question au bureau.</p>
      </div>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!memberSession) return;
    // 🔑 Priorité : code saisi manuellement, sinon code en cache de la session
    const finalCode = code.trim() || cachedCode;
    if (!finalCode) {
      setError("Saisissez votre mot de passe pour confirmer votre identité.");
      return;
    }
    if (question.trim().length < 5) {
      setError("Question trop courte.");
      return;
    }
    setSending(true);
    setError("");
    const r = await memberAskFaqQuestion(memberSession.email, finalCode, memberSession.membreId, question.trim());
    setSending(false);
    if (r.ok) {
      setSent(true);
      setQuestion("");
      setCode("");
    } else {
      setError(r.reason || "Erreur lors de l'envoi.");
    }
  }

  if (sent) {
    return (
      <div className="mt-12 bg-emerald-50 border border-emerald-200 rounded-2xl p-6 text-center">
        <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
        <p className="text-sm text-emerald-800 font-semibold mb-1">Question envoyée !</p>
        <p className="text-xs text-emerald-700">Le bureau y répondra prochainement et la question apparaîtra ici une fois traitée. Vous recevrez un email dès que la réponse sera publiée.</p>
        <button onClick={() => setSent(false)} className="mt-3 text-xs text-emerald-700 underline hover:text-emerald-900">Poser une autre question</button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="mt-10 bg-white rounded-3xl p-6 sm:p-8">
      <div className="flex items-center gap-2 mb-3">
        <MessageCircleQuestion className="w-5 h-5 text-blue-600" />
        <h3 className="text-base font-bold text-slate-800">Une autre question ?</h3>
      </div>
      <p className="text-sm text-slate-600 mb-3">Posez-la au bureau. La question et sa réponse seront ajoutées à la FAQ pour tous les adhérents.</p>
      <textarea
        value={question}
        onChange={(e) => setQuestion(e.target.value)}
        rows={3}
        placeholder="Ex: Est-ce qu'on peut amener un invité à un entraînement ?"
        className="input text-base resize-none"
        maxLength={500}
        required
      />
      <div className="flex items-center justify-between mt-1.5 mb-3">
        <p className="text-[12.5px] text-slate-500">{question.length}/500 — Connecté en tant que <strong>{memberSession.nom}</strong></p>
      </div>

      {/* 🔒 Code de confirmation : visible uniquement si pas de code en cache (page d'arrivée directe) */}
      {!cachedCode && (
        <div className="mb-3">
          <label className="text-xs text-slate-600 font-medium block mb-1">
            Confirmez votre mot de passe pour valider votre identité
          </label>
          <div className="relative">
            <input
              type={showCode ? "text" : "password"}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Votre code personnel"
              className="w-full text-sm border border-blue-300 rounded-lg px-3 py-2 pr-10 focus:outline-none focus:border-blue-500 bg-white"
              autoComplete="current-password"
            />
            <button aria-label={showCode ? "Cacher le code" : "Voir le code"}
              type="button"
              onClick={() => setShowCode((s) => !s)}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              tabIndex={-1}
            >
              {showCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>
      )}

      {error && <p className="text-xs text-red-600 mt-1">{error}</p>}
      <button
        type="submit"
        disabled={sending || question.trim().length < 5}
        className="btn-primary mt-3 w-full sm:w-auto"
      >
        <Send className="w-4 h-4" />
        {sending ? "Envoi…" : "Envoyer ma question"}
      </button>
    </form>
  );
}

function CategoryPill({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-[46px] px-5 py-2 rounded-full text-lg font-semibold leading-tight transition-colors ${active ? "bg-encre text-white" : "bg-white hover:bg-encre hover:text-white"}`}
      style={active ? undefined : { boxShadow: "inset 0 0 0 2px var(--ink)" }}
    >
      {children}
    </button>
  );
}

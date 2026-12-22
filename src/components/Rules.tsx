"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { ScrollText, FileDown } from "lucide-react";

export default function Rules({
  clubRules = "",
  clubRulesPdfUrl,
  clubRulesPdfName,
}: {
  clubRules?: string;
  clubRulesPdfUrl?: string;
  clubRulesPdfName?: string;
}) {
  const [ouvert, setOuvert] = useState(false); // 📱 replié sur téléphone (long texte) ; toujours entier sur grand écran
  const long = clubRules.trim().split("\n").length > 8 || clubRules.length > 500;
  const hasRules = !!clubRules.trim() || !!clubRulesPdfUrl;

  if (!hasRules) return null;

  return (
    <section id="rules" className="bg-section-wrap">
      <div className="section-pad">
        <motion.div
          className="text-center mb-10"
        >
          <div className="sport-label mb-5">
            <span className="sport-label-dot" />
            <span className="sport-label-text text-slate-700">Vie de l’association</span>
          </div>
          <h2 className="font-display text-4xl md:text-5xl h-display mb-3">Règles de l'association</h2>
          <p className="text-slate-500 max-w-2xl mx-auto">
            Le règlement intérieur du SACCB. Bonne lecture !
          </p>
        </motion.div>

        {/* 📜 Lisible par tous : on doit pouvoir lire le règlement AVANT de s'inscrire et de l'accepter */}
          <div className="max-w-3xl mx-auto bg-white border border-slate-200 rounded-2xl shadow-sm p-6 md:p-8">
            <div className="flex items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-100 flex-wrap">
              <div className="flex items-center gap-2">
                <ScrollText className="w-5 h-5 text-slate-600" />
                <span className="text-xs uppercase tracking-widest text-slate-500 font-semibold">
                  Règlement intérieur
                </span>
              </div>
              {clubRulesPdfUrl && (
                <a
                  href={clubRulesPdfUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-3 py-1.5 bg-blue-100 hover:bg-blue-200 text-blue-800 rounded-lg text-xs font-semibold transition"
                >
                  <FileDown className="w-3.5 h-3.5" />
                  {clubRulesPdfName || "Télécharger le PDF"}
                </a>
              )}
            </div>
            {clubRules.trim() ? (
              <>
                <div id="texte-reglement" className={long && !ouvert ? "relative max-md:max-h-32 max-md:overflow-hidden max-md:after:absolute max-md:after:inset-x-0 max-md:after:bottom-0 max-md:after:h-14 max-md:after:bg-gradient-to-t max-md:after:from-white" : ""}>
                  <p className="text-sm md:text-base text-slate-700 whitespace-pre-wrap leading-relaxed font-sans">
                    {clubRules}
                  </p>
                </div>
                {long && (
                  <button type="button" onClick={() => setOuvert(!ouvert)} aria-expanded={ouvert} aria-controls="texte-reglement" className="md:hidden mt-3 w-full min-h-[44px] rounded-[10px] border-2 border-[#D3DEE6] font-bold text-[#0F1B26]">
                    {ouvert ? "Replier le règlement" : "Lire tout le règlement"}
                  </button>
                )}
              </>
            ) : (
              <p className="text-sm text-slate-500 italic">
                Le règlement complet est disponible dans le PDF ci-dessus.
              </p>
            )}
          </div>
      </div>
    </section>
  );
}

"use client";

import { useState } from "react";
import { Vague } from "./decor/Paysage";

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
    <section id="rules" className="qs-bande clair">
      <Vague couleur="clair" />
      <div className="qs-w">
        <h2 className="qs-h2">Règles de l&apos;association</h2>
        <p className="qs-intro mb-9">Le règlement intérieur du SACCB. Bonne lecture !</p>

        {/* 📜 Lisible par tous : on doit pouvoir lire le règlement AVANT de s'inscrire et de l'accepter */}
          <div className="max-w-3xl mx-auto bg-white rounded-3xl p-6 md:p-9">
            {clubRulesPdfUrl && (
              <div className="mb-5">
                <a
                  href={clubRulesPdfUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-accent"
                >
                  {clubRulesPdfName || "Télécharger le PDF"}
                </a>
              </div>
            )}
            {clubRules.trim() ? (
              <>
                <div id="texte-reglement" className={long && !ouvert ? "relative max-md:max-h-32 max-md:overflow-hidden max-md:after:absolute max-md:after:inset-x-0 max-md:after:bottom-0 max-md:after:h-14 max-md:after:bg-gradient-to-t max-md:after:from-white" : ""}>
                  <p className="text-base md:text-lg whitespace-pre-wrap leading-relaxed">
                    {clubRules}
                  </p>
                </div>
                {long && (
                  <button type="button" onClick={() => setOuvert(!ouvert)} aria-expanded={ouvert} aria-controls="texte-reglement" className="md:hidden btn-accent w-full mt-3">
                    {ouvert ? "Replier le règlement" : "Lire tout le règlement"}
                  </button>
                )}
              </>
            ) : (
              <p className="text-lg">
                Le règlement complet est disponible dans le PDF ci-dessus.
              </p>
            )}
          </div>
      </div>
    </section>
  );
}

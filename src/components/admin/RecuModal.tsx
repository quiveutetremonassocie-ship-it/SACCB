"use client";

import { useState } from "react";
import { Download, X } from "lucide-react";
import { pdfRecu } from "@/lib/pdfDocuments";
import { DB, Membre, getMontantMembre } from "@/lib/types";

export default function RecuModal({
  membre,
  db,
  onClose,
  // 👇 Quand fourni, ces valeurs surchargent celles de db (utile côté espace
  // membre où on n'a pas la DB complète — on injecte juste y1/y2/presidentName/prix)
  overrides,
}: {
  membre: Membre;
  db?: DB;
  onClose: () => void;
  overrides?: {
    y1: number;
    y2: number;
    presidentName?: string;
    montantAdulte: number;
    montantEtudiant: number;
  };
}) {
  const [enCours, setEnCours] = useState(false);
  let y1: number, y2: number, presidentName: string | undefined, montant: number;
  if (overrides) {
    y1 = overrides.y1;
    y2 = overrides.y2;
    presidentName = overrides.presidentName;
    // Montant réellement payé (réduction) s'il est connu, sinon tarif normal
    montant = typeof membre.montantPaye === "number" ? membre.montantPaye : (membre.type === "Etudiant" ? overrides.montantEtudiant : overrides.montantAdulte);
  } else if (db) {
    montant = getMontantMembre(db, membre);
    y1 = db.y1;
    y2 = db.y2;
    presidentName = db.presidentName;
  } else {
    return null;
  }
  const date = new Date().toLocaleDateString("fr-FR");

  return (
    <div className="fixed inset-0 z-[5000] flex items-center justify-center bg-black/95 p-4 overflow-y-auto">
      <div className="printable bg-white text-black rounded-md max-w-2xl w-full p-5 sm:p-10 shadow-2xl my-auto">
        <div className="flex items-center gap-4 border-b-2 border-blue-500 pb-3 mb-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="Logo SACCB" className="w-20 h-20 object-contain shrink-0" />
          <div className="text-center flex-1">
            <h1 className="text-2xl text-blue-600 font-bold">SACCB - SAINTE ADRESSE</h1>
            <p className="text-xs">Association de Badminton — Salle Paul Vatine</p>
          </div>
        </div>
        <h2 className="text-center underline font-bold text-lg mb-8">REÇU DE COTISATION</h2>
        <p className="mb-4">
          Je soussigné, <strong>{presidentName?.trim() || "Le/La Président(e)"}</strong>,
          Président de l&apos;association SACCB, certifie avoir reçu le règlement de l&apos;adhésion
        </p>
        {(() => {
          // 🛡️ Si le champ 'nom' ressemble à un email (compte admin sans fiche adhérent),
          // on laisse des lignes à compléter plutôt que de divulguer l'email.
          // Convention du site : 1er mot = prénom, le reste = nom.
          const isEmail = /@/.test(membre.nom);
          const parts = (membre.nom || "").trim().split(/\s+/);
          const prenom = isEmail ? "" : parts[0] || "";
          const nom = isEmail ? "" : parts.slice(1).join(" ");
          return (
            <div className="mb-2">
              <p>De la part de l&apos;adhérent(e) :</p>
              <p className="ml-4">Nom : <strong>{nom ? nom.toUpperCase() : "______________________"}</strong></p>
              <p className="ml-4">Prénom : <strong>{prenom || "______________________"}</strong></p>
            </div>
          );
        })()}
        <p className="mb-8">
          Au titre de la cotisation annuelle pour la saison{" "}
          <strong>
            {y1}-{y2}
          </strong>
          .
        </p>
        <div className="flex justify-between mt-12">
          <p>
            Fait à Sainte-Adresse,
            <br />
            Le {date}
          </p>
          <div className="text-center">
            <p>Signature (Président)</p>
            <div className="mt-2 font-bold text-blue-600 border border-blue-600 px-2 py-1 inline-block">
              SACCB ST-ADRESSE
            </div>
          </div>
        </div>

        <div className="no-print mt-10 flex gap-3">
          <button
            onClick={async () => { setEnCours(true); try { await pdfRecu({ nom: membre.nom, y1, y2, presidentName }); } finally { setEnCours(false); } }}
            disabled={enCours}
            className="btn-primary flex-1"
          >
            <Download className="w-4 h-4" /> {enCours ? "Préparation…" : "Télécharger le PDF"}
          </button>
          <button onClick={onClose} className="btn-ghost flex-1">
            <X className="w-4 h-4" /> Fermer
          </button>
        </div>
      </div>
    </div>
  );
}

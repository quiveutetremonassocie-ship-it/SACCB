"use client";

import { ScheduleSlot } from "@/lib/types";
import { Vague } from "./decor/Paysage";

/** 📍 La salle et les tarifs (horaires, tarifs et adresse réglés dans l'admin → Paramètres saison) */
export default function Horaires({
  horaires,
  prixAdulte = 50,
  prixEtudiant = 30,
  salleName = "Salle Paul Vatine",
  salleAdresse = "30bis Rue Georges Boissaye du Bocage, 76310 Sainte-Adresse",
}: {
  horaires?: ScheduleSlot[];
  prixAdulte?: number;
  prixEtudiant?: number;
  salleName?: string;
  salleAdresse?: string;
}) {
  const slots = horaires && horaires.length > 0
    ? horaires
    : [
        { jour: "Lundi", heure: "18h30 → Fermeture" },
        { jour: "Jeudi", heure: "18h30 → Fermeture" },
        { jour: "Samedi", heure: "17h30 → Fermeture" },
      ];
  const plan = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([salleName, salleAdresse].filter(Boolean).join(", "))}`;

  return (
    <section id="horaires" className="qs-bande blanc" aria-labelledby="titre-salle">
      <Vague couleur="blanc" />
      <div className="qs-w qs-salle grid lg:grid-cols-[1.1fr_1fr] gap-8 lg:gap-16 items-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/photos/salle-paul-vatine.webp" alt={`${salleName} vue de la rue`} width={974} height={599} loading="lazy" />
        <div>
          <h2 id="titre-salle" className="qs-h2 !text-left">{salleName}</h2>
          <address className="not-italic text-lg mt-4">{salleAdresse}</address>
          <ul className="mt-5 grid gap-2" aria-label="Horaires">
            {slots.map((s, i) => (
              <li key={i} className="flex justify-between gap-4 rounded-2xl bg-clair px-5 py-3 text-lg">
                <span className="font-bold">{s.jour}</span>
                <span className="tabular-nums">{s.heure}</span>
              </li>
            ))}
          </ul>
          <a href={plan} target="_blank" rel="noopener noreferrer" className="btn-accent mt-5">Voir l&apos;itinéraire</a>

          <h2 id="prix" className="qs-h2 !text-left mt-10 scroll-mt-24">Prix</h2>
          <div className="flex flex-wrap gap-x-12 gap-y-4 mt-5 text-lg">
            <p><span className="block font-bold text-7xl text-fort tabular-nums whitespace-nowrap mb-2">{prixAdulte} €</span>la saison, adulte</p>
            <p><span className="block font-bold text-7xl text-fort tabular-nums whitespace-nowrap mb-2">{prixEtudiant} €</span>étudiant, sur justificatif</p>
          </div>
        </div>
      </div>
    </section>
  );
}

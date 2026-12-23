"use client";

import { dateISO } from "@/lib/agenda";
import { premierDuMois } from "@/lib/premierDuMois";
import { Vague } from "./decor/Paysage";
import { ChevronDown, ChevronUp, Lock } from "lucide-react";
import { useState } from "react";
import { DB, SeasonArchive, InscritTournoi, Tournoi, joueursCourts, lireResultat } from "@/lib/types";
import { MemberSession, accesReserve } from "@/lib/useMemberSession";

// ─── Helpers ────────────────────────────────────────────

const MEDAILLES: Record<number, string> = { 1: "#f5ae17", 2: "#aebccd", 3: "#f09a55" };

type TournoiResult = {
  tournoiId: string;
  tournoiName: string;
  tournoiDate: string;
  joueurs: string;
  resultat: string;
  rank: number;
  total: number;
};

function buildResults(
  config_tournois: Tournoi[],
  inscrits_tournoi: InscritTournoi[]
): TournoiResult[] {
  const results: TournoiResult[] = [];
  for (const insc of inscrits_tournoi) {
    if (!insc.resultat) continue;
    const parsed = lireResultat(insc.resultat);
    if (!parsed) continue;
    const tournoi = config_tournois.find((t) => t.id === insc.tournoiId);
    results.push({
      tournoiId: insc.tournoiId,
      tournoiName: tournoi?.name ?? "Tournoi inconnu",
      tournoiDate: tournoi?.date ?? "",
      joueurs: insc.joueurs,
      resultat: insc.resultat,
      rank: parsed.rank,
      total: parsed.total,
    });
  }
  return results.sort((a, b) => a.rank - b.rank);
}

// ─── Composants ─────────────────────────────────────────

function SeasonBlock({
  label,
  config_tournois,
  inscrits_tournoi,
  defaultOpen,
}: {
  label: string;
  config_tournois: Tournoi[];
  inscrits_tournoi: InscritTournoi[];
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(!!defaultOpen);
  const results = buildResults(config_tournois, inscrits_tournoi);
  const hasData = results.length > 0;

  if (!hasData) return null;

  return (
    <div className="bg-clair rounded-3xl overflow-hidden mb-3">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-3 px-6 py-5 text-left"
      >
        <div className="flex items-center gap-3">
          <span className="font-bold text-xl sm:text-2xl leading-tight">{label}</span>
          <span className="text-base shrink-0">
            {results.length} résultat{results.length > 1 ? "s" : ""}
          </span>
        </div>
        {open ? <ChevronUp className="w-6 h-6 text-fort shrink-0" /> : <ChevronDown className="w-6 h-6 text-fort shrink-0" />}
      </button>

      {open && (
        <ul className="px-5 sm:px-6 pb-4">
          {results.map((r, i) => (
            <li key={i} className="grid grid-cols-[46px_minmax(0,1fr)_auto] gap-x-4 items-center py-3 border-t-2 border-white">
              {/* Or, argent, bronze pour les trois premiers */}
              <span aria-hidden="true" className="row-span-2 w-[46px] h-[46px] rounded-full flex items-center justify-center font-bold text-2xl leading-none text-[#10264a]" style={{ background: MEDAILLES[r.rank] ?? "#fff" }}>{r.rank}</span>
              <span className="font-bold text-lg leading-snug">{r.tournoiName}{r.tournoiDate && <span className="font-normal text-base">, {dateLisible(r.tournoiDate)}</span>}</span>
              <strong className="row-span-2 text-lg tabular-nums whitespace-nowrap">{r.rank}{r.rank === 1 ? "er" : "e"} sur {r.total}</strong>
              <span className="text-lg leading-snug">{joueursCourts(r.joueurs)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** « 2026-12-03 » → « 3 décembre 2026 » (une date écrite autrement reste telle quelle) */
function dateLisible(date: string): string {
  const iso = dateISO(date);
  return iso ? premierDuMois(new Date(iso + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })) : date;
}

/** Y a-t-il des résultats à montrer à cette personne ? Sinon ni rubrique ni lien « Palmarès » dans le menu (il ne mènerait nulle part) */
export function aUnPalmares(db: DB): boolean {
  return buildResults(db.config_tournois ?? [], db.inscrits_tournoi ?? []).length > 0
    || (db.archives ?? []).some((a) => buildResults(a.config_tournois, a.inscrits_tournoi).length > 0);
}

// ─── Composant principal ─────────────────────────────────

export default function Palmares({ db, memberSession, onLoginRequest }: {
  db: DB;
  memberSession: MemberSession | null;
  onLoginRequest?: () => void;
}) {
  const currentResults = buildResults(db.config_tournois ?? [], db.inscrits_tournoi ?? []);
  const archives = db.archives ?? [];

  if (!aUnPalmares(db)) return null;

  return (
    <section id="palmares" className="qs-bande blanc">
      <Vague couleur="blanc" />
      <div className="qs-w">
        <div className="mb-9">
          <h2 className="qs-h2">Palmarès</h2>
          <p className="qs-intro">
            Les résultats de l’association en tournois extérieurs.
          </p>
        </div>

        <div className="max-w-4xl mx-auto">
          {!accesReserve(memberSession) ? (
            <div className="rounded-3xl bg-clair p-8 sm:p-10 text-center max-w-xl mx-auto">
              <Lock className="w-8 h-8 text-fort mx-auto mb-3" aria-hidden="true" />
              <h3 className="text-2xl mb-2">Réservé aux membres</h3>
              <p className="text-lg mb-6">
                {memberSession ? "Le palmarès et les classements sont réservés aux adhérents à jour de leur cotisation." : "Le palmarès et les classements sont accessibles aux adhérents connectés uniquement."}
              </p>
              {onLoginRequest && !memberSession && (
                <button onClick={onLoginRequest} className="btn-primary !px-8">
                  Se connecter
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Saison en cours */}
              {currentResults.length > 0 && (
                <SeasonBlock
                  label={`Saison ${db.y1}–${db.y2} (en cours)`}
                  config_tournois={db.config_tournois ?? []}
                  inscrits_tournoi={db.inscrits_tournoi ?? []}
                  defaultOpen={true}
                />
              )}

              {/* Saisons archivées */}
              {[...archives].reverse().map((archive, i) => (
                <SeasonBlock
                  key={i}
                  label={`Saison ${archive.y1}–${archive.y2}`}
                  config_tournois={archive.config_tournois}
                  inscrits_tournoi={archive.inscrits_tournoi}
                  defaultOpen={false}
                />
              ))}
            </>
          )}
        </div>
      </div>
    </section>
  );
}

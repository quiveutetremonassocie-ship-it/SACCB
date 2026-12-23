"use client";

import { useState } from "react";
import { useReducedMotion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import { Vague } from "./decor/Paysage";
import {
  DISCIPLINES, SOURCE_BWF, SOURCE_WIKIPEDIA, ageEnJours, nomsDePays,
  type ClassementDiscipline, type Discipline, type LigneClassement,
} from "@/lib/classementBwf";
import type { PhotoJoueur } from "@/lib/photosBwf";
import { derniersResultats, prochainsTournois, urlCalendrierWikipedia, type TournoiBwf } from "@/lib/calendrierBwf";
import { premierDuMois } from "@/lib/premierDuMois";

// 🏸 Classement mondial BWF : le top 3 de chaque discipline, sous forme de podium.
// Composant d'affichage uniquement : les données (et les photos) lui sont données.
// Podium partout (téléphone compris) : 2e à gauche, 1er au milieu, 3e à droite, portraits ronds or, argent et bronze.

type Props = {
  disciplines: Partial<Record<Discipline, ClassementDiscipline>>;
  erreurs?: Partial<Record<Discipline, string>>;
  photos: Record<string, PhotoJoueur>;
  calendrier?: TournoiBwf[];
  chargement?: boolean;
};

const dateLongue = (d: string) => premierDuMois(new Date(d + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }));
const initiales = (nom: string) => nom.split(/\s+/).filter(Boolean).slice(0, 2).map((m) => m[0]).join("").toUpperCase();

/** Podium : 2e à gauche, 1er au milieu (plus haut), 3e à droite. Lu dans l'ordre 1, 2, 3 par les lecteurs d'écran. */
function Podium({ lignes, photos }: { lignes: LigneClassement[]; photos: Record<string, PhotoJoueur> }) {
  return (
    <ol className="qs-podium max-w-4xl mx-auto">
      {lignes.map((l) => (
        <li key={l.rang} className={`p${l.rang} min-w-0`}>
          <div className="tetes" aria-hidden="true">
            {l.joueurs.map((nom, i) => {
              const photo = photos[l.pages[i]];
              return (
                <span key={nom} className={`tete ${l.joueurs.length > 1 ? "duo" : "seul"}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {photo ? <img src={photo.url} alt="" loading="lazy" referrerPolicy="no-referrer" /> : initiales(nom)}
                </span>
              );
            })}
          </div>
          <span className="sr-only">{l.rang === 1 ? "1re place : " : `${l.rang}e place : `}</span>
          {l.joueurs.map((nom) => <span key={nom} className="nom">{nom}</span>)}
          <span className="det">{nomsDePays(l.pays)}<br />{l.points.toLocaleString("fr-FR")} points</span>
          <span className="marche" aria-hidden="true">{l.rang}</span>
        </li>
      ))}
    </ol>
  );
}

// Couleur du badge selon le niveau du tournoi (Super 1000 = le plus prestigieux)
const COULEURS_NIVEAU: [RegExp, string][] = [
  [/1000/, "bg-amber-100 text-amber-800 border-amber-300"],
  [/750/, "bg-violet-100 text-violet-800 border-violet-300"],
  [/500/, "bg-sky-100 text-sky-800 border-sky-300"],
  [/300/, "bg-teal-100 text-teal-800 border-teal-300"],
  [/100/, "bg-slate-100 text-slate-700 border-slate-300"],
  [/final/i, "bg-rose-100 text-rose-800 border-rose-300"],
];
const couleurNiveau = (niveau: string) => COULEURS_NIVEAU.find(([re]) => re.test(niveau))?.[1] ?? "bg-slate-100 text-slate-700 border-slate-300";

/** « 3–8 novembre » ou « 28 novembre – 3 décembre » */
function periode(debut: string, fin: string): string {
  const d = new Date(debut + "T12:00:00");
  const f = new Date(fin + "T12:00:00");
  const mois = (x: Date) => x.toLocaleDateString("fr-FR", { month: "long" });
  return d.getMonth() === f.getMonth() ? `${d.getDate()}–${f.getDate()} ${mois(f)}` : `${d.getDate()} ${mois(d)} – ${f.getDate()} ${mois(f)}`;
}

/** Bouton d'un menu repliable (fermé au départ pour que la rubrique prenne peu de place) */
function EnTeteRepli({ id, titre, detail, ouvert, onBasculer }: { id: string; titre: string; detail: string; ouvert: boolean; onBasculer: () => void }) {
  return (
    <button
      type="button"
      onClick={onBasculer}
      aria-expanded={ouvert}
      aria-controls={id}
      className="w-full flex items-center justify-between gap-3 rounded-3xl bg-white px-6 py-4 text-left"
    >
      <span className="min-w-0">
        <span className="block font-bold text-2xl leading-tight">{titre}</span>
        <span className="block text-base">{detail}</span>
      </span>
      <ChevronDown className={`w-7 h-7 shrink-0 text-fort transition-transform ${ouvert ? "rotate-180" : ""}`} aria-hidden="true" />
    </button>
  );
}

function ProchainsTournois({ calendrier, discipline, titre, ouvert, onBasculer }: { calendrier: TournoiBwf[]; discipline: Discipline; titre: string; ouvert: boolean; onBasculer: () => void }) {
  const maintenant = new Date();
  const aujourdhui = `${maintenant.getFullYear()}-${String(maintenant.getMonth() + 1).padStart(2, "0")}-${String(maintenant.getDate()).padStart(2, "0")}`;
  const prochains = prochainsTournois(calendrier, aujourdhui, 6, discipline);
  if (prochains.length === 0) return null;
  const annees = [...new Set(prochains.map((t) => Number(t.debut.slice(0, 4))))];
  return (
    <div className="mt-3">
      <h3><EnTeteRepli id="bwf-prochains" titre="Les prochains tournois" detail={`${titre} : ${prochains.length} tournoi${prochains.length > 1 ? "s" : ""} à venir`} ouvert={ouvert} onBasculer={onBasculer} /></h3>
      {ouvert && (
      <div id="bwf-prochains" className="mt-3">
      <p className="text-sm text-slate-500 text-center mb-3">Les compétitions où cette discipline est jouée.</p>
      <ul className="grid gap-3 min-[560px]:grid-cols-2 lg:grid-cols-3">
        {prochains.map((t) => {
          const enCours = t.debut <= aujourdhui && aujourdhui <= t.fin;
          return (
            <li key={t.nom + t.debut} className="rounded-3xl bg-white p-5 flex flex-col gap-2">
              <div className="flex items-start justify-between gap-2">
                <p className="font-display text-xl text-slate-800 tracking-wide leading-tight">{periode(t.debut, t.fin)}</p>
                {enCours && (
                  <span className="shrink-0 inline-flex items-center gap-1.5 rounded-full bg-emerald-100 text-emerald-800 text-[12.5px] font-semibold px-2 py-0.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                    En cours
                  </span>
                )}
              </div>
              <div className="min-w-0">
                <p className="font-semibold text-slate-800 leading-snug">{t.nom}</p>
                <p className="text-sm text-slate-500">{[t.ville, t.pays].filter(Boolean).join(", ")}</p>
              </div>
              <div className="mt-auto pt-2 flex items-center justify-between gap-2">
                <span className={`text-xs font-semibold rounded-full border px-2.5 py-0.5 ${couleurNiveau(t.niveau)}`}>{t.niveau}</span>
                {t.tableaux?.[discipline] && (
                  <span className="text-xs text-slate-500">{t.tableaux[discipline]} {DISCIPLINES.find((d) => d.id === discipline)?.paire ? "paires" : "joueurs"}</span>
                )}
              </div>
              {t.tableaux && (
                <div className="flex flex-wrap gap-1 pt-1" aria-label="Disciplines jouées">
                  {DISCIPLINES.filter((d) => t.tableaux![d.id]).map((d) => (
                    <span
                      key={d.id}
                      className={`text-[12.5px] rounded-md px-1.5 py-0.5 border ${d.id === discipline ? "bg-fort text-white border-fort font-semibold" : "bg-slate-50 text-slate-600 border-slate-200"}`}
                    >
                      {d.titre}
                    </span>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="text-center text-xs text-slate-500 mt-4">
        Calendrier des tournois du BWF World Tour publié par la BWF, relevé via{" "}
        {annees.map((a, i) => (
          <span key={a}>
            {i > 0 && " et "}
            <a href={urlCalendrierWikipedia(a)} target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-700">Wikipédia {a}</a>
          </span>
        ))}
        . Les dates peuvent encore être modifiées par les organisateurs.
      </p>
      </div>
      )}
    </div>
  );
}

/** « 17–22 novembre » → « 22 novembre » : on n'indique que la fin du tournoi */
const jourFin = (fin: string) => premierDuMois(new Date(fin + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long" }));

/** « 13–21, 21–18, 21–14 » (du point de vue du vainqueur) → [[13,21],[21,18],[21,14]] ; null si ce n'est pas une suite de manches */
function lireManches(score: string): [number, number][] | null {
  const manches = score.split(/\s*,\s*/).map((m) => m.match(/^(\d{1,2})\s*[–-]\s*(\d{1,2})$/));
  if (manches.length === 0 || manches.some((m) => !m)) return null;
  return manches.map((m) => [Number(m![1]), Number(m![2])]);
}

function LigneJoueurs({ noms, top3, vainqueur, manches }: { noms: string[]; top3: Map<string, number>; vainqueur: boolean; manches: number[] | null }) {
  return (
    <div className={`flex items-center gap-3 px-3 py-2 ${vainqueur ? "bg-emerald-50/80" : ""}`}>
      <span className="w-5 shrink-0 text-center" aria-hidden="true">{vainqueur ? "🏆" : ""}</span>
      <div className="min-w-0 flex-1">
        <p className={`leading-snug ${vainqueur ? "font-semibold text-slate-900" : "text-slate-600"}`}>
          <span className="sr-only">{vainqueur ? "Vainqueur : " : "Perdant de la finale : "}</span>
          {noms.map((n, i) => (
            <span key={n}>
              {i > 0 && " / "}
              {n}
              {top3.get(n) && <span className="ml-1.5 align-middle text-[12px] font-semibold rounded-full bg-amber-100 text-amber-800 border border-amber-300 px-1.5 py-px whitespace-nowrap">n°{top3.get(n)} mondial</span>}
            </span>
          ))}
        </p>
      </div>
      {manches && (
        <div className="flex gap-1.5 shrink-0">
          {manches.map((pts, i) => (
            <span key={i} className={`w-8 text-center tabular-nums rounded-md py-0.5 ${vainqueur ? "bg-emerald-600 text-white font-bold" : "bg-slate-100 text-slate-600"}`}>{pts}</span>
          ))}
        </div>
      )}
    </div>
  );
}

function DerniersVainqueurs({ calendrier, discipline, titre, top3, ouvert, onBasculer }: { calendrier: TournoiBwf[]; discipline: Discipline; titre: string; top3: Map<string, number>; ouvert: boolean; onBasculer: () => void }) {
  const maintenant = new Date();
  const aujourdhui = `${maintenant.getFullYear()}-${String(maintenant.getMonth() + 1).padStart(2, "0")}-${String(maintenant.getDate()).padStart(2, "0")}`;
  const lignes = derniersResultats(calendrier, discipline, aujourdhui, 4);
  if (lignes.length === 0) return null;
  return (
    <div className="mt-8">
      <h3><EnTeteRepli id="bwf-finales" titre="Les dernières finales" detail={`${titre} : les ${lignes.length} dernière${lignes.length > 1 ? "s" : ""} finale${lignes.length > 1 ? "s" : ""}`} ouvert={ouvert} onBasculer={onBasculer} /></h3>
      {ouvert && (
      <div id="bwf-finales" className="mt-3">
      <p className="text-center text-sm text-slate-500 mb-3">Le vainqueur est en vert, avec le score de chaque manche.</p>
      <ul className="space-y-3">
        {lignes.map((t) => {
          const manches = lireManches(t.finale.score);
          const forfait = /walkover|retired|w\/o/i.test(t.finale.score);
          return (
            <li key={t.nom + t.debut} className="rounded-3xl bg-white overflow-hidden">
              <div className="flex items-baseline justify-between gap-3 px-3 pt-3 pb-1.5">
                <p className="font-semibold text-slate-800 leading-snug">{t.nom}</p>
                <p className="text-xs text-slate-500 shrink-0">{t.niveau} · {jourFin(t.fin)}</p>
              </div>
              <div className="divide-y divide-slate-100 text-sm">
                <LigneJoueurs noms={t.finale.champions} top3={top3} vainqueur manches={manches ? manches.map((m) => m[0]) : null} />
                <LigneJoueurs noms={t.finale.finalistes} top3={top3} vainqueur={false} manches={manches ? manches.map((m) => m[1]) : null} />
              </div>
              {!manches && <p className="px-3 py-1.5 text-xs text-slate-500 bg-slate-50">{forfait ? "Finale non jouée jusqu'au bout (forfait ou abandon)." : `Score : ${t.finale.score}`}</p>}
            </li>
          );
        })}
      </ul>
      </div>
      )}
    </div>
  );
}

export default function ClassementBwf({ disciplines, erreurs = {}, photos, calendrier = [], chargement }: Props) {
  const [actif, setActif] = useState<Discipline>("SH");
  // Menus « dernières finales » et « prochains tournois » : fermés au départ, restent ouverts quand on change de discipline
  const [finalesOuvertes, setFinalesOuvertes] = useState(false);
  const [tournoisOuverts, setTournoisOuverts] = useState(false);
  const courant = disciplines[actif];
  const age = courant ? ageEnJours(courant.date) : 0;
  const defini = DISCIPLINES.find((d) => d.id === actif)!;
  const top3 = new Map<string, number>();
  courant?.lignes.forEach((l) => l.joueurs.forEach((n) => top3.set(n, l.rang)));
  const credits = courant
    ? courant.lignes.flatMap((l) => l.pages.map((p, i) => ({ cle: p, nom: l.joueurs[i], photo: photos[p] }))).filter((c) => c.photo)
    : [];

  return (
    <section id="classement-mondial" className="qs-bande clair">
      <Vague couleur="clair" />
      <div className="qs-w">
        <h2 className="qs-h2">Classement mondial</h2>
        <p className="qs-intro">Les trois meilleurs de chaque discipline, mis à jour chaque semaine.</p>

        <div role="tablist" aria-label="Discipline" className="flex flex-wrap justify-center gap-2 mt-7 mb-10">
          {DISCIPLINES.map((d) => (
            <button
              key={d.id}
              role="tab"
              aria-selected={actif === d.id}
              onClick={() => setActif(d.id)}
              className={`min-h-[46px] px-5 py-2 rounded-full text-lg font-semibold leading-tight transition-colors ${
                actif === d.id ? "bg-encre text-white" : "bg-white hover:bg-encre hover:text-white"
              }`}
              style={actif === d.id ? undefined : { boxShadow: "inset 0 0 0 2px var(--ink)" }}
            >
              {d.titre}
            </button>
          ))}
        </div>

        <div role="tabpanel" aria-label={defini.titre} className="max-w-4xl mx-auto min-h-[24rem]">
          {chargement && !courant ? (
            <div className="grid grid-cols-3 items-end gap-2 max-w-3xl mx-auto animate-pulse" aria-busy="true">
              {[0, 1, 2].map((i) => <div key={i} className={`rounded-t-3xl bg-white/70 ${i === 1 ? "h-72" : "h-56"}`} />)}
            </div>
          ) : !courant ? (
            <div className="glass-strong p-8 text-center max-w-md mx-auto">
              <p className="font-display text-lg text-slate-700 tracking-wider mb-1">Classement indisponible pour le moment</p>
              <p className="text-sm text-slate-500">Cette catégorie n&apos;a pas pu être lue. Elle reviendra à la prochaine mise à jour.</p>
              {erreurs[actif] && <p className="text-[12.5px] text-slate-400 mt-2">({erreurs[actif]})</p>}
            </div>
          ) : (
            <div key={actif}>
                <Podium lignes={courant.lignes} photos={photos} />
                <p className="text-center text-base mt-5">
                  Classement du {dateLongue(courant.date)}
                  {age > 28 && <span className="block text-amber-600 text-xs mt-1">Ce classement date de plus de 4 semaines : il n&apos;a pas été mis à jour récemment.</span>}
                </p>
                <DerniersVainqueurs calendrier={calendrier} discipline={actif} titre={defini.titre} top3={top3} ouvert={finalesOuvertes} onBasculer={() => setFinalesOuvertes((o) => !o)} />
                <ProchainsTournois calendrier={calendrier} discipline={actif} titre={defini.titre} ouvert={tournoisOuverts} onBasculer={() => setTournoisOuverts((o) => !o)} />
              </div>
          )}
        </div>

        <div className="max-w-2xl mx-auto mt-8 text-center text-sm leading-relaxed">
          <p>
            Source : classement mondial officiel de la BWF (
            <a href={SOURCE_BWF} target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-700">bwfbadminton.com/rankings</a>
            ), relevé chaque semaine via{" "}
            <a href={SOURCE_WIKIPEDIA} target="_blank" rel="noopener noreferrer" className="underline hover:text-slate-700">Wikipédia</a>
            {" "}(licence CC BY-SA). Photos : Wikimedia Commons.
          </p>
          {credits.length > 0 && (
            <details className="mt-2">
              <summary className="cursor-pointer hover:text-slate-700">Crédits des photos</summary>
              <ul className="mt-2 space-y-1 text-left inline-block">
                {credits.map((c) => (
                  <li key={c.cle}>
                    {c.nom} : {c.photo!.auteur},{" "}
                    {c.photo!.licenceUrl
                      ? <a href={c.photo!.licenceUrl} target="_blank" rel="noopener noreferrer" className="underline">{c.photo!.licence}</a>
                      : c.photo!.licence}
                    {" "}(<a href={c.photo!.fichierUrl} target="_blank" rel="noopener noreferrer" className="underline">voir la photo</a>)
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </div>
    </section>
  );
}

/** Petit aperçu pour le haut de la page d'accueil : le top 3 du simple hommes + un bouton qui descend vers tous les podiums. */
export function ClassementApercu({ disciplines, photos }: { disciplines: Partial<Record<Discipline, ClassementDiscipline>>; photos: Record<string, PhotoJoueur> }) {
  const sansAnimation = !!useReducedMotion();
  const sh = disciplines.SH;
  if (!sh) return null;
  const descendre = (e: React.MouseEvent<HTMLAnchorElement>) => {
    const cible = document.getElementById("classement-mondial");
    if (!cible) return; // le lien #classement-mondial fait le travail
    e.preventDefault();
    cible.scrollIntoView({ behavior: sansAnimation ? "auto" : "smooth", block: "start" });
    history.replaceState(null, "", "#classement-mondial");
  };
  return (
    <section aria-labelledby="titre-top3" className="qs-bande clair">
      <Vague couleur="clair" />
      <div className="qs-w">
        <h2 id="titre-top3" className="qs-h2 mb-9">Les trois meilleurs du monde en simple hommes</h2>
        <Podium lignes={sh.lignes} photos={photos} />
        <p className="text-center mt-7">
          <a href="#classement-mondial" onClick={descendre} className="btn-accent">Voir les podiums des 5 disciplines</a>
        </p>
      </div>
    </section>
  );
}

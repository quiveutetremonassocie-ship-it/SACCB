"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Download, Images, Lock, X } from "lucide-react";
import { Vague } from "./decor/Paysage";
import { Actualite, actualiteImages } from "@/lib/types";
import { MemberSession, accesReserve } from "@/lib/useMemberSession";
import { lienActu, type DestinationEspace } from "@/lib/liensActu";
import { premierDuMois } from "@/lib/premierDuMois";

// 📰 Actualités en colonnes (style « journal ») : photo principale en haut si l'actu en a une,
// petite catégorie, puis le titre. Un clic ouvre le détail avec toute la galerie.
// Sur l'accueil on montre les 3 plus récentes (`limite`) ; la page /actualites montre tout.

function dateCourte(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  return premierDuMois(d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }));
}

export default function Actualites({
  actualites,
  memberSession,
  limite,
  onOuvrirEspace,
  nbReserveesCachees = 0,
  onConnexion,
  titrePrincipal = false,
}: {
  titrePrincipal?: boolean; // page dédiée : ce titre est le titre principal de la page (h1, pour Google et les lecteurs d'écran)
  nbReserveesCachees?: number; // actus réservées aux adhérents qu'on ne peut pas montrer (pas connecté, ou code à retaper)
  onConnexion?: () => void;
  onOuvrirEspace?: (dest: DestinationEspace) => void;
  actualites: Actualite[];
  memberSession?: MemberSession | null;
  limite?: number;
}) {
  // La dernière actu ajoutée (en bas de la liste de l'admin) passe en premier.
  const toutes = useMemo(() => [...actualites].reverse(), [actualites]);
  const liste = limite ? toutes.slice(0, limite) : toutes;
  const n = liste.length;

  const [modalIndex, setModalIndex] = useState<number | null>(null);
  const [galleryIndex, setGalleryIndex] = useState(0);

  const openModal = useCallback((i: number) => {
    setModalIndex(i);
    setGalleryIndex(0);
  }, []);
  const closeModal = useCallback(() => setModalIndex(null), []);

  const currentModalImages = useMemo(
    () => (modalIndex !== null && liste[modalIndex] ? actualiteImages(liste[modalIndex]) : []),
    [modalIndex, liste]
  );

  const galleryNext = useCallback(() => {
    if (currentModalImages.length === 0) return;
    setGalleryIndex((i) => (i + 1) % currentModalImages.length);
  }, [currentModalImages.length]);
  const galleryPrev = useCallback(() => {
    if (currentModalImages.length === 0) return;
    setGalleryIndex((i) => (i - 1 + currentModalImages.length) % currentModalImages.length);
  }, [currentModalImages.length]);

  const modalNext = useCallback(() => {
    setModalIndex((i) => (i === null ? i : (i + 1) % n));
    setGalleryIndex(0);
  }, [n]);
  const modalPrev = useCallback(() => {
    setModalIndex((i) => (i === null ? i : (i - 1 + n) % n));
    setGalleryIndex(0);
  }, [n]);

  // Télécharger la photo affichée (adhérents connectés uniquement)
  const downloadCurrentPhoto = useCallback(async () => {
    if (modalIndex === null) return;
    const img = currentModalImages[galleryIndex];
    if (!img?.url) return;
    try {
      const res = await fetch(img.url);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const ext = img.url.split(".").pop()?.split("?")[0] || "jpg";
      a.download = `saccb-${liste[modalIndex].title.replace(/[^a-zA-Z0-9]/g, "-")}-${galleryIndex + 1}.${ext}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      window.open(img.url, "_blank");
    }
  }, [modalIndex, galleryIndex, currentModalImages, liste]);

  // Clavier dans le détail : Échap ferme, flèches = photos
  useEffect(() => {
    if (modalIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeModal();
      else if (e.key === "ArrowRight") galleryNext();
      else if (e.key === "ArrowLeft") galleryPrev();
    };
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [modalIndex, closeModal, galleryNext, galleryPrev]);

  const plusQueLimite = !!limite && toutes.length > limite;
  const ouverte = modalIndex !== null ? liste[modalIndex] : null;

  return (
    <section id="actualites" className="qs-bande blanc" aria-labelledby="titre-actualites">
      <Vague couleur="blanc" />
      <div className="qs-w">
        <div className="text-center mb-9">
          <h2 id="titre-actualites" className="qs-h2">{titrePrincipal ? "Les nouvelles du club" : "Actualités du club"}</h2>
          {plusQueLimite && (
            <a
              href="/actualites/"
              className="btn-ghost mt-5"
            >
              Toutes les actualités ({toutes.length})
            </a>
          )}
        </div>

        {n === 0 ? (
          <div className="bg-clair rounded-3xl p-8 text-center text-lg">
            {nbReserveesCachees > 0 ? "Les actualités du moment sont réservées aux adhérents." : "Aucune actualité pour le moment. Revenez bientôt !"}
          </div>
        ) : (
          <ul className={`grid grid-cols-1 gap-4 ${liste.length === 1 ? "max-w-3xl mx-auto" : liste.length === 2 ? "md:grid-cols-2" : "md:grid-cols-3"}`}>
            {liste.map((a, i) => {
              const imgs = actualiteImages(a);
              const photo = imgs[0];
              return (
                <li
                  key={a.id}
                  className="bg-clair rounded-3xl overflow-hidden"
                >
                  <button
                    onClick={() => openModal(i)}
                    className={`group w-full h-full text-left grid grid-cols-1 gap-3 content-start [overflow-wrap:anywhere] pb-6 rounded-3xl [&>:not(.photo)]:mx-6 ${photo ? "" : "pt-6"}`}
                  >
                    {photo && (
                      <span className="photo relative block aspect-[16/10] overflow-hidden bg-slate-50">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={photo.url}
                          alt=""
                          loading="lazy"
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
                        />
                        {imgs.length > 1 && (
                          <span className="absolute bottom-2 right-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-encre/85 text-white text-sm font-bold">
                            <Images className="w-4 h-4" aria-hidden="true" />
                            {imgs.length} photos
                          </span>
                        )}
                      </span>
                    )}
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-base font-semibold text-fort">
                      {a.categorie && <span>{a.categorie}</span>}
                      {!a.categorie && dateCourte(a.createdAt) && <span>{dateCourte(a.createdAt)}</span>}
                      {a.private && (
                        <span className="inline-flex items-center gap-1 text-[#7A3EB1]">
                          <Lock className="w-3.5 h-3.5" aria-hidden="true" /> Adhérents
                        </span>
                      )}
                    </span>
                    <span className="block text-2xl leading-tight font-bold group-hover:underline underline-offset-4">
                      {a.title}
                    </span>
                    {lienActu(a.lien) && (
                      <span className="text-[0.95rem] font-bold text-fort">{a.lienTexte || lienActu(a.lien)!.bouton} →</span>
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {nbReserveesCachees > 0 && onConnexion && (
          <button
            onClick={onConnexion}
            className="mt-5 mx-auto flex items-center gap-3 min-h-[56px] px-6 py-3 rounded-3xl bg-clair hover:bg-encre hover:text-white font-bold text-left transition-colors [&:hover_span]:text-white"
          >
            <Lock className="w-4 h-4 text-[#7A3EB1] shrink-0" aria-hidden="true" />
            <span>
              {nbReserveesCachees} actualité{nbReserveesCachees > 1 ? "s" : ""} réservée{nbReserveesCachees > 1 ? "s" : ""} aux adhérents —{" "}
              <span className="text-fort underline underline-offset-4">{memberSession && !accesReserve(memberSession) ? "à jour de leur cotisation" : <>se connecter pour {nbReserveesCachees > 1 ? "les" : "la"} voir</>}</span>
            </span>
          </button>
        )}
      </div>

      {/* ── Détail d'une actualité (avec toute la galerie) ── */}
      {ouverte && modalIndex !== null && (
        <div
          className="fixed inset-0 z-[1800] bg-encre/85 flex items-center justify-center p-4"
          onClick={closeModal}
          role="dialog"
          aria-modal="true"
          aria-label={ouverte.title}
        >
          <button
            onClick={closeModal}
            className="absolute top-4 right-4 w-12 h-12 rounded-full bg-white text-encre flex items-center justify-center z-20"
            aria-label="Fermer"
          >
            <X className="w-6 h-6" />
          </button>

          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-4xl w-full max-h-[92vh] overflow-y-auto bg-white rounded-2xl shadow-2xl"
          >
            {currentModalImages.length > 0 && (
              <>
                <div className="relative aspect-[16/10] w-full bg-encre rounded-t-2xl overflow-hidden">
                  {currentModalImages[galleryIndex] && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={`${ouverte.id}-${galleryIndex}`}
                      src={currentModalImages[galleryIndex].url}
                      alt={`${ouverte.title} — photo ${galleryIndex + 1}`}
                      className="w-full h-full object-contain"
                    />
                  )}

                  {memberSession && (
                    <button
                      onClick={downloadCurrentPhoto}
                      className="absolute top-3 left-3 h-11 px-3 rounded-full bg-white/90 hover:bg-white text-encre text-sm font-bold flex items-center gap-1.5"
                      title="Télécharger cette photo"
                    >
                      <Download className="w-4 h-4" /> Télécharger
                    </button>
                  )}

                  {currentModalImages.length > 1 && (
                    <>
                      <button
                        onClick={galleryPrev}
                        className="absolute left-3 top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-white/90 hover:bg-white text-encre flex items-center justify-center"
                        aria-label="Photo précédente"
                      >
                        <ChevronLeft className="w-6 h-6" />
                      </button>
                      <button
                        onClick={galleryNext}
                        className="absolute right-3 top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-white/90 hover:bg-white text-encre flex items-center justify-center"
                        aria-label="Photo suivante"
                      >
                        <ChevronRight className="w-6 h-6" />
                      </button>
                      <div className="absolute top-3 right-3 px-3 py-1.5 rounded-full bg-encre/85 text-white text-sm font-bold">
                        {galleryIndex + 1} / {currentModalImages.length}
                      </div>
                    </>
                  )}
                </div>

                {currentModalImages.length > 1 && (
                  <div className="flex gap-2 overflow-x-auto px-4 py-3 border-b border-trait bg-slate-50">
                    {currentModalImages.map((img, i) => (
                      <button
                        key={i}
                        onClick={() => setGalleryIndex(i)}
                        aria-label={`Voir la photo ${i + 1}`}
                        className={`shrink-0 w-20 h-14 rounded-md overflow-hidden border-2 ${
                          i === galleryIndex ? "border-fort" : "border-transparent opacity-70 hover:opacity-100"
                        }`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={img.url} alt="" className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            <div className="p-6 md:p-10">
              <p className="flex flex-wrap items-center gap-x-3 text-[0.95rem] font-bold text-slate-500 mb-2">
                {ouverte.categorie && <span>{ouverte.categorie}</span>}
                {dateCourte(ouverte.createdAt) && <span>{dateCourte(ouverte.createdAt)}</span>}
                {ouverte.private && (
                  <span className="inline-flex items-center gap-1 text-[#7A3EB1]">
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" /> Réservé aux adhérents
                  </span>
                )}
              </p>
              <h3 className="font-display text-3xl md:text-4xl text-encre mb-4 leading-tight">
                {ouverte.title}
              </h3>
              <p className="text-slate-700 text-lg whitespace-pre-wrap leading-relaxed">
                {ouverte.description}
              </p>
              {(() => {
                const l = lienActu(ouverte.lien);
                if (!l) return null;
                return (
                  <a
                    href={l.href}
                    onClick={(e) => {
                      if (l.espace && onOuvrirEspace) { e.preventDefault(); closeModal(); onOuvrirEspace(l.espace); }
                      else closeModal();
                    }}
                    className="mt-6 inline-flex items-center gap-2 min-h-[52px] px-6 rounded-xl bg-acc hover:bg-acc2 text-sur font-bold text-lg"
                  >
                    {ouverte.lienTexte || l.bouton} <ChevronRight className="w-5 h-5" aria-hidden="true" />
                  </a>
                );
              })()}

              {n > 1 && (
                <div className="flex items-center justify-between gap-3 mt-8 pt-6 border-t border-trait">
                  <button onClick={modalPrev} className="btn-ghost min-h-[48px] inline-flex items-center gap-2">
                    <ChevronLeft className="w-4 h-4" /> Précédente
                  </button>
                  <span className="text-sm text-slate-500 font-bold">
                    {modalIndex + 1} / {n}
                  </span>
                  <button onClick={modalNext} className="btn-ghost min-h-[48px] inline-flex items-center gap-2">
                    Suivante <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Accessoires } from "./decor/Logo";

export default function Navbar({
  onMember,
  isMember,
  isAdmin,
  rubriques = {},
  decale = false,
}: {
  onMember: () => void;
  isMember: boolean;
  isAdmin?: boolean;
  onAdmin?: () => void;
  onAdminLogin?: () => void;
  // Rubriques désactivées dans l'admin (false) : leur lien disparaît du menu
  rubriques?: Partial<Record<"presentation" | "actualites" | "horaires" | "tournois" | "palmares" | "inscription" | "agenda", boolean>>;
  decale?: boolean; // un bandeau est affiché tout en haut (mode présentation) : le menu se place dessous
}) {
  const [open, setOpen] = useState(false);
  const [colle, setColle] = useState(false); // page descendue : le menu devient une barre blanche, toujours visible
  const fermerRef = useRef<HTMLButtonElement>(null);
  const ouvrirRef = useRef<HTMLButtonElement>(null);
  const page = (usePathname() || "/").replace(/\/$/, "") || "/";

  useEffect(() => {
    const voir = () => setColle(window.scrollY > 60);
    voir();
    window.addEventListener("scroll", voir, { passive: true });
    return () => window.removeEventListener("scroll", voir);
  }, []);

  // Menu plein écran : la page derrière ne bouge pas, Échap ferme
  useEffect(() => {
    if (!open) return;
    const bouton = ouvrirRef.current;
    const avant = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    fermerRef.current?.focus();
    const touche = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", touche);
    return () => { document.body.style.overflow = avant; window.removeEventListener("keydown", touche); bouton?.focus(); };
  }, [open]);

  // Liens : « /… » = page dédiée ; « /#… » = rubrique de la page d'accueil
  // (avant : sur téléphone, ces liens passent en premier dans la barre)
  const allLinks: { href: string; label: string; hideIfMember?: boolean; avant?: boolean; rubrique?: keyof typeof rubriques }[] = [
    { href: "/#presentation", label: "L'asso", rubrique: "presentation" },
    { href: "/actualites", label: "Actualités", rubrique: "actualites" },
    { href: "/#agenda", label: "Agenda", rubrique: "agenda" },
    { href: "/#horaires", label: "Horaires", rubrique: "horaires", avant: true },
    { href: "/#prix", label: "Prix", rubrique: "horaires", avant: true },
    { href: "/tournois", label: "Tournois", rubrique: "tournois" },
    { href: "/#palmares", label: "Palmarès", rubrique: "palmares" },
    { href: "/inscription", label: "Adhésion", hideIfMember: true, rubrique: "inscription" },
    { href: "/faq", label: "Aide" },
    { href: "/contact", label: "Contact" },
  ];
  // Le lien "Adhésion" est caché pour les membres connectés (ils sont déjà adhérents)
  const links = allLinks.filter((l) => !(l.hideIfMember && isMember) && !(l.rubrique && rubriques[l.rubrique] === false));
  const espace = isMember ? "Mon espace" : "Espace adhérent";

  return (
    <>
      <nav className={`qs-nav ${colle ? "colle" : ""}`} style={decale ? { top: 30 } : undefined} aria-label="Menu principal">
        <Link href="/" className="logo" aria-label="SACCB, retour à l'accueil">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="SACCB, Badminton Sainte-Adresse" width={84} height={66} />
          <Accessoires />
        </Link>
        <div className="liens">
          {links.map((l) => (
            <Link key={l.href} href={l.href} className={l.avant ? "avant" : undefined} aria-current={page === l.href ? "page" : undefined}>
              {l.label}
            </Link>
          ))}
        </div>
        {(isAdmin || isMember) && (
          <Link href="/admin" className="bt adm" title={isAdmin ? "Panneau admin" : "Accès admin"}>Admin</Link>
        )}
        <button ref={ouvrirRef} type="button" className="bt menu" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open} aria-label="Ouvrir le menu">Menu</button>
        <button type="button" onClick={onMember} className="bt">{espace}</button>
      </nav>

      {open && (
        <div className="qs-menu" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="flex justify-end mb-3">
            <button ref={fermerRef} type="button" className="btn bg-white text-encre" onClick={() => setOpen(false)}>Fermer</button>
          </div>
          {links.map((l) => (
            <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className="lien" aria-current={page === l.href ? "page" : undefined}>{l.label}</Link>
          ))}
          <div className="flex flex-wrap gap-3 pt-5">
            <button type="button" onClick={() => { setOpen(false); onMember(); }} className="btn-primary">{espace}</button>
            {(isAdmin || isMember) && (
              <Link href="/admin" onClick={() => setOpen(false)} className="btn bg-white text-encre">{isAdmin ? "Panneau admin" : "Connexion admin"}</Link>
            )}
          </div>
        </div>
      )}
    </>
  );
}

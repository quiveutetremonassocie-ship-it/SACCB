"use client";

import Link from "next/link";
import { EnTetePage } from "./decor/Paysage";
import { Accessoires } from "./decor/Logo";

export default function LegalLayout({
  title,
  subtitle,
  majLe,
  children,
}: {
  title: string;
  subtitle?: string;
  majLe: string; // 📅 AAAA-MM-JJ : à changer à chaque modification du texte (preuve de la version acceptée)
  children: React.ReactNode;
}) {
  return (
    <>
      <BarreRetour />
      <main className="qs-seule">
        <EnTetePage grand titre={title} texte={subtitle} objet="aide" />
        <div className="qs-bande clair">
          <div className="qs-w !max-w-4xl">
            <div className="bg-white rounded-[34px] p-6 md:p-12 text-lg legal-content">
              {children}
            </div>
            <p className="text-center mt-8">
              Dernière mise à jour : {majLe.split("-").reverse().join("/")}
            </p>
          </div>
        </div>
      </main>
    </>
  );
}

/** Barre du haut des pages sans menu : le logo et le retour au site */
export function BarreRetour() {
  return (
    <nav className="qs-nav" style={{ position: "absolute" }} aria-label="Retour au site">
      <Link href="/" className="logo !mr-auto" aria-label="SACCB, retour à l'accueil">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="SACCB, Badminton Sainte-Adresse" width={84} height={66} />
        <Accessoires />
      </Link>
      <Link href="/" className="bt">Retour à l&apos;accueil</Link>
    </nav>
  );
}

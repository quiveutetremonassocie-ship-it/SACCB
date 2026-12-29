import Link from "next/link";
import { BarreRetour } from "@/components/LegalLayout";
import { Paysage } from "@/components/decor/Paysage";

// 🧭 Adresse qui n'existe pas (lien ancien ou mal tapé) : page en français, jamais indexée
export const metadata = {
  title: "Page introuvable — SACCB",
  robots: { index: false, follow: false },
};

const LIENS = [
  { href: "/tournois/", libelle: "Tournois" },
  { href: "/inscription/", libelle: "Adhésion" },
  { href: "/actualites/", libelle: "Actualités" },
  { href: "/contact/", libelle: "Contact" },
];

export default function PageIntrouvable() {
  return (
    <>
      <BarreRetour />
      <main className="qs-hero perdu">
        <Paysage volant />
        <div className="qs-accueil">
          <h1 className="!text-6xl sm:!text-8xl">Page introuvable</h1>
          <p>
            Cette page n&apos;existe pas ou n&apos;existe plus. Le lien est peut-être ancien, ou l&apos;adresse a été mal tapée.
          </p>
          <Link href="/" className="btn-primary !text-lg !px-7">Retour à l&apos;accueil</Link>
          <nav aria-label="Pages du site" className="mt-7 flex flex-wrap justify-center gap-x-6 gap-y-2">
            {LIENS.map((l) => (
              <Link key={l.href} href={l.href} className="text-lg font-semibold underline underline-offset-4">
                {l.libelle}
              </Link>
            ))}
          </nav>
        </div>
      </main>
    </>
  );
}

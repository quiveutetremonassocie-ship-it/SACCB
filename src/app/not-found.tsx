import Link from "next/link";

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
    <main className="min-h-screen pt-24 pb-24 px-6 bg-slate-50">
      <div className="max-w-md mx-auto bg-white rounded-2xl border border-slate-200 p-6 md:p-8 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="SACCB" className="w-20 h-20 mx-auto rounded-xl mb-4" />
        <h1 className="font-display text-3xl text-[#0F1B26] mb-3">Page introuvable</h1>
        <p className="text-slate-700">
          Cette page n&apos;existe pas ou n&apos;existe plus. Le lien est peut-être ancien, ou l&apos;adresse a été mal tapée.
        </p>
        <Link href="/" className="btn-primary w-full mt-6">Retour à l&apos;accueil</Link>
        <nav aria-label="Pages du site" className="mt-6 flex flex-wrap justify-center gap-x-5 gap-y-2">
          {LIENS.map((l) => (
            <Link key={l.href} href={l.href} className="text-sm font-semibold text-[#007DB0] underline underline-offset-4">
              {l.libelle}
            </Link>
          ))}
        </nav>
      </div>
    </main>
  );
}

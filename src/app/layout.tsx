import type { Metadata } from "next";
import { SCRIPT_SAISON, SCRIPT_CHARGEMENT } from "@/lib/saison";
import { Chargement } from "@/components/decor/Logo";
import SuiteNotification from "@/components/SuiteNotification";
import "./globals.css";

const SERVEUR = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://*.supabase.co"; // notre serveur, et lui seul

export const metadata: Metadata = {
  title: "Badminton Sainte-Adresse — SACCB | Association tous niveaux",
  description:
    "Badminton à Sainte-Adresse : rejoignez le SACCB, association de badminton ouverte à tous les niveaux. Tournois doubles, créneaux adultes & étudiants, salle Paul Vatine. Inscription en ligne.",
  keywords: [
    "badminton Sainte-Adresse",
    "SACCB",
    "Sainte-Adresse badminton",
    "association badminton Sainte-Adresse",
    "Sainte-Adresse Club Compétition Badminton",
    "tournoi badminton Sainte-Adresse",
    "inscription badminton Sainte-Adresse",
    "salle Paul Vatine Sainte-Adresse",
    "badminton 76310",
    "badminton 76",
    "badminton Seine-Maritime",
  ],
  authors: [{ name: "SACCB" }],
  creator: "SACCB",
  metadataBase: new URL("https://saccb.fr"),
  alternates: { canonical: "https://saccb.fr" },
  openGraph: {
    type: "website",
    locale: "fr_FR",
    url: "https://saccb.fr",
    siteName: "SACCB",
    title: "Badminton Sainte-Adresse — SACCB",
    description:
      "SACCB : l'association de badminton de Sainte-Adresse. Inscriptions, tournois, créneaux adultes et étudiants.",
    images: [{ url: "/og-image.png", width: 1200, height: 630, alt: "SACCB Badminton" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Badminton Sainte-Adresse — SACCB",
    description: "L'association de badminton de Sainte-Adresse. Inscriptions, tournois, esprit convivial.",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true },
  },
  // 🌍 Meta GEO techniques (aide Google à classer le site géographiquement
  // sans pousser un autre lieu que Sainte-Adresse côté contenu).
  other: {
    "apple-mobile-web-app-capable": "yes", // 📱 icône sur l'écran d'accueil des iPhone (Next.js 16 ne met plus que la nouvelle balise)
    "geo.region": "FR-NOR",
    "geo.placename": "Sainte-Adresse",
    "geo.position": "49.5083;0.0833",
    "ICBM": "49.5083, 0.0833",
  },
  icons: {
    icon: [
      { url: "/favicon.png", type: "image/png" },
      { url: "/favicon.svg", type: "image/svg+xml" },
    ],
    apple: "/logo.png",
  },
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    title: "SACCB",
    statusBarStyle: "black-translucent",
  },
};

export const viewport = {
  themeColor: "#0d1f45",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5, // permet le zoom (accessibilité) mais empêche le zoom intempestif
  userScalable: true,
};

// JSON-LD enrichi : multi-types + coordonnées GPS + appartenance fédérale.
// On reste centré sur Sainte-Adresse pour le contenu.
const jsonLd = {
  "@context": "https://schema.org",
  "@type": ["SportsClub", "LocalBusiness", "SportsActivityLocation"],
  name: "SACCB — Sainte-Adresse Club Compétition Badminton",
  alternateName: "SACCB",
  url: "https://saccb.fr",
  logo: "https://saccb.fr/logo.png",
  image: "https://saccb.fr/og-image.png",
  description:
    "Association de badminton de Sainte-Adresse. Inscriptions, tournois, créneaux adultes et étudiants. Salle Paul Vatine.",
  sport: "Badminton",
  slogan: "Smash · Passion · Convivialité",
  email: "contact@saccb.fr",
  address: {
    "@type": "PostalAddress",
    streetAddress: "Salle Paul Vatine",
    addressLocality: "Sainte-Adresse",
    addressRegion: "Normandie",
    postalCode: "76310",
    addressCountry: "FR",
  },
  geo: {
    "@type": "GeoCoordinates",
    latitude: 49.5083,
    longitude: 0.0833,
  },
  areaServed: [
    { "@type": "City", name: "Sainte-Adresse" },
    { "@type": "AdministrativeArea", name: "Seine-Maritime" },
    { "@type": "AdministrativeArea", name: "Normandie" },
  ],
  knowsAbout: ["Badminton", "Tournois doubles", "Loisir badminton"],
  audience: { "@type": "Audience", audienceType: "Adultes et étudiants tous niveaux" },
  sameAs: ["https://saccb.fr"],
};

// FAQ JSON-LD : boost SEO (rich results Google + meilleure visibilité sur requêtes longue traîne)
const faqJsonLd = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: [
    {
      "@type": "Question",
      name: "Où se trouve le club de badminton de Sainte-Adresse ?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Le SACCB s'entraîne à la Salle Paul Vatine, à Sainte-Adresse (76310), en Normandie. Les créneaux sont accessibles aux adultes et étudiants.",
      },
    },
    {
      "@type": "Question",
      name: "Comment s'inscrire au SACCB ?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "L'inscription se fait directement en ligne sur saccb.fr via le formulaire d'inscription. Le paiement peut être effectué en ligne (HelloAsso) ou par virement. Une fois le paiement reçu, vous accédez à l'espace adhérent avec le mot de passe choisi à l'inscription.",
      },
    },
    {
      "@type": "Question",
      name: "Quel est le tarif de l'adhésion ?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "L'adhésion annuelle est de 50 € pour les adultes et 30 € pour les étudiants. Elle couvre toute la saison sportive et l'accès à tous les créneaux.",
      },
    },
    {
      "@type": "Question",
      name: "Faut-il un niveau particulier pour s'inscrire ?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Non, l'association accueille tous les niveaux, du débutant au compétiteur. L'ambiance est conviviale et l'objectif est avant tout de prendre du plaisir sur le terrain.",
      },
    },
    {
      "@type": "Question",
      name: "Le club organise-t-il des tournois ?",
      acceptedAnswer: {
        "@type": "Answer",
        text: "Oui, le SACCB organise et participe à plusieurs tournois de double (mixte, homme, dame) durant la saison. Les inscriptions se font via l'espace adhérent du site.",
      },
    },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <head>
        {/* 🍂 Saison du jour (couleurs et décor), posée avant l'affichage */}
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_SAISON }} />
        {/* Sécurité HTTP via meta tags (GitHub Pages ne supporte pas les headers serveur) */}
        <meta httpEquiv="X-Content-Type-Options" content="nosniff" />
        {/* 🛡️ Anti-clickjacking : X-Frame-Options / frame-ancestors sont ignorés en <meta>
            (GitHub Pages ne permet pas d'envoyer des en-têtes). Si une page du site est
            affichée dans un cadre d'un AUTRE site, on en sort ; si c'est impossible, on la cache. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){try{if(window.top!==window.self){var same=false;try{same=window.top.location.origin===window.location.origin;}catch(e){}if(!same){try{window.top.location.href=window.location.href;}catch(e){document.documentElement.style.display='none';}}}}catch(e){}})();`,
          }}
        />
        <meta name="referrer" content="strict-origin-when-cross-origin" />
        {/* 🔤 Police hébergée sur le site (déclarée dans globals.css) : préchargée pour un affichage immédiat */}
        <link rel="preload" href="/fonts/gabarito.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <meta httpEquiv="Permissions-Policy" content="camera=(), microphone=(), geolocation=()" />
        {/* Content-Security-Policy : limite les sources autorisées pour scripts/images/fetch.
            🔒 'unsafe-eval' seulement en développement (le site en ligne n'exécute jamais de code fabriqué à la volée) ;
            polices hébergées sur le site (plus de Google Fonts) ; les liens http sont forcés en https.
            Après la construction, scripts/csp.mjs y ajoute l'empreinte des petits scripts de chaque page : aucun autre ne s'exécute.
            Le site ne parle qu'à NOTRE serveur Supabase (pas à un autre projet Supabase, qui servirait à sortir des données). */}
        <meta
          httpEquiv="Content-Security-Policy"
          content={`default-src 'self'; script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "production" ? "" : " 'unsafe-eval'"}; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob: ${SERVEUR} https://www.helloasso.com; connect-src 'self' ${SERVEUR}; worker-src 'self' blob:; frame-src https://www.google.com; form-action 'self' https://www.helloasso.com; base-uri 'self'; object-src 'none'; upgrade-insecure-requests;`}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
        />
      </head>
      <body>
        <Chargement />
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_CHARGEMENT }} />
        {children}
        <SuiteNotification />
      </body>
    </html>
  );
}

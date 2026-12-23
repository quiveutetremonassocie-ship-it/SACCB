import type { Config } from "tailwindcss";
import base from "tailwindcss/colors";

// 🍂 Couleurs du site : elles changent avec la saison (valeurs dans src/app/saisons.css).
const c = (nom: string) => `rgb(var(--${nom}) / <alpha-value>)`;
const gamme = (p: string) => Object.fromEntries([50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950].map((n) => [n, c(p + n)]));
const info = gamme("i");

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        encre: c("r-encre"),   // textes et fonds foncés
        fort: c("r-fort"),     // chiffres, liens
        clair: c("r-clair"),   // fond des bandes
        acc: c("r-acc"),       // bouton principal
        acc2: c("r-acc2"),
        sur: c("r-sur"),       // texte posé sur « acc »
        nuit: c("r-nuit"),
        trait: c("r-trait"),
        // Anciennes couleurs du site : elles suivent maintenant la saison
        slate: gamme("g"), gray: gamme("g"),
        blue: info, sky: info, cyan: info, indigo: info,
        // Couleurs qui ont un sens (payé, attention, erreur…) : teintes 500 et 600 foncées pour rester lisibles
        emerald: { ...base.emerald, 500: "#0b7d59", 600: "#086b4b", 700: "#075a3f" },
        green: { ...base.green, 500: "#15803d", 600: "#166534" },
        teal: { ...base.teal, 500: "#0f766e", 600: "#115e59" },
        amber: { ...base.amber, 500: "#b45309", 600: "#9a4507", 700: "#823a06" },
        orange: { ...base.orange, 500: "#c2410c", 600: "#a63608" },
        red: { ...base.red, 500: "#d02c2c", 600: "#b91c1c" },
        pink: { ...base.pink, 500: "#c81e6b", 600: "#ad1457" },
        purple: { ...base.purple, 500: "#8b2fe0" },
        violet: { ...base.violet, 500: "#7440e0" },
      },
      fontFamily: {
        display: ["Gabarito", "system-ui", "sans-serif"],
        sans: ["Gabarito", "system-ui", "sans-serif"],
      },
      fontSize: { xs: ["0.85rem", "1.2rem"], sm: ["0.95rem", "1.35rem"] },
      letterSpacing: { wide: "0", wider: "0", widest: "0" },
      borderRadius: { DEFAULT: "0.4rem", md: "0.7rem", lg: "0.95rem", xl: "1.25rem", "2xl": "1.7rem", "3xl": "2.1rem" },
      boxShadow: { sm: "none", DEFAULT: "none", md: "none", inner: "none" },
      animation: {
        "fade-in": "fadeIn 0.6s ease-out",
        "slide-up": "slideUp 0.6s ease-out",
        float: "float 6s ease-in-out infinite",
      },
      keyframes: {
        fadeIn: { "0%": { opacity: "0" }, "100%": { opacity: "1" } },
        slideUp: { "0%": { opacity: "0", transform: "translateY(30px)" }, "100%": { opacity: "1", transform: "translateY(0)" } },
        float: { "0%,100%": { transform: "translateY(0)" }, "50%": { transform: "translateY(-12px)" } },
      },
    },
  },
  plugins: [],
};
export default config;

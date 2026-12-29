import { DESSINS as D, OBJETS, type NomObjet } from "./dessins";
import { LUNE } from "./lune";

/** 🌊 Le paysage derrière les titres : ciel, falaise, phare, mer, plage. Le décor suit la saison (paysage.css). */
export function Paysage({ objet, volant = false, panneau = "Bienvenue" }: { objet?: NomObjet; volant?: boolean; panneau?: "Ouvert" | "Fermé" | "Bienvenue" }) {
  const mer = `<div class="astre">${LUNE}</div>${D.moue}${D.cerf}${D.falaise}${volant ? D.ville : ""}${D.eau}${volant ? D.estacade : ""}${D.plage}${D.bat1}${D.bat2}${objet ? `<div class="objet">${OBJETS[objet].replace(">Fermé<", panneau === "Bienvenue" ? ` textLength="82" lengthAdjust="spacingAndGlyphs">${panneau}<` : `>${panneau}<`)}</div>` : ""}`;
  // (dessins fixes du site, aucun texte venant des adhérents)
  return <div className="qs-decor" aria-hidden="true" dangerouslySetInnerHTML={{ __html: `${D.etoiles}<div class="mer">${mer}</div>${D.pluie}${volant ? D.vol : ""}` }} />;
}

/** Haut d'une page (Tournois, Aide, Contact…) : paysage, titre et une phrase */
export function EnTetePage({ titre, texte, objet, panneau, bandeau, id, grand = false }: { titre: React.ReactNode; texte?: React.ReactNode; objet: NomObjet; panneau?: "Ouvert" | "Fermé" | "Bienvenue"; bandeau?: React.ReactNode; id?: string; /** titre long : plus de ciel sur téléphone */ grand?: boolean }) {
  return (
    <header className={`qs-hero court${grand ? " grand" : ""}`}>
      <Paysage objet={objet} panneau={panneau} />
      <div className="qs-titre">
        {bandeau}
        <h1 id={id}>{titre}</h1>
        {texte && <p>{texte}</p>}
      </div>
    </header>
  );
}

/** Vague posée en haut d'une bande : elle déborde sur la bande d'avant, quelle que soit sa couleur */
export function Vague({ couleur }: { couleur: "clair" | "blanc" | "ink" | "m4" }) {
  return (
    <svg className="qs-vague" viewBox="0 0 1440 72" preserveAspectRatio="none" aria-hidden="true">
      <path fill={`var(--${couleur})`} d="M0 40C120 4 240 4 360 34S600 72 720 44 960 2 1080 30s240 44 360 12V73H0Z" />
    </svg>
  );
}

/** 🏖️ Haut de l'admin : le ciel, l'église, la mairie, les cabines et la mer. Le menu de gauche montre la suite du même paysage, avec le bateau. */
export function PaysageAdmin({ menu = false }: { menu?: boolean }) {
  const mer = menu ? `${D.eau}${D.bat1}` : `<div class="astre">${LUNE}</div>${D.falaise}${D.ville}${D.eau}${D.estacade}${D.plage}${D.bat1}`;
  return <div className="qs-decor" aria-hidden="true" dangerouslySetInnerHTML={{ __html: `${D.etoiles}<div class="mer">${mer}</div>${D.pluie}` }} />;
}

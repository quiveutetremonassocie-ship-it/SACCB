import { DESSINS as D } from "./dessins";
import { LUNE } from "./lune";

/** 🎩 Accessoires posés sur le logo : bonnet, fleurs, chapeau, feuilles… (dessins et dates : src/app/logos.css et src/lib/saison.ts) */
export function Accessoires() {
  return (
    <>
      <span className="qs-sur" aria-hidden="true" />
      <span className="qs-neige" aria-hidden="true" />
      <span className="qs-acc" aria-hidden="true" />
    </>
  );
}

/** Noms à part pour les dégradés du phare : si la page de chargement (cachée) portait les mêmes, Chrome n'afficherait plus la lumière du phare ailleurs */
const FALAISE_CHARGEMENT = D.falaise.replace(/qs-(feu|eclat)/g, "qs-chargement-$1");

/** ⛵ Page de chargement, montrée une fois par visite (attribut data-splash posé par le script de src/lib/saison.ts) */
export function Chargement() {
  return (
    <div className="qs-splash" aria-hidden="true">
      <div className="qs-decor" dangerouslySetInnerHTML={{ __html: `${D.etoiles}<div class="mer"><div class="astre">${LUNE}</div>${FALAISE_CHARGEMENT}${D.eau}${D.plage}</div>${D.pluie}` }} />
      {/* L'heure, la date et l'année : écrites par SCRIPT_CHARGEMENT (src/lib/saison.ts) */}
      <p className="quand" suppressHydrationWarning dangerouslySetInnerHTML={{ __html: "<b></b> <span></span> <span class=\"an\"></span>" }} />
      <div className="carre">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="" width={176} height={176} />
        <Accessoires />
      </div>
      <div className="barre"><i /><div dangerouslySetInnerHTML={{ __html: D.bat1 }} /></div>
    </div>
  );
}

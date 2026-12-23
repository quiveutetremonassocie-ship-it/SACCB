import { DESSINS as D } from "./dessins";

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

/** ⛵ Page de chargement, montrée une fois par visite (attribut data-splash posé par le script de src/lib/saison.ts) */
export function Chargement() {
  return (
    <div className="qs-splash" aria-hidden="true">
      <div className="qs-decor" dangerouslySetInnerHTML={{ __html: `${D.etoiles}<div class="mer"><div class="astre"></div>${D.falaise}${D.eau}${D.plage}</div>${D.pluie}` }} />
      <div className="carre">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="" width={176} height={176} />
        <Accessoires />
      </div>
      <div className="barre"><i /><div dangerouslySetInnerHTML={{ __html: D.bat1 }} /></div>
    </div>
  );
}

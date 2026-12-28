"use client";
import { Paysage } from "./decor/Paysage";
import { DESSINS } from "./decor/dessins";

type Props = {
  seasonY1: number;
  seasonY2: number;
  inscOpen: boolean;
  statutConnu?: boolean; // false tant que la saison et l'état des inscriptions ne sont pas arrivés du serveur
  isMember?: boolean;
  horaires?: { jour: string; heure: string }[];
  bandeau?: React.ReactNode; // message important (adhésion à renouveler)
  sondage?: React.ReactNode; // 🏸 sondage de la semaine : prend la place des créneaux
};

/** « 18h30 → Fermeture » → { debut: "18:30", fin: "jusqu'à la fermeture" } */
function lireCreneau(heure: string): { debut: string; fin: string } {
  const [avant, apres = ""] = heure.split(/→|->|–|-/).map((x) => x.trim());
  const h = avant.match(/(\d{1,2})\s*[h:]\s*(\d{2})?/i);
  const debut = h ? `${h[1]}:${h[2] || "00"}` : avant;
  const hf = apres.match(/(\d{1,2})\s*[h:]\s*(\d{2})?/i);
  const fin = /ferm/i.test(apres) ? "jusqu'à la fermeture" : hf ? `jusqu'à ${hf[1]}:${hf[2] || "00"}` : apres;
  return { debut, fin };
}

const EN_LETTRES = ["", "un", "deux", "trois", "quatre", "cinq", "six"];

/** 🌊 Accueil : la mer à Sainte-Adresse (décor de la saison), puis les créneaux de jeu réglés dans l'admin */
export default function AccueilHero({ seasonY1, seasonY2, inscOpen, statutConnu = true, isMember = false, horaires = [], bandeau, sondage }: Props) {
  const n = horaires.length;
  const bouton = statutConnu && inscOpen && !isMember
    ? <a href="/inscription" className="btn-primary !text-lg !px-7">S&apos;inscrire pour la saison</a>
    : <a href="#contact" className="btn-primary !text-lg !px-7">Nous écrire</a>;
  return (
    <section className={`qs-hero ${sondage ? "avec-sondage" : ""}`} aria-labelledby="titre-accueil">
      <Paysage volant />
      <div className="qs-accueil">
        {bandeau}
        {/* Seulement quand elles sont ouvertes (et seulement quand on le sait vraiment : jamais une saison inventée) */}
        {statutConnu && inscOpen && (
          <p className="inline-block !m-0 !mb-4 !max-w-none rounded-full bg-[#157A55] text-white font-bold !text-lg px-5 py-2">
            Inscriptions ouvertes pour la saison {seasonY1}-{seasonY2}
          </p>
        )}
        <h1 id="titre-accueil">Le badminton<br />côté mer</h1>
        <p><span dangerouslySetInnerHTML={{ __html: DESSINS.blason }} />À Sainte&#8209;Adresse, {n > 0 ? `${EN_LETTRES[n] ?? n} soir${n > 1 ? "s" : ""} par semaine` : "plusieurs soirs par semaine"}, pour tous les niveaux.</p>
        {!sondage && bouton}
      </div>

      {/* 🏸 Avec le sondage : lui d'abord (visible en entier sur un téléphone), le bouton juste dessous */}
      {sondage}
      {sondage && <div className="qs-apres-sondage">{bouton}</div>}
      {!sondage && n > 0 && (
        <ul className="qs-soirs" aria-label="Créneaux de jeu">
          {horaires.slice(0, 3).map((h, i) => {
            const c = lireCreneau(h.heure);
            return <li key={i}>{h.jour}<b>{c.debut}</b>{c.fin && <small>{c.fin}</small>}</li>;
          })}
          {n > 3 && <li className="aussi">Aussi : {horaires.slice(3).map((h) => `${h.jour} ${h.heure}`).join(", ")}.</li>}
        </ul>
      )}
    </section>
  );
}

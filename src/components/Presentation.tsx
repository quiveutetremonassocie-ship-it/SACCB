"use client";
import Anecdote from "./Anecdote";

const POINTS = [
  { titre: "Convivialité", texte: "On vient pour jouer, rire et partager un bon moment entre amis." },
  { titre: "Tous niveaux", texte: "Débutant ou confirmé, chacun trouve sa place et ses partenaires." },
  { titre: "Des tournois", texte: "Au club et entre clubs, tout au long de l'année." },
  { titre: "Une équipe", texte: "Un bureau de bénévoles fait vivre l'association." },
];

/** 🏸 L'association : qui on est, en quelques mots et avec le vrai nombre d'adhérents */
export default function Presentation({ membresCount = 0 }: { membresCount?: number }) {
  return (
    <section id="presentation" className="qs-bande nuit" aria-labelledby="titre-asso">
      <div className="qs-w text-center">
        <h2 id="titre-asso" className="qs-h2">{membresCount > 1 ? `${membresCount} adhérents, tous dans le même bateau` : "Tous dans le même bateau"}</h2>
        <p className="qs-intro">
          Le SACCB est l&apos;une des associations de badminton de Sainte-Adresse. Tu découvres le volant ou tu enchaînes
          les tournois ? Ici, tout le monde joue ensemble, surtout en double.
        </p>
        <dl className="qs-tuiles">
          {POINTS.map((p) => (
            <div key={p.titre}>
              <dt>{p.titre}</dt>
              <dd>{p.texte}</dd>
            </div>
          ))}
        </dl>
        <Anecdote />
      </div>
    </section>
  );
}

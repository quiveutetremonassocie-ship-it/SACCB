"use client";
import { useEffect, useState } from "react";
import { ANECDOTES, anecdoteDuJour, insecable } from "@/lib/anecdotes";
import { VueAnecdote } from "./decor/VueAnecdote";

/** 💡 Une anecdote sur Sainte-Adresse, une nouvelle chaque jour : pas de bouton pour passer à la suivante (textes et sources : src/lib/anecdotes.ts) */
export default function Anecdote() {
  const [n, setN] = useState(0);
  // (choisie sur l'appareil du visiteur : la page est fabriquée à l'avance, elle ne connaît pas la date)
  // et relue quand on revient sur le site, s'il est resté ouvert depuis la veille
  useEffect(() => {
    const lire = () => setN(anecdoteDuJour(new Date()));
    lire();
    document.addEventListener("visibilitychange", lire);
    return () => document.removeEventListener("visibilitychange", lire);
  }, []);
  const a = ANECDOTES[n];
  return (
    <div className="qs-anec">
      <VueAnecdote dessin={a.dessin} />
      <div className="mots">
        <h3>Le saviez-vous&nbsp;?</h3>
        <p className="titre">{insecable(a.titre)}</p>
        <p>{insecable(a.texte)}</p>
        <p className="demain">Une nouvelle anecdote demain&nbsp;!</p>
      </div>
    </div>
  );
}

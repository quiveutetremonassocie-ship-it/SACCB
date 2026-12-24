"use client";
import { useEffect, useState } from "react";
import { ANECDOTES, anecdoteDuJour, insecable } from "@/lib/anecdotes";
import { VueAnecdote } from "./decor/VueAnecdote";

/** 💡 Une anecdote sur Sainte-Adresse, différente chaque jour (textes et sources : src/lib/anecdotes.ts) */
export default function Anecdote() {
  const [n, setN] = useState(0);
  // (choisie sur l'appareil du visiteur : la page est fabriquée à l'avance, elle ne connaît pas la date)
  useEffect(() => { setN(anecdoteDuJour(new Date())); }, []);
  const a = ANECDOTES[n];
  return (
    <div className="qs-anec">
      <VueAnecdote dessin={a.dessin} />
      <div className="mots">
        <h3>Le saviez-vous&nbsp;?</h3>
        <div aria-live="polite">
          <p className="titre">{insecable(a.titre)}</p>
          <p>{insecable(a.texte)}</p>
        </div>
        <button type="button" className="btn-primary" onClick={() => setN((n + 1) % ANECDOTES.length)}>Une autre anecdote</button>
      </div>
    </div>
  );
}

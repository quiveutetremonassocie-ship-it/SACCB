import { useState } from "react";

/**
 * Champ de formulaire recopié de la base. Il suit la base quand elle change (nouvelle saison, autre admin,
 * bouton actualiser) tant qu'on ne l'a pas modifié ici. Sans ça, « Enregistrer » remettrait l'ancienne valeur.
 */
export function useChampBase<T>(valeur: T): [T, (v: T) => void] {
  const [base, setBase] = useState(valeur);
  const [champ, setChamp] = useState(valeur);
  if (valeur !== base) {
    setBase(valeur);
    if (champ === base) setChamp(valeur);
  }
  return [champ, setChamp];
}

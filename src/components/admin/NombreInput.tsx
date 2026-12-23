"use client";

import { useEffect, useState } from "react";

/**
 * Case pour un nombre : on peut effacer et taper librement. Avant, la case était corrigée à chaque touche
 * (« 15 » donnait 30, « 8 » donnait 18). La valeur est transmise dès qu'elle est bonne, et remise en ordre en quittant la case.
 */
export default function NombreInput({ valeur, min, max, onChange, className, disabled }: {
  valeur: number; min: number; max: number; onChange: (n: number) => void; className?: string; disabled?: boolean;
}) {
  const [texte, setTexte] = useState(String(valeur));
  useEffect(() => { setTexte((t) => (Number(t) === valeur && t !== "" ? t : String(valeur))); }, [valeur]);
  return (
    <input
      type="number" inputMode="numeric" min={min} max={max} className={className} disabled={disabled} value={texte}
      onChange={(e) => {
        setTexte(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value !== "" && Number.isInteger(n) && n >= min && n <= max) onChange(n);
      }}
      onBlur={() => {
        const n = Math.round(Number(texte));
        const bon = texte === "" || !Number.isFinite(n) ? valeur : Math.max(min, Math.min(max, n));
        setTexte(String(bon));
        if (bon !== valeur) onChange(bon);
      }}
    />
  );
}

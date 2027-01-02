/** ☎️ Un numéro tapé n'importe comment (« 0612345678 », « +33 6 12… », « 06.12… ») : comment l'écrire et comment l'appeler. null = pas un numéro. */
export function lireTel(saisi?: string | null): { affiche: string; lien: string } | null {
  const brut = String(saisi || "").replace(/\(0\)/g, "").replace(/[\s.\-/()]/g, "").replace(/^00/, "+");
  const fr = brut.match(/^(?:\+33|0)0?([1-9]\d{8})$/);
  if (fr) return { affiche: `0${fr[1]}`.replace(/(\d\d)(?=\d)/g, "$1 "), lien: `+33${fr[1]}` };
  return /^\+(?!33)[1-9]\d{7,14}$/.test(brut) ? { affiche: brut, lien: brut } : null;
}

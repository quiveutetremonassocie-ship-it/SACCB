/** « 1 décembre » → « 1er décembre » (date écrite en toutes lettres, en français) */
export function premierDuMois(s: string): string {
  return s.replace(/(^|[^\d])1 (?=\p{L})/u, "$11er ");
}

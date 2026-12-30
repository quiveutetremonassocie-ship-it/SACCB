// ↩️ Retour en arrière : ce qu'une modification a changé (avant → après), et comment la défaire sans toucher au reste.
// Seules les différences sont gardées : une facture corrigée ne garde que son montant, pas toute la comptabilité.

export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "undefined";
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(o[k])}`).join(",")}}`;
}
export function sameValue(a: unknown, b: unknown): boolean {
  return stableStringify(a) === stableStringify(b);
}
export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}
// Les archives n'ont pas d'`id` : elles sont reconnues par leur saison (sinon, deux modifications en même
// temps d'archives différentes s'écrasaient, et un tournoi rangé la nuit pouvait être perdu).
export function cleElement(x: Record<string, unknown>): string {
  if (typeof x.id === "string" || typeof x.id === "number") return String(x.id);
  return x.y1 != null && x.y2 != null ? `saison-${x.y1}-${x.y2}` : "";
}
export function isIdList(v: unknown): v is Record<string, unknown>[] {
  if (!Array.isArray(v) || !v.every((x) => isPlainObject(x) && cleElement(x) !== "")) return false;
  const saisons = v.filter((x) => x.id === undefined).map(cleElement);
  return new Set(saisons).size === saisons.length; // saison en double : on ne sait pas laquelle est laquelle
}
/** 🏸 Un match est un tout (score + état + qui l'a saisi) : on ne mélange jamais deux versions */
export const estMatch = (v: unknown) => isPlainObject(v) && typeof v.id === "string" && typeof v.a === "string" && typeof v.b === "string";

const RIEN = "__absent__";
export type Delta =
  | { v: [unknown, unknown]; apres?: string } // valeur remplacée ; dans une liste : élément ajouté ou retiré (`apres` : son voisin d'avant)
  | { o: Record<string, Delta> } // objet : seulement les champs changés
  | { l: [string, Delta][]; ordre?: [string[], string[]] }; // liste : seulement les éléments changés

const listeSuivie = (v: unknown): v is Record<string, unknown>[] => Array.isArray(v) && v.every((x) => isPlainObject(x) && cleElement(x) !== "");
/** Numéro de chaque élément ; deux fiches avec le même numéro restent deux fiches (« 12 », puis « 12#2 ») */
function cles(liste: unknown[]): string[] {
  const vus = new Map<string, number>();
  return liste.map((x) => {
    const k = isPlainObject(x) ? cleElement(x) : "", n = (vus.get(k) ?? 0) + 1;
    vus.set(k, n);
    return n > 1 ? `${k}#${n}` : k;
  });
}

/** Ce qui a changé entre deux versions (undefined : rien) */
export function differences(avant: unknown, apres: unknown): Delta | undefined {
  if (sameValue(avant, apres)) return undefined;
  if (isPlainObject(avant) && isPlainObject(apres) && !(estMatch(avant) && estMatch(apres))) {
    const o: Record<string, Delta> = {};
    for (const k of new Set([...Object.keys(avant), ...Object.keys(apres)])) {
      const x = differences(avant[k], apres[k]);
      if (x) o[k] = x;
    }
    return { o };
  }
  if (listeSuivie(avant) && listeSuivie(apres)) {
    const clesA = cles(avant), clesB = cles(apres);
    const A = new Map(avant.map((x, i) => [clesA[i], x])), B = new Map(apres.map((x, i) => [clesB[i], x]));
    const l: [string, Delta][] = [];
    avant.forEach((x, i) => {
      const k = clesA[i], y = B.get(k);
      const d: Delta | undefined = y ? differences(x, y) : { v: [x, RIEN], apres: i > 0 ? clesA[i - 1] : "" };
      if (d) l.push([k, d]);
    });
    for (const k of B.keys()) if (!A.has(k)) l.push([k, { v: [RIEN, null] }]);
    const ordreA = [...A.keys()].filter((k) => B.has(k)), ordreB = [...B.keys()].filter((k) => A.has(k));
    return { l, ...(sameValue(ordreA, ordreB) ? {} : { ordre: [ordreA, ordreB] as [string[], string[]] }) };
  }
  return { v: [avant === undefined ? RIEN : avant, apres === undefined ? RIEN : apres] };
}

export type Bilan = { remis: number; gardes: number }; // gardes : changé encore APRÈS par quelqu'un, donc laissé tel quel

/** Défait un changement dans la version actuelle. Ce qui a été modifié depuis au même endroit est gardé. */
export function annulerDelta(d: Delta, actuel: unknown, bilan: Bilan): unknown {
  if ("v" in d) {
    const [avant, apres] = d.v.map((x) => (x === RIEN ? undefined : x));
    if (sameValue(actuel, avant)) return actuel; // déjà comme avant
    if (!sameValue(actuel, apres)) { bilan.gardes++; return actuel; }
    bilan.remis++;
    return avant;
  }
  if ("o" in d) {
    if (!isPlainObject(actuel)) { bilan.gardes++; return actuel; }
    const out = { ...actuel };
    for (const [k, x] of Object.entries(d.o)) {
      const n = annulerDelta(x, out[k], bilan);
      if (n === undefined) delete out[k]; else out[k] = n;
    }
    return out;
  }
  if (actuel !== undefined && !Array.isArray(actuel)) { bilan.gardes++; return actuel; }
  const liste = [...((actuel ?? []) as Record<string, unknown>[])];
  const place = (k: string) => cles(liste).indexOf(k);
  const ajoute = (x: Delta) => "v" in x && x.v[0] === RIEN;
  for (const [k] of d.l.filter(([, x]) => ajoute(x)).reverse()) { // ajouté → retiré
    const i = place(k);
    if (i >= 0) { liste.splice(i, 1); bilan.remis++; }
  }
  for (const [k, x] of d.l.filter(([, x]) => !ajoute(x))) {
    const i = place(k);
    if ("v" in x && x.v[1] === RIEN) { // retiré → remis à sa place
      if (i >= 0) continue;
      const voisin = x.apres ? place(x.apres) : -1;
      liste.splice(x.apres === "" ? 0 : voisin >= 0 ? voisin + 1 : liste.length, 0, x.v[0] as Record<string, unknown>);
      bilan.remis++;
    } else if (i >= 0) liste[i] = annulerDelta(x, liste[i], bilan) as Record<string, unknown>;
    else bilan.gardes++; // retiré depuis
  }
  if (d.ordre) {
    const [avant, apres] = d.ordre;
    const numeros = cles(liste), presents = numeros.filter((k) => apres.includes(k));
    if (sameValue(presents, apres.filter((k) => presents.includes(k)))) {
      const parCle = new Map(liste.map((x, i) => [numeros[i], x]));
      const suite = avant.filter((k) => presents.includes(k));
      let n = 0;
      numeros.forEach((k, i) => { if (apres.includes(k)) liste[i] = parCle.get(suite[n++])!; });
      bilan.remis++;
    } else if (!sameValue(presents, avant.filter((k) => presents.includes(k)))) bilan.gardes++;
  }
  return liste;
}

/** Fichiers (photos, PDF, justificatifs) que la modification a retirés : leur chemin est dans les champs « …path » */
export function cheminsRetires(d: Delta): string[] {
  const out = new Set<string>();
  const lire = (v: unknown, cle = "") => {
    if (typeof v === "string") { if (/path$/i.test(cle) && v) out.add(v); }
    else if (Array.isArray(v)) v.forEach((x) => lire(x));
    else if (isPlainObject(v)) for (const [k, x] of Object.entries(v)) lire(x, k);
  };
  const suivre = (x: Delta, cle = "") => {
    if ("v" in x) { if (x.v[0] !== RIEN) lire(x.v[0], cle); }
    else if ("o" in x) for (const [k, y] of Object.entries(x.o)) suivre(y, k);
    else for (const [, y] of x.l) suivre(y);
  };
  suivre(d);
  return [...out];
}

/** Ancien format, écrit dans le journal jusqu'au 30/12/2026 (à retirer en juillet 2027 : plus rien d'aussi vieux ne s'annule) */
export function ancienDelta(a: unknown): Delta | null {
  if (!isPlainObject(a)) return null;
  const o: Record<string, Delta> = {};
  for (const [cle, parId] of Object.entries((a.items ?? {}) as Record<string, Record<string, { t: string; avant?: unknown; champs?: Record<string, [unknown, unknown]> }>>)) {
    o[cle] = { l: Object.entries(parId).map(([id, x]): [string, Delta] => [id,
      x.t === "ajout" ? { v: [RIEN, null] } : x.t === "suppr" ? { v: [x.avant, RIEN] } : { o: Object.fromEntries(Object.entries(x.champs ?? {}).map(([k, v]) => [k, { v }])) }]) };
  }
  for (const [k, v] of Object.entries((a.reglages ?? {}) as Record<string, [unknown, unknown]>)) o[k] = { v };
  return Object.keys(o).length ? { o } : null;
}

/** Deux personnes enregistrent en même temps : aucune ligne du Journal ne se perd */
export function fusionJournal(base: unknown, miennes: unknown, leurs: unknown): unknown[] {
  type E = { at: string; email: string };
  const l = (v: unknown) => (Array.isArray(v) ? v : []) as E[];
  const cle = (e: E) => `${e.at}|${e.email}`;
  const connues = new Map(l(base).map((e) => [cle(e), e]));
  const out = new Map(l(leurs).map((e) => [cle(e), e]));
  for (const e of l(miennes)) if (!connues.has(cle(e)) || !sameValue(e, connues.get(cle(e)))) out.set(cle(e), e);
  return [...out.values()].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

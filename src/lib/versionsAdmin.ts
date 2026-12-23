// 🧭 Admin : retrouver de quelle version de la base part une modification.
// Le serveur n'applique que la DIFFÉRENCE entre la version de départ et la version envoyée. Si on lui donne la mauvaise version de
// départ (une actualisation arrivée pendant l'enregistrement, un bouton qui attend une réponse…), cette différence contient aussi
// l'inverse de ce que les autres viennent de faire : scores effacés, inscription disparue. Règles testées dans tests/admin.test.mjs.
type Objet = Record<string, unknown>;
const estObjet = (v: unknown): v is Objet => v !== null && typeof v === "object";

/**
 * Écart entre deux versions : ce qui n'a pas été touché est exactement le même objet en mémoire (coût 0), sinon on descend dedans.
 * Une modification est donc tout près de la version dont elle part, et très loin des autres. On s'arrête dès que `max` est dépassé.
 */
function ecart(a: unknown, b: unknown, max: number): number {
  if (a === b) return 0;
  if (!estObjet(a) || !estObjet(b) || max <= 0) return 1;
  let n = 1;
  if (Array.isArray(a) && Array.isArray(b)) {
    const memes = new Set<unknown>(b), parId = new Map(b.filter((x) => estObjet(x) && x.id !== undefined).map((x) => [x.id, x]));
    let trouves = 0;
    a.forEach((x, i) => {
      if (n > max) return;
      if (memes.has(x)) { trouves++; return; }
      const pareil = estObjet(x) && x.id !== undefined ? parId.get(x.id) : b[i];
      if (pareil !== undefined) trouves++;
      n += ecart(x, pareil, max - n);
    });
    return n + Math.max(0, b.length - trouves);
  }
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (n > max) return n;
    n += ecart(a[k], b[k], max - n);
  }
  return n;
}

export function suiviVersionsAdmin<T extends object>(garder = 8) {
  let versions: T[] = []; // dernières versions affichées, la plus récente à la fin
  const duServeur = new WeakSet<T>(); // versions que le serveur connaît (reçues de lui, ou bien enregistrées)
  const depart = new WeakMap<T, T>(); // modification → version dont elle part
  const ajouter = (v: T) => { versions = [...versions.filter((x) => x !== v), v].slice(-garder); };

  return {
    /** Version reçue du serveur */
    recue(v: T) { duServeur.add(v); ajouter(v); },
    /** Modification faite dans l'admin */
    modifiee(v: T) {
      let mieux: T | undefined, moins = Infinity;
      // De la plus récente à la plus ancienne : à égalité, la plus récente gagne
      for (const x of [...versions].reverse()) { const n = x === v ? Infinity : ecart(v, x, moins); if (n < moins) { mieux = x; moins = n; } }
      if (mieux) depart.set(v, mieux);
      ajouter(v);
    },
    /** Modification bien enregistrée : le serveur la connaît */
    enregistree(v: T) { duServeur.add(v); },
    /** Version de départ à envoyer avec cette modification : la dernière que le serveur connaît, en remontant */
    base(v: T): T | undefined {
      let x = depart.get(v);
      while (x && !duServeur.has(x)) x = depart.get(x);
      return x;
    },
  };
}

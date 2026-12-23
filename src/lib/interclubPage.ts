// 🏆 Pages d'un tournoi en direct (clubs, écran géant, adhérents) : petites règles communes, testées dans tests/tournoi.test.mjs

/** Jours avant la date limite (0 = c'est le dernier jour, négatif = dépassée) ; null si la date est vide ou illisible */
export function joursRestants(limite: string, maintenant = new Date()): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(limite)) return null;
  const auj = maintenant.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  return Math.round((Date.parse(limite) - Date.parse(auj)) / 86_400_000);
}

/**
 * Déroulement montré aux clubs : les lignes du modèle que l'admin n'a pas complétées (« ...h... : échauffement », « ............ »)
 * sont cachées, et un titre qui n'a plus aucune ligne aussi.
 */
export function deroulementVisible(texte: string): string {
  const aCompleter = (l: string) => /\.{3}h\.{3}|\.{6,}/.test(l);
  return texte.replace(/\r\n/g, "\n").split(/\n\s*\n/).map((bloc) => {
    const lignes = bloc.split("\n"), gardees = lignes.filter((l) => !aCompleter(l));
    return gardees.length < lignes.length && gardees.length <= 1 && !/^\s*[•\-*]/.test(gardees[0] || "") ? "" : gardees.join("\n");
  }).filter((b) => b.trim()).join("\n\n");
}

/** Une réponse 429 (trop de demandes) ou 5xx (serveur en difficulté) se réessaie, comme une coupure de réseau : rien n'est perdu */
export const aReessayer = (statut: number) => statut === 429 || statut >= 500;

/**
 * Garde la version la plus récente : une réponse partie AVANT un score peut arriver APRÈS lui et remettre l'ancien affichage.
 * `rev` = numéro de version de la base, qui ne fait que monter. (Après 15 s sans rien accepter, on reprend ce que dit le serveur.)
 */
export function suiviVersions() {
  let derniere = 0, le = 0;
  return (rev: number | undefined, maintenant = Date.now()): boolean => {
    if (typeof rev !== "number") return true;
    if (rev < derniere && maintenant - le < 15_000) return false;
    derniere = rev;
    le = maintenant;
    return true;
  };
}

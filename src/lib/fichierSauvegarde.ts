/**
 * Contenu d'un fichier de sauvegarde, quelle que soit sa provenance :
 * - téléchargé depuis l'admin ou reçu par mail : la base directement ;
 * - copie gardée par le serveur, ou réponse enregistrée telle quelle par le PC de sauvegarde : { ok, exportedAt, data: la base }.
 * Même règle dans le serveur (admin_import_backup).
 */
export function contenuSauvegarde(lu: unknown): Record<string, unknown> | null {
  const estBase = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && Array.isArray((x as Record<string, unknown>).membres);
  if (estBase(lu)) return lu;
  const dedans = (lu as { data?: unknown } | null)?.data;
  return estBase(dedans) ? dedans : null;
}

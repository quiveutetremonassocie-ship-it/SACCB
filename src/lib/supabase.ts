export const SUPA_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "";
export const SUPA_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";

export const EDGE_FUNCTION_URL = `${SUPA_URL}/functions/v1/public-api`;

export const FACTURE_BUCKET = "factures";
export const ACTU_BUCKET = "actualities";
export const REPORTS_BUCKET = "reports";

// 🔒 Le site n'a plus aucun accès direct à la base ni aux fichiers (droits supprimés le 07/11/2026) : tout passe par EDGE_FUNCTION_URL.
// La bibliothèque Supabase n'est donc plus envoyée aux visiteurs. Il reste ici de quoi répondre clairement si une page d'admin
// n'a plus le mot de passe en mémoire (au lieu d'une erreur incompréhensible).
const refus = { data: null, error: { message: "Session admin expirée : reconnecte-toi sur saccb.fr/admin puis recommence." } };
export const supabaseClient = {
  storage: {
    from: (bucket: string) => ({
      upload: async (chemin: string, fichier: File, options?: { upsert?: boolean; contentType?: string }) => { void chemin; void fichier; void options; return refus; },
      remove: async (chemins: string[]) => { void chemins; return refus; },
      createSignedUrl: async (chemin: string, duree: number): Promise<{ data: { signedUrl: string } | null; error: { message: string } | null }> => { void chemin; void duree; return refus; },
      getPublicUrl: (chemin: string) => ({ data: { publicUrl: `${SUPA_URL}/storage/v1/object/public/${bucket}/${chemin}` } }),
    }),
  },
};
/** Ancienne session de connexion directe (avant novembre 2026), effacée de l'appareil si elle y est encore */
export function oublierAncienneConnexion(): void {
  try { localStorage.removeItem("saccb-admin-session"); } catch { /* ignore */ }
}

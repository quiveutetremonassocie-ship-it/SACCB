# SACCB — saccb.fr

Site de l'association de badminton de Sainte-Adresse : pages publiques, espace adhérent, administration.

## Comment c'est fait

- **Le site** (`src/`) : Next.js, construit en pages fixes (`out/`) et servi par GitHub Pages.
- **Le serveur** (`supabase/functions/public-api/`) : une seule fonction Supabase. Tout passe par elle : la base et les fichiers ne sont accessibles à personne d'autre.
- **Les tests** (`tests/`) : fausses données, aucun mail envoyé.

## Travailler dessus

```bash
npm ci
npm test
npm run dev
```

Les adresses du serveur se mettent dans `.env.local` (jamais dans le dépôt).

## Mise en ligne

Chaque envoi sur `main` lance les tests, puis met en ligne le site et, si besoin, le serveur (`.github/workflows/`). Un test raté bloque la mise en ligne.

## À ne pas faire

- Ne pas recréer de règles d'accès direct (« policies ») dans Supabase, ni pour la base ni pour les fichiers : elles ont été supprimées exprès (`supabase/migrations/`).
- Ne pas ajouter de script à la main dans une page construite : chaque page n'accepte que les siens (`scripts/csp.mjs`).

Le détail du fonctionnement est tenu à jour dans `src/lib/ficheSite.ts`.

/** 🌙 Croissant de lune, la nuit seulement (data-astre="lune"), bombé à droite comme le croissant du soir. Aucun nom interne (id) : le dessin peut être deux fois dans la page. */
export const LUNE = `<svg class="lune" viewBox="0 0 100 100" aria-hidden="true"><g transform="rotate(24 50 50)"><path fill="#ffefb8" d="M22.4 10.7A48 48 0 1 1 22.4 89.3A40 40 0 1 0 22.4 10.7Z"/><g fill="#f0d88f"><circle cx="84" cy="47" r="4.6"/><circle cx="78" cy="68" r="3.4"/><circle cx="76" cy="29" r="2.8"/></g></g></svg>`;

/** ☀️ Les douze rayons du soleil, le jour seulement (data-astre="haut" ou "bas") ; le rond est le fond de « .astre » (paysage.css) */
export const RAYONS = `<svg class="rayons" viewBox="0 0 200 200" aria-hidden="true">${Array.from({ length: 12 }, (_, i) => `<rect x="95" y="4" width="10" height="26" rx="5" transform="rotate(${i * 30} 100 100)"/>`).join("")}</svg>`;

/** Le soleil ou la lune, selon l'heure : le même dessin dans tous les paysages (site, admin, page de chargement) */
export const ASTRE = `<div class="astre">${RAYONS}${LUNE}</div>`;

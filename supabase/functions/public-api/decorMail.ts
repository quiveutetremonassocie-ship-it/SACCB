// 🍂 Le haut des mails suit le décor du site : même saison, même fête, à la date d'envoi (heure de Paris).
// Images : public/mail/decor-<saison>[-<fête>].jpg, faites avec les dessins du site. Mêmes dates que src/lib/saison.ts (vérifié par tests/mails.test.mjs).
export type Saison = "printemps" | "ete" | "automne" | "hiver";

const FETES: [string, number, number][] = [
  ["nouvelan", 101, 102], ["noel", 103, 105], ["rois", 106, 106], ["chandeleur", 202, 202], ["amour", 214, 214], ["avril", 401, 401], ["muguet", 501, 501],
  ["musique", 621, 621], ["badminton", 705, 705], ["tricolore", 713, 714], ["rentree", 901, 907], ["halloween", 1025, 1031], ["noel", 1201, 1230], ["nouvelan", 1231, 1231],
];

/** ciel : fond en attendant l'image ; nom : couleur du nom sur ce fond ; fort : titres et boutons du mail */
const COULEURS: Record<Saison, { ciel: string; nom: string; fort: string }> = {
  printemps: { ciel: "#d3eef4", nom: "#123f45", fort: "#146b62" },
  ete: { ciel: "#93d9f7", nom: "#063850", fort: "#0b6283" },
  automne: { ciel: "#f4b57c", nom: "#381a12", fort: "#a43816" },
  hiver: { ciel: "#1f3c76", nom: "#ffffff", fort: "#234f8a" },
};

/** Dimanche de Pâques (UTC) d'une année */
function dimancheDePaques(y: number): number {
  const g = y % 19, b = Math.floor(y / 100), c = y % 100;
  const h = (19 * g + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = h + l - 7 * Math.floor((g + 11 * h + 22 * l) / 451) + 114;
  return Date.UTC(y, Math.floor(m / 31) - 1, (m % 31) + 1);
}

/** Décor d'un jour « 2026-12-24 » */
export function decorDuJour(jour: string): { saison: Saison; fete: string } {
  const [a, m, j] = jour.split("-").map(Number);
  const k = m * 100 + j;
  const saison: Saison = k >= 320 && k < 621 ? "printemps" : k >= 621 && k < 922 ? "ete" : k >= 922 && k < 1221 ? "automne" : "hiver";
  const ecart = Math.round((Date.UTC(a, m - 1, j) - dimancheDePaques(a)) / 864e5);
  if (ecart >= -1 && ecart <= 1) return { saison, fete: "paques" };
  if (ecart === -47) return { saison, fete: "mardigras" };
  return { saison, fete: FETES.find(([, x, y]) => k >= x && k <= y)?.[0] ?? "" };
}

/** Fin du bloc <div> qui commence à `debut` (-1 s'il n'est pas fermé) */
function finDuBloc(html: string, debut: number): number {
  const balise = /<(\/?)div\b[^>]*>/gi;
  balise.lastIndex = debut;
  let niveau = 0;
  for (let m = balise.exec(html); m; m = balise.exec(html)) {
    niveau += m[1] ? -1 : 1;
    if (niveau === 0) return balise.lastIndex;
  }
  return -1;
}

/**
 * Met le paysage du jour en haut d'un mail (à la place de son bandeau bleu, rouge ou vert s'il en a un), et ses titres et boutons à la couleur de la saison.
 * Tous les mails y passent (demande du bureau le 2026-12-23), sauf ceux de Noël et du Nouvel An, qui ont leur propre décor (sansDecor).
 */
export function habillerMail(html: string, jour: string): string {
  if (html.includes("/mail/decor-")) return html; // déjà fait
  const debut = html.search(/<div style="[^"]*border-radius: ?12px 12px 0 0\b/i);
  const fin = debut < 0 ? -1 : finDuBloc(html, debut);
  const { saison, fete } = decorDuJour(jour);
  const c = COULEURS[saison];
  const paysage = (bords: string) => `<img src="https://saccb.fr/mail/decor-${saison}${fete ? `-${fete}` : ""}.jpg" alt="SACCB, Sainte-Adresse Club Compétition Badminton" width="600" style="display: block; width: 100%; max-width: 600px; height: auto; border: 0; border-radius: ${bords}; background-color: ${c.ciel}; color: ${c.nom}; font-size: 20px; line-height: 1.4; font-weight: bold;" />`;
  const couleurs = (s: string) => s.replace(/#1e3a5f\b/gi, c.fort);
  // Mail sans bandeau : le paysage se pose au-dessus, à la même largeur et du même côté que le texte
  if (fin < 0) {
    const cadre = html.match(/^\s*<div style="([^"]*)"/i)?.[1] ?? "";
    const marge = Number(cadre.match(/padding: ?(?:\d+(?:px)? )?(\d+)px/i)?.[1] ?? 0) + (/border: ?1px/i.test(cadre) ? 1 : 0);
    const large = Math.min(600, Number(cadre.match(/max-width: ?(\d+)px/i)?.[1] ?? 600) + 2 * marge);
    return `<div style="max-width: ${large}px; margin: 0 ${/margin: ?(0 )?auto/i.test(cadre) ? "auto" : "0"} 18px;">${paysage("12px")}</div>\n${couleurs(html)}`;
  }
  // Titre propre à ce mail (« Compte-rendu de réunion ») : gardé sous le paysage
  const titre = html.slice(debut, fin).replace(/<img\b[^>]*>/gi, "").replace(/<[^>]+>/g, "\n").split("\n").map((x) => x.trim())
    .filter((x) => x && x !== "SACCB" && x !== "Sainte-Adresse Club Compétition Badminton").join("<br>");
  const bande = titre ? `<div style="background-color: ${c.fort}; padding: 14px 24px;"><p style="margin: 0; color: #ffffff; font-size: 18px; line-height: 1.4; font-weight: bold;">${titre}</p></div>` : "";
  return couleurs(html.slice(0, debut) + paysage("12px 12px 0 0") + bande + html.slice(fin));
}

// 🎫 Bon de retrait du t-shirt, en PDF : joint aux mails « paiement confirmé » et « ton t-shirt est arrivé ».
// Dessiné ici sans bibliothèque : une seule page, à la taille d'un écran de téléphone, dans le style du site.
import { LOGO, POLICE } from "./bonPdfDonnees.ts";

export type Bon = { nom: string; taille: string; coupe: string; couleur: string; flocage: string; payeLe: string; lieu: string };

const ENCRE = "#0F1B26", TERRAIN = "#007DB0", GRIS = "#5B6B79", TRAIT = "#D3DEE6", VERT = "#157A55", FOND = "#E6EEF4", NOIR = "#1C2733", TAMPON = "#2B3F9E";

const rvb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** Couleur au format du PDF (mélangée à une autre si `part` est donnée) */
const c = (hex: string, autre = hex, part = 0) => rvb(hex).map((v, i) => ((v * (1 - part) + rvb(autre)[i] * part) / 255).toFixed(3)).join(" ");
const n = (v: number) => String(Math.round(v * 100) / 100);
/** Tracé : suite de commandes et de points (m, l, c, h) */
const trace = (...p: (string | number)[]) => p.map((v) => (typeof v === "number" ? n(v) : v)).join(" ");

// ─── Texte ───
const lettre = (k: string): [number, number] | undefined => POLICE.lettres[k];
/** Texte limité aux lettres de la police : espaces simples, lettres rares sans accent, pas d'emoji */
function propre(s: string): string {
  return [...s.replace(/[\s\u202f]/g, " ")].map((k) => (lettre(k) ? k : ({ ł: "l", Ł: "L", đ: "d", Đ: "D", ı: "i" } as Record<string, string>)[k] ?? k.normalize("NFD")[0]))
    .filter((k) => lettre(k)).join("").replace(/ +/g, " ").trim();
}
const largeur = (s: string) => [...s].reduce((t, k) => t + lettre(k)![1] / 1000, 0);
const codes = (s: string) => "<" + [...s].map((k) => lettre(k)![0].toString(16).padStart(4, "0")).join("") + ">";

/** Couleur du dessin d'après le nom choisi par le bureau (vide ou inconnue : noir, comme les t-shirts du club ; le nom reste écrit à côté) */
function teinte(nom: string): string {
  const s = nom.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const liste: [RegExp, string][] = [
    [/noir|black/, NOIR], [/blanc|white/, "#FFFFFF"], [/petrole|canard/, "#0F5C6E"], [/marine|navy|nuit/, "#1B2C57"], [/ciel|turquoise|cyan|azur|lagon/, "#4CC3EC"], [/bleu|blue|roi|royal/, "#1D57C4"],
    [/bordeaux|grenat/, "#7B1E36"], [/rouge|red/, "#CF2B36"], [/orange|corail/, "#F0812B"], [/jaune|or\b/, "#F6C92B"], [/rose|fuchsia/, "#EE6FA5"], [/violet|mauve|prune/, "#6D4AA8"],
    [/vert|green|kaki/, "#1F8F5F"], [/anthracite/, "#3C4854"], [/gris|chine/, "#A3AFBA"], [/beige|sable|creme|ecru/, "#EADFCB"], [/marron/, "#6E4A33"],
  ];
  return liste.find(([mot]) => mot.test(s))?.[1] ?? NOIR;
}

export function dessinerBonPdf(bon: Bon): string {
  const L = 420, H = 668, x0 = 18, x1 = 402, haut = 650, bas = 36, net = 352; // net : la ligne perforée
  const mx = L / 2, marge = 44;
  const vus = new Set<string>();
  const ecrire = (texte: string, x: number, y: number, taille: number, couleur: string, o: { place?: number; centre?: boolean } = {}) => {
    const s = propre(texte); [...s].forEach((k) => vus.add(k));
    const t = Math.min(taille, (o.place ?? 1000) / Math.max(largeur(s), 0.1));
    return `BT ${couleur} rg /B ${n(t)} Tf ${n(o.centre ? x - largeur(s) * t / 2 : x)} ${n(y)} Td ${codes(s)} Tj ET`;
  };

  // ─── Contour du ticket : coins arrondis, une encoche de chaque côté ───
  const contour = (dy = 0) => {
    const r = 20, k = r * 0.448, e = 11, a = e * 0.552, Y = haut + dy, y = bas + dy, N = net + dy;
    return trace(x0 + r, Y, "m", x1 - r, Y, "l", x1 - k, Y, x1, Y - k, x1, Y - r, "c", x1, N + e, "l", x1 - a, N + e, x1 - e, N + a, x1 - e, N, "c", x1 - e, N - a, x1 - a, N - e, x1, N - e, "c",
      x1, y + r, "l", x1, y + k, x1 - k, y, x1 - r, y, "c", x0 + r, y, "l", x0 + k, y, x0, y + k, x0, y + r, "c", x0, N - e, "l", x0 + a, N - e, x0 + e, N - a, x0 + e, N, "c", x0 + e, N + a, x0 + a, N + e, x0, N + e, "c", x0, Y - r, "l", x0, Y - k, x0 + k, Y, x0 + r, Y, "c", "h");
  };

  // ─── T-shirt vu de dos (origine : milieu du col) ───
  const tee = teinte(bon.couleur), [r, v, b] = rvb(tee), clair = r * 0.299 + v * 0.587 + b * 0.114 > 150;
  const ombre = c(tee, clair ? ENCRE : "#000000", clair ? 0.16 : 0.28), couture = c(tee, clair ? ENCRE : "#FFFFFF", clair ? 0.3 : 0.3);
  const f = /femme/i.test(bon.coupe) ? 1 : 0;
  const forme = trace(-24, 0, "m", -11, -9, 11, -9, 24, 0, "c", 38, -5, 54, -9, 68, -15, "c", 87, -24, 98, -44, 107, -67, "c", 98, -73, 89, -78, 79, -82, "c", 74, -74, 69, -67, 62, -60, "c",
    62 - 6 * f, -95, 62 - 9 * f, -125, 61, -187, "c", 30, -192, -30, -192, -61, -187, "c", -62 + 9 * f, -125, -62 + 6 * f, -95, -62, -60, "c", -69, -67, -74, -74, -79, -82, "c", -89, -78, -98, -73, -107, -67, "c", -98, -44, -87, -24, -68, -15, "c", -54, -9, -38, -5, -24, 0, "c", "h");
  const flocage = propre(bon.flocage);
  const tshirt = [
    `q 1.09 0 0 1.09 ${mx} 575 cm 1 j 1 J`,
    `q 1 0 0 1 0 -4 cm ${c(TERRAIN, "#000000", 0.28)} rg ${c(TERRAIN, "#000000", 0.28)} RG 9 w ${forme} B Q`,
    `1 1 1 rg 1 1 1 RG 9 w ${forme} B`,
    `${c(tee)} rg ${forme} f`,
    `q ${forme} W n`,
    // Plis : deux ombres douces sur les côtés
    `${ombre} rg ${[1, -1].map((s) => trace(62 * s, -60, "m", 51 * s, -100, 48 * s, -140, 50 * s, -195, "c", 61 * s, -187, "l", (62 - 9 * f) * s, -125, (62 - 6 * f) * s, -95, 62 * s, -60, "c", "h")).join(" ")} f`,
    `Q`,
    `${ombre} rg ${trace(-24, 0, "m", -11, -9, 11, -9, 24, 0, "c", 29, -1.8, "l", 13, -16, -13, -16, -29, -1.8, "c", "h")} f`,
    `${couture} RG 0.9 w ${trace(68, -15, "m", 60, -28, 58, -44, 62, -60, "c", -68, -15, "m", -60, -28, -58, -44, -62, -60, "c")} S`,
    `[3 2.4] 0 d 0.8 w ${trace(104, -61, "m", 95, -67, 86, -72, 76, -76, "c", -104, -61, "m", -95, -67, -86, -72, -76, -76, "c", 61, -180, "m", 30, -185, -30, -185, -61, -180, "c")} S [] 0 d`,
    ...(flocage ? [ecrire(flocage, 0, -62, 32, clair ? c(ENCRE) : "1 1 1", { place: 96, centre: true })] : []),
    "Q",
  ];

  // ─── Cachet du club, un peu penché, comme un vrai coup de tampon ───
  const cercle = (ry: number) => { const k = ry * 0.552; return trace(ry, 0, "m", ry, k, k, ry, 0, ry, "c", -k, ry, -ry, k, -ry, 0, "c", -ry, -k, -k, -ry, 0, -ry, "c", k, -ry, ry, -k, ry, 0, "c", "h"); };
  /** Texte le long d'un cercle : sens 1 en haut, -1 en bas */
  const arc = (texte: string, rayon: number, taille: number, sens: 1 | -1, espace: number) => {
    const pas = [...texte].map((k) => lettre(k)![1] / 1000 * taille + espace);
    let a = sens * (Math.PI / 2 + pas.reduce((t, p) => t + p, 0) / 2 / rayon);
    return [...texte].map((k, i) => {
      vus.add(k);
      const m = a - sens * pas[i] / 2 / rayon, q = m - sens * Math.PI / 2, C = Math.cos(q), D = Math.sin(q), d = (pas[i] - espace) / 2;
      a -= sens * pas[i] / rayon;
      return `${C.toFixed(4)} ${D.toFixed(4)} ${(-D).toFixed(4)} ${C.toFixed(4)} ${n(rayon * Math.cos(m) - d * C)} ${n(rayon * Math.sin(m) - d * D)} Tm ${codes(k)} Tj`;
    }).join(" ");
  };
  const enc = c(TAMPON);
  const cachet = [
    `q /Encre gs ${enc} rg ${enc} RG 0.978 0.208 -0.208 0.978 322 104 cm`,
    `2.6 w ${cercle(56)} S 0.8 w ${cercle(52)} S 1.2 w ${cercle(36)} S`,
    `BT /B 11 Tf ${arc("CLUB COMPÉTITION BADMINTON", 40.2, 11, 1, 0.75)} ${arc("SAINTE-ADRESSE", 47.9, 11, -1, 0.75)} ET`,
    ...[-1, 1].map((s) => `q 1 0 0 1 ${n(44 * Math.cos(-0.42) * s)} ${n(44 * Math.sin(-0.42))} cm ${cercle(1.7)} f Q`),
    ecrire("SACCB", 0, 17, 12.5, enc, { centre: true }),
    `1 w ${trace(-32, 13.6, "m", 32, 13.6, "l", -32, -11.5, "m", 32, -11.5, "l")} S`,
    ecrire("PAYÉ", 0, -7.8, 22, enc, { centre: true }),
    ...(bon.payeLe ? [ecrire(bon.payeLe, 0, -23.5, 11.5, enc, { centre: true })] : []),
    "Q",
  ];

  // ─── Signature « Le bureau », au stylo ───
  const signature = `q /Encre gs ${enc} RG 1 J 1 j 1.2 w 1.3 0 0.32 1.3 58 52 cm ` + [
    "3 17 m 8 19 14 25 12 28.5 c 10 31 6.5 25 6.5 16 c 6.5 8 6 2.5 2.5 1 c -1 -0.3 -1.5 3.8 2 3.6 c 7 3.2 10 -2 16 0.2 c 21 2 26.5 6.5 25.5 9.5 c 24.8 11.5 20.5 10.5 20.3 5.5 c 20.2 1 23.5 -0.8 29.5 3.5 c",
    "37 2 m 42 8 48 19 46.5 25.5 c 45.5 30 41 26 41.5 16 c 41.8 7 41.6 0 46.6 0 c 52.6 0 54 8.6 47.6 10.2 c 45.4 10.4 47.6 7.2 57.6 9.6 c 56.6 5 56.6 0 60.8 0 c 64 0 66 5 67 10 c 66.5 5 66 0 69.5 0.2 c 73 0.6 75.3 7 76.3 10.8 c 77 9 79.5 9.5 81 9.8 c 80 6 79 0 82.5 0 c 88 0.2 94.5 6.5 93.5 9.5 c 92.8 11.5 88.5 10.5 88.3 5.5 c 88.2 1 91.5 -0.8 97 2 c 99 4 102 10 106.5 9.2 c 102 12 97.5 8 98 4 c 98.4 -0.5 103.5 -0.5 106.5 9.5 c 106 5 105.5 0 109 0.2 c 111.5 0.6 113 5 114 9.5 c 113 5 113 0 117.5 0 c 121 0 123 5 124 10 c 123.5 5 123 0 126.5 0.2 c 132 1 140 9 150 7 c 160 4 120 -8 60 -7 c",
  ].join(" ") + " S Q";

  const cases: [string, string][] = [["Taille", bon.taille], ["Coupe", bon.coupe], ["Couleur", bon.couleur], ["Flocage", bon.flocage ? `« ${bon.flocage} »` : "Sans flocage"]].filter(([, val]) => val) as [string, string][];
  const g = 266, pas = 55; // tableau des informations : haut, hauteur d'une case
  const ligneDe = (i: number) => g - Math.floor(i / 2) * pas, colonne = (i: number) => (i % 2 ? mx + 16 : marge);
  const contenu = [
    `${c(FOND)} rg 0 0 ${L} ${H} re f`,
    `${c(FOND, ENCRE, 0.1)} rg ${contour(-3)} f`,
    `1 1 1 rg ${contour()} f`,
    // Haut : bandeau et terrain de badminton vu du dessus
    `q ${contour()} W n ${c(TERRAIN)} rg ${x0} ${net} ${x1 - x0} ${haut - net} re f`,
    `${c(TERRAIN, "#FFFFFF", 0.38)} RG 2 w ${trace(34, net, "m", 34, 558, "l", 386, 558, "l", 386, net, "l", 60, net, "m", 60, 558, "l", 360, net, "m", 360, 558, "l", 34, 538, "m", 386, 538, "l", 34, 420, "m", 386, 420, "l", mx, 420, "m", mx, 558, "l")} S`,
    `${c(ENCRE)} rg ${x0} 574 ${x1 - x0} 90 re f Q`,
    `1 1 1 rg ${trace(43, 586, "m", 83, 586, "l", 88.5, 586, 93, 590.5, 93, 596, "c", 93, 630, "l", 93, 635.5, 88.5, 640, 83, 640, "c", 43, 640, "l", 37.5, 640, 33, 635.5, 33, 630, "c", 33, 596, "l", 33, 590.5, 37.5, 586, 43, 586, "c", "h")} f q 48 0 0 48 39 589 cm /Logo Do Q`,
    ecrire("Bon de retrait", 106, 610, 33, "1 1 1"),
    ecrire("T-shirt du club", 106, 592, 15, c("#FFFFFF", TERRAIN, 0.35)),
    ...tshirt,
    // Petits trous de la ligne à détacher
    `${c(FOND)} RG 1 J 4 w [0 9.6] 0 d ${trace(x0 + 19, net, "m", x1 - 15, net, "l")} S [] 0 d 0 J`,
    // Bas : les informations
    ecrire(bon.nom, marge, 306, 34, c(ENCRE), { place: 332 }),
    `${c(VERT)} RG 2.4 w 1 J 1 j ${trace(marge + 1, 288, "m", marge + 5, 283.5, "l", marge + 13, 293.5, "l")} S 0 J 0 j`,
    ecrire(bon.payeLe ? `T-shirt payé le ${bon.payeLe}` : "T-shirt payé", marge + 20, 283.5, 16, c(VERT)),
    `${c(TRAIT)} RG 1.4 w ${Array.from({ length: Math.ceil(cases.length / 2) + 1 }, (_, i) => trace(marge, g - i * pas, "m", L - marge, g - i * pas, "l")).join(" ")} ${trace(mx, g, "m", mx, g - Math.ceil(cases.length / 2) * pas, "l")} S`,
    ...cases.flatMap(([nom, val], i) => [ecrire(nom, colonne(i), ligneDe(i) - 17, 13.5, c(GRIS)), ecrire(val, colonne(i), ligneDe(i) - 43, 26, c(ENCRE), { place: 148 })]),
    ecrire("À présenter chez", marge, 138, 13.5, c(GRIS)),
    ecrire(bon.lieu, marge, 117, 20, c(ENCRE), { place: 206 }),
    ecrire("Pour l'association,", marge, 95, 13.5, c(GRIS)),
    ...cachet,
    signature,
    ecrire("Sainte-Adresse Club Compétition Badminton, contact@saccb.fr", mx, 14, 11, c(GRIS), { centre: true }),
  ].join("\n");

  // ─── Le fichier : chaque caractère de la chaîne vaut un octet ───
  const flux = (entete: string, donnees: string) => `<< ${entete}/Length ${donnees.length} >>\nstream\n${donnees}\nendstream`;
  const signes = [...vus].sort((a, z) => lettre(a)![0] - lettre(z)![0]);
  const versTexte = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /B def /CMapType 2 def 1 begincodespacerange <0000> <ffff> endcodespacerange\n`
    + Array.from({ length: Math.ceil(signes.length / 100) }, (_, i) => signes.slice(i * 100, i * 100 + 100)).map((l) => `${l.length} beginbfchar\n${l.map((k) => `${codes(k)} <${k.charCodeAt(0).toString(16).padStart(4, "0")}>`).join("\n")}\nendbfchar\n`).join("") + "endcmap end end";
  const objets = [
    "<< /Type /Catalog /Pages 2 0 R /Lang (fr-FR) /ViewerPreferences << /DisplayDocTitle true >> >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${L} ${H}] /Contents 4 0 R /Resources << /Font << /B 5 0 R >> /XObject << /Logo 10 0 R >> /ExtGState << /Encre << /ca 0.88 /CA 0.88 /BM /Multiply >> >> >> >>`,
    flux("", contenu),
    "<< /Type /Font /Subtype /Type0 /BaseFont /BONPDF+BarlowCondensed-Bold /Encoding /Identity-H /DescendantFonts [6 0 R] /ToUnicode 9 0 R >>",
    `<< /Type /Font /Subtype /CIDFontType2 /BaseFont /BONPDF+BarlowCondensed-Bold /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /FontDescriptor 7 0 R /CIDToGIDMap /Identity /W [${signes.map((k) => `${lettre(k)![0]} [${lettre(k)![1]}]`).join(" ")}] >>`,
    "<< /Type /FontDescriptor /FontName /BONPDF+BarlowCondensed-Bold /Flags 4 /Ascent 1000 /Descent -200 /CapHeight 700 /StemV 156 /ItalicAngle 0 /FontBBox [-602 -240 1003 1070] /FontFile2 8 0 R >>",
    flux(`/Filter /FlateDecode /Length1 ${POLICE.taille} `, atob(POLICE.ttf)),
    flux("", versTexte),
    flux("/Type /XObject /Subtype /Image /Width 240 /Height 240 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode ", atob(LOGO)),
    "<< /Title (Bon de retrait T-shirt SACCB) /Author (SACCB) >>",
  ];
  let fichier = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
  const places = objets.map((o, i) => { const p = fichier.length; fichier += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; });
  return `${fichier}xref\n0 ${objets.length + 1}\n0000000000 65535 f \n${places.map((p) => String(p).padStart(10, "0") + " 00000 n \n").join("")}`
    + `trailer\n<< /Size ${objets.length + 1} /Root 1 0 R /Info 11 0 R >>\nstartxref\n${fichier.length}\n%%EOF\n`;
}

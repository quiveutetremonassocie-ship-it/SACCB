// 📄 Tous les documents du site en VRAI fichier PDF téléchargé (s'ouvre sur iPhone, Android, ordinateur).
// Avant : pages « à imprimer » (fenêtre + impression) et fichiers Excel (.csv) que l'iPhone n'ouvrait pas.
// Restent dans leur format, car il le faut pour que ça marche : sauvegardes (.json), dates d'agenda (.ics),
// photos / QR HelloAsso (.png), justificatifs (fichier d'origine), export Excel de « Sauvegarde & export ».
import type { jsPDF as JsPDF } from "jspdf";
import { heureFr, jourComplet } from "@/lib/assemblee";
import { premierDuMois } from "@/lib/premierDuMois";
import { parDate } from "@/lib/archivesSaison";

export const BLEU: [number, number, number] = [30, 58, 95];
const BLEU_VIF: [number, number, number] = [37, 99, 235];
const VERT: [number, number, number] = [22, 163, 74];
const ROUGE: [number, number, number] = [220, 38, 38];
const GRIS: [number, number, number] = [100, 116, 139];

/** Options communes : `retour` = renvoie le fichier au lieu de le télécharger (tests, aperçus) */
export type OptionsPdf = { retour?: boolean };

// Caractères que la police standard du PDF sait afficher (Latin-1 + quelques signes Windows)
const WIN = "€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ";
/** Texte prêt pour le PDF : sans emojis, espaces insécables remplacés, lettres rares simplifiées */
export function t(s: unknown): string {
  return String(s ?? "")
    .replace(/[   ]/g, " ")
    .replace(/−/g, "-")
    .replace(/[ŁĐ]/g, (c) => (c === "Ł" ? "L" : "D")).replace(/[łđı]/g, (c) => (c === "ł" ? "l" : c === "đ" ? "d" : "i"))
    .replace(/ᵉ/g, "e").replace(/ʳ/g, "r")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
    .split("")
    .map((c) => (c.charCodeAt(0) <= 0xff || WIN.includes(c) || c === "\n" ? c : c.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\x00-\xff]/g, "")))
    .join("")
    .replace(/[ \t]+/g, " ");
}

export const euros = (n: number) => t(n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })) + " €";
const dateLongue = (d: Date) => premierDuMois(d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }));
/** Nom de fichier sans accents ni signes */
export const nomFichier = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "") || "document";

let logoCache: string | null | undefined;
async function logo(): Promise<string | null> {
  if (logoCache !== undefined) return logoCache;
  try {
    const blob = await (await fetch("/logo.png")).blob();
    logoCache = await new Promise<string | null>((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => ok(null); r.readAsDataURL(blob); });
  } catch { logoCache = null; }
  return logoCache;
}

type AutoTable = (doc: JsPDF, opts: Record<string, unknown>) => void;
export async function nouveauDoc(orientation: "p" | "l" = "p"): Promise<{ doc: JsPDF; autoTable: AutoTable; L: number; H: number; finY: () => number }> {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default as unknown as AutoTable;
  const doc = new jsPDF({ orientation, unit: "mm", format: "a4", compress: true });
  return {
    doc, autoTable,
    L: doc.internal.pageSize.getWidth(), H: doc.internal.pageSize.getHeight(),
    finY: () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY,
  };
}

/** En-tête : logo à gauche, titre et sous-titre, trait bleu dessous. Renvoie la hauteur où écrire ensuite. */
export async function entete(doc: JsPDF, titre: string, sousTitre: string, opts: { centre?: boolean; couleur?: [number, number, number] } = {}): Promise<number> {
  const L = doc.internal.pageSize.getWidth();
  const img = await logo();
  if (img) { try { doc.addImage(img, "PNG", 14, 10, 22, 22); } catch { /* logo illisible : on continue sans */ } }
  const x = opts.centre ? (L + (img ? 36 : 14)) / 2 : img ? 40 : 14;
  doc.setFont("helvetica", "bold"); doc.setFontSize(17); doc.setTextColor(...(opts.couleur ?? BLEU));
  doc.text(t(titre), x, 20, { align: opts.centre ? "center" : "left", maxWidth: opts.centre ? L - (img ? 36 : 14) - 14 : L - x - 14 });
  doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...GRIS);
  doc.text(t(sousTitre), x, 27, { align: opts.centre ? "center" : "left" });
  doc.setDrawColor(...(opts.couleur ?? BLEU)); doc.setLineWidth(0.7);
  doc.line(14, 35, L - 14, 35);
  doc.setTextColor(30, 41, 59); doc.setLineWidth(0.2); doc.setDrawColor(0);
  return 45;
}

/** Pied de page sur chaque page + téléchargement (ou renvoi du fichier) */
export function finir(doc: JsPDF, fichier: string, opts: OptionsPdf = {}, piedDePage = true): ArrayBuffer | void {
  if (piedDePage) {
    const n = doc.getNumberOfPages();
    const L = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight();
    for (let i = 1; i <= n; i++) {
      doc.setPage(i);
      doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(150);
      doc.text(t(`SACCB — Sainte-Adresse Club Compétition Badminton · contact@saccb.fr · saccb.fr${n > 1 ? ` · page ${i}/${n}` : ""}`), L / 2, H - 8, { align: "center" });
    }
  }
  if (opts.retour) return doc.output("arraybuffer");
  doc.save(fichier);
}

// Écrit un paragraphe (retour à la ligne automatique). Les morceaux entre ** ** sont en gras.
function paragraphe(doc: JsPDF, texte: string, x: number, y: number, largeur: number, taille = 11, interligne = 1.5): number {
  doc.setFontSize(taille);
  const mots = t(texte).split(/(\*\*[^*]+\*\*)/).flatMap((m) => {
    const gras = m.startsWith("**");
    return (gras ? m.slice(2, -2) : m).split(/(?<= )/).filter(Boolean).map((w) => ({ w, gras }));
  });
  const h = taille * 0.3528 * interligne;
  let cx = x;
  for (const { w, gras } of mots) {
    doc.setFont("helvetica", gras ? "bold" : "normal");
    const lw = doc.getTextWidth(w);
    if (cx + lw - doc.getTextWidth(" ") > x + largeur && cx > x) { cx = x; y += h; if (w === " ") continue; }
    doc.text(w, cx, y);
    cx += lw;
  }
  doc.setFont("helvetica", "normal");
  return y + h;
}

// ─────────────────────────────────────────────────────────────────────────────
// 🧾 Reçu de cotisation (admin + espace adhérent)
export async function pdfRecu(p: { nom: string; y1: number; y2: number; presidentName?: string }, opts: OptionsPdf = {}) {
  const { doc, L } = await nouveauDoc();
  let y = await entete(doc, "SACCB - SAINTE ADRESSE", "Association de Badminton — Salle Paul Vatine", { centre: true, couleur: BLEU_VIF });
  y += 6;
  doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.setTextColor(0);
  doc.text(t("REÇU DE COTISATION"), L / 2, y, { align: "center" });
  const w = doc.getTextWidth(t("REÇU DE COTISATION"));
  doc.setLineWidth(0.4); doc.line(L / 2 - w / 2, y + 1.2, L / 2 + w / 2, y + 1.2);
  y += 18;
  const president = p.presidentName?.trim() || "Le/La Président(e)";
  y = paragraphe(doc, `Je soussigné, **${president}**, Président de l'association SACCB, certifie avoir reçu le règlement de l'adhésion`, 22, y, L - 44);
  y += 6;
  // 🛡️ Si le « nom » est un email (compte admin sans fiche), lignes à compléter. 1er mot = prénom, le reste = nom.
  const estEmail = /@/.test(p.nom);
  const parts = (p.nom || "").trim().split(/\s+/);
  const prenom = estEmail ? "" : parts[0] || "";
  const nom = estEmail ? "" : parts.slice(1).join(" ");
  y = paragraphe(doc, "De la part de l'adhérent(e) :", 22, y, L - 44);
  y = paragraphe(doc, `Nom : **${nom ? nom.toUpperCase() : "______________________"}**`, 30, y, L - 52);
  y = paragraphe(doc, `Prénom : **${prenom || "______________________"}**`, 30, y, L - 52);
  y += 6;
  y = paragraphe(doc, `Au titre de la cotisation annuelle pour la saison **${p.y1}-${p.y2}**.`, 22, y, L - 44);
  y += 22;
  doc.setFont("helvetica", "normal"); doc.setFontSize(11);
  doc.text(["Fait à Sainte-Adresse,", `Le ${new Date().toLocaleDateString("fr-FR")}`].map(t), 22, y);
  doc.text(t("Signature (Président)"), L - 50, y, { align: "center" });
  doc.setDrawColor(...BLEU_VIF); doc.setTextColor(...BLEU_VIF); doc.setFont("helvetica", "bold");
  doc.rect(L - 72, y + 4, 44, 9);
  doc.text("SACCB ST-ADRESSE", L - 50, y + 10, { align: "center" });
  return finir(doc, `Recu-cotisation-SACCB-${p.y1}-${p.y2}-${nomFichier(p.nom || "adherent")}.pdf`, opts);
}

// ─────────────────────────────────────────────────────────────────────────────
// ✍️ Procuration pour l'assemblée générale (espace adhérent)
export async function pdfProcuration(p: { nomComplet: string; mandataire: string; agDate?: string; y1: number; y2: number }, opts: OptionsPdf = {}) {
  const { doc, L } = await nouveauDoc();
  let y = await entete(doc, "SACCB - SAINTE ADRESSE", "Association de Badminton — Salle Paul Vatine", { centre: true, couleur: BLEU_VIF });
  y += 6;
  doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.setTextColor(0);
  const titre = t("POUVOIR — ASSEMBLÉE GÉNÉRALE");
  doc.text(titre, L / 2, y, { align: "center" });
  const w = doc.getTextWidth(titre);
  doc.setLineWidth(0.4); doc.line(L / 2 - w / 2, y + 1.2, L / 2 + w / 2, y + 1.2);
  y += 18;
  const date = p.agDate ? new Date(p.agDate + "T12:00:00").toLocaleDateString("fr-FR") : "..................................";
  y = paragraphe(doc, `Je soussigné(e), **${p.nomComplet}**, membre adhérent(e) à jour de cotisation de l'association **SACCB** pour la saison **${p.y1}–${p.y2}**, donne pouvoir à :`, 22, y, L - 44);
  y += 6;
  doc.setFont("helvetica", "bold"); doc.setFontSize(18);
  const lignes = doc.splitTextToSize(t(p.mandataire), L - 44) as string[];
  doc.text(lignes, L / 2, y, { align: "center" });
  y += lignes.length * 8 + 6;
  y = paragraphe(doc, `également membre de l'association, à l'effet de me représenter à l'Assemblée Générale de l'association qui se tiendra le **${date}**.`, 22, y, L - 44);
  y += 4;
  y = paragraphe(doc, "Le/la mandataire est autorisé(e) à voter en mon nom sur l'ensemble des résolutions portées à l'ordre du jour (approbation des rapports, vote du budget, élection des membres du bureau, etc.).", 22, y, L - 44);
  y += 18;
  doc.setFont("helvetica", "normal"); doc.setFontSize(11); doc.setTextColor(0);
  doc.text(["Fait à Sainte-Adresse,", `Le ${new Date().toLocaleDateString("fr-FR")}`].map(t), 22, y);
  const cx = L - 55;
  doc.text(t("Signature (mandant)"), cx, y, { align: "center" });
  // ✍️ Mention et signature écrites automatiquement avec le nom du mandant
  doc.setFont("times", "italic"); doc.text(t("« Bon pour pouvoir »"), cx, y + 8, { align: "center" });
  doc.setFont("times", "bolditalic"); doc.setFontSize(20); doc.setTextColor(30, 58, 138);
  const sig = doc.splitTextToSize(t(p.nomComplet), 70) as string[];
  doc.text(sig, cx, y + 18, { align: "center" });
  const ys = y + 18 + (sig.length - 1) * 8 + 3;
  doc.setDrawColor(203, 213, 225); doc.line(cx - 35, ys, cx + 35, ys);
  doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...GRIS);
  doc.text(t(p.nomComplet), cx, ys + 4, { align: "center" });
  return finir(doc, `Procuration-AG-SACCB-${nomFichier(p.nomComplet)}.pdf`, opts);
}

// ─────────────────────────────────────────────────────────────────────────────
// 🏛️ Assemblée générale : la convocation (jointe au mail, et dans l'espace adhérent) et la feuille de présence
export type DonneesConvocation = { genre: string; date: string; heure: string; lieu: string; ordre: string[]; mot: string; maxPouvoirs: number; saison: string; president?: string };
export async function pdfConvocation(p: DonneesConvocation, opts: OptionsPdf = {}) {
  const { doc, L, H } = await nouveauDoc();
  let y = await entete(doc, "SACCB - SAINTE ADRESSE", "Association de Badminton — Salle Paul Vatine", { centre: true, couleur: BLEU_VIF });
  const place = (h: number) => { if (y + h > H - 18) { doc.addPage(); y = 22; } };
  const extra = p.genre === "extraordinaire";
  y += 4;
  doc.setFont("helvetica", "bold"); doc.setFontSize(15); doc.setTextColor(0);
  doc.text(t(`CONVOCATION — ASSEMBLÉE GÉNÉRALE${extra ? " EXTRAORDINAIRE" : ""}`), L / 2, y, { align: "center" });
  y += 11;
  y = paragraphe(doc, `Chère adhérente, cher adhérent,`, 22, y, L - 44);
  y += 1;
  y = paragraphe(doc, `Vous êtes convoqué(e) à l'assemblée générale ${extra ? "extraordinaire" : "ordinaire"} de l'association **SACCB** (Sainte-Adresse Club Compétition Badminton), pour la saison **${p.saison.replace("-", "–")}** :`, 22, y, L - 44);
  y += 2;
  // Le rendez-vous, encadré
  const quand = `${jourComplet(p.date)} à ${heureFr(p.heure)}`;
  doc.setFont("helvetica", "normal"); doc.setFontSize(11);
  const lieu = doc.splitTextToSize(t(p.lieu), L - 60) as string[];
  const hauteur = 15 + lieu.length * 5.5;
  doc.setFillColor(241, 245, 249); doc.roundedRect(22, y, L - 44, hauteur, 3, 3, "F");
  doc.setFont("helvetica", "bold"); doc.setFontSize(14); doc.setTextColor(...BLEU);
  doc.text(t(quand.charAt(0).toUpperCase() + quand.slice(1)), L / 2, y + 9, { align: "center" });
  doc.setFont("helvetica", "normal"); doc.setFontSize(11); doc.setTextColor(0);
  doc.text(lieu, L / 2, y + 16, { align: "center" });
  y += hauteur + 9;
  doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.setTextColor(...BLEU); doc.text(t("Ordre du jour"), 22, y);
  doc.setTextColor(0);
  y += 7;
  p.ordre.forEach((point, i) => {
    doc.setFont("helvetica", "normal"); doc.setFontSize(11);
    const lignes = doc.splitTextToSize(t(point), L - 54) as string[];
    place(lignes.length * 5.5);
    doc.text(`${i + 1}.`, 30, y, { align: "right" });
    doc.text(lignes, 32, y, { lineHeightFactor: 1.42 });
    y += lignes.length * 5.5 + 1.2;
  });
  y += 4;
  for (const ligne of p.mot.split("\n").filter((x) => x.trim())) { place(12); y = paragraphe(doc, ligne.replace(/\*\*/g, ""), 22, y, L - 44); }
  if (p.mot.trim()) y += 2;
  place(20);
  y = paragraphe(doc, `Si vous ne pouvez pas venir, vous pouvez donner votre pouvoir à un autre adhérent, qui votera à votre place : dans votre espace adhérent sur **saccb.fr**, ou avec le papier ci-dessous.${p.maxPouvoirs > 0 ? ` Une même personne peut recevoir ${p.maxPouvoirs} pouvoir${p.maxPouvoirs > 1 ? "s" : ""} au plus.` : ""}`, 22, y, L - 44);
  y += 4;
  place(16);
  doc.setFont("helvetica", "normal"); doc.setFontSize(11);
  doc.text([`Fait à Sainte-Adresse, le ${dateLongue(new Date())}`, ...(p.president?.trim() ? [`${p.president.trim()}, pour le bureau`] : ["Le bureau du SACCB"])].map(t), L - 22, y, { align: "right", lineHeightFactor: 1.5 });
  y += 15;
  // ✂️ Le pouvoir sur papier, pour ceux qui n'utilisent pas le site
  place(52);
  doc.setDrawColor(...GRIS); doc.setLineWidth(0.25); doc.setLineDashPattern([2, 1.6], 0); doc.line(14, y, L - 14, y); doc.setLineDashPattern([], 0);
  y += 8;
  doc.setFont("helvetica", "bold"); doc.setFontSize(11.5); doc.setTextColor(0); doc.text(t("POUVOIR"), L / 2, y, { align: "center" });
  y += 8;
  const points = (n: number) => ".".repeat(n);
  y = paragraphe(doc, `Je soussigné(e) ${points(62)} donne pouvoir à ${points(62)}, également adhérent(e), pour me représenter à l'assemblée générale du ${jourComplet(p.date)} et voter à ma place.`, 22, y, L - 44, 10.5, 1.75);
  y += 3;
  doc.setFontSize(10.5);
  doc.text(t(`Fait le ${points(28)}`), 22, y); doc.text(t("Signature :"), L / 2 + 10, y);
  return finir(doc, `Convocation-AG-SACCB-${p.date}.pdf`, opts);
}

/** Feuille de présence : chacun signe sa ligne ; qui a reçu un pouvoir signe aussi celle de la personne représentée */
export async function pdfPresenceAG(p: { genre: string; date: string; heure: string; lieu: string; saison: string; lignes: { nom: string; choix: string; a?: string; perdu?: string }[] }, opts: OptionsPdf = {}) {
  const { doc, autoTable, L, H, finY } = await nouveauDoc();
  const y = await entete(doc, "SACCB - FEUILLE DE PRÉSENCE", `Assemblée générale${p.genre === "extraordinaire" ? " extraordinaire" : ""} du ${jourComplet(p.date)} à ${heureFr(p.heure)}`, { centre: true, couleur: BLEU_VIF });
  const bons = p.lignes.filter((x) => x.choix === "pouvoir" && !x.perdu);
  autoTable(doc, {
    startY: y - 2,
    head: [["NOM / PRÉNOM", "POUVOIR", "SIGNATURE"].map(t)],
    body: p.lignes.map((x) => {
      const recus = bons.filter((b) => b.a === x.nom).map((b) => b.nom);
      const pouvoir = [x.choix === "pouvoir" && !x.perdu ? `Donné à ${x.a}` : "", recus.length ? `A le pouvoir de ${recus.join(", ")}` : ""].filter(Boolean).join("\n");
      return [t(x.nom), t(pouvoir), ""];
    }),
    theme: "grid",
    rowPageBreak: "avoid", // (jamais une ligne coupée en deux entre deux pages)
    styles: { fontSize: 10, textColor: 0, lineColor: 0, lineWidth: 0.25, minCellHeight: 10, valign: "middle", overflow: "linebreak" },
    headStyles: { fillColor: [243, 244, 246], textColor: 0, fontStyle: "bold" },
    columnStyles: { 1: { cellWidth: 68, fontSize: 9 }, 2: { cellWidth: 52 } },
    margin: { left: 14, right: 14, bottom: 16 },
  });
  let b = finY() + 12;
  if (b > H - 40) { doc.addPage(); b = 24; }
  doc.setFont("helvetica", "normal"); doc.setFontSize(11); doc.setTextColor(0);
  doc.text(t(`Présents : ..........      Représentés (pouvoirs) : ..........      Total : ..........  sur ${p.lignes.length} adhérents convoqués`), 14, b);
  doc.text(t("Le ou la présidente de séance"), 20, b + 14); doc.text(t("Le ou la secrétaire"), L / 2 + 20, b + 14);
  return finir(doc, `Presence-AG-SACCB-${p.date}.pdf`, opts);
}

// ─────────────────────────────────────────────────────────────────────────────
// 🖊️ Liste d'émargement
export async function pdfEmargement(p: { y1: number; y2: number; membres: { nom: string; type: string }[] }, opts: OptionsPdf = {}) {
  const { doc, autoTable } = await nouveauDoc();
  const y = await entete(doc, "SACCB - LISTE D'ÉMARGEMENT", `Saison ${p.y1}-${p.y2} — Salle Paul Vatine`, { centre: true, couleur: BLEU_VIF });
  const tries = [...p.membres].sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  autoTable(doc, {
    startY: y - 2,
    head: [["NOM / PRÉNOM", "TYPE", "SIGNATURE"].map(t)],
    body: tries.map((m) => [t(m.nom), m.type === "Etudiant" ? t("Étudiant") : t(m.type), ""]),
    theme: "grid",
    rowPageBreak: "avoid",
    styles: { fontSize: 10.5, textColor: 0, lineColor: 0, lineWidth: 0.25, minCellHeight: 10, valign: "middle" },
    headStyles: { fillColor: [243, 244, 246], textColor: 0, fontStyle: "bold" },
    columnStyles: { 1: { cellWidth: 30 }, 2: { cellWidth: 60 } },
    margin: { left: 14, right: 14, bottom: 16 },
  });
  return finir(doc, `Emargement-SACCB-${p.y1}-${p.y2}.pdf`, opts);
}

// ─────────────────────────────────────────────────────────────────────────────
// 📝 Questions et idées des adhérents pour l'AG
type ItemAg = { type: string; text: string; anonymous?: boolean; authorNom?: string | null; createdAt?: string | number | null; resolved?: boolean; reponse?: string | null; reponseDate?: string | number | null };
export async function pdfQuestionsAg(p: { y1: number; y2: number; items: ItemAg[] }, opts: OptionsPdf = {}) {
  const { doc, autoTable, finY, H } = await nouveauDoc();
  let y = await entete(doc, "Questions & idées des adhérents", `Saison ${p.y1}–${p.y2} | Document généré le ${dateLongue(new Date())}`);
  const section = (titre: string, liste: ItemAg[], vide: string) => {
    if (y > H - 40) { doc.addPage(); y = 20; }
    doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.setTextColor(...BLEU);
    doc.text(t(titre), 14, y);
    doc.setDrawColor(203, 213, 225); doc.setLineWidth(0.5); doc.line(14, y + 2, 196, y + 2);
    y += 8;
    if (liste.length === 0) {
      doc.setFont("helvetica", "italic"); doc.setFontSize(10); doc.setTextColor(148, 163, 184);
      doc.text(t(vide), 14, y + 2); y += 12; return;
    }
    autoTable(doc, {
      startY: y,
      body: liste.slice().reverse().map((i) => {
        const qui = [i.anonymous ? "Anonyme" : i.authorNom || "?", i.createdAt ? dateLongue(new Date(i.createdAt)) : "", i.resolved ? "TRAITÉ" : ""].filter(Boolean).join("\n");
        const rep = i.reponse ? `\n\nRéponse du bureau${i.reponseDate ? ` (${new Date(i.reponseDate).toLocaleDateString("fr-FR")})` : ""} :\n${i.reponse}` : "";
        return [t(qui), t(i.text + rep)];
      }),
      theme: "plain",
      styles: { fontSize: 10, cellPadding: 3, textColor: [30, 41, 59], overflow: "linebreak" },
      columnStyles: { 0: { cellWidth: 38, fontSize: 8.5, textColor: GRIS, fontStyle: "bold" } },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      didParseCell: (d: { row: { raw: string[] }; cell: { styles: Record<string, unknown> } }) => {
        if (String(d.row.raw[0]).includes("TRAITÉ")) d.cell.styles.fillColor = [239, 246, 255];
      },
      margin: { left: 14, right: 14, bottom: 16 },
    });
    y = finY() + 10;
  };
  const questions = p.items.filter((i) => i.type === "question");
  const idees = p.items.filter((i) => i.type === "amelioration");
  section(`Questions à l'assemblée (${questions.length})`, questions, "Aucune question soumise pour cette saison.");
  section(`Idées d'améliorations (${idees.length})`, idees, "Aucune idée d'amélioration soumise pour cette saison.");
  return finir(doc, `Questions-AG-SACCB-${p.y1}-${p.y2}.pdf`, opts);
}

// ─────────────────────────────────────────────────────────────────────────────
// 💰 Bilan financier
export type DonneesBilan = {
  y1: number; y2: number;
  adultes: { payes: number; total: number; recette: number; tarif: number; reduits: number };
  etudiants: { payes: number; total: number; recette: number; tarif: number; reduits: number };
  hommesFemmes?: string; // 👫 répartition des adhérents à jour
  report: number;
  reduits: { nom: string; type: string; tarif: number; paye: number; ecart: number }[];
  factures: { date: string; desc: string; montant: number }[];
  recettes?: { date: string; desc: string; montant: number }[]; // 💶 autres recettes (hors cotisations)
};
export async function pdfBilan(b: DonneesBilan, opts: OptionsPdf = {}) {
  const { doc, autoTable, finY, H, L } = await nouveauDoc();
  let y = await entete(doc, `Bilan financier — Saison ${b.y1}–${b.y2}`, `Association SACCB | Généré le ${new Date().toLocaleDateString("fr-FR")}`);
  const titre = (s: string) => {
    if (y > H - 45) { doc.addPage(); y = 20; }
    doc.setFont("helvetica", "bold"); doc.setFontSize(11.5); doc.setTextColor(...BLEU);
    doc.text(t(s.toUpperCase()), 14, y);
    doc.setDrawColor(...BLEU); doc.setLineWidth(0.6); doc.line(14, y + 1.8, L - 14, y + 1.8);
    y += 5;
  };
  const tableau = (head: string[], body: string[][], totaux: string[], couleurMontant: [number, number, number], larg: Record<number, number> = {}) => {
    const dernier = head.length - 1;
    autoTable(doc, {
      startY: y,
      head: [head.map(t)],
      body: [...body.map((r) => r.map(t)), [{ content: t(totaux[0]), colSpan: dernier }, t(totaux[dernier])]],
      styles: { fontSize: 9.5, cellPadding: 2.2, textColor: [30, 41, 59] },
      headStyles: { fillColor: [241, 245, 249], textColor: [71, 85, 105], fontSize: 8.5 },
      columnStyles: { [dernier]: { halign: "right", fontStyle: "bold", textColor: couleurMontant }, ...Object.fromEntries(Object.entries(larg).map(([k, v]) => [k, { cellWidth: v }])) },
      didParseCell: (d: { section: string; row: { index: number }; column: { index: number }; cell: { styles: Record<string, unknown> } }) => {
        if (d.section === "body" && d.row.index === body.length) { d.cell.styles.fontStyle = "bold"; d.cell.styles.fillColor = [248, 250, 252]; }
        if (d.section === "head" && d.column.index === dernier) d.cell.styles.halign = "right";
      },
      margin: { left: 14, right: 14, bottom: 16 },
    });
    y = finY() + 9;
  };
  const autres = [...(b.recettes ?? [])].sort(parDate);
  const totalRecettes = b.adultes.recette + b.etudiants.recette + b.report + autres.reduce((s, r) => s + r.montant, 0);
  const totalDepenses = b.factures.reduce((s, f) => s + f.montant, 0);
  const solde = totalRecettes - totalDepenses;
  const detail = (x: DonneesBilan["adultes"]) => `${x.payes} payé(s) sur ${x.total} (tarif ${x.tarif} €${x.reduits ? `, dont ${x.reduits} à tarif réduit — voir détail` : ""})`;

  titre("Recettes");
  tableau(["Catégorie", "Détail", "Montant"], [
    ["Adhésions adultes", detail(b.adultes), euros(b.adultes.recette)],
    ["Adhésions étudiants", detail(b.etudiants), euros(b.etudiants.recette)],
    ...(b.report > 0 ? [["Report saison précédente", "Trésorerie reportée", euros(b.report)]] : []),
    ...autres.map((r) => ["Autre recette", `${r.date} — ${r.desc}`, euros(r.montant)]),
  ], ["TOTAL RECETTES", "", euros(totalRecettes)], VERT, { 0: 48 });
  if (b.hommesFemmes) {
    if (y > H - 22) { doc.addPage(); y = 24; }
    doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...GRIS);
    doc.text(t(`Adhérents à jour — ${b.hommesFemmes}`), 14, y - 3);
    y += 7;
  }

  if (b.reduits.length) {
    titre(`Tarifs réduits (${b.reduits.length})`);
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(...GRIS);
    doc.text(t("Adhérents ayant payé un montant différent du tarif normal. Ces montants sont déjà pris en compte dans les recettes ci-dessus."), 14, y + 3, { maxWidth: L - 28 });
    y += 8;
    const total = b.reduits.reduce((s, r) => s + r.ecart, 0);
    const signe = (n: number) => (n >= 0 ? "-" : "+") + euros(Math.abs(n));
    tableau(["Adhérent", "Type", "Tarif normal", "Payé", "Réduction"],
      b.reduits.map((r) => [r.nom, r.type === "Etudiant" ? "Étudiant" : "Adulte", euros(r.tarif), euros(r.paye), signe(r.ecart)]),
      ["TOTAL DES RÉDUCTIONS ACCORDÉES", "", "", "", signe(total)], ROUGE);
  }

  titre("Dépenses");
  const fact = [...b.factures].sort(parDate);
  tableau(["Date", "Désignation", "Montant"],
    fact.length ? fact.map((f) => [f.date, f.desc, euros(f.montant)]) : [["", "Aucune dépense enregistrée", ""]],
    ["TOTAL DÉPENSES", "", euros(totalDepenses)], ROUGE, { 0: 28 });

  if (y > H - 40) { doc.addPage(); y = 20; }
  const pos = solde >= 0;
  doc.setFillColor(...(pos ? [240, 253, 244] as [number, number, number] : [254, 242, 242] as [number, number, number]));
  doc.setDrawColor(...(pos ? [134, 239, 172] as [number, number, number] : [252, 165, 165] as [number, number, number]));
  doc.setLineWidth(0.8);
  doc.roundedRect(14, y, L - 28, 18, 3, 3, "FD");
  doc.setFont("helvetica", "bold"); doc.setFontSize(11.5); doc.setTextColor(30, 41, 59);
  doc.text(t("SOLDE FINAL (Recettes − Dépenses)"), 20, y + 11);
  doc.setFontSize(18); doc.setTextColor(...(pos ? VERT : ROUGE));
  doc.text(t(`${pos ? "+" : ""}${euros(solde)}`), L - 20, y + 11.5, { align: "right" });
  return finir(doc, `Bilan-financier-SACCB-${b.y1}-${b.y2}.pdf`, opts);
}

// ─────────────────────────────────────────────────────────────────────────────
// 📋 Liste des adhérents (remplace le fichier Excel que l'iPhone n'ouvrait pas)
export async function pdfListeAdherents(liste: { nom: string; email?: string | null; tel?: string | null; type: string; ok?: boolean; paymentMethod?: string | null; paymentDate?: string | number | null }[], opts: OptionsPdf & { saison?: string; hommesFemmes?: string } = {}) {
  const { doc, autoTable } = await nouveauDoc("l");
  const payes = liste.filter((m) => m.ok).length;
  const y = await entete(doc, `Liste des adhérents${opts.saison ? ` — Saison ${opts.saison}` : ""}`, `${liste.length} adhérent${liste.length > 1 ? "s" : ""}, dont ${payes} à jour | Généré le ${dateLongue(new Date())}`);
  if (opts.hommesFemmes) {
    doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(30, 41, 59);
    doc.text(t(opts.hommesFemmes), 14, y + 1);
  }
  autoTable(doc, {
    startY: opts.hommesFemmes ? y + 5 : y - 2,
    head: [["Nom", "Email", "Téléphone", "Catégorie", "Payé", "Mode de paiement", "Date de paiement"].map(t)],
    body: liste.map((m) => [m.nom, m.email || "", m.tel || "", m.type === "Etudiant" ? "Étudiant" : m.type, m.ok ? "oui" : "non",
      m.ok ? (m.paymentMethod === "virement" ? "virement" : "en ligne") : "", m.paymentDate ? new Date(m.paymentDate).toLocaleDateString("fr-FR") : ""].map(t)),
    styles: { fontSize: 9, cellPadding: 2, textColor: [30, 41, 59] },
    headStyles: { fillColor: BLEU, textColor: 255 },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    didParseCell: (d: { section: string; column: { index: number }; cell: { raw: unknown; styles: Record<string, unknown> } }) => {
      if (d.section === "body" && d.column.index === 4) { d.cell.styles.fontStyle = "bold"; d.cell.styles.textColor = d.cell.raw === "oui" ? VERT : ROUGE; }
    },
    margin: { left: 14, right: 14, bottom: 16 },
  });
  return finir(doc, `Adherents-SACCB-${opts.saison ? opts.saison.replace(/[^0-9]+/g, "-") : new Date().toISOString().slice(0, 10)}.pdf`, opts);
}

// ─────────────────────────────────────────────────────────────────────────────
// 🖨 Fiches QR des tournois inter-clubs (4 par page, à découper selon les pointillés)
export type FicheQr = { surTitre: string; titre: string; club: string; qr: string; aide: string; code?: string; lien: string };
export async function pdfFichesQr(nomTournoi: string, fiches: FicheQr[], opts: OptionsPdf = {}) {
  const { doc } = await nouveauDoc();
  const M = 10, G = 6, W = (210 - 2 * M - G) / 2, Hf = (297 - 2 * M - G) / 2;
  fiches.forEach((f, i) => {
    if (i > 0 && i % 4 === 0) doc.addPage();
    const k = i % 4, x = M + (k % 2) * (W + G), y0 = M + Math.floor(k / 2) * (Hf + G), cx = x + W / 2;
    doc.setLineDashPattern([2, 1.5], 0); doc.setDrawColor(148, 163, 184); doc.setLineWidth(0.4);
    doc.roundedRect(x, y0, W, Hf, 4, 4, "S");
    doc.setLineDashPattern([], 0);
    let y = y0 + 10;
    doc.setFont("helvetica", "bold"); doc.setFontSize(7.5); doc.setTextColor(5, 150, 105);
    doc.text(t(f.surTitre.toUpperCase()), cx, y, { align: "center" });
    y += 7;
    doc.setFontSize(13); doc.setTextColor(15, 27, 38);
    const tl = doc.splitTextToSize(t(f.titre), W - 10) as string[];
    doc.text(tl, cx, y, { align: "center" }); y += tl.length * 5.5 + 2;
    doc.setFontSize(18); doc.setTextColor(15, 23, 42);
    const cl = doc.splitTextToSize(t(f.club), W - 10) as string[];
    doc.text(cl, cx, y, { align: "center" }); y += (cl.length - 1) * 7 + 3;
    const q = 72;
    try { doc.addImage(f.qr, "PNG", cx - q / 2, y, q, q); } catch { /* QR illisible */ }
    y += q + 6;
    doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor(71, 85, 105);
    const al = doc.splitTextToSize(t(f.aide), W - 14) as string[];
    doc.text(al, cx, y, { align: "center" }); y += al.length * 3.8 + 4;
    if (f.code) {
      doc.setFontSize(11); doc.setTextColor(15, 27, 38);
      const avant = t("Code d'accès : ");
      doc.setFont("helvetica", "normal"); const w1 = doc.getTextWidth(avant);
      doc.setFont("courier", "bold"); doc.setFontSize(16); const w2 = doc.getTextWidth(f.code);
      const x1 = cx - (w1 + w2) / 2;
      doc.setFont("helvetica", "normal"); doc.setFontSize(11); doc.text(avant, x1, y);
      doc.setFont("courier", "bold"); doc.setFontSize(16); doc.text(t(f.code), x1 + w1, y);
      y += 7;
    }
    doc.setFont("helvetica", "normal"); doc.setFontSize(6); doc.setTextColor(148, 163, 184);
    doc.text(doc.splitTextToSize(t(f.lien), W - 12) as string[], cx, Math.min(y, y0 + Hf - 6), { align: "center" });
  });
  return finir(doc, `QR-codes-${nomFichier(nomTournoi)}.pdf`, opts, false);
}

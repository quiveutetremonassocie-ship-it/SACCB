// 📊 PDF « Affluence des séances » (A4 à imprimer) : le graphique de chaque jour de la semaine, puis le tableau semaine par semaine. Des nombres, jamais de noms.
import { affluence, enChiffre, lundiDe, personnes, semaineDe, type SeancePassee } from "@/lib/affluence";
import { BLEU, entete, finir, nouveauDoc, t, type OptionsPdf } from "@/lib/pdfDocuments";
import { premierDuMois } from "@/lib/premierDuMois";

const enLettres = (d: Date) => premierDuMois(d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }));

export async function pdfAffluence(seances: SeancePassee[], saison: number, opts: OptionsPdf = {}) {
  const a = affluence(seances, saison);
  if (!a) return;
  const { doc, autoTable, L, H } = await nouveauDoc();
  const jourDe = (x: SeancePassee) => new Date(x.date + "T12:00:00Z");
  let y = await entete(doc, "Affluence des séances", `Saison ${saison}-${saison + 1} — du ${enLettres(jourDe(a.liste[0]))} au ${enLettres(jourDe(a.liste[a.liste.length - 1]))}`);
  const texte = (s: string, x: number, taille: number, gras = false, gris = false, align: "left" | "right" | "center" = "left") => {
    doc.setFont("helvetica", gras ? "bold" : "normal"); doc.setFontSize(taille); doc.setTextColor(...((gris ? [90, 103, 122] : [30, 41, 59]) as [number, number, number]));
    doc.text(t(s), x, y, { align });
  };
  if (a.extremes) { texte(`Le plus de monde : le ${a.extremes.plein}. Le plus calme : le ${a.extremes.calme}.`, 14, 12, true); y += 6; }
  texte("Une barre par séance. Nombre de personnes qui ont répondu « je viens » au sondage du site.", 14, 9.5, false, true);
  y += 10;

  // Une échelle commune à tous les jours, avec un chiffre rond en haut
  const pas = [1, 2, 5, 10, 20, 25, 50, 100, 200].find((p) => a.max / p <= 4) ?? Math.ceil(a.max / 4);
  const haut = Math.ceil(a.max / pas) * pas, G = 21, large = L - 14 - G, place = large / a.nbSemaines;
  // Le tableau (une ligne par semaine) tient sous les graphiques ? Sinon il va en page 2, et les graphiques prennent toute la page 1
  const lignes = a.semaines.filter((s) => a.liste.some((x) => semaineDe(x.date) === s)), hauteur = 16 + (lignes.length + 2) * 5.4;
  const petit = Math.min(40, Math.max(24, 150 / a.lignes.length - 18)), ensemble = y + a.lignes.length * (petit + 17) + hauteur <= H - 16;
  const h = ensemble ? petit : Math.min(70, Math.max(24, (H - 20 - y) / a.lignes.length - 17));
  for (const { nom, l, moy } of a.lignes) {
    if (y + h + 16 > H - 18) { doc.addPage(); y = 20; }
    const nbs = l.map((x) => x.nb), mini = Math.min(...nbs), maxi = Math.max(...nbs);
    texte(nom, 14, 12, true);
    texte(`${enChiffre(moy)} en moyenne${l.length > 1 && mini !== maxi ? `, de ${mini} à ${personnes(maxi)}` : ""} (${l.length} séance${l.length > 1 ? "s" : ""})`, L - 14, 10, false, false, "right");
    const bas = y + 4 + h;
    doc.setLineWidth(0.15);
    for (let v = 0; v <= haut; v += pas) {
      const yv = bas - (v / haut) * h;
      doc.setDrawColor(...((v === 0 ? [130, 142, 160] : [222, 228, 236]) as [number, number, number])); doc.line(G, yv, L - 14, yv);
      doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor(90, 103, 122); doc.text(String(v), G - 2, yv + 0.9, { align: "right" });
    }
    doc.setFillColor(...BLEU);
    a.semaines.forEach((s, i) => {
      const ici = l.filter((x) => semaineDe(x.date) === s), barre = Math.min(7, (place * 0.72) / Math.max(1, ici.length)), x0 = G + place * (i + 0.5) - (barre * ici.length) / 2;
      ici.forEach((x, k) => doc.rect(x0 + k * barre, bas - Math.max(0.5, (x.nb / haut) * h), barre - (ici.length > 1 ? 0.3 : 0), Math.max(0.5, (x.nb / haut) * h), "F"));
    });
    y = bas + 4;
    for (const m of a.mois) texte(m.nom, G + place * m.i, 8, false, true);
    y = bas + 13;
  }

  // Le tableau : une ligne par semaine, une colonne par jour de la semaine
  if (y + hauteur > H - 16) { doc.addPage(); y = 20; }
  texte("Semaine par semaine", 14, 12, true);
  autoTable(doc, {
    startY: y + 3,
    head: [["Semaine du", ...a.lignes.map((x) => x.nom)].map(t)],
    body: lignes.map((s) => [t(enLettres(lundiDe(s))), ...a.lignes.map(({ l }) => l.filter((x) => semaineDe(x.date) === s).map((x) => x.nb).join(" + ") || "–")]),
    foot: [["Moyenne", ...a.lignes.map((x) => enChiffre(x.moy))].map(t)],
    showFoot: "lastPage", theme: "grid",
    styles: { fontSize: 9, cellPadding: { top: 1, bottom: 1, left: 2, right: 2 }, textColor: [30, 41, 59], lineColor: [203, 213, 225], lineWidth: 0.15, halign: "center" },
    headStyles: { fillColor: BLEU, textColor: 255, fontStyle: "bold" }, footStyles: { fillColor: [232, 239, 248], textColor: [30, 41, 59], fontStyle: "bold" },
    columnStyles: { 0: { halign: "left", cellWidth: 48 } },
    didParseCell: (c: { section: string; column: { index: number }; cell: { styles: { halign: string } } }) => { if (c.column.index === 0) c.cell.styles.halign = "left"; },
    margin: { left: 14, right: 14, bottom: 16 },
  });
  return finir(doc, `affluence_saccb_${saison}-${saison + 1}.pdf`, opts);
}

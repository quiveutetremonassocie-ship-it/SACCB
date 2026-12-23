// 📄 Résultat final d'un tournoi inter-clubs en PDF (classement de toutes les équipes)
import { InterClub, InterClubBinome, InterClubLive } from "./types";

// ♻️ Sauvegarde du jour J glissée dans le PDF « Tous les scores »
export type SauvegardeTournoi = {
  v: 1; tournoiId: string; nom: string; at: string; live: InterClubLive;
  clubs?: { id: string; nom: string; binomes: InterClubBinome[] }[]; // 👥 binômes de chaque club (pour retrouver les noms)
};
const MARQUEUR = "SACCB-TOURNOI:";
const versBase64 = (s: string) => btoa(unescape(encodeURIComponent(s)));
const depuisBase64 = (s: string) => decodeURIComponent(escape(atob(s)));

/** Relit la sauvegarde cachée dans un PDF « Tous les scores » (null si le fichier n'en contient pas) */
export async function lireSauvegardePdf(fichier: Blob): Promise<SauvegardeTournoi | null> {
  const octets = new Uint8Array(await fichier.arrayBuffer());
  let texte = "";
  for (let i = 0; i < octets.length; i += 8192) texte += String.fromCharCode(...octets.subarray(i, i + 8192));
  const m = texte.match(/SACCB-TOURNOI:([A-Za-z0-9+/=]+)/);
  if (!m) return null;
  try {
    const s = JSON.parse(depuisBase64(m[1])) as SauvegardeTournoi;
    return s && s.v === 1 && s.live && Array.isArray(s.live.phases) ? s : null;
  } catch { return null; }
}
import { classementFinal, equipesDuTournoi, formatTexte } from "./interclubLive";
import { premierDuMois } from "@/lib/premierDuMois";

const BLEU: [number, number, number] = [30, 58, 95];
// La police standard du PDF ne connaît pas les lettres en exposant (2ᵉ, 1ʳᵉ) ni les emojis
const pdfTexte = (x: string) => x.replace(/\u1D49/g, "e").replace(/\u02B3/g, "r").replace(/[\p{Extended_Pictographic}\u{FE0F}]/gu, "").trim();

/** Titre sur une seule ligne : un nom de tournoi long est écrit plus petit (il passait par-dessus la date) */
function titre(doc: { setFontSize(n: number): unknown; getTextWidth(s: string): number; text(s: string, x: number, y: number): unknown }, texte: string) {
  let taille = 18;
  doc.setFontSize(taille);
  while (taille > 9 && doc.getTextWidth(texte) > 182) doc.setFontSize(--taille);
  while (doc.getTextWidth(texte) > 182) texte = texte.replace(/.…?$/, "…");
  doc.text(texte, 14, 18);
}

export async function exporterResultatsPdf(t: InterClub, apercu = false): Promise<ArrayBuffer | void> {
  const live = t.live;
  if (!live) return;
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;
  const doc = new jsPDF();
  const eq = equipesDuTournoi(t);
  const nom = (id: string) => pdfTexte(eq[id] ? `${eq[id].joueur1} / ${eq[id].joueur2}` : "Équipe retirée");
  const club = (id: string) => pdfTexte(eq[id]?.club || "");
  const finY = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

  // En-tête
  doc.setTextColor(...BLEU);
  titre(doc, pdfTexte(t.name));
  doc.setFontSize(10);
  doc.setTextColor(90);
  const date = t.date ? premierDuMois(new Date(t.date + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })) : "";
  doc.text(pdfTexte([date, t.salleNom].filter(Boolean).join(" · ")), 14, 25);
  doc.text(`${Object.keys(eq).length} équipes · ${t.clubs.length} clubs · ${live.termine ? "résultats définitifs" : "résultats provisoires"}`, 14, 30);
  let y = 39;

  // Classement final
  const derniere = live.phases[live.phases.length - 1];
  if (derniere) {
    doc.setFontSize(13);
    doc.setTextColor(...BLEU);
    doc.text(live.termine ? "Classement final" : "Classement provisoire (tournoi en cours)", 14, y);
    autoTable(doc, {
      startY: y + 3,
      head: [["Place", "Équipe", "Club"]],
      body: classementFinal(derniere).map((id, i) => [String(i + 1), nom(id), club(id)]),
      styles: { fontSize: 10 },
      headStyles: { fillColor: BLEU },
      columnStyles: { 0: { cellWidth: 16, halign: "center", fontStyle: "bold" } },
      didParseCell: (d) => {
        if (d.section === "body" && d.row.index < 3) d.cell.styles.fillColor = [[255, 236, 179], [226, 232, 240], [254, 215, 170]][d.row.index] as [number, number, number];
      },
    });

  }

  // Pied de page
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(150);
    doc.text(`SACCB — Sainte-Adresse Club Compétition Badminton · généré le ${new Date().toLocaleString("fr-FR")} · page ${i}/${n}`, 14, 290);
  }
  const fichier = t.name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "").toLowerCase();
  if (apercu) return doc.output("arraybuffer");
  doc.save(`resultats_${fichier || "tournoi"}.pdf`);
}

// 📋 Tous les scores de chaque match (tour par tour, poule par poule) : de quoi tout ressaisir si on doit relancer le tournoi
export async function exporterScoresPdf(t: InterClub, apercu = false): Promise<ArrayBuffer | void> {
  const live = t.live;
  if (!live) return;
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;
  const doc = new jsPDF();
  const eq = equipesDuTournoi(t);
  const nom = (id: string) => pdfTexte(eq[id] ? `${eq[id].joueur1} / ${eq[id].joueur2}` : "Équipe retirée");
  const club = (id: string) => pdfTexte(eq[id]?.club || "");
  const finY = () => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;

  // ♻️ Copie exacte du jour J cachée dans le PDF : « Restaurer depuis le PDF » remet tout en place
  const copie: SauvegardeTournoi = {
    v: 1, tournoiId: t.id, nom: t.name, at: new Date().toISOString(), live,
    clubs: t.clubs.map((c) => ({ id: c.id, nom: c.nom, binomes: c.binomes })),
  };
  doc.setProperties({ title: `${t.name} - scores`, keywords: MARQUEUR + versBase64(JSON.stringify(copie)) });

  doc.setTextColor(...BLEU);
  titre(doc, pdfTexte(`${t.name} — tous les scores`));
  doc.setFontSize(10);
  doc.setTextColor(90);
  doc.text(`Relevé du ${new Date().toLocaleString("fr-FR", { dateStyle: "long", timeStyle: "short" })} · ${live.phases.length} tour(s) · ${live.termine ? "tournoi terminé" : "tournoi en cours"}`, 14, 25);
  let y = 32;

  for (const ph of live.phases) {
    if (y > 250) { doc.addPage(); y = 18; }
    doc.setFontSize(14);
    doc.setTextColor(...BLEU);
    doc.text(pdfTexte(`${ph.nom} — ${formatTexte(ph.format)}`), 14, y);
    y += 4;
    for (const p of ph.poules) {
      if (y > 248) { doc.addPage(); y = 14; } // (jamais un titre de poule tout seul en bas de page)
      const lignes = p.matchs.map((m, i) => {
        const score = m.forfait
          ? `Forfait de ${eq[m.forfait]?.joueur1 || "?"} / ${eq[m.forfait]?.joueur2 || "?"}`
          : m.sa && m.sb && m.sa.length ? m.sa.map((v, k) => `${v}-${m.sb![k]}`).join("  ") : "";
        const etat = m.forfait ? "forfait" : !m.sa?.length ? "à jouer" : m.etat === "valide" || m.par === "admin" ? "validé" : m.conteste ? "contesté" : "à confirmer";
        return [String(i + 1), `${nom(m.a)}\n${club(m.a)}`, score, `${nom(m.b)}\n${club(m.b)}`, etat];
      });
      autoTable(doc, {
        startY: y + 2,
        head: [[{ content: p.nom + ((p.retirees || []).length ? `  (abandon : ${(p.retirees || []).map(nom).join(", ")})` : "") + (p.ordreManuel?.length ? "  (classement ajusté à la main)" : ""), colSpan: 5 }], ["#", "Équipe 1", "Score", "Équipe 2", "État"]],
        body: lignes,
        styles: { fontSize: 9, cellPadding: 1.8, valign: "middle" },
        headStyles: { fillColor: BLEU },
        columnStyles: { 0: { cellWidth: 8, halign: "center" }, 2: { cellWidth: 34, halign: "center", fontStyle: "bold" }, 4: { cellWidth: 22, halign: "center" } },
        didParseCell: (d) => {
          if (d.section === "body" && d.column.index === 4 && d.cell.raw === "à jouer") d.cell.styles.textColor = [150, 150, 150];
          if (d.section === "body" && d.column.index === 4 && d.cell.raw === "contesté") d.cell.styles.textColor = [200, 30, 30];
        },
        margin: { left: 14, right: 14 },
      });
      y = finY() + 5;
    }
    y += 4;
  }

  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(150);
    doc.text(pdfTexte(`SACCB — relevé des scores · ${t.name} · page ${i}/${n}`), 14, 290);
  }
  const fichier = t.name.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "").toLowerCase();
  if (apercu) return doc.output("arraybuffer");
  doc.save(`scores_${fichier || "tournoi"}.pdf`);
}

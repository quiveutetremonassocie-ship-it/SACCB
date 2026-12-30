// 📄 Documents de l'admin (tous en PDF téléchargé) : appelables depuis leur page ET depuis « Documents & PDF ».
// Le code vient tel quel des pages de l'admin (Sondages & AG, Comptabilité, T-shirts, Adhérents).
import { type DB, type Membre, type SeasonArchive, TSHIRT_SIZES_ALL, getEffectivePrix, getMontantMembre, getTshirtSizesFor, texteHommesFemmes } from "@/lib/types";
import { pdfBilan, pdfListeAdherents, pdfQuestionsAg, type DonneesBilan } from "@/lib/pdfDocuments";

/** 🗂️ Une saison archivée remise en forme de base, pour refaire ses documents (questions AG, bilan, émargement) */
export function dbDeSaison(db: DB, a: SeasonArchive): DB {
  return {
    ...db,
    y1: a.y1, y2: a.y2,
    agItems: a.agItems ?? [],
    polls: a.polls ?? [],
    factures: a.factures ?? [],
    recettes: a.recettes ?? [],
    tshirtOrders: a.tshirtOrders ?? [],
    interclubs: a.interclubs ?? [],
    reunionReports: a.reunionReports ?? [],
    config_tournois: a.config_tournois ?? [],
    inscrits_tournoi: a.inscrits_tournoi ?? [],
    agendaEvents: a.agendaEvents ?? [],
    reportPrecedent: a.reportPrecedent ?? 0,
    clubConfig: { ...(db.clubConfig ?? {}), ...(a.prix ? { prixAdulte: a.prix.Adulte, prixEtudiant: a.prix.Etudiant } : {}) },
    membres: (a.adherents ?? []).map((x, i) => ({
      id: `archive-${a.y1}-${i}`, nom: x.nom, type: x.type, ok: x.ok, email: x.email ?? "",
      ...(x.sexe ? { sexe: x.sexe } : {}), ...(x.tel ? { tel: x.tel } : {}),
      ...(x.paymentDate ? { paymentDate: x.paymentDate } : {}), ...(x.paymentMethod ? { paymentMethod: x.paymentMethod } : {}),
      ...(typeof x.montant === "number" ? { montantPaye: x.montant } : {}),
    }) as Membre),
  };
}

/** 📝 Questions et idées des adhérents pour l'AG : fichier PDF téléchargé */
export async function ouvrirQuestionsAg(db: DB): Promise<void> {
  await pdfQuestionsAg({ y1: db.y1, y2: db.y2, items: db.agItems ?? [] });
}

/** 💰 Chiffres du bilan financier de la saison (recettes réellement payées, réductions comprises) */
export function donneesBilan(db: DB): DonneesBilan {
  const effectivePrix = getEffectivePrix(db);
  const reduits = db.membres
    .filter((m) => m.ok && typeof m.montantPaye === "number")
    .map((m) => {
      const tarif = m.type === "Etudiant" ? effectivePrix.Etudiant : effectivePrix.Adulte;
      return { nom: m.nom, type: m.type, tarif, paye: m.montantPaye as number, ecart: tarif - (m.montantPaye as number) };
    })
    .filter((r) => r.ecart !== 0)
    .sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  const cat = (adulte: boolean) => {
    const de = db.membres.filter((m) => (m.type === "Adulte") === adulte);
    const payes = de.filter((m) => m.ok);
    return {
      payes: payes.length, total: de.length,
      recette: payes.reduce((s, m) => s + getMontantMembre(db, m), 0),
      tarif: adulte ? effectivePrix.Adulte : effectivePrix.Etudiant,
      reduits: reduits.filter((r) => (r.type === "Adulte") === adulte).length,
    };
  };
  return { y1: db.y1, y2: db.y2, adultes: cat(true), etudiants: cat(false), hommesFemmes: texteHommesFemmes(db.membres.filter((m) => m.ok)), report: db.reportPrecedent ?? 0, reduits, factures: db.factures || [], recettes: db.recettes || [] };
}

/** 💰 Bilan financier de la saison : fichier PDF téléchargé */
export async function ouvrirBilanFinancier(db: DB): Promise<void> {
  await pdfBilan(donneesBilan(db));
}

/** 👕 Bon de commande des t-shirts pour le fabricant (PDF téléchargé) */
export async function telechargerCommandeTshirts(db: DB) {
  const TAILLES = TSHIRT_SIZES_ALL;
  const orders = (db.tshirtOrders || []).slice().sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  const totals: Record<string, number> = Object.fromEntries(TAILLES.map((s) => [s, 0]));
  orders.forEach((o) => { if (totals[o.taille] !== undefined) totals[o.taille]++; });
  const availableSizesAll = getTshirtSizesFor(db);
  const shownSizes = TAILLES.filter((t) => availableSizesAll.includes(t) || totals[t] > 0);
  const avecCouleur = (db.tshirtColors || []).length > 0 || orders.some((o) => o.couleur);
  const sexeLabel = (s: string | undefined) => (s === "H" ? "Homme" : s === "F" ? "Femme" : "");
  const sexeTri = (s: string | undefined) => (s === "H" ? 0 : s === "F" ? 1 : 2);
  const ordersBySize = [...orders].sort((a, b) =>
    sexeTri(a.sexe) - sexeTri(b.sexe) ||
    (a.couleur || "").localeCompare(b.couleur || "", "fr") ||
    TAILLES.indexOf(a.taille as (typeof TAILLES)[number]) - TAILLES.indexOf(b.taille as (typeof TAILLES)[number]) ||
    `${a.nom} ${a.prenom}`.localeCompare(`${b.nom} ${b.prenom}`, "fr")
  );

  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;
  const doc = new jsPDF();
  const totalH = orders.filter((o) => o.sexe === "H").length;
  const totalF = orders.filter((o) => o.sexe === "F").length;
  const totalNC = orders.length - totalH - totalF;
  doc.setFontSize(16);
  doc.text(`Commande T-shirts SACCB - saison ${db.y1}-${db.y2}`, 14, 18);
  doc.setFontSize(10);
  const recapSexe = [
    totalH > 0 ? `${totalH} Homme${totalH > 1 ? "s" : ""}` : null,
    totalF > 0 ? `${totalF} Femme${totalF > 1 ? "s" : ""}` : null,
    totalNC > 0 ? `${totalNC} non renseigne${totalNC > 1 ? "s" : ""}` : null,
  ].filter(Boolean).join(" - ");
  doc.text(
    `${orders.length} t-shirt${orders.length > 1 ? "s" : ""}${recapSexe ? ` - ${recapSexe}` : ""}`,
    14, 25,
  );
  doc.text(shownSizes.map((t) => `${t}: ${totals[t]}`).join("  -  "), 14, 31);
  let y = 37;
  // 👤 Récapitulatif par sexe × taille (hommes et femmes séparés) pour le fabricant
  const recapRows: (string | number)[][] = [];
  if (totalH > 0) {
    const de = orders.filter((o) => o.sexe === "H");
    recapRows.push(["Hommes", ...shownSizes.map((t) => de.filter((o) => o.taille === t).length || ""), de.length]);
  }
  if (totalF > 0) {
    const de = orders.filter((o) => o.sexe === "F");
    recapRows.push(["Femmes", ...shownSizes.map((t) => de.filter((o) => o.taille === t).length || ""), de.length]);
  }
  if (totalNC > 0) {
    const de = orders.filter((o) => o.sexe !== "H" && o.sexe !== "F");
    recapRows.push(["Non renseigne", ...shownSizes.map((t) => de.filter((o) => o.taille === t).length || ""), de.length]);
  }
  if (recapRows.length > 0) {
    autoTable(doc, {
      startY: y,
      head: [["Sexe", ...shownSizes, "Total"]],
      body: recapRows,
      styles: { fontSize: 10, halign: "center" },
      columnStyles: { 0: { halign: "left", fontStyle: "bold" } },
      headStyles: { fillColor: [30, 58, 95] },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
  }
  if (avecCouleur) {
    // Récapitulatif couleur × taille pour le fabricant
    const cols = [...new Set(orders.map((o) => o.couleur || "Sans couleur"))];
    autoTable(doc, {
      startY: y,
      head: [["Couleur", ...shownSizes, "Total"]],
      body: cols.map((c) => {
        const de = orders.filter((o) => (o.couleur || "Sans couleur") === c);
        return [c, ...shownSizes.map((t) => String(de.filter((o) => o.taille === t).length || "")), String(de.length)];
      }),
      styles: { fontSize: 10, halign: "center" },
      columnStyles: { 0: { halign: "left", fontStyle: "bold" } },
      headStyles: { fillColor: [16, 185, 129] },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  }
  autoTable(doc, {
    startY: y,
    head: [avecCouleur ? ["Sexe", "Taille", "Couleur", "Floquage", "Nom"] : ["Sexe", "Taille", "Floquage", "Nom"]],
    body: ordersBySize.map((o) => avecCouleur
      ? [sexeLabel(o.sexe) || "-", o.taille, o.couleur || "", o.nomFloque || "", `${o.prenom} ${o.nom}`.trim()]
      : [sexeLabel(o.sexe) || "-", o.taille, o.nomFloque || "", `${o.prenom} ${o.nom}`.trim()]),
    styles: { fontSize: 11 },
    headStyles: { fillColor: [30, 58, 95] },
  });
  doc.save(`commande_tshirts_saccb_${db.y1}_${db.y2}.pdf`);
}

/** 📋 Adhérents en PDF (avant : fichier Excel, que l'iPhone n'ouvrait pas) */
export async function telechargerTableurAdherents(liste: Membre[], saison?: string): Promise<void> {
  await pdfListeAdherents(liste, { saison, hommesFemmes: texteHommesFemmes(liste) });
}

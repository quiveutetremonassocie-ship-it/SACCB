// 📄 Documents de l'admin (PDF, impression, tableur) : appelables depuis leur page ET depuis « Documents & PDF ».
// Le code vient tel quel des pages de l'admin (Sondages & AG, Comptabilité, T-shirts, Adhérents).
import { type DB, type Membre, type SeasonArchive, TSHIRT_SIZES_ALL, getEffectivePrix, getMontantMembre, getTshirtSizesFor } from "@/lib/types";
import { premierDuMois } from "@/lib/premierDuMois";

// Échappe le HTML pour insertion sûre dans des templates générés
function escapeHtmlClient(s: string): string {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** 🗂️ Une saison archivée remise en forme de base, pour refaire ses documents (questions AG, bilan, émargement) */
export function dbDeSaison(db: DB, a: SeasonArchive): DB {
  return {
    ...db,
    y1: a.y1, y2: a.y2,
    agItems: a.agItems ?? [],
    polls: a.polls ?? [],
    factures: a.factures ?? [],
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

/** 📝 Questions et idées des adhérents pour l'AG : page imprimable (« Enregistrer en PDF ») */
export function ouvrirQuestionsAg(db: DB) {
  const items = db.agItems ?? [];

  const questions = items.filter((i) => i.type === "question");
  const ameliorations = items.filter((i) => i.type === "amelioration");
  const today = premierDuMois(new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }));

  const renderItem = (item: typeof items[number]) => `
    <div class="item ${item.resolved ? "resolved" : ""}">
      <div class="item-header">
        <span class="item-author">${item.anonymous ? "Anonyme" : escapeHtmlClient(item.authorNom || "?")}</span>
        <span class="item-date">${premierDuMois(new Date(item.createdAt).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }))}</span>
        ${item.resolved ? '<span class="badge-traite">Traité</span>' : ""}
      </div>
      <p class="item-text">${escapeHtmlClient(item.text)}</p>
      ${item.reponse ? `
        <div class="item-reponse">
          <p class="item-reponse-label">Réponse du bureau ${item.reponseDate ? `(${new Date(item.reponseDate).toLocaleDateString("fr-FR")})` : ""}</p>
          <p>${escapeHtmlClient(item.reponse)}</p>
        </div>
      ` : ""}
    </div>
  `;

  const html = `<!DOCTYPE html>
<html><head>
<meta charset="UTF-8">
<title>Questions et idées AG — Saison ${db.y1}–${db.y2}</title>
<style>
body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; max-width: 800px; margin: 0 auto; padding: 32px; color: #1e293b; }
.header { display: flex; align-items: center; gap: 16px; border-bottom: 2px solid #0F1B26; padding-bottom: 12px; margin-bottom: 24px; }
.header img { width: 70px; height: 70px; object-fit: contain; }
h1 { color: #0F1B26; font-size: 22px; margin: 0; }
.subtitle { font-size: 12px; color: #64748b; margin: 4px 0 0; }
h2 { color: #0F1B26; font-size: 16px; border-bottom: 2px solid #cbd5e1; padding-bottom: 6px; margin: 28px 0 12px; }
.empty { color: #94a3b8; font-style: italic; padding: 12px 0; }
.item { background: #f8fafc; border-left: 3px solid #f59e0b; padding: 12px 16px; margin-bottom: 12px; border-radius: 4px; page-break-inside: avoid; }
.item.resolved { border-left-color: #3b82f6; background: #eff6ff; }
.item-header { display: flex; gap: 12px; align-items: center; font-size: 11px; color: #64748b; margin-bottom: 6px; }
.item-author { font-weight: 600; color: #1e293b; }
.badge-traite { background: #dbeafe; color: #1e40af; padding: 2px 8px; border-radius: 8px; font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.05em; }
.item-text { font-size: 13px; line-height: 1.5; margin: 0; white-space: pre-wrap; }
.item-reponse { margin-top: 10px; padding-top: 8px; border-top: 1px solid #e2e8f0; background: white; padding: 8px 12px; border-radius: 4px; }
.item-reponse-label { text-transform: uppercase; font-size: 10px; font-weight: 700; color: #0F1B26; margin: 0 0 4px; letter-spacing: 0.05em; }
.item-reponse p { font-size: 12px; line-height: 1.5; margin: 0; white-space: pre-wrap; }
.footer { margin-top: 32px; padding-top: 16px; border-top: 1px solid #e2e8f0; font-size: 10px; color: #94a3b8; text-align: center; }
@media print { body { padding: 16px; } }
</style>
</head>
<body>
<div class="header">
  <img src="/logo.png" alt="Logo SACCB" />
  <div>
    <h1>Questions & idées des adhérents</h1>
    <p class="subtitle">Saison ${db.y1}–${db.y2} &nbsp;|&nbsp; Document généré le ${today}</p>
  </div>
</div>

<h2>Questions à l'assemblée (${questions.length})</h2>
${questions.length === 0 ? '<p class="empty">Aucune question soumise pour cette saison.</p>' : questions.slice().reverse().map(renderItem).join("")}

<h2>Idées d'améliorations (${ameliorations.length})</h2>
${ameliorations.length === 0 ? `<p class="empty">Aucune idée d'amélioration soumise pour cette saison.</p>` : ameliorations.slice().reverse().map(renderItem).join("")}

<div class="footer">
  SACCB — Sainte-Adresse Club Compétition Badminton<br>
  contact@saccb.fr · saccb.fr
</div>

<script>window.onload = () => window.print();</script>
</body></html>`;

  const win = window.open("", "_blank");
  if (win) {
    win.document.write(html);
    win.document.close();
  } else {
    alert("Le navigateur a bloqué l'ouverture du PDF. Autorisez les popups pour ce site.");
  }
}

/** 💰 Bilan financier de la saison : page imprimable */
export function ouvrirBilanFinancier(db: DB) {

  // Calcul des stats membres
  // Recettes = somme des montants réellement payés (réductions comprises)
  let aPayes = 0, ePayes = 0, aTotal = 0, eTotal = 0, recetteAdultes = 0, recetteEtudiants = 0;
  db.membres.forEach((m) => {
    if (m.type === "Adulte") { aTotal++; if (m.ok) { aPayes++; recetteAdultes += getMontantMembre(db, m); } }
    else { eTotal++; if (m.ok) { ePayes++; recetteEtudiants += getMontantMembre(db, m); } }
  });
  const effectivePrix = getEffectivePrix(db);
  const report = db.reportPrecedent ?? 0;
  const totalRecettes = recetteAdultes + recetteEtudiants + report;
  const totalDepenses = (db.factures || []).reduce((s, f) => s + f.montant, 0);
  const solde = totalRecettes - totalDepenses;
  const today = new Date().toLocaleDateString("fr-FR");

  // 💶 Adhérents payés à tarif réduit (montant payé différent du tarif normal)
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
  const reduits = db.membres
    .filter((m) => m.ok && typeof m.montantPaye === "number")
    .map((m) => {
      const tarif = m.type === "Etudiant" ? effectivePrix.Etudiant : effectivePrix.Adulte;
      return { nom: m.nom, type: m.type, tarif, paye: m.montantPaye as number, ecart: tarif - (m.montantPaye as number) };
    })
    .filter((r) => r.ecart !== 0)
    .sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  const totalReductions = reduits.reduce((s, r) => s + r.ecart, 0);
  const reduitsRows = reduits.map((r) => `
    <tr>
      <td>${esc(r.nom)}</td>
      <td>${r.type === "Etudiant" ? "Étudiant" : "Adulte"}</td>
      <td class="montant">${r.tarif.toFixed(2)} €</td>
      <td class="montant">${r.paye.toFixed(2)} €</td>
      <td class="montant red">${r.ecart > 0 ? "−" : "+"}${Math.abs(r.ecart).toFixed(2)} €</td>
    </tr>`).join("");
  const reduitsSection = reduits.length === 0 ? "" : `
<h2>Tarifs réduits (${reduits.length})</h2>
<p class="subtitle" style="margin: 0 0 8px;">Adhérents ayant payé un montant différent du tarif normal. Ces montants sont déjà pris en compte dans les recettes ci-dessus.</p>
<table>
  <thead><tr><th>Adhérent</th><th>Type</th><th class="montant">Tarif normal</th><th class="montant">Payé</th><th class="montant">Réduction</th></tr></thead>
  <tbody>
    ${reduitsRows}
    <tr class="total-row"><td colspan="4">TOTAL DES RÉDUCTIONS ACCORDÉES</td><td class="montant red">${totalReductions >= 0 ? "−" : "+"}${Math.abs(totalReductions).toFixed(2)} €</td></tr>
  </tbody>
</table>`;

  const facturesRows = [...(db.factures || [])].sort((a, b) => a.date.localeCompare(b.date)).map((f) => `
    <tr>
      <td>${f.date}</td>
      <td>${f.desc}</td>
      <td class="montant red">${f.montant.toFixed(2)} €</td>
    </tr>`).join("");

  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8" />
<title>Bilan financier ${db.y1}–${db.y2}</title>
<style>
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: Arial, sans-serif; font-size: 13px; color: #1e293b; padding: 32px; }
  h1 { font-size: 22px; font-weight: bold; color: #0F1B26; margin-bottom: 4px; }
  .subtitle { font-size: 12px; color: #64748b; margin-bottom: 24px; }
  h2 { font-size: 14px; font-weight: bold; color: #0F1B26; border-bottom: 2px solid #0F1B26; padding-bottom: 4px; margin: 20px 0 10px; text-transform: uppercase; letter-spacing: 0.05em; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
  th { background: #f1f5f9; text-align: left; padding: 6px 10px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: #475569; }
  td { padding: 6px 10px; border-bottom: 1px solid #e2e8f0; }
  .montant { text-align: right; font-weight: 600; }
  .green { color: #16a34a; }
  .red { color: #dc2626; }
  .blue { color: #2563eb; }
  .total-row td { font-weight: bold; background: #f8fafc; border-top: 2px solid #cbd5e1; }
  .solde-box { margin-top: 20px; padding: 16px 20px; border-radius: 8px; display: flex; justify-content: space-between; align-items: center; }
  .solde-box.pos { background: #f0fdf4; border: 2px solid #86efac; }
  .solde-box.neg { background: #fef2f2; border: 2px solid #fca5a5; }
  .solde-label { font-size: 14px; font-weight: bold; color: #1e293b; }
  .solde-value { font-size: 24px; font-weight: bold; }
  .footer { margin-top: 32px; font-size: 11px; color: #94a3b8; text-align: center; }
  @media print { body { padding: 16px; } }
</style>
</head>
<body>
<div style="display: flex; align-items: center; gap: 16px; border-bottom: 2px solid #0F1B26; padding-bottom: 12px; margin-bottom: 20px;">
  <img src="/logo.png" alt="Logo SACCB" style="width: 70px; height: 70px; object-fit: contain;" />
  <div>
    <h1 style="margin: 0;">Bilan financier — Saison ${db.y1}–${db.y2}</h1>
    <p class="subtitle" style="margin: 4px 0 0;">Association SACCB &nbsp;|&nbsp; Généré le ${today}</p>
  </div>
</div>

<h2>Recettes</h2>
<table>
  <thead><tr><th>Catégorie</th><th>Détail</th><th class="montant">Montant</th></tr></thead>
  <tbody>
    <tr><td>Adhésions adultes</td><td>${aPayes} payé(s) sur ${aTotal} (tarif ${effectivePrix.Adulte} €${reduits.some((r) => r.type === "Adulte") ? `, dont ${reduits.filter((r) => r.type === "Adulte").length} à tarif réduit — voir détail` : ""})</td><td class="montant green">${recetteAdultes.toFixed(2)} €</td></tr>
    <tr><td>Adhésions étudiants</td><td>${ePayes} payé(s) sur ${eTotal} (tarif ${effectivePrix.Etudiant} €${reduits.some((r) => r.type === "Etudiant") ? `, dont ${reduits.filter((r) => r.type === "Etudiant").length} à tarif réduit — voir détail` : ""})</td><td class="montant green">${recetteEtudiants.toFixed(2)} €</td></tr>
    ${report > 0 ? `<tr><td>Report saison précédente</td><td>Trésorerie reportée</td><td class="montant blue">${report.toFixed(2)} €</td></tr>` : ""}
    <tr class="total-row"><td colspan="2">TOTAL RECETTES</td><td class="montant green">${totalRecettes.toFixed(2)} €</td></tr>
  </tbody>
</table>
${reduitsSection}

<h2>Dépenses</h2>
<table>
  <thead><tr><th>Date</th><th>Désignation</th><th class="montant">Montant</th></tr></thead>
  <tbody>
    ${facturesRows || `<tr><td colspan="3" style="color:#94a3b8;text-align:center">Aucune dépense enregistrée</td></tr>`}
    <tr class="total-row"><td colspan="2">TOTAL DÉPENSES</td><td class="montant red">${totalDepenses.toFixed(2)} €</td></tr>
  </tbody>
</table>

<div class="solde-box ${solde >= 0 ? "pos" : "neg"}">
  <span class="solde-label">SOLDE FINAL (Recettes − Dépenses)</span>
  <span class="solde-value ${solde >= 0 ? "green" : "red"}">${solde >= 0 ? "+" : ""}${solde.toFixed(2)} €</span>
</div>

<p class="footer">Document généré automatiquement par le panneau d'administration SACCB</p>

<script>window.onload = () => window.print();</script>
</body>
</html>`;

  const win = window.open("", "_blank");
  if (win) { win.document.write(html); win.document.close(); }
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

/** 📊 Adhérents en fichier tableur (ouvrable dans Excel) */
export function telechargerTableurAdherents(liste: Membre[]) {

  const col = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lignes = [
    ["Nom", "Email", "Téléphone", "Catégorie", "Payé", "Mode de paiement", "Date de paiement"].map(col).join(";"),
    ...liste.map((m) => [m.nom, m.email, m.tel || "", m.type, m.ok ? "oui" : "non", m.paymentMethod === "virement" ? "virement" : "en ligne", m.paymentDate ? new Date(m.paymentDate).toLocaleDateString("fr-FR") : ""].map(col).join(";")),
  ];
  const blob = new Blob(["\ufeff" + lignes.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `adherents-saccb-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(a.href);
}

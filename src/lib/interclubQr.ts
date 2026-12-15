// 🖨 QR codes à imprimer : une fiche par club (lien + code d'accès) et une pour l'écran géant
// → fichier PDF téléchargé (4 fiches par page, à découper selon les pointillés)
import { InterClub } from "./types";
import { premierDuMois } from "@/lib/premierDuMois";
import { pdfFichesQr, type FicheQr } from "@/lib/pdfDocuments";

const SITE = "https://saccb.fr";

/** Les fiches d'un tournoi (sans les images des QR codes) */
export function fichesDuTournoi(t: InterClub): Omit<FicheQr, "qr">[] {
  const date = t.date ? premierDuMois(new Date(t.date + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })) : "";
  const surTitre = `Tournoi inter-clubs${date ? ` · ${date}` : ""}`;
  const fiches: Omit<FicheQr, "qr">[] = t.clubs.map((c) => ({
    surTitre, titre: t.name, club: c.nom || "Club",
    aide: "Scannez pour inscrire vos binômes, suivre le tournoi en direct et entrer vos scores",
    code: c.code || undefined,
    lien: `${SITE}/interclub/#${c.token}`,
  }));
  if (t.live?.liveToken) {
    fiches.push({ surTitre, titre: t.name, club: "Résultats en direct", aide: "Scannez pour voir les poules et les classements en direct", lien: `${SITE}/interclub/#ecran=${t.live.liveToken}` });
  }
  return fiches;
}

export async function imprimerQrCodes(t: InterClub) {
  const QRCode = (await import("qrcode")).default;
  const qr = (url: string) => QRCode.toDataURL(url, { width: 520, margin: 1, errorCorrectionLevel: "M", color: { dark: "#0F1B26", light: "#ffffff" } });
  const fiches: FicheQr[] = [];
  for (const f of fichesDuTournoi(t)) fiches.push({ ...f, qr: await qr(f.lien) });
  if (fiches.length === 0) { alert("Aucun club dans ce tournoi : pas de QR code à faire."); return; }
  await pdfFichesQr(t.name, fiches);
}

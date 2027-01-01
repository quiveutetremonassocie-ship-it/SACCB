"use client";

import { useState } from "react";
import { ChevronRight, Download, FileDown } from "lucide-react";
import type { DB, SeasonArchive } from "@/lib/types";

/** Un bouton qui sort le document tout de suite : action (PDF fabriqué sur place) ou lien vers un PDF déposé */
export type BoutonDocument = { libelle: string; action?: () => void | Promise<void>; url?: string; groupe?: string /* ex. nom du tournoi, affiché au-dessus de ses boutons */ };

/** 📄 Un document qu'on peut sortir de l'admin (PDF, ou tableur pour l'export) et où le trouver */
export type DocumentAdmin = {
  id: string;
  titre: string;
  contenu: string; // ce qu'il y a dedans, en une phrase
  ou: string; // chemin dans l'admin, ex. « Sondages & AG → Assemblée générale »
  etat?: string; // ex. « 3 questions, 1 idée »
  avertissement?: string; // ce qui manque (affiché en orange)
  pasEncore?: boolean; // rien à sortir pour l'instant (grisé, avec l'explication dans `etat`)
  cible: string; // page de l'admin à ouvrir (« Y aller »)
  boutons?: BoutonDocument[]; // téléchargement direct, à côté de « Y aller »
};
export type GroupeDocuments = { titre: string; docs: DocumentAdmin[] };

/** Ce que la page de l'admin fournit pour lancer les documents (tout est facultatif : sans, seul « Y aller » reste) */
export type ActionsDocuments = {
  emargement?: () => void;
  exportCsv?: () => void;
  sauvegarde?: () => void | Promise<void>;
  qrHelloAsso?: () => void;
  questionsAg?: () => void;
  rapportAg?: () => Promise<void>;
  affluence?: () => Promise<void>;
  bilan?: () => void;
  tableurAdherents?: () => void;
  tshirts?: () => Promise<void>;
  ficheSite?: () => Promise<void>;
  interclub?: (id: string, quoi: "classement" | "scores" | "qr") => Promise<void>;
  saison?: (a: SeasonArchive, quoi: "questions" | "bilan" | "emargement") => void; // documents d'une saison archivée
};

const pl = (n: number, mot: string, motPluriel = mot + "s") => `${n} ${n > 1 ? motPluriel : mot}`;
const bouton = (libelle: string, action?: () => void | Promise<void>): BoutonDocument[] => (action ? [{ libelle, action }] : []);

/** Liste de tous les documents, rangés par thème. Les droits de l'admin filtrent ce qu'il voit. */
export function listeDocuments(db: DB, peutVoir: (section: string) => boolean, a: ActionsDocuments = {}): GroupeDocuments[] {
  const agItems = db.agItems ?? [];
  const nbQ = agItems.filter((i) => i.type === "question").length;
  const nbIdees = agItems.filter((i) => i.type === "amelioration").length;
  const aujourdhui = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  const prochaineAG = (db.assemblees ?? []).filter((x) => !x.annulee && x.date >= aujourdhui).sort((x, y) => (x.date < y.date ? -1 : 1))[0];
  const rapports = db.reunionReports ?? [];
  const rapportsPdf = rapports.filter((r) => typeof r.pdfUrl === "string" && /^https:\/\//.test(r.pdfUrl));
  const aJour = db.membres.filter((m) => m.ok).length;
  const factures = db.factures ?? [];
  const commandes = db.tshirtOrders ?? [];
  const tournoisIC = db.interclubs ?? [];
  // Inter-clubs déjà joués (table de marque lancée), du plus récent au plus ancien : 3 au plus
  const joues = tournoisIC.filter((t) => !!t.live).sort((x, y) => String(y.date || "").localeCompare(String(x.date || ""))).slice(0, 3);
  const reglementOk = typeof db.clubRulesPdfUrl === "string" && /^https:\/\//.test(db.clubRulesPdfUrl);

  const groupes: GroupeDocuments[] = [
    {
      titre: "Assemblée générale",
      docs: [
        peutVoir("engagement") && {
          id: "ag-convocation", titre: "Convocation et feuille de présence",
          contenu: "La convocation jointe au mail, et la feuille à faire signer le jour même, avec les pouvoirs déjà écrits.",
          ou: "Sondages & AG → Assemblée générale",
          etat: prochaineAG ? `Assemblée du ${new Date(prochaineAG.date + "T12:00:00").toLocaleDateString("fr-FR")}` : "Aucune assemblée prévue : « Y aller » pour en préparer une.",
          cible: "admin-engagement-ag",
        },
        peutVoir("engagement") && {
          id: "ag-questions", titre: "Questions et idées pour l'AG",
          contenu: "Toutes les questions et idées déposées par les adhérents, avec l'auteur (ou « Anonyme ») et la réponse du bureau s'il y en a une.",
          ou: "Sondages & AG → Assemblée générale → « Exporter en PDF »",
          etat: agItems.length ? `${pl(nbQ, "question")}, ${pl(nbIdees, "idée")}` : "Aucune question déposée pour l'instant : le téléchargement apparaîtra à la première.",
          pasEncore: agItems.length === 0, cible: "admin-engagement-ag",
          boutons: bouton("PDF", a.questionsAg),
        },
        peutVoir("saison") && {
          id: "ag-rapport", titre: "Rapport d'AG (chiffres de la saison)",
          contenu: "Un PDF prêt à présenter, rempli tout seul avec les chiffres de la saison : adhérents, tournois, palmarès, bilan financier. Pour choisir les parties, passe par « Y aller ».",
          ou: "Statistiques → Rapport d'AG", etat: `Saison ${db.y1}-${db.y2}`, cible: "admin-analytics",
          boutons: bouton("PDF", a.rapportAg),
        },
        peutVoir("engagement") && {
          id: "ag-affluence", titre: "Affluence des séances",
          contenu: "Combien de personnes viennent le lundi, le jeudi, le samedi… d'après les réponses au sondage de la semaine : un graphique par jour et le tableau semaine par semaine, à imprimer. Des nombres seulement, pas de noms.",
          ou: "Sondages & AG → Sondage de la semaine → « PDF à imprimer »", cible: "admin-engagement",
          boutons: bouton("PDF", a.affluence),
        },
        peutVoir("comptabilite") && {
          id: "ag-bilan", titre: "Bilan comptable",
          contenu: "Les recettes (cotisations), les dépenses et le solde de la saison.",
          ou: "Comptabilité → « Bilan PDF »", etat: factures.length ? pl(factures.length, "facture ou dépense", "factures ou dépenses") : "Aucune dépense saisie cette saison.",
          cible: "admin-comptabilite",
          boutons: bouton("PDF", a.bilan),
        },
        peutVoir("engagement") && {
          id: "ag-comptes-rendus", titre: "Comptes-rendus et documents officiels",
          contenu: "Les PDF déposés : comptes-rendus d'AG et de réunion, rapport moral, rapport financier…",
          ou: "Sondages & AG → Documents officiels",
          etat: rapports.length ? pl(rapports.length, "document") : "Aucun document déposé.",
          pasEncore: rapports.length === 0, cible: "admin-engagement-reports",
          boutons: rapportsPdf.map((r) => ({ libelle: r.title || r.pdfName || "PDF", url: r.pdfUrl })),
        },
      ].filter(Boolean) as DocumentAdmin[],
    },
    {
      titre: "Adhérents",
      docs: [
        {
          id: "adh-emargement", titre: "Feuille d'émargement",
          contenu: "La liste des adhérents avec une case pour signer, en PDF à imprimer (AG, séance, assurance…).",
          ou: "Sauvegarde & export → « Émargement »", etat: pl(aJour, "adhérent à jour", "adhérents à jour"),
          cible: "admin-sauvegarde", boutons: bouton("Ouvrir", a.emargement),
        },
        peutVoir("membres") && {
          id: "adh-excel", titre: "Liste des adhérents (PDF)",
          contenu: "Toutes les fiches en PDF (nom, email, téléphone, paiement). Pour n'en garder qu'une partie (à jour, en attente, étudiants…), filtre d'abord dans « Y aller ».",
          ou: "Adhérents → « Exporter la liste affichée (PDF) »", etat: pl(db.membres.length, "fiche"), cible: "admin-membres",
          boutons: bouton("PDF", a.tableurAdherents),
        },
        peutVoir("membres") && {
          id: "adh-recu", titre: "Reçu d'adhésion d'un adhérent",
          contenu: "Le reçu de paiement d'un adhérent (impôts, employeur, comité d'entreprise). Il faut choisir l'adhérent : passe par « Y aller ». Les adhérents peuvent aussi le télécharger eux-mêmes.",
          ou: "Adhérents → sa fiche → « Reçu »", cible: "admin-membres",
        },
      ].filter(Boolean) as DocumentAdmin[],
    },
    {
      titre: "Tournois",
      docs: [
        (peutVoir("tournois") || peutVoir("inscriptions")) && {
          id: "tournoi-interclub", titre: "Tournoi inter-clubs : classement, scores et QR codes",
          contenu: "Pour chaque tournoi joué : le classement, tous les scores (sert aussi de sauvegarde) et les QR codes à imprimer pour la salle.",
          ou: "Tournois → Inter-clubs → le tournoi",
          etat: joues.length ? `${pl(joues.length, "tournoi joué", "tournois joués")} (les plus récents)` : tournoisIC.length ? "Les documents apparaissent quand la table de marque du tournoi est lancée." : "Aucun tournoi inter-clubs créé.",
          pasEncore: joues.length === 0, cible: "admin-interclubs",
          boutons: a.interclub ? joues.flatMap((t) => [
            { libelle: "Classement", groupe: t.name, action: () => a.interclub!(t.id, "classement") },
            { libelle: "Scores", groupe: t.name, action: () => a.interclub!(t.id, "scores") },
            { libelle: "QR codes", groupe: t.name, action: () => a.interclub!(t.id, "qr") },
          ]) : [],
        },
      ].filter(Boolean) as DocumentAdmin[],
    },
    {
      titre: "Trésorerie",
      docs: [
        peutVoir("engagement") && {
          id: "tresor-tshirts", titre: "Récapitulatif des commandes de t-shirts",
          contenu: "Le total par sexe, couleur et taille, puis le détail de chaque t-shirt (taille, couleur, floquage, nom) : à envoyer au fournisseur.",
          ou: "T-shirts → « Télécharger le PDF »", etat: commandes.length ? pl(commandes.length, "commande") : "Aucune commande pour l'instant.",
          pasEncore: commandes.length === 0, cible: "admin-tshirts",
          boutons: bouton("PDF", a.tshirts),
        },
        {
          id: "tresor-qr", titre: "QR code HelloAsso",
          contenu: "L'image du QR code de paiement, à imprimer ou à mettre sur une affiche.",
          ou: "HelloAsso · QR code → « Télécharger QR »", cible: "admin-helloasso",
          boutons: bouton("Image", a.qrHelloAsso),
        },
      ].filter(Boolean) as DocumentAdmin[],
    },
    {
      titre: "Sauvegarde et règlement",
      docs: [
        {
          id: "save-json", titre: "Sauvegarde complète du site",
          contenu: "Un fichier avec toutes les données du site, à garder avant un gros changement (ou au changement de saison).",
          ou: "Sauvegarde & export → « Sauvegarde JSON »", cible: "admin-sauvegarde", boutons: bouton("Fichier", a.sauvegarde),
        },
        {
          id: "save-csv", titre: "Adhérents en CSV",
          contenu: "La liste brute des adhérents (pour un autre logiciel ou la fédération).",
          ou: "Sauvegarde & export → « Exporter CSV »", cible: "admin-sauvegarde", boutons: bouton("CSV", a.exportCsv),
        },
        peutVoir("rules") && {
          id: "save-reglement", titre: "Règlement intérieur",
          contenu: "Le PDF du règlement déposé sur le site.",
          ou: "Règlement intérieur", etat: reglementOk ? (db.clubRulesPdfName || "PDF déposé") : "Pas de PDF déposé (seulement le texte).",
          pasEncore: !reglementOk, cible: "admin-rules",
          boutons: reglementOk ? [{ libelle: "PDF", url: db.clubRulesPdfUrl }] : [],
        },
        !!db.adminJournal && {
          id: "save-fiche", titre: "Fiche du site pour Claude (PDF)",
          contenu: "Tout le fonctionnement du site expliqué (services, règles, historique des modifications) : à donner à Claude au début d'une conversation.",
          ou: "Journal (privé) → « Télécharger la fiche (PDF) »", cible: "admin-journal",
          boutons: bouton("PDF", a.ficheSite),
        },
      ].filter(Boolean) as DocumentAdmin[],
    },
  ];

  // 🗂️ Saisons précédentes : ce qui a été gardé au changement de saison (de la plus récente à la plus ancienne)
  const archives = [...(db.archives ?? [])].sort((x, y) => y.y1 - x.y1);
  groupes.push({
    titre: "Saisons précédentes",
    docs: archives.map((ar): DocumentAdmin => {
      const ag = ar.agItems ?? [];
      const crs = (ar.reunionReports ?? []).filter((r) => typeof r.pdfUrl === "string" && /^https:\/\//.test(r.pdfUrl));
      const photo = (ar.adherents ?? []).length > 0;
      const s = a.saison;
      const boutons: BoutonDocument[] = [
        ...(s && peutVoir("engagement") && ag.length ? [{ libelle: `Questions AG (${ag.length})`, action: () => s(ar, "questions") }] : []),
        ...(s && peutVoir("comptabilite") && photo ? [{ libelle: "Bilan", action: () => s(ar, "bilan") }] : []),
        ...(s && photo ? [{ libelle: "Émargement", action: () => s(ar, "emargement") }] : []),
        ...(peutVoir("engagement") ? crs.map((r) => ({ libelle: r.title || r.pdfName || "Compte-rendu", url: r.pdfUrl })) : []),
      ];
      const manque = !photo && !ag.length
        ? "Saison archivée avant la conservation complète : questions AG, bilan et émargement n'ont pas été gardés."
        : undefined;
      return {
        id: `saison-${ar.y1}`, titre: `Saison ${ar.y1}-${ar.y2}`,
        contenu: "Ce qui a été gardé au changement de saison : questions de l'AG, bilan, feuille d'émargement, comptes-rendus déposés.",
        ou: "Paramètres saison → historique des saisons",
        etat: pl(ar.membresCount ?? 0, "adhérent à jour", "adhérents à jour"), avertissement: manque,
        pasEncore: boutons.length === 0, cible: "admin-saison", boutons,
      };
    }),
  });
  return groupes.filter((g) => g.docs.length > 0);
}

/** 📦 Avant de démarrer une nouvelle saison : les documents de la saison qui se termine, au même endroit */
export function DocumentsFinDeSaison({ db, peutVoir, actions }: { db: DB; peutVoir: (section: string) => boolean; actions: ActionsDocuments }) {
  const courts: Record<string, string> = { "ag-convocation": "Convocation AG", "ag-questions": "Questions AG", "ag-rapport": "Rapport d'AG", "ag-bilan": "Bilan comptable", "adh-emargement": "Émargement", "tresor-tshirts": "Commandes t-shirts", "save-json": "Sauvegarde complète" };
  const voulus = Object.keys(courts);
  const docs = listeDocuments(db, peutVoir, actions).flatMap((g) => g.docs).filter((d) => voulus.includes(d.id) && !d.pasEncore && (d.boutons ?? []).length > 0);
  if (docs.length === 0) return null;
  return (
    <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4">
      <p className="font-bold text-encre">Avant de démarrer : garde les documents de la saison {db.y1}-{db.y2}</p>
      <p className="text-sm text-slate-700 mt-1">
        Tout est aussi gardé dans l&apos;onglet « Archives », et au démarrage une sauvegarde complète se télécharge toute seule
        (une copie est aussi gardée sur le serveur et arrive la nuit suivante sur le PC de sauvegarde). Mais c&apos;est plus sûr d&apos;avoir les PDF sur ton téléphone ou ton ordinateur.
      </p>
      <div className="flex flex-wrap gap-2 mt-3">
        {docs.map((d) => <BoutonTelecharger key={d.id} b={{ ...(d.boutons as BoutonDocument[])[0], libelle: courts[d.id] }} />)}
      </div>
    </div>
  );
}

export function BoutonTelecharger({ b }: { b: BoutonDocument }) {
  const [enCours, setEnCours] = useState(false);
  const classe = "btn-primary !min-h-[44px] !py-2 !px-4 !text-sm flex items-center gap-1.5 max-w-full";
  const contenu = <><Download className="w-4 h-4 shrink-0" aria-hidden="true" /><span className="truncate">{enCours ? "Création…" : b.libelle}</span></>;
  if (b.url) return <a href={b.url} target="_blank" rel="noopener noreferrer" className={classe}>{contenu}</a>;
  return (
    <button
      disabled={enCours}
      onClick={async () => {
        setEnCours(true);
        try { await b.action?.(); } catch (e) { alert("Impossible de créer le document : " + (e instanceof Error ? e.message : "erreur")); }
        setEnCours(false);
      }}
      className={classe}
    >
      {contenu}
    </button>
  );
}

export default function DocumentsPdf({ groupes, aller }: { groupes: GroupeDocuments[]; aller: (section: string) => void }) {
  const total = groupes.reduce((n, g) => n + g.docs.length, 0);
  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display text-3xl md:text-4xl text-encre leading-none flex flex-nowrap-keep items-center gap-2">
          <FileDown className="w-7 h-7 text-fort" aria-hidden="true" /> Documents &amp; PDF
        </h2>
        <p className="text-slate-600 mt-2">
          Tous les documents qu&apos;on peut sortir de l&apos;admin ({total}), au même endroit. Le bouton bleu le télécharge tout de suite ;
          « Y aller » ouvre la page où il se trouve (le chemin est écrit sous chaque document).
        </p>
      </div>
      {groupes.map((g) => (
        <section key={g.titre} className="bg-white rounded-xl border border-trait overflow-hidden" aria-label={g.titre}>
          <h3 className="px-5 py-3 border-b border-trait bg-slate-50 font-display text-2xl text-encre leading-none">{g.titre}</h3>
          <ul className="divide-y divide-clair">
            {g.docs.map((d) => {
              const boutons = d.pasEncore ? [] : d.boutons ?? [];
              return (
                <li key={d.id} className={`px-5 py-4 ${d.pasEncore ? "bg-slate-50/60" : ""}`}>
                  <p className={`font-bold ${d.pasEncore ? "text-slate-500" : "text-encre"}`}>{d.titre}</p>
                  <p className="text-sm text-slate-600 mt-0.5">{d.contenu}</p>
                  <p className="text-xs text-slate-500 mt-1">📍 {d.ou}</p>
                  {d.avertissement && <p className="text-xs font-semibold mt-1 text-amber-700">{d.avertissement}</p>}
                  {d.etat && (
                    <p className={`text-xs font-semibold mt-1 ${d.pasEncore ? "text-amber-700" : "text-[#157A55]"}`}>{d.etat}</p>
                  )}
                  {[...new Set(boutons.filter((b) => b.groupe).map((b) => b.groupe as string))].map((nom) => (
                    <div key={nom} className="mt-3">
                      <p className="text-sm font-semibold text-encre mb-1.5">{nom}</p>
                      <div className="flex flex-wrap gap-2">
                        {boutons.filter((b) => b.groupe === nom).map((b, i) => <BoutonTelecharger key={i} b={b} />)}
                      </div>
                    </div>
                  ))}
                  <div className="flex flex-wrap gap-2 mt-3">
                    {boutons.filter((b) => !b.groupe).map((b, i) => <BoutonTelecharger key={i} b={b} />)}
                    <button onClick={() => aller(d.cible)} className="btn-ghost !min-h-[44px] !py-2 !px-4 !text-sm flex flex-nowrap-keep items-center gap-1">
                      Y aller <ChevronRight className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

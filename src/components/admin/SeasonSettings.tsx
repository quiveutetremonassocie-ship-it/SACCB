"use client";

import { useState } from "react";
import { CalendarCog, RefreshCw, Lock, Unlock, UserPlus, MessageCircle, Phone, Archive, Sparkles, Trash2, Pencil, Check, X, RotateCcw, ShieldCheck, Plus, Mail, KeyRound, Settings, Clock, ListChecks, Building2, ChevronDown, Upload, FileText } from "lucide-react";
import { DB, QUOTA_DEFAULT, SeasonArchive, ADMIN_SECTIONS, ClubConfig, ScheduleSlot, DEFAULT_HORAIRES, getEffectivePrix, getMontantMembre } from "@/lib/types";
import { useChampBase } from "@/lib/useChampBase";
import { lireTel } from "@/lib/telephone";
import { adminNotifyNewSeason, adminClassementBwfMaj, adminCopieServeur, adminExportBackup } from "@/lib/db";
import { supabaseClient, REPORTS_BUCKET, EDGE_FUNCTION_URL, SUPA_KEY } from "@/lib/supabase";
import { corpsDemande } from "@/lib/db";
import { AccesInscriptions, prevenirLaListe } from "./DemandesInscription";
import ArchiveEditModal from "./ArchiveEditModal";
import { archiverSaison } from "@/lib/archivesSaison";
import { premierDuMois } from "@/lib/premierDuMois";

const SUPER_ADMINS = ["gabin.binay@gmail.com", "hernancm68@hotmail.com"];

// 🎭 Rôles prédéfinis avec permissions pré-sélectionnées
const ADMIN_ROLES = [
  {
    key: "president",
    label: "President",
    emoji: "👑",
    permissions: ["membres", "comptabilite", "tournois", "actualites", "inscriptions", "engagement", "rules", "bureau", "emailing", "saison"],
  },
  {
    key: "tresorier",
    label: "Tresorier",
    emoji: "💰",
    permissions: ["membres", "comptabilite", "inscriptions", "saison"],
  },
  {
    key: "secretaire",
    label: "Secretaire",
    emoji: "📝",
    permissions: ["membres", "actualites", "emailing", "engagement", "bureau", "rules"],
  },
  {
    key: "responsable_tournois",
    label: "Resp. tournois",
    emoji: "🏸",
    permissions: ["tournois", "inscriptions", "emailing"],
  },
];

export default function SeasonSettings({
  db,
  onPersist,
  onRefresh,
  adminEmail,
  adminCode,
  readOnly,
  avantNouvelleSaison,
  peutInviter,
  ongletInitial = "saison",
}: {
  ongletInitial?: "saison" | "admins"; // onglet à ouvrir (notification « double vérification »)
  peutInviter: boolean; // a accès aux adhérents : peut noter des personnes attendues
  /** 📄 Boutons des documents de la saison qui se termine (affichés au-dessus de « Démarrer une nouvelle saison ») */
  avantNouvelleSaison?: React.ReactNode;
  db: DB;
  onPersist: (db: DB) => Promise<void>;
  onRefresh: () => Promise<void>;
  adminEmail?: string;
  adminCode?: string;
  readOnly?: boolean;
}) {
  const [onglet, setOnglet] = useState<"saison" | "club" | "mails" | "admins">(ongletInitial);
  const isSuperAdmin = SUPER_ADMINS.includes(adminEmail?.toLowerCase() ?? "");
  const [y1, setY1] = useChampBase(db.y1);
  const [y2, setY2] = useChampBase(db.y2);
  const currentQuota = db.quota ?? QUOTA_DEFAULT;
  const [quota, setQuota] = useChampBase(currentQuota);
  const [whatsappLink, setWhatsappLink] = useChampBase(db.whatsappLink || "");
  const [astreinteTel, setAstreinteTel] = useChampBase(db.astreinteTel || "");
  const [astreinteNote, setAstreinteNote] = useChampBase(db.astreinteNote || "");
  const [presidentName, setPresidentName] = useChampBase(db.presidentName || "");
  const [emailSignature, setEmailSignature] = useChampBase(db.emailSignature || "");
  const [smashUrl, setSmashUrl] = useChampBase(db.smashUrl || "");
  const [inscCloseDate, setInscCloseDate] = useChampBase(db.insc_close_date || "");
  const [adminEmailInput, setAdminEmailInput] = useState("");
  const [contactEmailInput, setContactEmailInput] = useState("");
  const [credEmail, setCredEmail] = useState("");
  const [credCode, setCredCode] = useState("");
  const [credReadOnly, setCredReadOnly] = useState(false);

  // Expanded permissions panels
  const [expandedAdminEmail, setExpandedAdminEmail] = useState<string | null>(null);
  const [expandedAdminCred, setExpandedAdminCred] = useState<string | null>(null);

  // Edition archive
  const [editingArchiveIdx, setEditingArchiveIdx] = useState<number | null>(null);
  const [editArchiveY1, setEditArchiveY1] = useState(0);
  const [editArchiveY2, setEditArchiveY2] = useState(0);
  // Modal d'édition complète d'une archive (tournois, inscrits, compte-rendus)
  const [archiveContentIdx, setArchiveContentIdx] = useState<number | null>(null);

  const parisAujourdhui = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  /** ⛔ Le lendemain de la date limite, les non-payés sont retirés de la liste : une date déjà passée les retirerait cette nuit */
  const dateLimitePassee = (date?: string) => !!date && date < parisAujourdhui();

  async function update() {
    if (!(Number(y1) >= 2000 && Number(y1) <= 2100) || Number(y2) !== Number(y1) + 1) { alert(`Années de la saison à vérifier : ${y1} – ${y2}.\n\nExemple : 2026 et 2027.`); return; }
    if (!(Number(quota) >= 1)) { alert("Le nombre maximum d'adhérents doit être d'au moins 1."); return; }
    if (astreinteTel.trim() && !lireTel(astreinteTel)) { alert(`Numéro d'astreinte à vérifier : « ${astreinteTel.trim()} ».\n\nExemple : 06 12 34 56 78.`); return; }
    const nonPayes = db.membres.filter((m) => !m.ok && !m.enAttente).length;
    if (dateLimitePassee(inscCloseDate.trim()) && inscCloseDate.trim() !== (db.insc_close_date || "") && nonPayes > 0 && !confirm(
      `Cette date limite est déjà passée.\n\n${nonPayes > 1 ? `Les ${nonPayes} adhérents non payés seront retirés` : "L'adhérent non payé sera retiré"} de la liste cette nuit (fiche gardée dans « Anciens membres »).\n\nEnregistrer quand même ?`
    )) return;
    await onPersist({
      ...db,
      y1: Number(y1),
      y2: Number(y2),
      quota: Number(quota),
      whatsappLink: whatsappLink.trim() || undefined,
      astreinteTel: lireTel(astreinteTel)?.affiche,
      astreinteNote: astreinteNote.trim() || undefined,
      insc_close_date: inscCloseDate.trim() || undefined,
      presidentName: presidentName.trim() || undefined,
      emailSignature: emailSignature.trim() || undefined,
      smashUrl: smashUrl.trim() || undefined,
    });
    alert("Paramètres mis à jour !");
  }

  const listeAttente = () => prevenirLaListe({ db, onRefresh, adminEmail, adminCode });
  async function toggle() {
    const aujourdhui = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
    // Date limite déjà passée : à garder, elle refermerait les inscriptions toute seule et retirerait les non-payés
    const dateFinie = !db.insc_open && !!db.insc_close_date && db.insc_close_date < aujourdhui;
    if (dateFinie && !confirm("Ouvrir les inscriptions ?\n\nLa date limite notée est déjà passée : elle sera enlevée, et les inscriptions resteront ouvertes jusqu'à ce que tu les fermes. Tu peux mettre une nouvelle date juste au-dessus.")) return;
    if (dateFinie) setInscCloseDate("");
    await onPersist({ ...db, insc_open: !db.insc_open, ...(dateFinie ? { insc_close_date: undefined } : {}) });
    if (!db.insc_open) await listeAttente();
  }

  /** 💾 Télécharge la sauvegarde complète du site avant une grosse opération. false = l'admin préfère annuler. */
  // 💾 Deux copies avant un grand changement :
  // 1. gardée sur le serveur → la sauvegarde de nuit (PC du propriétaire) la ramène avec le reste ;
  // 2. téléchargée sur l'appareil utilisé à ce moment.
  async function sauvegardeAvant(nomFichier: string, questionSiEchec: string, motif: "nouvelle-saison" | "reinitialisation"): Promise<boolean> {
    if (!adminEmail || !adminCode) return true;
    const copie = await adminCopieServeur(adminEmail, adminCode, motif);
    const b = await adminExportBackup(adminEmail, adminCode).catch(() => null);
    if (b?.ok && b.data) {
      const lien = document.createElement("a");
      lien.href = URL.createObjectURL(new Blob([JSON.stringify(b.data, null, 2)], { type: "application/json" }));
      lien.download = nomFichier;
      lien.click();
      return true;
    }
    if (copie.ok) { // la copie du serveur suffit à ne rien perdre
      alert("Le téléchargement de la sauvegarde n'a pas marché sur cet appareil, mais une copie complète est bien gardée sur le serveur (elle arrivera sur le PC de sauvegarde cette nuit).");
      return true;
    }
    return confirm(`La sauvegarde automatique n'a pas pu être faite.\n\n${questionSiEchec}`);
  }

  // 🧨 Vider la liste des adhérents : il faut taper SUPPRIMER, et une sauvegarde complète part avant
  async function reset() {
    const n = db.membres.length;
    if (n === 0) { alert("La liste des adhérents est déjà vide."); return; }
    const tape = prompt(
      `⚠️ Supprimer les ${n} adhérents (fiches, codes, paiements) ?\n\n` +
      `Ce n'est PAS ce qu'il faut pour changer de saison : utilise plutôt « Démarrer une nouvelle saison », qui garde tout le monde.\n\n` +
      `Une sauvegarde complète sera faite juste avant (téléchargée + copie gardée sur le serveur).\nPour confirmer, tape SUPPRIMER :`
    );
    if ((tape ?? "").trim().toUpperCase() !== "SUPPRIMER") { if (tape !== null) alert("Rien n'a été supprimé (le mot tapé n'est pas SUPPRIMER)."); return; }
    if (!(await sauvegardeAvant(`saccb_sauvegarde_avant_reinitialisation_${new Date().toISOString().slice(0, 10)}.json`, "Supprimer quand même tous les adhérents ?", "reinitialisation"))) return;
    await onPersist({ ...db, membres: [] });
  }

  async function restoreFromArchive(archive: SeasonArchive) {
    const count = archive.config_tournois?.length ?? 0;
    if (count === 0) { alert("Cette archive ne contient aucun tournoi."); return; }
    // Ajoutés à ceux de la saison, sans jamais les remplacer (les inscriptions en cours seraient perdues)
    const presents = new Set((db.config_tournois ?? []).map((t) => t.id));
    const remis = (archive.config_tournois ?? []).filter((t) => !presents.has(t.id));
    if (remis.length === 0) { alert("Ces tournois sont déjà dans la saison active."); return; }
    const s = remis.length > 1 ? "s" : "";
    if (!confirm(
      `Remettre ${remis.length} tournoi${s} de la saison ${archive.y1}–${archive.y2} dans la saison active ?\n\n` +
      remis.map((t) => `• ${t.name} (${t.date})`).join("\n") +
      `\n\nIls s'ajoutent aux tournois actuels, qui ne changent pas. L'archive est gardée.`
    )) return;
    const ids = new Set(remis.map((t) => t.id)), binomes = new Set((db.inscrits_tournoi ?? []).map((i) => i.id));
    await onPersist({
      ...db,
      config_tournois: [...(db.config_tournois ?? []), ...remis.map((t) => ({ ...t, archiveAuto: false }))],
      inscrits_tournoi: [...(db.inscrits_tournoi ?? []), ...(archive.inscrits_tournoi ?? []).filter((i) => ids.has(i.tournoiId) && !binomes.has(i.id))],
    });
    alert(`✅ ${remis.length} tournoi${s} remis dans la saison.`);
  }

  async function deleteArchive(idx: number) {
    const archive = db.archives![idx];
    if (!confirm(`Supprimer définitivement l'archive de la saison ${archive.y1}–${archive.y2} ?\n\nCette action est irréversible.`)) return;
    const newArchives = (db.archives ?? []).filter((_, i) => i !== idx);
    await onPersist({ ...db, archives: newArchives });
  }

  function startEditArchive(idx: number) {
    const a = db.archives![idx];
    setEditingArchiveIdx(idx);
    setEditArchiveY1(a.y1);
    setEditArchiveY2(a.y2);
  }

  async function saveArchiveEdit(idx: number) {
    if (!(editArchiveY1 >= 2000 && editArchiveY1 <= 2100) || editArchiveY2 !== editArchiveY1 + 1) { alert(`Années à vérifier : ${editArchiveY1} – ${editArchiveY2}. Exemple : 2025 et 2026.`); return; }
    if ((db.archives ?? []).some((a, i) => i !== idx && Number(a.y1) === editArchiveY1)) { alert(`Il y a déjà une archive ${editArchiveY1}–${editArchiveY2}.`); return; }
    const newArchives = (db.archives ?? []).map((a, i) =>
      i === idx ? { ...a, y1: editArchiveY1, y2: editArchiveY2 } : a
    );
    await onPersist({ ...db, archives: newArchives });
    setEditingArchiveIdx(null);
  }

  async function reopenForDays() {
    const daysStr = prompt(
      "Rouvrir les inscriptions pendant combien de jours ?\n\n" +
      "Exemple : 5 → ouvre maintenant et ferme automatiquement dans 5 jours.",
      "5"
    );
    if (!daysStr) return;
    const days = parseInt(daysStr.trim(), 10);
    if (isNaN(days) || days < 1 || days > 365) {
      alert("Nombre de jours invalide (entre 1 et 365).");
      return;
    }
    // Calcul de la nouvelle dateLimit = aujourd'hui + N jours (format ISO YYYY-MM-DD)
    const newCloseDate = new Date();
    newCloseDate.setDate(newCloseDate.getDate() + days);
    const isoDate = newCloseDate.toISOString().slice(0, 10);
    const formatted = premierDuMois(newCloseDate.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }));

    if (!confirm(
      `Rouvrir les inscriptions jusqu'au ${formatted} (dans ${days} jour${days > 1 ? "s" : ""}) ?\n\n` +
      `• Les inscriptions seront ouvertes immédiatement\n` +
      `• Elles se fermeront automatiquement à cette date\n` +
      `• Les rappels automatiques aux non-payés sont DÉSACTIVÉS pendant cette période\n` +
      `  (pour ne pas spammer les adhérents existants avec des rappels qui ne les concernent pas)`
    )) return;

    setInscCloseDate(isoDate);
    await onPersist({
      ...db,
      insc_open: true,
      insc_close_date: isoDate,
      seasonRemindersDisabled: true, // pas de rappels J-X aux adhérents existants
    });
    alert(`✅ Inscriptions rouvertes jusqu'au ${formatted}.\n\nLes rappels automatiques sont désactivés pendant cette période.`);
    await listeAttente();
  }

  async function newSeason() {
    const newY1 = Number(prompt(`Année de début de la nouvelle saison (actuel: ${db.y1}) :`, String(db.y1 + 1)));
    if (!newY1 || isNaN(newY1)) return;
    if (newY1 <= Number(db.y1) || newY1 > Number(db.y1) + 5) { alert(`Année à vérifier : ${newY1}. La saison actuelle est ${db.y1}–${db.y2}, la suivante commence en ${Number(db.y1) + 1}.\nDémarrage annulé.`); return; }
    const newY2 = newY1 + 1;

    // Demander la date limite (suggestion : 30 septembre de la nouvelle année)
    const defaultDate = `${newY1}-09-30`;
    const dateLimitInput = prompt(
      `Date limite d'inscription / paiement pour cette saison ?\n\n` +
      `Format : AAAA-MM-JJ (ex: ${defaultDate})\n\n` +
      `Les adhérents non payés à cette date seront supprimés automatiquement.\n` +
      `Laisser vide pour ne pas configurer de date limite.`,
      defaultDate
    );

    let inscCloseDate: string | undefined = undefined;
    if (dateLimitInput && dateLimitInput.trim()) {
      const trimmed = dateLimitInput.trim();
      // Validation basique format ISO YYYY-MM-DD
      if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        alert("Format de date invalide. Utilisez AAAA-MM-JJ (ex: 2027-09-30).\nDémarrage annulé.");
        return;
      }
      if (isNaN(Date.parse(trimmed)) || new Date(trimmed).toISOString().slice(0, 10) !== trimmed) { alert(`Cette date n'existe pas : ${trimmed}.\nDémarrage annulé.`); return; }
      if (trimmed <= parisAujourdhui()) { alert(`La date limite ${trimmed.split("-").reverse().join("/")} est déjà passée : tous les adhérents, remis en « non payé », seraient retirés dès cette nuit.\nDémarrage annulé, recommence avec une date à venir.`); return; }
      inscCloseDate = trimmed;
    }

    const dateInfo = inscCloseDate
      ? `• Date limite : ${premierDuMois(new Date(inscCloseDate).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }))}`
      : `• Aucune date limite configurée (à régler plus tard)`;

    const polls = (db.polls ?? []).length;
    const agItems = (db.agItems ?? []).length;
    const facturesCount = (db.factures ?? []).length;
    const facturesTotal = (db.factures ?? []).reduce((sum, f) => sum + (f.montant || 0), 0);
    const archiveNote =
      polls + agItems > 0
        ? `\n• 🗂️ Les ${polls} sondage${polls > 1 ? "s" : ""} et ${agItems} question${agItems > 1 ? "s" : ""} d'AG seront ARCHIVÉS avec cette saison\n  (retrouvables dans Documents & PDF → Saisons précédentes)`
        : "";
    let facturesNote = facturesCount > 0
      ? `\n• 💰 Les ${facturesCount} dépense${facturesCount > 1 ? "s" : ""} (${facturesTotal.toFixed(2).replace(".", ",")} €) seront ARCHIVÉES avec cette saison\n  (consultables dans l'historique, la nouvelle saison repart à 0 €)`
      : "";
    const nbRecettes = (db.recettes ?? []).length;
    facturesNote += nbRecettes > 0 ? `\n• 💶 Les ${nbRecettes} autre${nbRecettes > 1 ? "s" : ""} recette${nbRecettes > 1 ? "s" : ""} seront ARCHIVÉES avec cette saison` : "";
    const nbTshirts = (db.tshirtOrders ?? []).length;
    facturesNote += nbTshirts > 0 ? `\n• 👕 Les ${nbTshirts} commande${nbTshirts > 1 ? "s" : ""} de t-shirts seront ARCHIVÉES (T-shirts → Commandes archivées)` : "";
    facturesNote += `\n• 🏆 Tournois, inter-clubs et événements d'agenda déjà passés : ARCHIVÉS ; ceux à venir restent dans la nouvelle saison`;
    facturesNote += `\n• Tout se retrouve dans l'onglet « Archives » de l'admin`;

    if (!confirm(
      `Démarrer la saison ${newY1}–${newY2} ?\n\n` +
      `• Les ${db.membres.length} adhérents sont conservés mais remis en "non payé"\n` +
      `• Ils pourront se reconnecter et renouveler leur adhésion\n` +
      archiveNote +
      facturesNote + "\n" +
      `${dateInfo}\n` +
      `• Ceux qui ne paient pas avant la date limite seront supprimés automatiquement`
    )) return;

    // 💾 Sauvegarde complète téléchargée automatiquement avant de changer de saison
    if (!(await sauvegardeAvant(`saccb_sauvegarde_fin_saison_${db.y1}-${db.y2}.json`, "Démarrer quand même la nouvelle saison ?", "nouvelle-saison"))) return;

    // 🗂️ TOUT ce qui appartient à la saison qui se termine est rangé dans son archive (rien n'est supprimé) :
    // tournois, inter-clubs et événements passés, commandes de t-shirts, dépenses, sondages, questions AG,
    // comptes-rendus + photo des adhérents (nom, catégorie, payé, montant), tarifs et report (admin seulement).
    // Une archive de cette saison qui existe déjà (tournois archivés à la main) est complétée, plus remplacée.
    const aujourdhui = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
    const { archive, autresArchives, reste } = archiverSaison(db, aujourdhui, {
      adherents: db.membres.map((m) => ({
        nom: m.nom, type: m.type, ok: m.ok === true, ...(m.ok ? { montant: getMontantMembre(db, m) } : {}),
        // pour refaire le rapport d'AG (hommes / femmes) et la liste Excel de la saison
        ...(m.sexe ? { sexe: m.sexe } : {}), ...(m.email ? { email: m.email } : {}), ...(m.tel ? { tel: m.tel } : {}),
        ...(m.paymentDate ? { paymentDate: m.paymentDate } : {}), ...(m.paymentMethod ? { paymentMethod: m.paymentMethod } : {}),
        ...(m.conditionsAcceptees ? { conditionsAcceptees: m.conditionsAcceptees } : {}), // 📜 preuve d'acceptation des CGV
      })),
      prix: getEffectivePrix(db),
    });

    await onPersist({
      ...db,
      y1: newY1,
      y2: newY2,
      ...reste,
      archives: [...autresArchives, archive],
      // 💶 Le tarif remisé est à redemander chaque saison
      membres: db.membres.map((m) => ({ ...m, ok: false, paymentDate: undefined, montantPaye: undefined, remise: undefined, coordonneesModifiees: undefined, infosConfirmees: undefined, paiementAlerte: undefined })),
      insc_open: true,
      insc_close_date: inscCloseDate,
      // Réactive les rappels automatiques (au cas où ils étaient désactivés par une réouverture temporaire précédente)
      seasonRemindersDisabled: false,
    });
    // Le formulaire affiche la nouvelle saison : sinon « Mettre à jour les paramètres » remettrait l'ancienne
    setY1(newY1); setY2(newY2); setInscCloseDate(inscCloseDate || "");
    alert(`✅ Nouvelle saison ${newY1}–${newY2} démarrée !${inscCloseDate ? `\nDate limite : ${premierDuMois(new Date(inscCloseDate).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }))}` : ""}`);

    if (confirm(`Envoyer un email à tous les ${db.membres.length} adhérents pour les prévenir que la nouvelle saison est ouverte ?`)) {
      if (!adminEmail || !adminCode) {
        alert("Identifiants admin manquants pour envoyer les emails.");
        return;
      }
      const r = await adminNotifyNewSeason(adminEmail, adminCode);
      if (r.ok) alert(`✅ Email envoyé à ${r.sent} adhérent${(r.sent ?? 0) > 1 ? "s" : ""} !`);
      else alert("Erreur lors de l'envoi : " + r.reason);
    }
  }

  return (
    <div className="glass p-4 md:p-6 border border-emerald-200">
      <div className="flex flex-nowrap-keep items-center gap-3 mb-5">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-500 flex items-center justify-center shrink-0">
          <CalendarCog className="w-5 h-5 text-white" />
        </div>
        <h3 className="font-display text-2xl tracking-wider text-slate-800">Paramètres saison</h3>
      </div>

      {readOnly && (
        <div className="mb-4 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-700 font-medium">
          Accès en lecture seule pour cette section.
        </div>
      )}

      {/* 🗂️ Onglets : chaque thème à sa place */}
      <div className="flex flex-wrap gap-2 mb-5 border-b border-trait pb-3" role="tablist" aria-label="Thèmes des paramètres">
        {([["saison", "Saison et inscriptions"], ["club", "Club et site"], ["mails", "Mails et paiements"], ["admins", "Admins et sécurité"]] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={onglet === k} onClick={() => setOnglet(k)}
            className={`px-4 min-h-[44px] rounded-xl font-bold text-sm border-2 transition-colors ${onglet === k ? "bg-encre border-encre text-white" : "bg-white border-trait text-encre hover:border-encre"}`}>
            {l}
          </button>
        ))}
      </div>

      {onglet === "saison" && (<>
      <div className="grid grid-cols-2 gap-3 mb-3">
        <input type="number" className="input" value={y1} onChange={(e) => setY1(Number(e.target.value))} placeholder="Année 1" disabled={readOnly} />
        <input type="number" className="input" value={y2} onChange={(e) => setY2(Number(e.target.value))} placeholder="Année 2" disabled={readOnly} />
      </div>

      <div className="mb-3">
        <label className="text-xs uppercase tracking-widest text-slate-400 mb-1 block">Places disponibles</label>
        <div className="flex items-center gap-3">
          <input type="number" aria-label="Places disponibles" className="input flex-1" value={quota} min={db.membres.length} onChange={(e) => setQuota(Number(e.target.value))} disabled={readOnly} />
          <span className="text-slate-400 text-sm whitespace-nowrap">{db.membres.length} / {quota} inscrits</span>
        </div>
        {db.membres.length >= currentQuota && (
          <p className="text-amber-600 text-xs mt-1 flex flex-nowrap-keep items-center gap-1">
            <UserPlus className="w-3 h-3" /> Association complète — augmentez le quota pour accepter de nouveaux membres
          </p>
        )}
      </div>

      <div className="mb-3">
        <label className="text-xs uppercase tracking-widest text-slate-400 mb-1 flex items-center gap-1">
          📅 Date limite d&apos;inscription
        </label>
        <input type="date" aria-label="Date de fermeture des inscriptions" className="input w-full" value={inscCloseDate} onChange={(e) => setInscCloseDate(e.target.value)} disabled={readOnly} />
        <p className="text-xs text-slate-400 mt-1">Rappel automatique aux non-payés 10 jours et 1 jour avant. Le lendemain, les inscriptions se ferment et les non-payés passent dans « Anciens membres ».</p>
      </div>

      <div className="mb-3">
        <label className="text-xs uppercase tracking-widest text-slate-400 mb-1 flex flex-nowrap-keep items-center gap-1">
          <MessageCircle className="w-3 h-3" /> Lien groupe WhatsApp
        </label>
        <input type="url" className="input w-full" placeholder="https://chat.whatsapp.com/..." value={whatsappLink} onChange={(e) => setWhatsappLink(e.target.value)} disabled={readOnly} />
        <p className="text-xs text-slate-400 mt-1">Affiché après paiement et dans l&apos;espace adhérent.</p>
      </div>

      <div className="mb-3">
        <label htmlFor="astreinte-tel" className="text-xs uppercase tracking-widest text-slate-400 mb-1 flex flex-nowrap-keep items-center gap-1">
          <Phone className="w-3 h-3" /> Numéro d&apos;astreinte (en cas de problème)
        </label>
        <div className="grid sm:grid-cols-2 gap-2">
          <input id="astreinte-tel" type="tel" className="input w-full" placeholder="06 12 34 56 78" value={astreinteTel} onChange={(e) => setAstreinteTel(e.target.value)} disabled={readOnly} />
          <input type="text" className="input w-full" maxLength={80} placeholder="Qui répond, quand (facultatif)" aria-label="Qui répond, quand (facultatif)" value={astreinteNote} onChange={(e) => setAstreinteNote(e.target.value)} disabled={readOnly} />
        </div>
        <p className="text-xs text-slate-400 mt-1">En haut de l&apos;espace adhérent, seulement pour les adhérents à jour : un appui sur le numéro lance l&apos;appel. Vide : rien ne s&apos;affiche.</p>
      </div>

      <div className="mb-3">
        <label className="text-xs uppercase tracking-widest text-slate-400 mb-1 flex flex-nowrap-keep items-center gap-1">
          <ShieldCheck className="w-3 h-3" /> Nom du président
        </label>
        <input
          type="text"
          className="input w-full"
          placeholder="Hernan Camara"
          value={presidentName}
          onChange={(e) => setPresidentName(e.target.value)}
          disabled={readOnly}
        />
        <p className="text-xs text-slate-400 mt-1">Apparaît sur les reçus de cotisation. Laisse vide pour conserver le nom par défaut.</p>
      </div>

      </>)}
      {onglet === "mails" && (<>
      {/* ✍️ Signature commune pour les mails manuels */}
      <div className="mb-3">
        <label className="text-xs uppercase tracking-widest text-slate-400 mb-1 flex items-center gap-1">
          ✍️ Signature des emails (commune)
        </label>
        <textarea
          className="input w-full min-h-[90px] resize-y"
          placeholder={"Ex:\nSportivement,\nLe bureau du SACCB"}
          value={emailSignature}
          onChange={(e) => setEmailSignature(e.target.value)}
          disabled={readOnly}
          maxLength={500}
        />
        <p className="text-xs text-slate-400 mt-1">
          Pré-remplie à la fin de chaque nouveau mail manuel (Envoi d&apos;emails). L&apos;admin peut toujours la modifier ou la retirer pour un mail spécifique. Laisse vide pour ne rien pré-remplir.
        </p>
      </div>

      {/* 💳 RIB pour les rappels de virement */}
      <RibUploadField db={db} onPersist={onPersist} readOnly={readOnly} adminEmail={adminEmail} adminCode={adminCode} />

      </>)}
      {onglet === "club" && (<>
      {/* 🏆 URL Smash — appli partenaire pour les mini-tournois entre adhérents */}
      <div className="mb-3">
        <label className="text-xs uppercase tracking-widest text-slate-400 mb-1 flex items-center gap-1">
          🏆 Lien Smash (mini-tournois entraînement)
        </label>
        <input
          type="url"
          className="input w-full"
          placeholder="https://smash.saccb.fr"
          value={smashUrl}
          onChange={(e) => setSmashUrl(e.target.value)}
          disabled={readOnly}
        />
        <p className="text-xs text-slate-400 mt-1">
          Si renseigné, un bouton « Mini-tournoi entre nous » apparaîtra dans Mon espace pour tous les adhérents connectés. Laisse vide pour masquer le bouton.
        </p>
      </div>

      </>)}
      {onglet === "admins" && (<>
      {/* 🔑 Toggle 2FA admin */}
      <div className="mb-3 p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
        <label className="flex flex-nowrap-keep items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={db.require2FA === true}
            disabled={readOnly}
            onChange={(e) => onPersist({ ...db, require2FA: e.target.checked })}
            className="mt-0.5"
          />
          <div className="flex-1">
            <span className="text-sm font-semibold text-slate-800">🔐 Double authentification admin (2FA)</span>
            <p className="text-xs text-slate-600 mt-0.5">
              Chaque admin confirme un code reçu par email, puis tous les 14 jours sur chaque appareil.
              Le serveur refuse toute action venant d&apos;un appareil non vérifié, même avec le bon mot de passe.
            </p>
          </div>
        </label>
      </div>

      </>)}
      {onglet === "club" && (<>
      {/* ⚙️ Configuration du club */}
      <ClubConfigSection db={db} onPersist={onPersist} readOnly={readOnly} />

      {/* 👁️ Toggles de visibilité des sections du site public */}
      <SectionVisibilityToggles db={db} onPersist={onPersist} onRefresh={onRefresh} adminEmail={adminEmail} adminCode={adminCode} readOnly={readOnly} />

      </>)}
      {onglet === "saison" && (<>
      {!readOnly && (
        <div className="space-y-3">
          <button onClick={toggle} className={db.insc_open ? "btn-danger w-full" : "btn-accent w-full"}>
            {db.insc_open ? <><Lock className="w-4 h-4" /> Fermer les inscriptions</> : <><Unlock className="w-4 h-4" /> Ouvrir les inscriptions</>}
          </button>
          {/* Réouverture temporaire avec fermeture auto après N jours */}
          <button onClick={reopenForDays} className="btn-accent w-full !bg-gradient-to-r !from-amber-500 !to-orange-500">
            <Clock className="w-4 h-4" /> Rouvrir temporairement (N jours)
          </button>
          {avantNouvelleSaison}
          <button onClick={newSeason} className="btn-accent w-full">
            <Sparkles className="w-4 h-4" /> Démarrer une nouvelle saison
          </button>
        </div>
      )}
      <AccesInscriptions db={db} onPersist={onPersist} onRefresh={onRefresh} adminEmail={adminEmail} adminCode={adminCode} readOnly={readOnly} peutInviter={peutInviter} />

      {!readOnly && (
        <details className="mt-6 rounded-xl border border-red-200 bg-red-50/50 p-3">
          <summary className="cursor-pointer text-sm font-semibold text-red-700">Zone dangereuse</summary>
          <p className="text-sm text-slate-600 mt-2">
            Vide complètement la liste des adhérents. Pour changer de saison, utilise plutôt « Démarrer une nouvelle saison ».
          </p>
          <button onClick={reset} className="btn-danger w-full mt-3">
            Réinitialiser les adhérents
          </button>
        </details>
      )}

      </>)}
      {onglet === "saison" && (<>
      {/* Gestion des archives */}
      {db.archives && db.archives.length > 0 && (
        <div className="mt-6 pt-5 border-t border-slate-200">
          <p className="text-xs uppercase tracking-widest text-slate-400 mb-3 flex flex-nowrap-keep items-center gap-1">
            <Archive className="w-3 h-3" /> Archives des saisons
          </p>
          <div className="space-y-2">
            {db.archives.map((archive, idx) => (
              <div key={`${archive.y1}-${archive.y2}-${idx}`} className="bg-slate-50 rounded-lg border border-slate-200 overflow-hidden">
                {editingArchiveIdx === idx ? (
                  <div className="p-3 space-y-2">
                    <p className="text-xs text-slate-500 font-medium">Modifier les années de la saison</p>
                    <div className="flex gap-2">
                      <input type="number" className="input !text-sm flex-1" value={editArchiveY1} onChange={(e) => setEditArchiveY1(Number(e.target.value))} placeholder="Année début" />
                      <input type="number" className="input !text-sm flex-1" value={editArchiveY2} onChange={(e) => setEditArchiveY2(Number(e.target.value))} placeholder="Année fin" />
                    </div>
                    <div className="flex gap-2">
                      <button onClick={() => saveArchiveEdit(idx)} className="btn-primary !px-3 !py-1.5 !text-xs flex-1">
                        <Check className="w-3.5 h-3.5" /> Enregistrer
                      </button>
                      <button onClick={() => setEditingArchiveIdx(null)} className="btn-ghost !px-3 !py-1.5 !text-xs">
                        <X className="w-3.5 h-3.5" /> Annuler
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between px-3 py-2.5">
                    <div>
                      <p className="text-sm font-semibold text-slate-700">Saison {archive.y1}–{archive.y2}</p>
                      <p className="text-xs text-slate-400">
                        {archive.membresCount} adhérents · {archive.config_tournois?.length ?? 0} tournoi{(archive.config_tournois?.length ?? 0) > 1 ? "s" : ""}
                        {(archive.reunionReports?.length ?? 0) > 0 && ` · ${archive.reunionReports?.length} compte-rendu${(archive.reunionReports?.length ?? 0) > 1 ? "s" : ""}`}
                      </p>
                    </div>
                    <div className="flex gap-1.5">
                      {(archive.config_tournois?.length ?? 0) > 0 && (
                        <button
                          onClick={() => restoreFromArchive(archive)}
                          className="btn-ghost !px-2 !py-1 !text-xs text-amber-700 border-amber-300 hover:bg-amber-50"
                          title="Remettre les tournois dans la saison active"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        onClick={() => setArchiveContentIdx(idx)}
                        className="btn-primary !px-2 !py-1 !text-xs !bg-gradient-to-r !from-sky-500 !to-blue-600"
                        title="Modifier le contenu (tournois, inscrits, compte-rendus)"
                      >
                        <ListChecks className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => startEditArchive(idx)} className="btn-primary !px-2 !py-1 !text-xs" title="Modifier les années">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button onClick={() => deleteArchive(idx)} className="btn-danger !px-2 !py-1 !text-xs" title="Supprimer l'archive entière">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-400 mt-2">
            <RotateCcw className="w-3 h-3 inline mr-1" />= remettre les tournois dans la saison active
          </p>
        </div>
      )}

      </>)}
      {onglet === "admins" && (<>
      {/* Accès admin via espace membre — visible uniquement par le super-admin */}
      {isSuperAdmin && <div className="mt-6 pt-5 border-t border-slate-200">
        <p className="text-xs uppercase tracking-widest text-slate-400 mb-1 flex flex-nowrap-keep items-center gap-1">
          <ShieldCheck className="w-3 h-3" /> Accès admin via espace adhérent
        </p>
        <p className="text-xs text-slate-400 mb-3">
          Ces emails peuvent accéder au panneau admin en se connectant avec leur code membre.
        </p>
        <div className="space-y-1.5 mb-3">
          {(db.adminEmails ?? []).length === 0 && (
            <p className="text-xs text-slate-300 italic">Aucun email admin configuré.</p>
          )}
          {(db.adminEmails ?? []).map((entry) => {
            const perms = entry.permissions ?? [];
            const isExpanded = expandedAdminEmail === entry.email;
            const permLabel = entry.readOnly
              ? "Lecture seule"
              : perms.length === 0
                ? "Accès complet"
                : `${perms.length}/${ADMIN_SECTIONS.length} sections`;
            return (
              <div key={entry.email} className="bg-slate-50 rounded-lg border border-slate-200 overflow-hidden">
                <div className="flex items-center justify-between px-3 py-2">
                  <span className="text-sm text-slate-700 truncate flex-1 min-w-0">{entry.email}</span>
                  <div className="flex items-center gap-1.5 ml-2 shrink-0">
                    <span className={`text-[12px] px-1.5 py-0.5 rounded font-semibold ${entry.readOnly ? "bg-amber-100 text-amber-600" : perms.length === 0 ? "bg-emerald-100 text-emerald-700" : "bg-blue-100 text-blue-700"}`}>
                      {permLabel}
                    </span>
                    <button
                      onClick={() => setExpandedAdminEmail(isExpanded ? null : entry.email)}
                      className="p-1 rounded text-slate-500 hover:bg-slate-200 transition"
                      title="Gérer les permissions"
                    >
                      <Settings className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={async () => {
                        const conf = prompt(`Tapez CONFIRMER pour retirer ${entry.email} des admins :`);
                        if (conf?.trim().toUpperCase() !== "CONFIRMER") { alert("Action annulée."); return; }
                        const newEmails = (db.adminEmails ?? []).filter((x) => x.email !== entry.email);
                        await onPersist({ ...db, adminEmails: newEmails });
                      }}
                      className="text-red-400 hover:text-red-600 transition"
                      title="Retirer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                {isExpanded && (
                  <div className="border-t border-slate-200 bg-white px-3 py-3 space-y-2">
                    {/* Rôles prédéfinis */}
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-widest">Role</p>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-1.5">
                      {ADMIN_ROLES.map((role) => {
                        const isActive = !entry.readOnly && role.permissions.every((p) => perms.includes(p));
                        return (
                          <button
                            key={role.key}
                            onClick={async () => {
                              let newPerms: string[];
                              if (isActive) {
                                // Retirer les permissions de ce rôle
                                newPerms = perms.filter((p) => !role.permissions.includes(p));
                              } else {
                                // Ajouter les permissions de ce rôle (sans doublons)
                                newPerms = [...new Set([...perms, ...role.permissions])];
                              }
                              const newEmails = (db.adminEmails ?? []).map((x) =>
                                x.email === entry.email ? { ...x, readOnly: false, permissions: newPerms } : x
                              );
                              await onPersist({ ...db, adminEmails: newEmails });
                            }}
                            className={`flex flex-col items-center gap-1 px-2 py-2 rounded-xl border-2 transition text-center text-xs ${
                              isActive ? "border-blue-500 bg-blue-50 text-blue-700 font-bold" : "border-slate-200 bg-white hover:border-slate-400 text-slate-600"
                            }`}
                          >
                            <span className="text-base">{role.emoji}</span>
                            <span className="font-semibold">{role.label}</span>
                            <span className="text-[12px] text-slate-400 font-normal">{role.permissions.length} sections</span>
                          </button>
                        );
                      })}
                    </div>

                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-widest mt-3">Sections autorisees</p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {ADMIN_SECTIONS.map((s) => {
                        const checked = !entry.readOnly && perms.includes(s.key);
                        return (
                          <label key={s.key} title={s.hint} className="flex flex-nowrap-keep items-center gap-2 cursor-pointer text-sm text-slate-700 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-200 hover:bg-slate-100 transition">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={async (e) => {
                                const newPerms = e.target.checked
                                  ? [...perms, s.key]
                                  : perms.filter((p) => p !== s.key);
                                const newEmails = (db.adminEmails ?? []).map((x) =>
                                  x.email === entry.email ? { ...x, readOnly: false, permissions: newPerms } : x
                                );
                                await onPersist({ ...db, adminEmails: newEmails });
                              }}
                              className="w-3.5 h-3.5 accent-blue-500 shrink-0"
                            />
                            <span>{s.emoji} {s.label}</span>
                          </label>
                        );
                      })}
                    </div>
                    <div className="flex gap-2 pt-1">
                      <button
                        onClick={async () => {
                          const newEmails = (db.adminEmails ?? []).map((x) =>
                            x.email === entry.email ? { ...x, readOnly: false, permissions: ADMIN_SECTIONS.map((s) => s.key) } : x
                          );
                          await onPersist({ ...db, adminEmails: newEmails });
                        }}
                        className="btn-ghost !px-3 !py-1 !text-xs"
                      >
                        Tout cocher
                      </button>
                      <button
                        onClick={async () => {
                          const newEmails = (db.adminEmails ?? []).map((x) =>
                            x.email === entry.email ? { ...x, readOnly: false, permissions: [] } : x
                          );
                          await onPersist({ ...db, adminEmails: newEmails });
                        }}
                        className="btn-ghost !px-3 !py-1 !text-xs"
                      >
                        Tout decocher
                      </button>
                      <button
                        onClick={async () => {
                          const newEmails = (db.adminEmails ?? []).map((x) =>
                            x.email === entry.email ? { ...x, readOnly: true, permissions: [] } : x
                          );
                          await onPersist({ ...db, adminEmails: newEmails });
                        }}
                        className="btn-ghost !px-3 !py-1 !text-xs text-amber-600 border-amber-300 hover:bg-amber-50"
                      >
                        <Lock className="w-3 h-3 mr-1" /> Lecture seule
                      </button>
                    </div>
                    <p className="text-xs text-slate-400">Choisis un role pour pre-remplir, puis ajuste les sections si besoin.</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="flex gap-2">
          <input
            className="input !text-sm flex-1"
            type="email"
            placeholder="email@exemple.fr"
            value={adminEmailInput}
            onChange={(e) => setAdminEmailInput(e.target.value)}
            onKeyDown={async (e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                const em = adminEmailInput.trim().toLowerCase();
                if (!em) return;
                const current = db.adminEmails ?? [];
                if (current.some((x) => x.email === em)) { alert("Cet email est déjà admin."); return; }
                const conf = prompt(`Tapez CONFIRMER pour donner l'accès admin à ${em} :`);
                if (conf?.trim().toUpperCase() !== "CONFIRMER") { alert("Action annulée."); return; }
                await onPersist({ ...db, adminEmails: [...current, { email: em, readOnly: false }] });
                setAdminEmailInput("");
              }
            }}
          />
          <button title="Ajouter"
            onClick={async () => {
              const em = adminEmailInput.trim().toLowerCase();
              if (!em) return;
              const current = db.adminEmails ?? [];
              if (current.some((x) => x.email === em)) { alert("Cet email est déjà admin."); return; }
              const conf = prompt(`Tapez CONFIRMER pour donner l'accès admin à ${em} :`);
              if (conf?.trim().toUpperCase() !== "CONFIRMER") { alert("Action annulée."); return; }
              await onPersist({ ...db, adminEmails: [...current, { email: em, readOnly: false }] });
              setAdminEmailInput("");
            }}
            className="btn-primary !px-3"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs text-slate-400 mt-1.5">
          Cliquez sur ⚙️ pour configurer les permissions de chaque admin.
        </p>
      </div>}

      {/* Codes admin indépendants (sans être adhérent) */}
      {isSuperAdmin && <div className="mt-6 pt-5 border-t border-slate-200">
        <p className="text-xs uppercase tracking-widest text-slate-400 mb-1 flex flex-nowrap-keep items-center gap-1">
          <KeyRound className="w-3 h-3" /> Codes admin (accès sans être adhérent)
        </p>
        <p className="text-xs text-slate-400 mb-3">
          Ces emails+codes donnent accès à l'admin via l'espace adhérent, même sans être inscrit.
        </p>
        <div className="space-y-1.5 mb-3">
          {(db.adminCredentials ?? []).length === 0 && (
            <p className="text-xs text-slate-300 italic">Aucun code admin configuré.</p>
          )}
          {(db.adminCredentials ?? []).map((cred) => {
            const perms = cred.permissions ?? [];
            const isExpanded = expandedAdminCred === cred.email;
            const permLabel = cred.readOnly
              ? "Lecture seule"
              : perms.length === 0
                ? "Accès complet"
                : `${perms.length}/${ADMIN_SECTIONS.length} sections`;
            return (
              <div key={cred.email} className="bg-amber-50 rounded-lg border border-amber-200 overflow-hidden">
                <div className="flex items-center justify-between px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-slate-700 truncate">{cred.email}</p>
                    <p className="text-xs text-slate-400">Code : {cred.code}</p>
                  </div>
                  <div className="flex items-center gap-1.5 ml-2 shrink-0">
                    <span className={`text-[12px] px-1.5 py-0.5 rounded font-semibold ${cred.readOnly ? "bg-amber-100 text-amber-600" : perms.length === 0 ? "bg-emerald-100 text-emerald-700" : "bg-blue-100 text-blue-700"}`}>
                      {permLabel}
                    </span>
                    <button
                      onClick={() => setExpandedAdminCred(isExpanded ? null : cred.email)}
                      className="p-1 rounded text-slate-500 hover:bg-amber-100 transition"
                      title="Gérer les permissions"
                    >
                      <Settings className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={async () => {
                        const conf = prompt(`Tapez CONFIRMER pour supprimer le code admin de ${cred.email} :`);
                        if (conf?.trim().toUpperCase() !== "CONFIRMER") { alert("Action annulée."); return; }
                        const newCreds = (db.adminCredentials ?? []).filter((c) => c.email !== cred.email);
                        await onPersist({ ...db, adminCredentials: newCreds });
                      }}
                      className="text-red-400 hover:text-red-600 transition"
                      title="Supprimer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                {isExpanded && (
                  <div className="border-t border-amber-200 bg-white px-3 py-3 space-y-2">
                    {/* Rôles prédéfinis */}
                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-widest">Role</p>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-1.5">
                      {ADMIN_ROLES.map((role) => {
                        const isActive = !cred.readOnly && role.permissions.every((p) => perms.includes(p));
                        return (
                          <button
                            key={role.key}
                            onClick={async () => {
                              let newPerms: string[];
                              if (isActive) {
                                newPerms = perms.filter((p) => !role.permissions.includes(p));
                              } else {
                                newPerms = [...new Set([...perms, ...role.permissions])];
                              }
                              const newCreds = (db.adminCredentials ?? []).map((c) =>
                                c.email === cred.email ? { ...c, readOnly: false, permissions: newPerms } : c
                              );
                              await onPersist({ ...db, adminCredentials: newCreds });
                            }}
                            className={`flex flex-col items-center gap-1 px-2 py-2 rounded-xl border-2 transition text-center text-xs ${
                              isActive ? "border-blue-500 bg-blue-50 text-blue-700 font-bold" : "border-slate-200 bg-white hover:border-slate-400 text-slate-600"
                            }`}
                          >
                            <span className="text-base">{role.emoji}</span>
                            <span className="font-semibold">{role.label}</span>
                            <span className="text-[12px] text-slate-400 font-normal">{role.permissions.length} sections</span>
                          </button>
                        );
                      })}
                    </div>

                    <p className="text-xs font-semibold text-slate-500 uppercase tracking-widest mt-3">Sections autorisees</p>
                    <div className="grid grid-cols-2 gap-1.5">
                      {ADMIN_SECTIONS.map((s) => {
                        const checked = !cred.readOnly && perms.includes(s.key);
                        return (
                          <label key={s.key} title={s.hint} className="flex flex-nowrap-keep items-center gap-2 cursor-pointer text-sm text-slate-700 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-200 hover:bg-slate-100 transition">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={async (e) => {
                                const newPerms = e.target.checked
                                  ? [...perms, s.key]
                                  : perms.filter((p) => p !== s.key);
                                const newCreds = (db.adminCredentials ?? []).map((c) =>
                                  c.email === cred.email ? { ...c, readOnly: false, permissions: newPerms } : c
                                );
                                await onPersist({ ...db, adminCredentials: newCreds });
                              }}
                              className="w-3.5 h-3.5 accent-blue-500 shrink-0"
                            />
                            <span>{s.emoji} {s.label}</span>
                          </label>
                        );
                      })}
                    </div>
                    <div className="flex gap-2 pt-1">
                      <button
                        onClick={async () => {
                          const newCreds = (db.adminCredentials ?? []).map((c) =>
                            c.email === cred.email ? { ...c, readOnly: false, permissions: ADMIN_SECTIONS.map((s) => s.key) } : c
                          );
                          await onPersist({ ...db, adminCredentials: newCreds });
                        }}
                        className="btn-ghost !px-3 !py-1 !text-xs"
                      >
                        Tout cocher
                      </button>
                      <button
                        onClick={async () => {
                          const newCreds = (db.adminCredentials ?? []).map((c) =>
                            c.email === cred.email ? { ...c, readOnly: false, permissions: [] } : c
                          );
                          await onPersist({ ...db, adminCredentials: newCreds });
                        }}
                        className="btn-ghost !px-3 !py-1 !text-xs"
                      >
                        Tout decocher
                      </button>
                      <button
                        onClick={async () => {
                          const newCreds = (db.adminCredentials ?? []).map((c) =>
                            c.email === cred.email ? { ...c, readOnly: true, permissions: [] } : c
                          );
                          await onPersist({ ...db, adminCredentials: newCreds });
                        }}
                        className="btn-ghost !px-3 !py-1 !text-xs text-amber-600 border-amber-300 hover:bg-amber-50"
                      >
                        <Lock className="w-3 h-3 mr-1" /> Lecture seule
                      </button>
                    </div>
                    <p className="text-xs text-slate-400">Choisis un role pour pre-remplir, puis ajuste les sections si besoin.</p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        <div className="flex gap-2">
          <input
            className="input !text-sm flex-1"
            type="email"
            placeholder="email@exemple.fr"
            value={credEmail}
            onChange={(e) => setCredEmail(e.target.value)}
          />
          <input
            className="input !text-sm w-24"
            type="text"
            placeholder="Mot de passe"
            title="10 caractères minimum"
            value={credCode}
            onChange={(e) => setCredCode(e.target.value)}
            maxLength={60}
          />
          <button title="Ajouter"
            onClick={async () => {
              const email = credEmail.trim().toLowerCase();
              const code = credCode.trim();
              if (!email || !code) { alert("Email et mot de passe requis."); return; }
              if (code.length < 10) { alert("Mot de passe admin : 10 caractères minimum."); return; }
              const current = db.adminCredentials ?? [];
              const newCreds = current.filter((c) => c.email !== email);
              await onPersist({ ...db, adminCredentials: [...newCreds, { email, code, readOnly: credReadOnly }] });
              setCredEmail(""); setCredCode(""); setCredReadOnly(false);
            }}
            className="btn-primary !px-3"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
        <label className="flex flex-nowrap-keep items-center gap-2 text-xs text-slate-600 cursor-pointer mt-1">
          <input
            type="checkbox"
            checked={credReadOnly}
            onChange={(e) => setCredReadOnly(e.target.checked)}
            className="w-3.5 h-3.5"
          />
          Lecture seule (voit l'admin mais ne peut pas modifier)
        </label>
      </div>}

      </>)}
      {onglet === "mails" && (<>
      {/* Emails recevant les messages du formulaire de contact — visible uniquement par les super-admins */}
      {isSuperAdmin && <div className="mt-6 pt-5 border-t border-slate-200">
        <p className="text-xs uppercase tracking-widest text-slate-400 mb-1 flex flex-nowrap-keep items-center gap-1">
          <Mail className="w-3 h-3" /> Emails de contact
        </p>
        <p className="text-xs text-slate-400 mb-3">
          Ces emails reçoivent les messages envoyés via le formulaire de contact du site.
        </p>
        <div className="space-y-1.5 mb-3">
          {(db.contactEmails ?? []).length === 0 && (
            <p className="text-xs text-slate-300 italic">Aucun email configuré (emails par défaut utilisés).</p>
          )}
          {(db.contactEmails ?? []).map((email) => (
            <div key={email} className="flex items-center justify-between bg-slate-50 rounded-lg px-3 py-2 border border-slate-200">
              <span className="text-sm text-slate-700">{email}</span>
              <button
                onClick={async () => {
                  const newEmails = (db.contactEmails ?? []).filter((e) => e !== email);
                  await onPersist({ ...db, contactEmails: newEmails });
                }}
                className="text-red-400 hover:text-red-600 transition"
                title="Retirer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          <input
            className="input !text-sm flex-1"
            type="email"
            placeholder="email@exemple.fr"
            value={contactEmailInput}
            onChange={(e) => setContactEmailInput(e.target.value)}
            onKeyDown={async (e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                const email = contactEmailInput.trim().toLowerCase();
                if (!email) return;
                const current = db.contactEmails ?? [];
                if (current.includes(email)) return;
                await onPersist({ ...db, contactEmails: [...current, email] });
                setContactEmailInput("");
              }
            }}
          />
          <button title="Ajouter"
            onClick={async () => {
              const email = contactEmailInput.trim().toLowerCase();
              if (!email) return;
              const current = db.contactEmails ?? [];
              if (current.includes(email)) return;
              await onPersist({ ...db, contactEmails: [...current, email] });
              setContactEmailInput("");
            }}
            className="btn-primary !px-3"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      </div>}

      </>)}
      {/* Enregistre les champs des onglets (saison, signature, Smash…) */}
      {!readOnly && (
        <div className="mt-6 pt-4 border-t border-trait">
          <button onClick={update} className="btn-primary w-full">
            <RefreshCw className="w-4 h-4" /> Mettre à jour les paramètres
          </button>
        </div>
      )}

      {/* Modal d'édition complète d'une archive */}
      {archiveContentIdx !== null && (
        <ArchiveEditModal
          db={db}
          archiveIdx={archiveContentIdx}
          onPersist={onPersist}
          onClose={() => setArchiveContentIdx(null)}
        />
      )}
    </div>
  );
}

// 👁️ Composant : toggles de visibilité de chaque section publique
function SectionVisibilityToggles({
  db,
  onPersist,
  onRefresh,
  adminEmail,
  adminCode,
  readOnly,
}: {
  db: DB;
  onPersist: (db: DB) => Promise<void>;
  onRefresh?: () => Promise<void>;
  adminEmail?: string;
  adminCode?: string;
  readOnly?: boolean;
}) {
  const [majEnCours, setMajEnCours] = useState(false);
  const [majMessage, setMajMessage] = useState("");
  async function majClassement() {
    if (readOnly || !adminEmail || !adminCode || majEnCours) return;
    setMajEnCours(true);
    setMajMessage("");
    const r = await adminClassementBwfMaj(adminEmail, adminCode);
    setMajEnCours(false);
    if (!r.ok) { setMajMessage("❌ " + (r.reason || "Mise à jour impossible.")); return; }
    const alertes = (r.rapport ?? []).length ? " ⚠️ À noter : " + (r.rapport ?? []).join(" ; ") + "." : "";
    setMajMessage(
      (r.change ? "✅ Mis à jour : " + r.disciplines + " discipline(s), " + r.tournois + " tournoi(s), " + r.photos + " photo(s)." : "✅ Déjà à jour : Wikipédia n'a rien de plus récent.") + alertes,
    );
    await onRefresh?.();
  }
  const cb = db.classementBwf;
  const datesCb = Object.values(cb?.disciplines ?? {}).map((x) => x?.date).filter((x): x is string => !!x).sort();
  const sections: { key: keyof NonNullable<DB["sectionsVisible"]>; label: string; emoji: string; description?: string }[] = [
    { key: "presentation", label: "Présentation", emoji: "🏸", description: "« Qui sommes-nous »" },
    { key: "actualites", label: "Actualités", emoji: "📰", description: "Carrousel d'actus" },
    { key: "tournois", label: "Tournois", emoji: "🏆", description: "À venir + passés" },
    { key: "agenda", label: "Agenda", emoji: "📅", description: "Calendrier des dates du club" },
    { key: "questions", label: "Questions au bureau", emoji: "❓", description: "Les adhérents posent leurs questions (espace adhérent)" },
    { key: "horaires", label: "Horaires", emoji: "🕐", description: "Créneaux & tarifs" },
    { key: "palmares", label: "Palmarès", emoji: "🥇", description: "Résultats tournois extérieurs" },
    { key: "rules", label: "Règlement", emoji: "📜", description: "Texte + PDF" },
    { key: "inscription", label: "Inscription", emoji: "📝", description: "Formulaire public d'inscription" },
    { key: "classementBwf", label: "Classement mondial", emoji: "🌍", description: "Podiums BWF + tournois (mis à jour tout seuls)" },
  ];
  const visibility = db.sectionsVisible ?? {};

  async function toggle(key: keyof NonNullable<DB["sectionsVisible"]>) {
    if (readOnly) return;
    const current = visibility[key] !== false; // par défaut visible
    const next = { ...visibility, [key]: !current };
    await onPersist({ ...db, sectionsVisible: next });
  }

  const hiddenCount = sections.filter((s) => visibility[s.key] === false).length;

  return (
    <div className="mb-4 mt-4 bg-slate-50 border border-slate-200 rounded-xl p-3">
      <p className="text-xs uppercase tracking-widest text-slate-500 font-semibold mb-2 flex items-center gap-1">
        👁️ Visibilité des sections du site public
        {hiddenCount > 0 && (
          <span className="ml-1 normal-case font-bold text-amber-600">
            ({hiddenCount} masquée{hiddenCount > 1 ? "s" : ""})
          </span>
        )}
      </p>
      <p className="text-xs text-slate-400 mb-3">
        Désactive une section pour la cacher complètement du site public (utile pour retirer
        temporairement les actus, les tournois passés, etc.). Les adhérents connectés sont aussi
        impactés.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {sections.map((s) => {
          const visible = visibility[s.key] !== false;
          return (
            <button
              key={s.key}
              onClick={() => toggle(s.key)}
              disabled={readOnly}
              className={`flex flex-nowrap-keep items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm font-medium border transition ${
                visible
                  ? "bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100"
                  : "bg-slate-100 border-slate-300 text-slate-500 hover:bg-slate-200"
              }`}
            >
              <span className="flex flex-nowrap-keep items-center gap-2 min-w-0 text-left">
                <span className="shrink-0">{s.emoji}</span>
                <span className="min-w-0">
                  <span className="block truncate">{s.label}</span>
                  {s.description && <span className="block text-[12px] opacity-70 truncate">{s.description}</span>}
                </span>
              </span>
              <span className={`relative inline-block w-9 h-5 rounded-full transition-colors shrink-0 ${visible ? "bg-emerald-500" : "bg-slate-400"}`}>
                <span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${visible ? "translate-x-4" : ""}`} />
              </span>
            </button>
          );
        })}
      </div>
      {/* 🌍 Classement mondial : mise à jour automatique chaque jour, bouton pour forcer tout de suite */}
      <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
        <p className="text-sm font-semibold text-slate-700">🌍 Classement mondial</p>
        <p className="text-xs text-slate-500 mt-0.5">
          Se met à jour tout seul chaque jour (source : Wikipédia). {cb
            ? "Classements du " + datesCb[0] + (datesCb.length > 1 && datesCb[datesCb.length - 1] !== datesCb[0] ? " au " + datesCb[datesCb.length - 1] : "") + " · " + (cb.calendrier ?? []).length + " tournois."
            : "Rien n'a encore été chargé : clique sur le bouton pour la première mise à jour."}
        </p>
        <button
          onClick={majClassement}
          disabled={readOnly || majEnCours}
          className="mt-2 inline-flex items-center gap-2 rounded-lg bg-fort text-white text-sm font-semibold px-3 py-2 hover:bg-fort disabled:opacity-50 transition"
        >
          <RefreshCw className={"w-4 h-4 " + (majEnCours ? "animate-spin" : "")} />
          {majEnCours ? "Mise à jour en cours…" : "Mettre à jour maintenant"}
        </button>
        {majMessage && <p className="text-xs text-slate-600 mt-2" role="status">{majMessage}</p>}
        <p className="text-[12.5px] text-slate-400 mt-2">Pour cacher cette partie du site : désactive « Classement mondial » dans la grille ci-dessus. Rien n'est supprimé, tu peux la réactiver quand tu veux.</p>
      </div>
    </div>
  );
}

// ⚙️ Configuration du club (prix, horaires, salle, etc.)
function ClubConfigSection({
  db,
  onPersist,
  readOnly,
}: {
  db: DB;
  onPersist: (db: DB) => Promise<void>;
  readOnly?: boolean;
}) {
  const config = db.clubConfig ?? {};
  const [prixAdulte, setPrixAdulte] = useState(config.prixAdulte ?? 50);
  const [prixEtudiant, setPrixEtudiant] = useState(config.prixEtudiant ?? 30);
  const [salleName, setSalleName] = useState(config.salleName ?? "Salle Paul Vatine");
  const [salleAdresse, setSalleAdresse] = useState(config.salleAdresse ?? "30bis Rue Georges Boissaye du Bocage, 76310 Sainte-Adresse");
  const [foundedYear, setFoundedYear] = useState(config.foundedYear ?? 2022);
  const [horaires, setHoraires] = useState<ScheduleSlot[]>(
    config.horaires && config.horaires.length > 0 ? config.horaires : DEFAULT_HORAIRES
  );
  const [helloassoPage, setHelloassoPage] = useState(config.helloassoUrls?.page ?? "");
  const [helloassoMixte, setHelloassoMixte] = useState(config.helloassoUrls?.mixte ?? "");
  const [helloassoAdulte, setHelloassoAdulte] = useState(config.helloassoUrls?.adulte ?? "");
  const [helloassoEtudiant, setHelloassoEtudiant] = useState(config.helloassoUrls?.etudiant ?? "");
  const [helloassoRemise, setHelloassoRemise] = useState(config.helloassoUrls?.remise ?? "");
  const [prixRemise, setPrixRemise] = useState<number | "">(config.prixRemise ?? "");
  const [expanded, setExpanded] = useState(false);

  function updateSlot(idx: number, field: "jour" | "heure", value: string) {
    setHoraires((prev) => prev.map((s, i) => (i === idx ? { ...s, [field]: value } : s)));
  }

  function addSlot() {
    setHoraires((prev) => [...prev, { jour: "", heure: "" }]);
  }

  function removeSlot(idx: number) {
    setHoraires((prev) => prev.filter((_, i) => i !== idx));
  }

  async function save() {
    // Un champ effacé vaut 0 : l'adhésion deviendrait gratuite sur le site et dans les mails
    if (!(prixAdulte > 0) || !(prixEtudiant > 0) || (prixRemise !== "" && !(prixRemise > 0))) { alert("Tarif à vérifier : un tarif doit être plus grand que 0 €."); return; }
    const lienFaux = [helloassoPage, helloassoMixte, helloassoAdulte, helloassoEtudiant, helloassoRemise].map((l) => l.trim()).find((l) => l && !/^https:\/\/[^\s]+\.[^\s]+$/.test(l));
    if (lienFaux) { alert(`Lien HelloAsso à vérifier : « ${lienFaux} »\n\nIl doit commencer par https://`); return; }
    const newConfig: ClubConfig = {
      prixAdulte,
      prixEtudiant,
      prixRemise: prixRemise === "" ? undefined : prixRemise,
      salleName: salleName.trim() || undefined,
      salleAdresse: salleAdresse.trim() || undefined,
      foundedYear,
      horaires: horaires.filter((s) => s.jour.trim() && s.heure.trim()),
      helloassoUrls:
        helloassoPage.trim() || helloassoMixte.trim() || helloassoAdulte.trim() || helloassoEtudiant.trim() || helloassoRemise.trim()
          ? {
              page: helloassoPage.trim() || undefined,
              mixte: helloassoMixte.trim() || undefined,
              adulte: helloassoAdulte.trim() || undefined,
              etudiant: helloassoEtudiant.trim() || undefined,
              remise: helloassoRemise.trim() || undefined,
            }
          : undefined,
    };
    await onPersist({ ...db, clubConfig: newConfig });
    alert("Configuration du club mise à jour !");
  }

  return (
    <div className="mb-4 mt-4 bg-blue-50 border border-blue-200 rounded-xl p-3">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex flex-nowrap-keep items-center justify-between"
      >
        <p className="text-xs uppercase tracking-widest text-blue-700 font-semibold flex flex-nowrap-keep items-center gap-1">
          <Building2 className="w-3 h-3" /> Configuration du club — tarifs, liens HelloAsso, horaires, salle
        </p>
        <ChevronDown className={`w-4 h-4 text-blue-500 transition-transform ${expanded ? "rotate-180" : ""}`} />
      </button>

      {expanded && (
        <div className="mt-3 space-y-4">
          {/* Prix */}
          <div>
            <p className="text-xs font-semibold text-slate-600 uppercase tracking-widest mb-2">Tarifs</p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-slate-500 mb-1 block">Adulte</label>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    className="input flex-1"
                    value={prixAdulte}
                    min={0}
                    onChange={(e) => setPrixAdulte(Number(e.target.value))}
                    disabled={readOnly}
                  />
                  <span className="text-slate-400 text-sm">&euro;</span>
                </div>
              </div>
              <div>
                <label className="text-xs text-slate-500 mb-1 block">Etudiant</label>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    className="input flex-1"
                    value={prixEtudiant}
                    min={0}
                    onChange={(e) => setPrixEtudiant(Number(e.target.value))}
                    disabled={readOnly}
                  />
                  <span className="text-slate-400 text-sm">&euro;</span>
                </div>
              </div>
              <div className="col-span-full">
                <label className="text-xs text-slate-500 mb-1 block">💶 Adulte remisé (sur accord du bureau, jamais affiché sur le site)</label>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    className="input flex-1"
                    value={prixRemise}
                    min={0}
                    placeholder={`Vide = prix étudiant (${prixEtudiant} €)`}
                    onChange={(e) => setPrixRemise(e.target.value === "" ? "" : Number(e.target.value))}
                    disabled={readOnly}
                  />
                  <span className="text-slate-400 text-sm">&euro;</span>
                </div>
              </div>
            </div>
          </div>

          {/* Horaires */}
          <div>
            <p className="text-xs font-semibold text-slate-600 uppercase tracking-widest mb-2">
              Horaires d&apos;entrainement ({horaires.length} {horaires.length > 1 ? "créneaux" : "créneau"})
            </p>
            <div className="space-y-2">
              {horaires.map((slot, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    className="input flex-1"
                    placeholder="Jour (ex: Lundi)"
                    value={slot.jour}
                    onChange={(e) => updateSlot(idx, "jour", e.target.value)}
                    disabled={readOnly}
                  />
                  <input
                    type="text"
                    className="input flex-1"
                    placeholder="Horaire (ex: 18h30 → 22h)"
                    value={slot.heure}
                    onChange={(e) => updateSlot(idx, "heure", e.target.value)}
                    disabled={readOnly}
                  />
                  {!readOnly && horaires.length > 1 && (
                    <button
                      onClick={() => removeSlot(idx)}
                      className="text-red-400 hover:text-red-600 transition shrink-0"
                      title="Supprimer ce créneau"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {!readOnly && (
              <button
                onClick={addSlot}
                className="mt-2 text-xs text-blue-600 hover:text-blue-800 flex flex-nowrap-keep items-center gap-1 transition"
              >
                <Plus className="w-3 h-3" /> Ajouter un créneau
              </button>
            )}
            <p className="text-xs text-slate-400 mt-1">Le nombre de créneaux s&apos;affiche automatiquement sur le site.</p>
          </div>

          {/* Salle */}
          <div>
            <p className="text-xs font-semibold text-slate-600 uppercase tracking-widest mb-2">Lieu d&apos;entrainement</p>
            <input
              type="text"
              className="input w-full mb-2"
              placeholder="Nom de la salle"
              value={salleName}
              onChange={(e) => setSalleName(e.target.value)}
              disabled={readOnly}
            />
            <input
              type="text"
              className="input w-full"
              placeholder="Adresse complète"
              value={salleAdresse}
              onChange={(e) => setSalleAdresse(e.target.value)}
              disabled={readOnly}
            />
          </div>

          {/* Année de fondation */}
          <div>
            <p className="text-xs font-semibold text-slate-600 uppercase tracking-widest mb-2">Année de fondation</p>
            <input
              type="number"
              className="input w-32"
              value={foundedYear}
              min={2000}
              max={2099}
              onChange={(e) => setFoundedYear(Number(e.target.value))}
              disabled={readOnly}
            />
            <p className="text-xs text-slate-400 mt-1">Sert a calculer le nombre d&apos;années d&apos;existence affiche sur le site.</p>
          </div>

          {/* Liens HelloAsso */}
          <div>
            <p className="text-xs font-semibold text-slate-600 uppercase tracking-widest mb-2">Liens HelloAsso (optionnel)</p>
            <p className="text-xs text-slate-400 mb-2">
              Laissez vide pour utiliser les liens par défaut. Modifiez si vous créez de nouveaux événements HelloAsso.
            </p>
            <div className="space-y-2">
              <div>
                <label className="text-xs text-slate-500 mb-0.5 block">Page principale de l&apos;asso</label>
                <input
                  type="url"
                  className="input w-full !text-xs"
                  placeholder="https://www.helloasso.com/associations/..."
                  value={helloassoPage}
                  onChange={(e) => setHelloassoPage(e.target.value)}
                  disabled={readOnly}
                />
              </div>
              <div>
                <label className="text-xs text-slate-500 mb-0.5 block">Mixte (adulte + étudiant)</label>
                <input
                  type="url"
                  className="input w-full !text-xs"
                  placeholder="https://www.helloasso.com/..."
                  value={helloassoMixte}
                  onChange={(e) => setHelloassoMixte(e.target.value)}
                  disabled={readOnly}
                />
              </div>
              <div>
                <label className="text-xs text-slate-500 mb-0.5 block">Adulte seul</label>
                <input
                  type="url"
                  className="input w-full !text-xs"
                  placeholder="https://www.helloasso.com/..."
                  value={helloassoAdulte}
                  onChange={(e) => setHelloassoAdulte(e.target.value)}
                  disabled={readOnly}
                />
              </div>
              <div>
                <label className="text-xs text-slate-500 mb-0.5 block">Étudiant seul</label>
                <input
                  type="url"
                  className="input w-full !text-xs"
                  placeholder="https://www.helloasso.com/..."
                  value={helloassoEtudiant}
                  onChange={(e) => setHelloassoEtudiant(e.target.value)}
                  disabled={readOnly}
                />
              </div>
              <div>
                <label className="text-xs text-slate-500 mb-0.5 block">💶 Adulte remisé (envoyé dans le mail d&apos;accord du bureau)</label>
                <input
                  type="url"
                  className="input w-full !text-xs"
                  placeholder="Vide = même lien que « Étudiant seul »"
                  value={helloassoRemise}
                  onChange={(e) => setHelloassoRemise(e.target.value)}
                  disabled={readOnly}
                />
              </div>
            </div>
          </div>

          {!readOnly && (
            <button onClick={save} className="btn-accent w-full">
              <Check className="w-4 h-4" /> Enregistrer la configuration
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// 💳 Sous-composant : upload du RIB (PDF) pour les mails de rappel virement
function RibUploadField({
  db,
  onPersist,
  readOnly,
  adminEmail,
  adminCode,
}: {
  db: DB;
  onPersist: (db: DB) => Promise<void>;
  readOnly?: boolean;
  adminEmail?: string;
  adminCode?: string;
}) {
  const [uploading, setUploading] = useState(false);

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== "application/pdf") {
      alert("Format PDF uniquement.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      alert("Le fichier ne doit pas dépasser 5 Mo.");
      return;
    }
    setUploading(true);
    try {
      if (adminEmail && adminCode) {
        // Upload via Edge Function (admin via membre)
        const arrayBuffer = await file.arrayBuffer();
        const bytes = new Uint8Array(arrayBuffer);
        let binary = "";
        for (let i = 0; i < bytes.length; i += 8192) {
          const chunk = bytes.subarray(i, i + 8192);
          binary += String.fromCharCode.apply(null, Array.from(chunk));
        }
        const base64 = btoa(binary);
        const res = await fetch(EDGE_FUNCTION_URL, {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
          body: corpsDemande({
            action: "upload_image",
            email: adminEmail,
            code: adminCode,
            fileData: base64,
            fileName: file.name.replace(/[^a-zA-Z0-9._-]/g, "_"),
            contentType: "application/pdf",
            bucket: REPORTS_BUCKET,
            pathPrefix: "rib/",
          }),
        });
        const result = await res.json();
        if (!result.ok) {
          alert("Erreur upload : " + (result.reason || "Inconnue"));
          return;
        }
        await onPersist({ ...db, ribPdfUrl: result.url, ribPdfPath: result.path, ribPdfName: file.name });
      } else {
        // Upload direct (admin Supabase Auth)
        const path = `rib/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
        const { error } = await supabaseClient.storage
          .from(REPORTS_BUCKET)
          .upload(path, file, { upsert: false, contentType: "application/pdf" });
        if (error) {
          alert("Erreur upload : " + error.message);
          return;
        }
        const { data } = supabaseClient.storage.from(REPORTS_BUCKET).getPublicUrl(path);
        await onPersist({ ...db, ribPdfUrl: data.publicUrl, ribPdfPath: path, ribPdfName: file.name });
      }
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  }

  async function removeRib() {
    if (readOnly) return;
    if (!confirm("Supprimer le RIB enregistré ?")) return;
    // Best-effort suppression du storage si admin Supabase direct
    if (db.ribPdfPath && !adminEmail) {
      await supabaseClient.storage.from(REPORTS_BUCKET).remove([db.ribPdfPath]).catch(() => {});
    }
    await onPersist({ ...db, ribPdfUrl: undefined, ribPdfPath: undefined, ribPdfName: undefined });
  }

  return (
    <div className="mb-3">
      <label className="text-xs uppercase tracking-widest text-slate-400 mb-1 flex items-center gap-1">
        💳 RIB de l&apos;association (PDF)
      </label>
      {db.ribPdfUrl ? (
        <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-2.5 flex flex-nowrap-keep items-center gap-2">
          <FileText className="w-4 h-4 text-emerald-600 shrink-0" />
          <a href={db.ribPdfUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-emerald-700 hover:text-emerald-900 truncate flex-1 font-medium">
            {db.ribPdfName || "RIB enregistré"}
          </a>
          {!readOnly && (
            <button onClick={removeRib} className="text-red-400 hover:text-red-600 shrink-0" title="Supprimer le RIB">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ) : (
        <label className="inline-flex items-center gap-2 bg-white border-2 border-dashed border-slate-300 hover:border-slate-500 text-slate-700 hover:text-slate-900 text-xs font-medium px-3 py-2 rounded-lg cursor-pointer transition w-full justify-center">
          <Upload className="w-3.5 h-3.5" />
          {uploading ? "Upload en cours..." : "Importer le RIB de l'association (PDF, max 5 Mo)"}
          <input type="file" accept="application/pdf" onChange={handleUpload} className="hidden" disabled={uploading || readOnly} />
        </label>
      )}
      <p className="text-xs text-slate-400 mt-1">
        Joint automatiquement aux mails « Rappel virement » envoyés depuis la fiche des adhérents non-payés ayant choisi le virement.
      </p>
    </div>
  );
}

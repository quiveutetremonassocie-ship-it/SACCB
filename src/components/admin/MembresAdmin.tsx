"use client";

import { useMemo, useState } from "react";
import { Pencil, Trash2, Receipt, Mail, Search, Users, CheckCircle2, Clock, Send, Bell, BellOff, UserPlus, X, Camera, CameraOff, KeyRound, AlarmClock, Landmark } from "lucide-react";
import { DB, Membre, FormerMember, remiseSaison } from "@/lib/types";
import { adminRemiseDecision, adminSendConfirmation, adminSendWelcome, adminResetMemberCode, adminSendPaymentReminder, adminSendVirementReminder, adminFactureFile } from "@/lib/db";
import { DemandesInscription } from "./DemandesInscription";
import { telechargerTableurAdherents } from "@/lib/pdfAdmin";
import { premierDuMois } from "@/lib/premierDuMois";

export default function MembresAdmin({
  db,
  onPersist,
  onEdit,
  onRecu,
  onRefresh,
  adminEmail,
  adminCode,
  readOnly,
  ligne,
}: {
  ligne?: string; // 🎯 adhérent d'une notification : sa fiche s'ouvre toute seule
  db: DB;
  onRefresh: () => Promise<void>;
  onPersist: (db: DB) => Promise<void>;
  onEdit: (m: Membre) => void;
  onRecu: (m: Membre) => void;
  adminEmail?: string;
  adminCode?: string;
  readOnly?: boolean;
}) {
  const [autoSendEmail, setAutoSendEmail] = useState(true);
  const [search, setSearch] = useState("");
  const [filterNoPhoto, setFilterNoPhoto] = useState(false);
  const [filterType, setFilterType] = useState<"all" | "Adulte" | "Etudiant">("all");
  const [filterPayment, setFilterPayment] = useState<"all" | "virement" | "online" | "virement_unpaid">("all");
  const [sendingEmail, setSendingEmail] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);
  const [addForm, setAddForm] = useState({
    nom: "", email: "", tel: "", type: "Adulte" as "Adulte" | "Etudiant",
    paymentMethod: "virement" as "online" | "virement", code: "", ok: false,
    sendWelcome: true,
  });
  const [addLoading, setAddLoading] = useState(false);

  function genCode() {
    return String(Math.floor(1000 + Math.random() * 9000));
  }

  function openAddForm() {
    setAddForm({
      nom: "", email: "", tel: "", type: "Adulte", paymentMethod: "virement",
      code: genCode(), ok: true, sendWelcome: true,
    });
    setShowAddForm(true);
  }

  const noPhotoCount = db.membres.filter((m) => m.photoConsent !== true).length;
  const adultesCount = db.membres.filter((m) => m.type === "Adulte").length;
  const etudiantsCount = db.membres.filter((m) => m.type === "Etudiant").length;
  const virementCount = db.membres.filter((m) => m.paymentMethod === "virement").length;
  const virementUnpaidCount = db.membres.filter((m) => m.paymentMethod === "virement" && !m.ok).length;

  // 🎓 Justificatif étudiant : affichage (lien temporaire) ou alerte s'il manque pour la saison
  const saisonKey = `${db.y1}-${db.y2}`;
  async function viewJustificatif(m: Membre) {
    if (!m.justificatif || !adminEmail || !adminCode) return;
    const r = await adminFactureFile(adminEmail, adminCode, "url", m.justificatif.path, "justificatifs");
    if (r.ok && r.url) window.open(r.url, "_blank");
    else alert("Impossible d'ouvrir le justificatif : " + (r.reason || "erreur"));
  }
  // 🗑 Supprimer un justificatif (mauvais document, envoyé par erreur…) : fichier + mention sur la fiche
  async function supprimerJustificatif(m: Membre) {
    if (!m.justificatif) return;
    if (!confirm(`Supprimer le justificatif de scolarité de ${m.nom} ?

Le fichier est effacé et l'adhérent devra en renvoyer un depuis son espace.`)) return;
    if (adminEmail && adminCode) {
      const r = await adminFactureFile(adminEmail, adminCode, "delete", m.justificatif.path, "justificatifs");
      if (!r.ok && !confirm(`Le fichier n'a pas pu être effacé (${r.reason || "erreur"}). Retirer quand même le justificatif de la fiche ?`)) return;
    }
    await onPersist({ ...db, membres: db.membres.map((x) => (x.id === m.id ? { ...x, justificatif: undefined } : x)) });
  }
  function JustifBadge({ m }: { m: Membre }) {
    if (m.type !== "Etudiant") return null;
    if (m.justificatif && m.justificatif.saison === saisonKey) {
      return (
        <button onClick={() => viewJustificatif(m)} className="text-[12px] text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-1.5 py-0.5 rounded" title="Justificatif fourni — cliquer pour l'ouvrir">
          ✅ Justif. fourni le {new Date(m.justificatif.uploadedAt).toLocaleDateString("fr-FR")} · voir
        </button>
      );
    }
    if (m.justificatif) {
      // Justificatif d'une ancienne saison : on peut quand même le voir ou le supprimer
      return (
        <span className="text-[12px] text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded">
          ⚠️ Justif. d'une ancienne saison · <button onClick={() => viewJustificatif(m)} className="underline">voir</button>
        </span>
      );
    }
    return <span className="text-[12px] text-red-600 bg-red-50 px-1.5 py-0.5 rounded" title="Pas de justificatif de scolarité pour cette saison">⚠️ Justif. manquant</span>;
  }

  // 💶 Demandes de tarif adulte remisé (saison en cours) : le bureau accepte ou refuse, un mail part à l'adhérent
  const demandesRemise = db.membres.filter((m) => remiseSaison(db, m)?.statut === "demandee");
  const [decisionEnCours, setDecisionEnCours] = useState<string | null>(null);
  async function deciderRemise(m: Membre, accepter: boolean) {
    if (!adminEmail || !adminCode) { alert("Reconnecte-toi à l'admin pour répondre à cette demande."); return; }
    if (!confirm(`${accepter ? "Accepter" : "Refuser"} le tarif adulte remisé pour ${m.nom} ?\n\nUn mail sera envoyé à ${m.email} ${accepter ? "avec le lien pour payer." : "pour lui demander de choisir Adulte ou Étudiant."}`)) return;
    setDecisionEnCours(m.id);
    const r = await adminRemiseDecision(adminEmail, adminCode, m.id, accepter);
    setDecisionEnCours(null);
    if (!r.ok) { alert("Erreur : " + (r.reason || "inconnue")); return; }
    const remise = { ...m.remise!, statut: accepter ? ("acceptee" as const) : ("refusee" as const), decideLe: new Date().toISOString(), par: adminEmail };
    await onPersist({ ...db, membres: db.membres.map((x) => (x.id === m.id ? { ...x, type: "Adulte", remise } : x)) });
    alert(r.mailEnvoye ? `✅ Réponse envoyée par mail à ${m.email}.` : "Décision enregistrée, mais le mail n'a pas pu partir (vérifie l'historique des mails).");
  }
  // ⚠️ Paiement HelloAsso à vérifier (montant trop faible ou autre formulaire que l'adhésion)
  function PaiementAlerteBadge({ m }: { m: Membre }) {
    const p = m.paiementAlerte;
    if (!p) return null;
    const texte = p.motif === "montant" ? `⚠️ a payé ${p.recu ?? "?"} € au lieu de ${p.attendu} €` : `⚠️ payé via un autre formulaire HelloAsso`;
    return <span className="block text-[12px] font-bold text-red-600" title={`Paiement HelloAsso à vérifier (le ${new Date(p.le).toLocaleDateString("fr-FR")})${p.formulaire ? " — formulaire : " + p.formulaire : ""}`}>{texte}</span>;
  }
  function RemiseBadge({ m }: { m: Membre }) {
    const r = remiseSaison(db, m);
    if (!r) return null;
    if (r.statut === "acceptee") return <span className="block text-[12px] font-semibold text-emerald-700" title={`Accepté le ${r.decideLe ? new Date(r.decideLe).toLocaleDateString("fr-FR") : "?"}${r.par ? " par " + r.par : ""}`}>💶 Adulte remisé</span>;
    if (r.statut === "demandee") return <span className="block text-[12px] font-semibold text-amber-700">⏳ remise demandée</span>;
    return <span className="block text-[12px] text-slate-400">remise refusée</span>;
  }

  // 👀 Dernières visites sur l'espace adhérent (le serveur ne les envoie qu'au propriétaire du site)
  const avecVisites = db.membres.some((m) => m.vuLe);
  const [filtreVisite, setFiltreVisite] = useState<"" | "jamais">("");
  const joursDepuis = (j?: string) => (j ? Math.floor((Date.now() - new Date(j + "T12:00:00").getTime()) / 86_400_000) : Infinity);
  const visites = {
    semaine: db.membres.filter((m) => joursDepuis(m.vuLe) < 7).length,
    mois: db.membres.filter((m) => joursDepuis(m.vuLe) < 30).length,
    jamais: db.membres.filter((m) => !m.vuLe).length,
  };
  function VisiteBadge({ m }: { m: Membre }) {
    if (!avecVisites) return null;
    const n = joursDepuis(m.vuLe);
    const texte = !m.vuLe ? "pas venu depuis le 2 nov. 2026 (début du suivi)" : n === 0 ? "vu aujourd'hui" : n === 1 ? "vu hier" : "vu le " + premierDuMois(new Date(m.vuLe + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "short" }));
    return <span className={`block text-[12px] ${!m.vuLe ? "text-orange-500" : "text-slate-400"}`} title="Dernière visite sur l'espace adhérent (visible par toi seul)">👀 {texte}</span>;
  }

  // ✏️ Informations changées par les adhérents depuis leur espace : restent affichées toute la saison
  // (effacées au passage à la saison suivante, quand chacun se réinscrit)
  const changementsRecents = db.membres
    .filter((m) => m.coordonneesModifiees?.length)
    .sort((a, b) => b.coordonneesModifiees![0].at.localeCompare(a.coordonneesModifiees![0].at));
  const jourFr = (iso: string) => premierDuMois(new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }));
  const nomChamp = { email: "mail", tel: "téléphone", type: "catégorie", nom: "nom" } as const;
  function ModifBadge({ m, champ }: { m: Membre; champ: "email" | "tel" | "type" | "nom" }) {
    const h = (m.coordonneesModifiees || []).filter((c) => c.champ === champ);
    if (!h.length) return null;
    const detail = h.map((c) => `${jourFr(c.at)} : « ${c.avant || "(vide)"} » → « ${c.apres} »`).join("\n");
    return (
      <span title={`Changé par l'adhérent depuis son espace :
${detail}`} className="inline-block text-[12px] px-1.5 py-0.5 rounded mt-0.5 cursor-help bg-amber-100 text-amber-800 font-semibold">
        ✏️ modifié le {jourFr(h[0].at)}
      </span>
    );
  }

  // 📭 Adresse que Brevo bloque : cette personne ne reçoit plus aucun mail du club
  function MailBloqueBadge({ m }: { m: Membre }) {
    const b = db.mailsBloques?.liste.find((x) => x.email === (m.email || "").toLowerCase());
    if (!b) return null;
    return <span className="block w-fit text-xs font-semibold text-red-800 bg-red-100 rounded px-1.5 py-0.5 mt-0.5">📭 Ne reçoit plus les mails : {b.raison}</span>;
  }

  // 👫 Fille / garçon (sert aux mails des tournois Femmes / Hommes)
  const sansSexeCount = db.membres.filter((m) => m.sexe !== "F" && m.sexe !== "H").length;
  function SexeBadge({ m }: { m: Membre }) {
    if (m.sexe === "F") return <span className="text-[12px] px-1 py-0.5 mr-1" title="Fille">👧</span>;
    if (m.sexe === "H") return <span className="text-[12px] px-1 py-0.5 mr-1" title="Garçon">👦</span>;
    return <span className="text-[12px] text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded mr-1" title="Fille ou garçon non renseigné : à compléter via « Modifier »">❔ sexe</span>;
  }

  // ⏸ Personnes mises de côté : vue séparée (les autres listes ne les montrent pas)
  const [showAttente, setShowAttente] = useState(false);
  const attenteCount = db.membres.filter((m) => m.enAttente === true).length;

  async function toggleAttente(m: Membre) {
    const goingIn = m.enAttente !== true;
    if (!confirm(goingIn
      ? `Mettre ${m.nom} en attente ?\n\nLa personne est mise de côté : elle n'apparaît plus dans la liste principale, ne reçoit pas de relance de paiement et n'est pas supprimée automatiquement.`
      : `Sortir ${m.nom} de l'attente et la remettre dans la liste des adhérents ?`)) return;
    await onPersist({ ...db, membres: db.membres.map((x) => (x.id === m.id ? { ...x, enAttente: goingIn ? true : undefined } : x)) });
  }

  const filtered = useMemo(() => {
    const s = search.toLowerCase();
    return [...db.membres]
      .filter(
        (m) =>
          (showAttente ? m.enAttente === true : m.enAttente !== true) &&
          (m.nom.toLowerCase().includes(s) ||
          m.email.toLowerCase().includes(s) ||
          (m.tel && m.tel.includes(s))) &&
          (!filterNoPhoto || m.photoConsent !== true) &&
          (filterType === "all" || m.type === filterType) &&
          (filterPayment === "all"
            || (filterPayment === "virement" && m.paymentMethod === "virement")
            || (filterPayment === "online" && m.paymentMethod === "online")
            || (filterPayment === "virement_unpaid" && m.paymentMethod === "virement" && !m.ok)) &&
          (filtreVisite !== "jamais" || !m.vuLe)
      )
      .sort((a, b) => (a.ok === b.ok ? 0 : a.ok ? 1 : -1));
  }, [db.membres, search, filterNoPhoto, filterType, filterPayment, showAttente, filtreVisite]);

  // ☑️ Sélection de plusieurs adhérents (actions groupées)
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const choisis = db.membres.filter((m) => selection.has(m.id));
  const basculer = (id: string) => setSelection((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const toutCoche = filtered.length > 0 && filtered.every((m) => selection.has(m.id));
  const basculerTout = () => setSelection(toutCoche ? new Set() : new Set(filtered.map((m) => m.id)));
  const [envoiLot, setEnvoiLot] = useState(false);

  /** 📋 Export de la sélection (ou de la liste affichée) en PDF (s'ouvre aussi sur iPhone) */
  function exporterTableur(liste: Membre[]) {
    telechargerTableurAdherents(liste, `${db.y1}-${db.y2}`);
  }

  /** 💸 Rappel de paiement à tous les non-payés sélectionnés (une seule confirmation, liste des destinataires affichée) */
  async function relancerSelection() {
    if (!adminEmail || !adminCode) { alert("Identifiants admin manquants."); return; }
    const cibles = choisis.filter((m) => !m.ok && !m.enAttente);
    if (cibles.length === 0) { alert("Aucun adhérent non payé dans la sélection."); return; }
    if (!confirm(`Envoyer un rappel de paiement à ${cibles.length} adhérent${cibles.length > 1 ? "s" : ""} ?\n\n${cibles.map((m) => `• ${m.nom} (${m.email})`).join("\n")}`)) return;
    setEnvoiLot(true);
    const now = new Date().toISOString();
    const reussis: string[] = [], echecs: string[] = [];
    for (const m of cibles) {
      const r = await adminSendPaymentReminder(m.id, adminEmail, adminCode);
      (r.ok ? reussis : echecs).push(m.nom);
    }
    if (reussis.length) {
      await onPersist({ ...db, membres: db.membres.map((x) => (cibles.some((c) => c.id === x.id) && reussis.includes(x.nom) ? { ...x, paymentRemindersSent: [...(x.paymentRemindersSent || []), now] } : x)) });
    }
    setEnvoiLot(false);
    alert(`Rappels envoyés : ${reussis.length}${echecs.length ? `\nÉchecs : ${echecs.join(", ")}` : ""}`);
  }

  // 👤 Fiche complète d'un adhérent (panneau latéral)
  const [ficheId, setFicheId] = useState<string | null>(ligne ?? null);
  const fiche = db.membres.find((m) => m.id === ficheId) || null;

  // 📧 Suit l'envoi auto pour notifier l'admin si ça échoue silencieusement
  const [autoSendStatus, setAutoSendStatus] = useState<{ ok: boolean; text: string } | null>(null);

  async function togglePaiement(id: string, val: boolean) {
    const next = { ...db, membres: db.membres.map((m) => (m.id === id ? { ...m, ok: val } : m)) };
    await onPersist(next);
    if (!val) return; // pas d'envoi si on dé-coche
    if (!autoSendEmail) return; // toggle « Envoi auto » désactivé
    if (!adminEmail || !adminCode) {
      setAutoSendStatus({ ok: false, text: "⚠️ Identifiants admin manquants — mail de confirmation NON envoyé. Utilise la flèche ✉️ pour l'envoyer manuellement." });
      setTimeout(() => setAutoSendStatus(null), 8000);
      return;
    }
    // 📧 Envoi auto du mail de confirmation. On surveille la réponse et on
    // affiche une notification discrète (au lieu d'ignorer silencieusement).
    const membre = db.membres.find((m) => m.id === id);
    const nom = membre?.nom || "l'adhérent";
    if (!confirm(`Paiement validé pour ${nom}.\n\nEnvoyer le mail de confirmation d'adhésion${membre?.email ? ` à ${membre.email}` : ""} ?\n\nOK = envoyer · Annuler = ne pas envoyer`)) return;
    adminSendConfirmation(id, adminEmail, adminCode)
      .then((r) => {
        if (r.ok) {
          setAutoSendStatus({ ok: true, text: `✅ Email de confirmation envoyé à ${nom}` });
        } else {
          setAutoSendStatus({ ok: false, text: `❌ Échec envoi à ${nom} : ${r.reason || "erreur inconnue"}. Tu peux réessayer avec la flèche ✉️.` });
        }
        setTimeout(() => setAutoSendStatus(null), 8000);
      })
      .catch((err) => {
        setAutoSendStatus({ ok: false, text: `❌ Réseau : ${String(err).slice(0, 150)}` });
        setTimeout(() => setAutoSendStatus(null), 8000);
      });
  }

  async function sendEmail(m: Membre) {
    if (!adminEmail || !adminCode) {
      alert("Identifiants admin manquants pour envoyer l'email.");
      return;
    }
    if (!confirm(`Envoyer le mail de confirmation d'adhésion à ${m.nom} (${m.email}) ?`)) return;
    setSendingEmail(m.id);
    const r = await adminSendConfirmation(m.id, adminEmail, adminCode);
    setSendingEmail(null);
    if (r.ok) {
      alert(`✅ Email de confirmation envoyé à ${m.nom} (${m.email}).`);
    } else {
      alert(`❌ Échec de l'envoi : ${r.reason || "erreur inconnue"}\n\nVérifie :\n• Que l'adhérent a un email valide\n• Que tu as bien Internet\n• Si le problème persiste, regarde les logs Supabase`);
    }
  }

  async function del(id: string) {
    const m = db.membres.find((x) => x.id === id);
    if (!m || !confirm(`Supprimer ${m.nom} de la liste des adhérents ?\n\nSa fiche est effacée et la personne ne pourra plus se connecter.`)) return;
    const next = { ...db, membres: db.membres.filter((m) => m.id !== id) };
    await onPersist(next);
  }

  // 💸 Envoyer un rappel de paiement à un adhérent
  const [reminderId, setReminderId] = useState<string | null>(null);
  async function sendPaymentReminder(m: Membre) {
    if (!adminEmail || !adminCode) { alert("Identifiants admin manquants."); return; }
    // 📅 On rappelle la date du dernier envoi pour éviter de spammer
    const history = m.paymentRemindersSent || [];
    const lastSentInfo = formatLastSent(history, "Aucun rappel de paiement n'a encore été envoyé.");
    if (!confirm(
      `Êtes-vous sûr de vouloir envoyer un rappel de paiement à ${m.nom} ?\n\n` +
      `${lastSentInfo}\n\n` +
      `Destinataire : ${m.email}`
    )) return;
    setReminderId(m.id);
    const r = await adminSendPaymentReminder(m.id, adminEmail, adminCode);
    setReminderId(null);
    if (r.ok) {
      const now = new Date().toISOString();
      const next = {
        ...db,
        membres: db.membres.map((x) =>
          x.id === m.id
            ? { ...x, paymentRemindersSent: [...(x.paymentRemindersSent || []), now] }
            : x
        ),
      };
      await onPersist(next);
      const count = history.length + 1;
      alert(`✅ Rappel envoyé à ${m.nom}.\n\nNombre total de rappels paiement envoyés : ${count}`);
    } else {
      alert(`❌ Échec : ${r.reason || "erreur inconnue"}`);
    }
  }

  // 🕒 Helper : formate "Dernier mail envoyé le 14/03/2026 à 18h32 (3 envois au total)"
  function formatLastSent(history: string[], emptyText: string): string {
    if (history.length === 0) return emptyText;
    const last = history[history.length - 1];
    const d = new Date(last);
    if (isNaN(d.getTime())) return `Déjà ${history.length} envoi(s).`;
    const dateStr = d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
    const heureStr = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
    return `📅 Dernier envoi : le ${dateStr} à ${heureStr}\n📊 Nombre total d'envois : ${history.length}`;
  }

  // 💳 Envoi du mail « Rappel virement » avec le RIB en PJ. Réservé aux non-payés virement.
  const [virementId, setVirementId] = useState<string | null>(null);
  async function sendVirementReminder(m: Membre) {
    if (!adminEmail || !adminCode) { alert("Identifiants admin manquants."); return; }
    const ribWarn = !db.ribPdfUrl
      ? "\n\n⚠️ Aucun RIB n'est configuré dans Paramètres saison. Le mail partira sans pièce jointe."
      : `\n\n📎 Le RIB joint : ${db.ribPdfName || "RIB enregistré"}`;
    const history = m.virementRemindersSent || [];
    const lastSentInfo = formatLastSent(history, "Aucun rappel virement n'a encore été envoyé.");
    if (!confirm(
      `Êtes-vous sûr de vouloir envoyer le mail "Rappel virement" à ${m.nom} ?\n\n` +
      `${lastSentInfo}\n\n` +
      `Destinataire : ${m.email}${ribWarn}`
    )) return;
    setVirementId(m.id);
    const r = await adminSendVirementReminder(m.id, adminEmail, adminCode);
    setVirementId(null);
    if (r.ok) {
      // 📌 On enregistre la date d'envoi pour afficher le compteur et la
      // dernière date à côté de l'adhérent. Tableau de dates ISO.
      const now = new Date().toISOString();
      const next = {
        ...db,
        membres: db.membres.map((x) =>
          x.id === m.id
            ? { ...x, virementRemindersSent: [...(x.virementRemindersSent || []), now] }
            : x
        ),
      };
      await onPersist(next);
      const count = (m.virementRemindersSent?.length || 0) + 1;
      alert(`✅ Mail envoyé à ${m.nom}.\n\nNombre total de rappels virement envoyés : ${count}`);
    } else {
      alert(`❌ Échec : ${r.reason || "erreur inconnue"}`);
    }
  }

  // 🏦 Helper pour afficher "RIB envoyé Nx · dd/mm" à côté d'un membre.
  function virementBadge(m: Membre): { count: number; lastFr: string } | null {
    const arr = m.virementRemindersSent || [];
    if (arr.length === 0) return null;
    const last = arr[arr.length - 1];
    const d = new Date(last);
    if (isNaN(d.getTime())) return { count: arr.length, lastFr: "" };
    const lastFr = d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });
    return { count: arr.length, lastFr };
  }

  // 🔑 Réinitialiser le code d'un adhérent (avec DOUBLE confirmation pour éviter le clic accidentel)
  const [resettingId, setResettingId] = useState<string | null>(null);
  async function resetCode(m: Membre) {
    if (!adminEmail || !adminCode) {
      alert("Identifiants admin manquants.");
      return;
    }
    // 1ère confirmation : alerte forte
    const ok1 = confirm(
      `⚠️ RÉINITIALISER LE CODE de ${m.nom} ?\n\n` +
      `Un NOUVEAU code aléatoire sera généré et envoyé par email à :\n${m.email}\n\n` +
      `L'ancien code ne fonctionnera plus.`
    );
    if (!ok1) return;
    // 2e confirmation : il faut taper le nom pour valider
    const typed = prompt(
      `Pour confirmer, tapez le NOM EXACT de l'adhérent ci-dessous :\n\n${m.nom}`
    );
    if (typed === null) return;
    if (typed.trim().toLowerCase() !== m.nom.trim().toLowerCase()) {
      alert("Le nom saisi ne correspond pas. Réinitialisation annulée.");
      return;
    }
    setResettingId(m.id);
    const r = await adminResetMemberCode(m.id, adminEmail, adminCode);
    setResettingId(null);
    if (r.ok) {
      alert(`✅ Code réinitialisé. Un email avec le nouveau code a été envoyé à ${m.email}.`);
    } else {
      alert(`❌ Échec : ${r.reason || "erreur inconnue"}`);
    }
  }

  function copyEmails() {
    const emails = db.membres.map((m) => m.email).join(", ");
    navigator.clipboard.writeText(emails).then(() => alert("Emails copiés !"));
  }

  async function handleAddMembre() {
    const nom = addForm.nom.trim(), email = addForm.email.trim().toLowerCase();
    if (!nom || !email) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { alert(`Adresse mail à vérifier : « ${email} »`); return; }
    const pareil = (a: string) => a.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const memeMail = db.membres.filter((m) => (m.email || "").toLowerCase() === email);
    const memeNom = db.membres.find((m) => pareil(m.nom || "") === pareil(nom));
    if (memeMail.some((m) => pareil(m.nom || "") === pareil(nom))) { alert(`${nom} est déjà dans la liste, avec cette adresse.`); return; }
    if (memeMail.length > 0 && !confirm(`${email} est déjà l'adresse de ${memeMail.map((m) => m.nom).join(" et ")}.\n\nC'est possible pour une même famille. Ajouter quand même ${nom} ?`)) return;
    if (memeNom && !confirm(`${memeNom.nom} est déjà dans la liste, avec l'adresse ${memeNom.email}.\n\nAjouter quand même une deuxième personne du même nom ?`)) return;
    setAddLoading(true);
    const finalCode = addForm.code.trim() || genCode();
    const newMembre: Membre = {
      id: Date.now().toString(),
      nom,
      email,
      tel: addForm.tel.trim(),
      type: addForm.type,
      paymentMethod: addForm.paymentMethod,
      code: finalCode,
      ok: addForm.ok,
      newsOptIn: false,
    };
    await onPersist({ ...db, membres: [...db.membres, newMembre] });

    // Envoyer l'email de bienvenue si demandé
    if (addForm.sendWelcome && adminEmail && adminCode) {
      const r = await adminSendWelcome(newMembre.id, adminEmail, adminCode).catch(() => ({ ok: false, reason: "pas de connexion" }));
      if (!r.ok) alert(`${nom} : le mail de bienvenue n'est pas parti (${r.reason || "erreur"}).\n\nVérifie que la personne est bien dans la liste, puis envoie-lui un code avec le bouton « Réinitialiser le code ».`);
    }

    setAddForm({ nom: "", email: "", tel: "", type: "Adulte", paymentMethod: "virement", code: genCode(), ok: true, sendWelcome: true });
    setShowAddForm(false);
    setAddLoading(false);
  }

  const newsCount = db.membres.filter((m) => m.newsOptIn === true).length;

  return (
    <div className="glass p-4 md:p-6">
      <DemandesInscription db={db} onRefresh={onRefresh} adminEmail={adminEmail} adminCode={adminCode} readOnly={readOnly} />
      {demandesRemise.length > 0 && (
        <div className="mb-4 rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-sm">
          <p className="font-semibold text-amber-900 mb-2">💶 {demandesRemise.length} demande{demandesRemise.length > 1 ? "s" : ""} de tarif adulte remisé</p>
          <ul className="space-y-2">
            {demandesRemise.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 bg-white rounded-lg border border-amber-200 px-3 py-2">
                <span className="text-xs text-slate-700"><b>{m.nom}</b> · {m.email} · demandé le {new Date(m.remise!.demandeLe).toLocaleDateString("fr-FR")}{m.remise!.origine === "inscription" ? " (nouvelle inscription)" : " (renouvellement)"}</span>
                {!readOnly && (
                  <span className="flex gap-1.5">
                    <button disabled={decisionEnCours === m.id} onClick={() => deciderRemise(m, true)} className="text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 rounded-lg disabled:opacity-50">✅ Accepter</button>
                    <button disabled={decisionEnCours === m.id} onClick={() => deciderRemise(m, false)} className="text-xs font-semibold text-white bg-red-500 hover:bg-red-600 px-2.5 py-1 rounded-lg disabled:opacity-50">❌ Refuser</button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {avecVisites && (
        <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="font-semibold text-slate-700">👀 Visites de l&apos;espace adhérent</span>
          <span><b>{visites.semaine}</b> cette semaine</span>
          <span><b>{visites.mois}</b> ce mois-ci</span>
          <button onClick={() => setFiltreVisite(filtreVisite === "jamais" ? "" : "jamais")} className={`underline ${filtreVisite === "jamais" ? "font-bold text-orange-600" : "text-orange-500"}`}>
            <b>{visites.jamais}</b> pas venus depuis le 2 nov.{filtreVisite === "jamais" ? " (filtre actif ✕)" : ""}
          </button>
          <span className="text-slate-400">· visible par toi seul</span>
        </div>
      )}
      {changementsRecents.length > 0 && (
        <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm">
          <p className="font-semibold text-amber-900">✏️ {changementsRecents.length} adhérent{changementsRecents.length > 1 ? "s ont mis à jour leurs" : " a mis à jour ses"} informations cette saison</p>
          {(() => {
            const ligne = (m: Membre) => (
              <li key={m.id}><b>{m.nom}</b> · {m.coordonneesModifiees!.map((c, i) => (
                <span key={i}>{i > 0 ? " · " : ""}{nomChamp[c.champ]} le {jourFr(c.at)} : <span className="text-amber-700">{c.avant || "(vide)"}</span> → <b>{c.apres}</b></span>
              ))}</li>
            );
            return (
              <>
                <ul className="mt-1.5 space-y-0.5 text-xs text-amber-900">{changementsRecents.slice(0, 8).map(ligne)}</ul>
                {changementsRecents.length > 8 && (
                  <details className="mt-1 text-xs text-amber-900">
                    <summary className="cursor-pointer font-semibold">Voir les {changementsRecents.length - 8} autres</summary>
                    <ul className="mt-1 space-y-0.5">{changementsRecents.slice(8).map(ligne)}</ul>
                  </details>
                )}
              </>
            );
          })()}
        </div>
      )}
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div className="flex flex-nowrap-keep items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-500 to-blue-500 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5 text-white" />
          </div>
          <div>
            <h3 className="font-display text-xl md:text-2xl tracking-wider text-slate-800">Adhérents</h3>
            <p className="text-xs text-slate-400 flex items-center gap-2">
              <Bell className="w-3 h-3" /> {newsCount} aux news
              <span className="text-slate-500">·</span>
              <CameraOff className="w-3 h-3 text-orange-400" /> {noPhotoCount} sans droit photo
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-3 py-1.5 rounded-full bg-blue-100 text-blue-700 text-sm font-bold">
            {db.membres.length} adhérent{db.membres.length > 1 ? "s" : ""}
          </span>
        </div>
      </div>

      {!readOnly && (
        <div className="flex items-center justify-between mb-3 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5">
          <span className="flex flex-nowrap-keep items-center gap-2 text-sm text-slate-600">
            <Send className="w-3.5 h-3.5 text-emerald-500" />
            Envoyer l&apos;email de confirmation lors de la validation
          </span>
          <button role="switch" aria-checked={autoSendEmail} aria-label="Envoyer le mail automatiquement"
            onClick={() => setAutoSendEmail(v => !v)}
            className={`relative w-11 h-6 rounded-full transition-colors ${autoSendEmail ? "bg-emerald-500" : "bg-slate-300"}`}
          >
            <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${autoSendEmail ? "translate-x-5" : "translate-x-0"}`} />
          </button>
        </div>
      )}

      {/* 📧 Notification du résultat de l'envoi automatique */}
      {autoSendStatus && (
        <div className={`mb-3 rounded-xl px-4 py-2.5 text-sm border-2 ${
          autoSendStatus.ok
            ? "bg-emerald-50 border-emerald-200 text-emerald-800"
            : "bg-red-50 border-red-200 text-red-800"
        }`}>
          {autoSendStatus.text}
        </div>
      )}

      <div className="flex flex-wrap gap-2 mb-4">
        {/* Sur téléphone et tablette, la recherche prend toute la ligne (les filtres passent dessous) */}
        <div className="relative flex-1 basis-full lg:basis-0 min-w-[12rem]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            className="input !pl-9"
            placeholder="Rechercher..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {sansSexeCount > 0 && (
          <span className="text-[12.5px] text-slate-600 bg-slate-100 rounded-lg px-2 py-1 self-center" title="Ces adhérents ne recevront pas les mails des tournois Femmes / Hommes tant que ce n'est pas renseigné (bouton Modifier)">
            ❔ {sansSexeCount} sans fille/garçon
          </span>
        )}
        {/* ⏸ Vue « En attente » (personnes mises de côté) */}
        <button
          onClick={() => setShowAttente((v) => !v)}
          className={`btn-ghost !px-3 !py-2 !text-xs whitespace-nowrap ${showAttente ? "!bg-amber-500 !text-white !border-amber-500" : ""}`}
          title={showAttente ? "Revenir à la liste des adhérents" : "Voir les personnes mises en attente"}
        >
          ⏸ {showAttente ? `En attente (${attenteCount}) — retour` : `En attente (${attenteCount})`}
        </button>
        {/* Filtre type adhérent (Tous / Adultes / Étudiants) - cycle au clic */}
        <button
          onClick={() => setFilterType((v) => v === "all" ? "Adulte" : v === "Adulte" ? "Etudiant" : "all")}
          className={`btn-primary !px-3 shrink-0 ${
            filterType === "Adulte" ? "!bg-gradient-to-r !from-blue-500 !to-cyan-500"
            : filterType === "Etudiant" ? "!bg-gradient-to-r !from-emerald-500 !to-green-500"
            : "!bg-gradient-to-r !from-slate-400 !to-slate-500"
          }`}
          title={
            filterType === "all" ? `Filtrer (actuel : tous)`
            : filterType === "Adulte" ? `Filtre Adultes — clique pour voir Étudiants`
            : `Filtre Étudiants — clique pour tout afficher`
          }
        >
          <Users className="w-4 h-4" />
          <span className="hidden sm:inline ml-1">
            {filterType === "all" ? "Tous"
              : filterType === "Adulte" ? `Adultes (${adultesCount})`
              : `Étudiants (${etudiantsCount})`}
          </span>
        </button>
        {/* 🏦 Filtre paiement : cycle Tous → Virement → Virement non payés → En ligne */}
        <button
          onClick={() => setFilterPayment((v) =>
            v === "all" ? "virement"
            : v === "virement" ? "virement_unpaid"
            : v === "virement_unpaid" ? "online"
            : "all"
          )}
          className={`btn-primary !px-3 shrink-0 ${
            filterPayment === "virement" ? "!bg-gradient-to-r !from-amber-500 !to-yellow-500"
            : filterPayment === "virement_unpaid" ? "!bg-gradient-to-r !from-red-500 !to-rose-500"
            : filterPayment === "online" ? "!bg-gradient-to-r !from-blue-500 !to-sky-500"
            : "!bg-gradient-to-r !from-slate-400 !to-slate-500"
          }`}
          title={
            filterPayment === "all" ? "Filtrer par mode de paiement"
            : filterPayment === "virement" ? `Virement (${virementCount}) — clic : virement non payés`
            : filterPayment === "virement_unpaid" ? `Virement non payés (${virementUnpaidCount}) — clic : en ligne`
            : "En ligne — clic : tout afficher"
          }
        >
          <Landmark className="w-4 h-4" />
          <span className="hidden sm:inline ml-1">
            {filterPayment === "all" ? "Paiement"
              : filterPayment === "virement" ? `Virement (${virementCount})`
              : filterPayment === "virement_unpaid" ? `Vir. dus (${virementUnpaidCount})`
              : "En ligne"}
          </span>
        </button>
        <button
          onClick={() => setFilterNoPhoto((v) => !v)}
          className={`btn-primary !px-3 shrink-0 ${filterNoPhoto ? "!bg-gradient-to-r !from-orange-500 !to-amber-500" : "!bg-gradient-to-r !from-slate-400 !to-slate-500"}`}
          title={filterNoPhoto ? "Afficher tous les adhérents" : "Voir uniquement sans droit à l'image"}
        >
          <CameraOff className="w-4 h-4" />
          <span className="hidden sm:inline ml-1">{filterNoPhoto ? `Sans photo (${noPhotoCount})` : "Sans photo"}</span>
        </button>
        <button onClick={copyEmails} className="btn-primary !px-3 shrink-0" title="Copier les emails">
          <Mail className="w-4 h-4" />
          <span className="hidden sm:inline ml-1">Emails</span>
        </button>
        {!readOnly && (
          <button onClick={openAddForm} className="btn-accent !px-3 shrink-0" title="Ajouter un adhérent">
            <UserPlus className="w-4 h-4" />
            <span className="hidden sm:inline ml-1">Ajouter</span>
          </button>
        )}
      </div>

      {/* Formulaire ajout manuel */}
      {showAddForm && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 mb-4 space-y-3">
          <div className="flex items-center justify-between mb-1">
            <p className="text-sm font-semibold text-slate-700">Ajouter un adhérent manuellement</p>
            <button aria-label="Fermer" onClick={() => setShowAddForm(false)} className="text-slate-400 hover:text-slate-600">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input className="input !text-sm" placeholder="Nom et prénom *" value={addForm.nom} onChange={(e) => setAddForm({ ...addForm, nom: e.target.value })} />
            <input className="input !text-sm" type="email" placeholder="Email *" value={addForm.email} onChange={(e) => setAddForm({ ...addForm, email: e.target.value })} />
            <input className="input !text-sm" placeholder="Téléphone" value={addForm.tel} onChange={(e) => setAddForm({ ...addForm, tel: e.target.value })} />
            {/* Avec le mail de bienvenue, le serveur choisit lui-même le code : en montrer un autre ici induirait en erreur */}
            {addForm.sendWelcome ? <p className="text-xs text-slate-500 self-center px-1">🔑 Le code provisoire sera dans le mail de bienvenue.</p> : <div className="relative">
              <input
                className="input !text-sm pr-10 font-mono"
                placeholder="Code provisoire"
                value={addForm.code}
                onChange={(e) => setAddForm({ ...addForm, code: e.target.value })}
              />
              <button
                type="button"
                onClick={() => setAddForm({ ...addForm, code: genCode() })}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-600 border border-slate-200 rounded px-1.5 py-0.5"
                title="Regénérer"
              >↺</button>
            </div>}
            <select className="input !text-sm" value={addForm.type} onChange={(e) => setAddForm({ ...addForm, type: e.target.value as any })}>
              <option value="Adulte">Adulte</option>
              <option value="Etudiant">Étudiant</option>
            </select>
            <select className="input !text-sm" value={addForm.paymentMethod} onChange={(e) => setAddForm({ ...addForm, paymentMethod: e.target.value as any })}>
              <option value="virement">Virement</option>
              <option value="online">En ligne</option>
            </select>
          </div>
          <div className="space-y-2">
            <label className="flex flex-nowrap-keep items-center gap-2 cursor-pointer text-sm text-slate-600">
              <input type="checkbox" checked={addForm.ok} onChange={(e) => setAddForm({ ...addForm, ok: e.target.checked })} className="w-4 h-4" />
              Paiement déjà reçu
            </label>
            <label className="flex flex-nowrap-keep items-center gap-2 cursor-pointer text-sm text-slate-600">
              <input type="checkbox" checked={addForm.sendWelcome} onChange={(e) => setAddForm({ ...addForm, sendWelcome: e.target.checked })} className="w-4 h-4 accent-emerald-500" />
              <span>Envoyer un email de bienvenue avec le code provisoire</span>
            </label>
          </div>
          <button onClick={handleAddMembre} className="btn-primary !text-sm" disabled={addLoading || !addForm.nom || !addForm.email}>
            {addLoading ? "Ajout..." : "Ajouter l'adhérent"}
          </button>
        </div>
      )}

      {/* Mobile : cartes */}
      {/* ☑️ Actions groupées */}
      <div className={`mb-3 rounded-xl border px-4 py-3 flex flex-wrap items-center gap-2 ${selection.size ? "border-fort bg-clair" : "border-trait bg-white"}`}>
        <label className="inline-flex items-center gap-2 font-bold min-h-[44px] mr-2 cursor-pointer whitespace-nowrap">
          <input type="checkbox" checked={toutCoche} onChange={basculerTout} className="w-5 h-5 shrink-0" />
          {selection.size ? `${selection.size} sélectionné${selection.size > 1 ? "s" : ""}` : "Tout sélectionner"}
        </label>
        {selection.size > 0 ? (
          <>
            <button onClick={() => exporterTableur(choisis)} className="btn-ghost !min-h-[40px] !py-1.5 !text-sm">Exporter (PDF)</button>
            <button onClick={() => { navigator.clipboard?.writeText(choisis.map((m) => m.email).join(", ")).then(() => alert(`${choisis.length} adresse${choisis.length > 1 ? "s" : ""} copiée${choisis.length > 1 ? "s" : ""}.`)).catch(() => alert(choisis.map((m) => m.email).join(", "))); }} className="btn-ghost !min-h-[40px] !py-1.5 !text-sm">Copier les mails</button>
            {!readOnly && <button onClick={relancerSelection} disabled={envoiLot} className="btn-primary !min-h-[40px] !py-1.5 !text-sm">{envoiLot ? "Envoi…" : "Relancer pour le paiement"}</button>}
            <button onClick={() => setSelection(new Set())} className="text-sm font-bold text-slate-600 underline underline-offset-4 min-h-[40px] px-2">Tout désélectionner</button>
          </>
        ) : (
          <button onClick={() => exporterTableur(filtered)} className="btn-ghost !min-h-[40px] !py-1.5 !text-sm">Exporter la liste affichée (PDF)</button>
        )}
      </div>

      <div className="md:hidden space-y-3">
        {filtered.map((m) => (
          <div
            key={m.id} data-ligne={m.id}
            className={`bg-slate-50 rounded-xl p-3 border ${m.ok ? "border-emerald-200" : "border-red-100"}`}
          >
            <div className="flex items-start justify-between gap-2 mb-2">
              <div className="min-w-0">
                <div className="flex flex-nowrap-keep items-center gap-1.5">
                  <input type="checkbox" checked={selection.has(m.id)} onChange={() => basculer(m.id)} className="w-5 h-5 shrink-0" aria-label={`Sélectionner ${m.nom}`} />
                  <p className="font-semibold text-slate-800 truncate"><button onClick={() => setFicheId(m.id)} className="font-bold text-encre underline decoration-trait underline-offset-4 hover:decoration-fort text-left">{m.nom}</button><VisiteBadge m={m} /><ModifBadge m={m} champ="nom" /></p>
                  {m.newsOptIn === true ? (
                    <Bell className="w-3 h-3 text-emerald-500 shrink-0" aria-label="Abonné aux news" />
                  ) : (
                    <BellOff className="w-3 h-3 text-slate-300 shrink-0" aria-label="Non abonné aux news" />
                  )}
                  {m.photoConsent === true ? (
                    <Camera className="w-3 h-3 text-violet-500 shrink-0" aria-label="Droit à l'image accordé" />
                  ) : (
                    <CameraOff className="w-3 h-3 text-orange-400 shrink-0" aria-label="Pas de droit à l'image" />
                  )}
                </div>
                <p className="text-xs text-slate-500 truncate">{m.email}</p>
                <MailBloqueBadge m={m} />
                <ModifBadge m={m} champ="email" />
                {m.tel && <p className="text-xs text-slate-400">{m.tel}</p>}
                <ModifBadge m={m} champ="tel" />
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                <span className="text-xs text-slate-400">{m.type}</span><RemiseBadge m={m} /><PaiementAlerteBadge m={m} /><ModifBadge m={m} champ="type" />
                {typeof m.montantPaye === "number" && (
                  <span className="text-[12px] text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded" title="Montant réellement payé (réduction)">💶 {m.montantPaye} €</span>
                )}
                <SexeBadge m={m} /><JustifBadge m={m} />{m.justificatif && !readOnly && <button onClick={() => supprimerJustificatif(m)} title="Supprimer le justificatif de scolarité" className="text-[12px] text-red-600 bg-red-50 hover:bg-red-100 px-1.5 py-0.5 rounded ml-1">🗑 suppr.</button>}
                {m.paymentMethod === "online" ? (
                  <span className="text-[12px] text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded">En ligne</span>
                ) : m.paymentMethod === "virement" ? (
                  <span className="text-[12px] text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded">Virement</span>
                ) : null}
                {(() => {
                  const b = virementBadge(m);
                  if (!b) return null;
                  return (
                    <span
                      className="text-[12px] text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded flex flex-nowrap-keep items-center gap-1"
                      title={`RIB envoyé ${b.count} fois — dernier le ${b.lastFr}`}
                    >
                      <Landmark className="w-2.5 h-2.5" /> RIB {b.count}× {b.lastFr && `· ${b.lastFr}`}
                    </span>
                  );
                })()}
              </div>
            </div>
            <div className="flex items-center justify-between">
              {!readOnly ? (
                <label className="flex flex-nowrap-keep items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!!m.ok}
                    onChange={(e) => togglePaiement(m.id, e.target.checked)}
                    className="w-4 h-4"
                  />
                  {m.ok ? (
                    <span className="text-emerald-600 text-xs flex flex-nowrap-keep items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Payé
                    </span>
                  ) : (
                    <span className="text-red-500 text-xs flex flex-nowrap-keep items-center gap-1">
                      <Clock className="w-3.5 h-3.5" /> En attente
                    </span>
                  )}
                </label>
              ) : (
                <span className={`text-xs flex items-center gap-1 ${m.ok ? "text-emerald-600" : "text-red-500"}`}>
                  {m.ok ? <><CheckCircle2 className="w-3.5 h-3.5" /> Payé</> : <><Clock className="w-3.5 h-3.5" /> En attente</>}
                </span>
              )}
              <div className="flex gap-1">
                {!readOnly && m.ok && (
                  <button
                    onClick={() => sendEmail(m)}
                    disabled={sendingEmail === m.id}
                    className="btn-primary !px-2 !py-1 !text-xs !bg-gradient-to-r !from-emerald-500 !to-teal-500"
                    title="Envoyer l'email de confirmation"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                )}
                {!readOnly && !m.ok && (
                  <button
                    onClick={() => sendPaymentReminder(m)}
                    disabled={reminderId === m.id}
                    className="btn-primary !px-2 !py-1 !text-xs !bg-gradient-to-r !from-purple-500 !to-pink-500"
                    title="Envoyer un rappel de paiement par email"
                  >
                    <AlarmClock className="w-3.5 h-3.5" />
                  </button>
                )}
                {!readOnly && !m.ok && m.paymentMethod === "virement" && (
                  <button
                    onClick={() => sendVirementReminder(m)}
                    disabled={virementId === m.id}
                    className="btn-primary !px-2 !py-1 !text-xs !bg-gradient-to-r !from-blue-500 !to-cyan-500"
                    title="Envoyer le RIB par email (rappel virement)"
                  >
                    <Landmark className="w-3.5 h-3.5" />
                  </button>
                )}
                <button onClick={() => onRecu(m)} disabled={!m.ok} className="btn-primary !px-2 !py-1 !text-xs disabled:opacity-30" title={m.ok ? "Reçu" : "Reçu : possible une fois l'adhésion payée"}>
                  <Receipt className="w-3.5 h-3.5" />
                </button>
                {!readOnly && (
                  <>
                    <button onClick={() => toggleAttente(m)} className={`btn-ghost !px-2 !py-1 !text-xs ${m.enAttente ? "!bg-amber-100 !text-amber-800" : ""}`} title={m.enAttente ? "Sortir de l'attente" : "Mettre en attente (mettre de côté)"}>{m.enAttente ? "▶" : "⏸"}</button>
                    <button onClick={() => onEdit(m)} className="btn-primary !px-2 !py-1 !text-xs" title="Modifier">
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
                {!readOnly && (
                  <button
                    onClick={() => resetCode(m)}
                    disabled={resettingId === m.id}
                    className="btn-primary !px-2 !py-1 !text-xs !bg-gradient-to-r !from-amber-500 !to-orange-500"
                    title="Réinitialiser le code (envoie un nouveau code par email)"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                  </button>
                )}
                {!readOnly && (
                  <button onClick={() => del(m.id)} className="btn-danger !px-2 !py-1 !text-xs" title="Supprimer">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
        {filtered.length === 0 && (
          <p className="text-center text-slate-400 py-6 text-sm">Aucun adhérent.</p>
        )}
      </div>

      {/* Desktop : tableau */}
      <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-sm">
          <thead className="bg-slate-50">
            <tr className="text-left text-sm font-bold text-slate-600">
              <th className="px-2 py-3 w-10"><input type="checkbox" checked={toutCoche} onChange={basculerTout} className="w-5 h-5" aria-label="Tout sélectionner" /></th>
              <th className="px-2 py-3">Nom</th>
              <th className="px-2 py-3">Email</th>
              <th className="px-2 py-3">Tel</th>
              <th className="px-2 py-3">Type</th>
              <th className="px-2 py-3">Mode</th>
              <th className="px-2 py-3">News</th>
              <th className="px-2 py-3">Photo</th>
              <th className="px-2 py-3">Paiement</th>
              <th className="px-2 py-3">Actions</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((m) => (
              <tr key={m.id} data-ligne={m.id} className={`border-t border-slate-100 ${!m.ok ? "bg-slate-50" : ""}`}>
                <td className="px-2 py-3"><input type="checkbox" checked={selection.has(m.id)} onChange={() => basculer(m.id)} className="w-5 h-5" aria-label={`Sélectionner ${m.nom}`} /></td>
                <td className="px-2 py-3 text-slate-800"><button onClick={() => setFicheId(m.id)} className="font-bold text-encre underline decoration-trait underline-offset-4 hover:decoration-fort text-left">{m.nom}</button><VisiteBadge m={m} /><ModifBadge m={m} champ="nom" /></td>
                <td className="px-2 py-3 min-w-[150px] text-slate-600 break-all">{m.email}<br /><MailBloqueBadge m={m} /><ModifBadge m={m} champ="email" /></td>
                <td className="px-2 py-3 text-slate-400">{m.tel || "-"}<br /><ModifBadge m={m} champ="tel" /></td>
                <td className="px-2 py-3 text-slate-500">
                  {m.type}<RemiseBadge m={m} /><PaiementAlerteBadge m={m} /><ModifBadge m={m} champ="type" />
                  {typeof m.montantPaye === "number" && (
                    <span className="block text-[12px] text-amber-700" title="Montant réellement payé (réduction)">💶 {m.montantPaye} €</span>
                  )}
                  <span className="block mt-0.5"><SexeBadge m={m} /><JustifBadge m={m} />{m.justificatif && !readOnly && <button onClick={() => supprimerJustificatif(m)} title="Supprimer le justificatif de scolarité" className="text-[12px] text-red-600 bg-red-50 hover:bg-red-100 px-1.5 py-0.5 rounded ml-1">🗑 suppr.</button>}</span>
                </td>
                <td className="px-2 py-3">
                  <div className="flex flex-col gap-1">
                    {m.paymentMethod === "online" ? (
                      <span className="text-blue-600 text-xs">En ligne</span>
                    ) : m.paymentMethod === "virement" ? (
                      <span className="text-amber-600 text-xs">Virement</span>
                    ) : (
                      <span className="text-slate-500 text-xs">–</span>
                    )}
                    {(() => {
                      const b = virementBadge(m);
                      if (!b) return null;
                      return (
                        <span
                          className="text-[12px] text-blue-700 bg-blue-50 border border-blue-200 px-1.5 py-0.5 rounded inline-flex items-center gap-1 w-fit"
                          title={`RIB envoyé ${b.count} fois — dernier le ${b.lastFr}`}
                        >
                          <Landmark className="w-2.5 h-2.5" /> RIB {b.count}× {b.lastFr && `· ${b.lastFr}`}
                        </span>
                      );
                    })()}
                  </div>
                </td>
                <td className="px-2 py-3">
                  {m.newsOptIn === true ? (
                    <span className="flex flex-nowrap-keep items-center gap-1 text-emerald-600 text-xs"><Bell className="w-3 h-3" /> Oui</span>
                  ) : (
                    <span className="flex flex-nowrap-keep items-center gap-1 text-slate-500 text-xs"><BellOff className="w-3 h-3" /> Non</span>
                  )}
                </td>
                <td className="px-2 py-3">
                  {m.photoConsent === true ? (
                    <span className="flex flex-nowrap-keep items-center gap-1 text-violet-600 text-xs"><Camera className="w-3 h-3" /> Oui</span>
                  ) : (
                    <span className="flex flex-nowrap-keep items-center gap-1 text-orange-800 text-xs"><CameraOff className="w-3 h-3" /> Non</span>
                  )}
                </td>
                <td className="px-2 py-3">
                  {!readOnly ? (
                    <label className="flex flex-nowrap-keep items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!!m.ok}
                        onChange={(e) => togglePaiement(m.id, e.target.checked)}
                      />
                      {m.ok ? (
                        <span className="text-emerald-600 text-xs">Payé</span>
                      ) : (
                        <span className="text-red-500 text-xs">En attente</span>
                      )}
                    </label>
                  ) : (
                    <span className={`text-xs ${m.ok ? "text-emerald-600" : "text-red-500"}`}>
                      {m.ok ? "Payé" : "En attente"}
                    </span>
                  )}
                </td>
                <td className="px-2 py-3">
                  <div className="flex gap-1">
                    {!readOnly && m.ok && (
                      <button
                        onClick={() => sendEmail(m)}
                        disabled={sendingEmail === m.id}
                        className="btn-primary !px-2 !py-1 !text-xs !bg-gradient-to-r !from-emerald-500 !to-teal-500"
                        title="Envoyer l'email de confirmation"
                      >
                        <Send className="w-3 h-3" />
                      </button>
                    )}
                    {!readOnly && !m.ok && (
                      <button
                        onClick={() => sendPaymentReminder(m)}
                        disabled={reminderId === m.id}
                        className="btn-primary !px-2 !py-1 !text-xs !bg-gradient-to-r !from-purple-500 !to-pink-500"
                        title="Envoyer un rappel de paiement par email"
                      >
                        <AlarmClock className="w-3 h-3" />
                      </button>
                    )}
                    {!readOnly && !m.ok && m.paymentMethod === "virement" && (
                      <button
                        onClick={() => sendVirementReminder(m)}
                        disabled={virementId === m.id}
                        className="btn-primary !px-2 !py-1 !text-xs !bg-gradient-to-r !from-blue-500 !to-cyan-500"
                        title="Envoyer le RIB par email (rappel virement)"
                      >
                        <Landmark className="w-3 h-3" />
                      </button>
                    )}
                    <button onClick={() => onRecu(m)} disabled={!m.ok} className="btn-primary !px-2 !py-1 !text-xs disabled:opacity-30" title={m.ok ? "Reçu" : "Reçu : possible une fois l'adhésion payée"}>
                      <Receipt className="w-3 h-3" />
                    </button>
                    {!readOnly && (
                      <>
                        <button onClick={() => toggleAttente(m)} className={`btn-ghost !px-2 !py-1 !text-xs ${m.enAttente ? "!bg-amber-100 !text-amber-800" : ""}`} title={m.enAttente ? "Sortir de l'attente" : "Mettre en attente (mettre de côté)"}>{m.enAttente ? "▶" : "⏸"}</button>
                        <button onClick={() => onEdit(m)} className="btn-primary !px-2 !py-1 !text-xs" title="Modifier">
                          <Pencil className="w-3 h-3" />
                        </button>
                      </>
                    )}
                    {!readOnly && (
                      <button
                        onClick={() => resetCode(m)}
                        disabled={resettingId === m.id}
                        className="btn-primary !px-2 !py-1 !text-xs !bg-gradient-to-r !from-amber-500 !to-orange-500"
                        title="Réinitialiser le code (envoie un nouveau code par email)"
                      >
                        <KeyRound className="w-3 h-3" />
                      </button>
                    )}
                    {!readOnly && (
                      <button onClick={() => del(m.id)} className="btn-danger !px-2 !py-1 !text-xs" title="Supprimer">
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={9} className="p-6 text-center text-slate-400">Aucun adhérent.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* 👋 Anciens membres (non réadhérés) */}
      {(db.formerMembers ?? []).length > 0 && (
        <FormerMembersSection formerMembers={db.formerMembers!} db={db} onPersist={onPersist} readOnly={readOnly} />
      )}
      {fiche && (
        <FicheAdherent
          m={fiche}
          db={db}
          readOnly={!!readOnly}
          onClose={() => setFicheId(null)}
          onEdit={() => { setFicheId(null); onEdit(fiche); }}
          onRecu={() => onRecu(fiche)}
          onPaiement={() => togglePaiement(fiche.id, !fiche.ok)}
          onRappel={() => sendPaymentReminder(fiche)}
          onCode={() => resetCode(fiche)}
          onConfirmation={() => sendEmail(fiche)}
        />
      )}
    </div>
  );
}

function FormerMembersSection({
  formerMembers,
  db,
  onPersist,
  readOnly,
}: {
  formerMembers: FormerMember[];
  db: DB;
  onPersist: (db: DB) => Promise<void>;
  readOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);

  // Grouper par saison
  const bySaison = useMemo(() => {
    const map = new Map<string, FormerMember[]>();
    for (const fm of formerMembers) {
      const key = fm.saison || "Inconnue";
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(fm);
    }
    return Array.from(map.entries()).reverse();
  }, [formerMembers]);

  return (
    <div className="mt-6 pt-5 border-t border-red-200">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between"
      >
        <div className="flex flex-nowrap-keep items-center gap-2">
          <span className="text-lg shrink-0">👋</span>
          <div>
            <p className="text-sm font-semibold text-red-700">
              Anciens membres non réadhérés ({formerMembers.length})
            </p>
            <p className="text-xs text-red-600">Personnes supprimées après date limite — à retirer du groupe WhatsApp</p>
          </div>
        </div>
        <span className={`text-red-600 transition-transform ${open ? "rotate-180" : ""}`}>▼</span>
      </button>

      {open && (
        <div className="mt-3 space-y-4">
          {bySaison.map(([saison, members]) => (
            <div key={saison}>
              <p className="text-xs font-semibold text-slate-500 uppercase tracking-widest mb-2">
                Saison {saison}
              </p>
              <div className="space-y-1">
                {members.map((fm, i) => (
                  <div
                    key={`${fm.email}-${i}`}
                    className="flex items-center justify-between bg-red-50 border border-red-200 rounded-lg px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-700 truncate">{fm.nom}</p>
                      <p className="text-xs text-slate-400">{fm.email} · {fm.type}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 ml-2">
                      <p className="text-[12px] text-red-600">
                        {new Date(fm.removedAt).toLocaleDateString("fr-FR")}
                      </p>
                      {!readOnly && (
                        <button
                          onClick={async () => {
                            const updated = (db.formerMembers ?? []).filter((_, j) => {
                              // Trouver l'index global de cet élément
                              const globalIdx = formerMembers.indexOf(fm);
                              return j !== globalIdx;
                            });
                            await onPersist({ ...db, formerMembers: updated });
                          }}
                          className="text-red-600 hover:text-red-600 transition p-0.5"
                          title="Retirer de la liste"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}

          {!readOnly && (
            <button
              onClick={async () => {
                if (!confirm(
                  `Vider la liste des ${formerMembers.length} ancien(s) membre(s) ?\n\n` +
                  `Faites-le uniquement après les avoir retirés du groupe WhatsApp.`
                )) return;
                await onPersist({ ...db, formerMembers: [] });
              }}
              className="btn-danger !text-xs w-full"
            >
              <Trash2 className="w-3.5 h-3.5" /> Vider la liste (après nettoyage WhatsApp)
            </button>
          )}
        </div>
      )}
    </div>
  );
}


/** 👤 Fiche complète d'un adhérent : tout au même endroit, avec les actions principales */
function FicheAdherent({ m, db, readOnly, onClose, onEdit, onRecu, onPaiement, onRappel, onCode, onConfirmation }: {
  m: Membre; db: DB; readOnly: boolean; onClose: () => void;
  onEdit: () => void; onRecu: () => void; onPaiement: () => void; onRappel: () => void; onCode: () => void; onConfirmation: () => void;
}) {
  const nom = m.nom.toLowerCase();
  const tournois = [
    ...(db.inscrits_tournoi || []).map((i) => ({ i, t: (db.config_tournois || []).find((t) => t.id === i.tournoiId), saison: `${db.y1}-${db.y2}` })),
    ...(db.archives || []).flatMap((a) => (a.inscrits_tournoi || []).map((i) => ({ i, t: (a.config_tournois || []).find((t) => t.id === i.tournoiId), saison: `${a.y1}-${a.y2}` }))),
  ].filter((x) => x.t && (x.i.joueurs || "").toLowerCase().includes(nom));
  const tshirts = (db.tshirtOrders || []).filter((o) => o.membreId === m.id);
  const jour = (iso?: string) => (iso ? premierDuMois(new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })) : "");
  const ligne = (titre: string, valeur: React.ReactNode) => (
    <div className="grid grid-cols-[9rem_1fr] gap-3 py-2 border-b border-clair"><dt className="text-slate-600 font-bold">{titre}</dt><dd className="min-w-0 break-words">{valeur}</dd></div>
  );
  return (
    <div className="fixed inset-0 z-[2100] bg-black/40 flex justify-end" onClick={onClose} role="dialog" aria-modal="true" aria-labelledby="titre-fiche">
      <div className="w-full h-full bg-slate-50 overflow-y-auto shadow-2xl" style={{ maxWidth: "34rem" }} onClick={(e) => e.stopPropagation()}>
        <div className="sticky top-0 bg-white border-b border-trait px-5 py-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="titre-fiche" className="font-display text-3xl text-encre leading-none">{m.nom}</h2>
            <p className={`mt-1 font-bold ${m.ok ? "text-[#157A55]" : "text-[#C62828]"}`}>{m.ok ? "Cotisation payée" : m.enAttente ? "Inscription mise de côté" : "Cotisation pas encore payée"}</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-slate-50" aria-label="Fermer la fiche"><X className="w-6 h-6" /></button>
        </div>

        <div className="p-5 space-y-5">
          {!readOnly && (
            <div className="flex flex-wrap gap-2">
              <button onClick={onEdit} className="btn-ghost"><Pencil className="w-4 h-4" /> Modifier</button>
              <button onClick={onPaiement} className={m.ok ? "btn-ghost" : "btn-primary"}><CheckCircle2 className="w-4 h-4" /> {m.ok ? "Annuler le paiement" : "Valider le paiement"}</button>
              {m.ok && <button onClick={onRecu} className="btn-ghost"><Receipt className="w-4 h-4" /> Reçu</button>}
              {m.ok && <button onClick={onConfirmation} className="btn-ghost"><Mail className="w-4 h-4" /> Mail de confirmation</button>}
              {!m.ok && <button onClick={onRappel} className="btn-ghost"><AlarmClock className="w-4 h-4" /> Rappel de paiement</button>}
              <button onClick={onCode} className="btn-ghost"><KeyRound className="w-4 h-4" /> Nouveau code</button>
            </div>
          )}

          <section className="bg-white rounded-xl border border-trait px-4 py-2">
            <h3 className="font-display text-2xl text-encre pt-2">Coordonnées</h3>
            <dl>
              {ligne("Mail", m.email)}
              {ligne("Téléphone", m.tel || "non renseigné")}
              {ligne("Catégorie", `${m.type}${remiseSaison(db, m)?.statut === "acceptee" ? ", tarif remisé" : ""}`)}
              {ligne("Paiement", `${m.paymentMethod === "virement" ? "virement" : "en ligne"}${m.paymentDate ? `, le ${jour(m.paymentDate)}` : ""}${typeof m.montantPaye === "number" ? `, ${m.montantPaye} €` : ""}`)}
              {ligne("News du club", m.newsOptIn ? "oui" : "non")}
              {ligne("Droit à l'image", m.photoConsent ? "oui" : "non")}
              {ligne("Conditions", m.conditionsAcceptees ? `${m.conditionsAcceptees.textes} : acceptés le ${jour(m.conditionsAcceptees.le)} (saison ${m.conditionsAcceptees.saison})` : "pas d'acceptation enregistrée")}
              {m.vuLe && ligne("Dernière visite", jour(m.vuLe))}
            </dl>
          </section>

          {!!m.coordonneesModifiees?.length && (
            <section className="bg-white rounded-xl border border-trait px-4 py-3">
              <h3 className="font-display text-2xl text-encre">Changements faits par l&apos;adhérent</h3>
              <ul className="mt-2 space-y-1">
                {m.coordonneesModifiees.map((c, k) => (
                  <li key={k} className="text-slate-700">{jour(c.at)} : {c.champ === "email" ? "mail" : c.champ === "tel" ? "téléphone" : c.champ === "type" ? "catégorie" : "nom"} « {c.avant || "vide"} » → « {c.apres} »</li>
                ))}
              </ul>
            </section>
          )}

          <section className="bg-white rounded-xl border border-trait px-4 py-3">
            <h3 className="font-display text-2xl text-encre">Tournois joués</h3>
            {tournois.length === 0 ? <p className="text-slate-600 mt-1">Aucun tournoi pour l&apos;instant.</p> : (
              <ul className="mt-2 space-y-1">
                {tournois.map(({ i, t, saison }) => (
                  <li key={i.id + saison} className="flex justify-between gap-3 text-slate-700">
                    <span className="min-w-0">{t!.name} <span className="text-slate-500">({saison})</span></span>
                    {i.resultat && <span className="font-bold tabular-nums shrink-0">{i.resultat}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {tshirts.length > 0 && (
            <section className="bg-white rounded-xl border border-trait px-4 py-3">
              <h3 className="font-display text-2xl text-encre">T-shirts</h3>
              <ul className="mt-2 space-y-1">
                {tshirts.map((o) => <li key={o.id} className="text-slate-700">Taille {o.taille}{o.couleur ? `, ${o.couleur}` : ""}{o.nomFloque ? `, floqué « ${o.nomFloque} »` : ""} : <b className={o.paid ? "text-[#157A55]" : "text-[#C62828]"}>{o.paid ? "payé" : "pas encore payé"}</b></li>)}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

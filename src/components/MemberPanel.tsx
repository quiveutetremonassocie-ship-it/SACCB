"use client";

import { LogOut, MessageCircle, UserCircle2, Trophy, KeyRound, Mail, Eye, EyeOff, RefreshCw, ChevronDown, ChevronUp, X, Star, Bell, BellOff, FileSignature, ShieldCheck, ArrowRight, HelpCircle, Smartphone } from "lucide-react";
import confetti from "canvas-confetti";
import Link from "next/link";
import TshirtOrderForm from "./TshirtOrderForm";
import RecuModal from "./admin/RecuModal";
import ReportsModal from "./modals/ReportsModal";
import OfficialDocsModal from "./modals/OfficialDocsModal";
import { PRIX } from "@/lib/types";
import type { ClubConfig, Membre, ReunionReport, OfficialDoc } from "@/lib/types";
import { useState, useMemo, useEffect } from "react";
import { MemberSession, clearMemberSession, setMemberSession, getMemberSession, garderCleOnglet } from "@/lib/useMemberSession";
import { memberChangeCode, memberContact, accepterConditions, memberSetType, memberUpdateNewsOptIn, memberToggleRenewalSkip, publicUploadJustificatif } from "@/lib/db";
import { Tournoi, InscritTournoi, SeasonArchive, joueursCourts, lireResultat } from "@/lib/types";
import { dateISO } from "@/lib/agenda";
import ProcurationModal from "./modals/ProcurationModal";
import BandeauConditions from "@/components/BandeauConditions";
import ConvocationAG from "./ConvocationAG";
import Astreinte from "./Astreinte";
import TournoisInternes from "./TournoisInternes";
import MonParcours from "./MonParcours";
import { membreInterne, type ProfilCompte } from "@/lib/db";
import ChoixPersonne from "./ChoixPersonne";
import { useTelephoneSansIcone } from "./GuideTelephone";
import { premierDuMois } from "@/lib/premierDuMois";

export default function MemberPanel({
  session,
  y1,
  y2,
  whatsappLink,
  astreinte,
  inscCloseDate,
  configTournois = [],
  inscritsTournoi = [],
  archives = [],
  onClose,
  onBack,
  autoOpenProcuration = false,
  onProcurationOpened,
  helloassoUrls,
  presidentName,
  clubConfig,
  reunionReports = [],
  officialDocs = [],
  officialDocsOpen = false,
  smashUrl,
  lienReglement = "",
  justificatifManquant = false,
  justificatifInfo,
  adherent,
  onJustificatifSent,
  onSessionChange,
  onConditionsAcceptees,
  assemblees,
  onAssemblees,
  ouvrirSur,
  onOuvert,
  profils = [],
  onChangerProfil,
}: {
  profils?: ProfilCompte[]; // 👥 personnes inscrites avec le même mail
  onChangerProfil?: (s: MemberSession) => void;
  ouvrirSur?: import("@/lib/liensActu").DestinationEspace | null; // 🔗 endroit à ouvrir directement (bouton d'une actu)
  onOuvert?: () => void;
  session: MemberSession;
  onSessionChange?: (s: MemberSession) => void; // ✏️ après un changement d'email
  y1: number;
  y2: number;
  whatsappLink?: string | null;
  astreinte?: { tel: string; note?: string };
  inscCloseDate?: string;
  configTournois?: Tournoi[];
  inscritsTournoi?: InscritTournoi[];
  archives?: SeasonArchive[];
  onClose: () => void;
  onBack?: () => void;
  autoOpenProcuration?: boolean;
  onProcurationOpened?: () => void;
  helloassoUrls?: { mixte?: string; adulte?: string; etudiant?: string };
  presidentName?: string;
  clubConfig?: ClubConfig;
  reunionReports?: ReunionReport[];
  officialDocs?: OfficialDoc[];
  officialDocsOpen?: boolean;
  smashUrl?: string;
  lienReglement?: string; // 📜 règlement intérieur, cité dans la case à cocher du renouvellement
  justificatifManquant?: boolean;
  justificatifInfo?: { fourni: boolean; date?: string; nom?: string };
  adherent?: { id?: string; nom: string; type: "Adulte" | "Etudiant"; montantPaye?: number; ok: boolean; remise?: "demandee" | "acceptee" | "refusee"; lienRemise?: string; infosConfirmees?: boolean; conditionsAFaire?: boolean };
  onJustificatifSent?: () => void;
  onConditionsAcceptees?: () => void;
  assemblees?: import("@/lib/db").AssembleeAdherent[]; // 🏛️ assemblées générales à venir où cette personne est convoquée
  onAssemblees?: (liste: import("@/lib/db").AssembleeAdherent[]) => void;
}) {
  const [justifReplace, setJustifReplace] = useState(false);
  // 🎓 Envoi du justificatif de scolarité depuis l'espace membre
  const [justifSending, setJustifSending] = useState(false);
  const [justifMsg, setJustifMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // Code en mémoire, ou saisi dans l'encadré (sessions admin : aucun code gardé)
  const storedCode = session.memberCode || session.adminCode || (typeof window !== "undefined" ? sessionStorage.getItem("saccb_member_code") : "") || "";
  const [justifCode, setJustifCode] = useState("");
  async function sendJustificatif(file: File | undefined) {
    if (!file) return;
    const code = storedCode || justifCode.trim();
    if (!code) { setJustifMsg({ ok: false, text: "Entrez d'abord votre code personnel (ou admin) ci-dessus." }); return; }
    if (!["application/pdf", "image/jpeg", "image/png"].includes(file.type)) { setJustifMsg({ ok: false, text: "PDF, JPG ou PNG uniquement." }); return; }
    if (file.size > 10 * 1024 * 1024) { setJustifMsg({ ok: false, text: "Fichier trop lourd (10 Mo max)." }); return; }
    setJustifSending(true);
    // Fiche adhérent réelle (un compte admin a un identifiant de session « admin-… »)
    const r = await publicUploadJustificatif({ email: session.email, code, membreId: adherent?.id || session.membreId, file });
    setJustifSending(false);
    if (r.ok) { setJustifMsg({ ok: true, text: "Justificatif envoyé, merci ! Le bureau le voit dans l'admin." }); setJustifReplace(false); onJustificatifSent?.(); }
    else setJustifMsg({ ok: false, text: r.reason || "Erreur lors de l'envoi." });
  }
  // 🎉 Petite explosion de confettis quand l'adhérent ouvre son espace.
  // Ne se déclenche qu'une fois par ouverture du panel (useEffect deps vides).
  useEffect(() => {
    const t = setTimeout(() => {
      confetti({ particleCount: 80, spread: 60, origin: { y: 0.35 }, ticks: 120 });
    }, 250);
    return () => clearTimeout(t);
  }, []);

  // 🎉 Confettis sur clic du badge : effet "ouverture de paquet cadeau".
  function celebrateBadge() {
    confetti({ particleCount: 120, spread: 80, origin: { y: 0.4 }, startVelocity: 35 });
    setTimeout(() => {
      confetti({ particleCount: 60, spread: 100, origin: { y: 0.5, x: 0.3 }, startVelocity: 25 });
      confetti({ particleCount: 60, spread: 100, origin: { y: 0.5, x: 0.7 }, startVelocity: 25 });
    }, 150);
  }

  const [histOpen, setHistOpen] = useState(false);
  const [classementOpen, setClassementOpen] = useState(false);
  const [openTournois, setOpenTournois] = useState<Set<string>>(new Set());
  const [recuOpen, setRecuOpen] = useState(false);
  // 🗂 Onglet affiché dans l'espace membre
  const [onglet, setOnglet] = useState<"accueil" | "tournois" | "compte">("accueil");
  // Code personnel connu (session, onglet ou admin) pour les tournois du club
  const codePerso = (() => {
    try { return session.memberCode || session.adminCode || sessionStorage.getItem("saccb_member_code") || ""; } catch { return session.memberCode || ""; }
  })();
  // 🔴 Un tournoi du club est en cours et j'y joue : on ouvre directement l'onglet « Mes tournois »
  const [tournoiEnDirect, setTournoiEnDirect] = useState(false);
  useEffect(() => {
    if (!codePerso) return;
    membreInterne("membre_interne", session.email, codePerso).then((r) => {
      const direct = !!r.tournois?.some((t) => t.monBinome && t.live && !t.live.termine);
      setTournoiEnDirect(direct);
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const telSansIcone = useTelephoneSansIcone();
  const [reportsModalOpen, setReportsModalOpen] = useState(false);
  const [officialDocsModalOpen, setOfficialDocsModalOpen] = useState(false);
  // 🚪 État : ce membre a-t-il dit "je ne renouvelle pas pour cette saison" ?
  const currentSeasonKey = `${y1}-${y2}`;
  const [renewalSkipped, setRenewalSkipped] = useState<boolean>(
    session.renewalSkippedFor === currentSeasonKey
  );
  const [togglingSkip, setTogglingSkip] = useState(false);

  async function toggleRenewalSkip() {
    const code = session.memberCode || session.adminCode || sessionStorage.getItem("saccb_member_code") || "";
    if (!code) {
      alert("Reconnectez-vous à votre espace adhérent pour modifier cette préférence.");
      return;
    }
    setTogglingSkip(true);
    const r = await memberToggleRenewalSkip(session.email, code, session.membreId, !renewalSkipped);
    setTogglingSkip(false);
    if (r.ok) {
      setRenewalSkipped(!renewalSkipped);
      // Met à jour la session locale
      const updated = { ...session, renewalSkippedFor: r.renewalSkippedFor || undefined };
      setMemberSession(updated);
    } else {
      // 🔍 Affiche le vrai message d'erreur du serveur (au lieu d'un générique)
      const reason = r.reason || "Erreur inconnue";
      if (reason.toLowerCase().includes("session")) {
        alert("Votre session a expiré. Reconnectez-vous à votre espace adhérent pour modifier cette préférence.");
      } else {
        alert("Erreur : " + reason);
      }
    }
  }

  function toggleTournoi(id: string) {
    setOpenTournois(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }
  // ✏️ Mes coordonnées (email, téléphone)
  const [showContact, setShowContact] = useState(false);
  const [contactEmail, setContactEmail] = useState(session.email);
  const [contactTel, setContactTel] = useState("");
  const [telActuel, setTelActuel] = useState<string | null>(null);
  const [contactMsg, setContactMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [contactLoading, setContactLoading] = useState(false);
  const codeMembre = () => session.memberCode || session.adminCode || (typeof window !== "undefined" ? sessionStorage.getItem("saccb_member_code") : "") || "";
  async function ouvrirContact() {
    const ouvrir = !showContact;
    setShowContact(ouvrir);
    setContactMsg(null);
    if (!ouvrir) return;
    setContactEmail(session.email);
    const r = await memberContact(session.email, codeMembre(), session.membreId);
    if (r.ok) { setTelActuel(r.tel || ""); setContactTel(r.tel || ""); }
    else setContactMsg({ ok: false, text: r.reason || "Impossible de lire tes coordonnées." });
  }
  async function enregistrerContact(e: React.FormEvent) {
    e.preventDefault();
    const nouvelEmail = contactEmail.trim().toLowerCase();
    const changeEmail = nouvelEmail !== session.email.toLowerCase();
    if (changeEmail && !confirm(`Ta nouvelle adresse sera « ${nouvelEmail} ».

C'est elle que tu utiliseras pour te connecter et qui recevra les mails du club. Continuer ?`)) return;
    setContactLoading(true);
    setContactMsg(null);
    const r = await memberContact(session.email, codeMembre(), session.membreId, { newEmail: nouvelEmail, newTel: contactTel.trim() });
    setContactLoading(false);
    if (!r.ok) { setContactMsg({ ok: false, text: r.reason || "Erreur." }); return; }
    if (r.inchange) { setContactMsg({ ok: true, text: "Rien n'a changé." }); return; }
    setTelActuel(r.tel || "");
    if (changeEmail) {
      const s = { ...session, email: nouvelEmail };
      setMemberSession(s);
      onSessionChange?.(s);
    }
    setContactMsg({ ok: true, text: "Coordonnées enregistrées ✓" + (changeEmail && (r.nbFiches || 1) > 1 ? ` (adresse changée sur les ${r.nbFiches} fiches de ton compte)` : "") });
  }

  // ✅ Renouvellement : l'adhérent revoit et confirme ses informations (nom, mail, téléphone) avant de payer
  const [infosOk, setInfosOk] = useState(adherent?.infosConfirmees === true);
  useEffect(() => { if (adherent?.infosConfirmees) setInfosOk(true); }, [adherent?.infosConfirmees]);
  const [renNom, setRenNom] = useState(session.nom);
  const [renEmail, setRenEmail] = useState(session.email);
  const [renTel, setRenTel] = useState("");
  const [renCharge, setRenCharge] = useState(false);
  const [renLoading, setRenLoading] = useState(false);
  const [renMsg, setRenMsg] = useState<string | null>(null);
  const [renCond, setRenCond] = useState(false); // 📜 CGU, CGV et confidentialité : à accepter à chaque renouvellement
  const [condFaites, setCondFaites] = useState(false); // 📜 bandeau accepté pendant cette visite → « Merci »
  async function accepterBandeau() {
    const r = await accepterConditions(session.email, session.membreId);
    if (r.ok) { setCondFaites(true); onConditionsAcceptees?.(); }
    return r;
  }
  async function chargerInfos(modifier = false) {
    setRenMsg(null);
    const r = await memberContact(session.email, codeMembre(), session.membreId);
    if (!r.ok) { setRenMsg(r.reason || "Impossible de lire vos informations."); return; }
    setRenNom(r.nom || session.nom); setRenEmail(r.email || session.email); setRenTel(r.tel || "");
    if (r.infosConfirmees && !modifier) setInfosOk(true);
    setRenCharge(true);
  }
  useEffect(() => {
    if (session.paid === false && !infosOk && !renCharge) chargerInfos();
  }, [session.paid]); // eslint-disable-line react-hooks/exhaustive-deps
  async function confirmerInfos() {
    const nouvelEmail = renEmail.trim().toLowerCase();
    const changeEmail = nouvelEmail !== session.email.toLowerCase();
    if (!renNom.trim() || !nouvelEmail) { setRenMsg("Indiquez votre nom et votre adresse mail."); return; }
    if (!renCond) { setRenMsg("Cochez la case pour accepter les conditions de l'adhésion."); return; }
    if (changeEmail && !confirm(`Votre nouvelle adresse sera « ${nouvelEmail} ».\n\nC'est elle que vous utiliserez pour vous connecter et qui recevra les mails du club. Continuer ?`)) return;
    setRenLoading(true);
    setRenMsg(null);
    const r = await memberContact(session.email, codeMembre(), session.membreId, { newNom: renNom.trim(), newEmail: nouvelEmail, newTel: renTel.trim(), confirmer: true, conditionsAcceptees: renCond });
    setRenLoading(false);
    if (!r.ok) { setRenMsg(r.reason || "Erreur, réessayez."); return; }
    const s = { ...session, email: r.email || session.email, nom: r.nom || session.nom, ...(r.jeton ? { jeton: r.jeton } : {}) };
    if (s.email !== session.email || s.nom !== session.nom) { setMemberSession(s); onSessionChange?.(s); }
    setInfosOk(true);
  }

  // 🎓 Renouvellement : adulte ou étudiant cette saison
  const [typeLoading, setTypeLoading] = useState(false);
  const [typeMsg, setTypeMsg] = useState<string | null>(null);
  // 💶 Tarif adulte remisé : demandé → le bureau accepte (lien de paiement) ou refuse
  const [remiseEtat, setRemiseEtat] = useState(adherent?.remise);
  useEffect(() => { setRemiseEtat(adherent?.remise); }, [adherent?.remise]);
  const typeChoisi = remiseEtat === "demandee" || remiseEtat === "acceptee" ? "AdulteRemise" : session.type;
  async function choisirType(t: "Adulte" | "Etudiant" | "AdulteRemise") {
    if (t === typeChoisi) return;
    if (t === "AdulteRemise" && !confirm("Demander le tarif réduit ?\n\nLe bureau étudie ta demande et te répond par mail. Tu ne pourras payer qu'après sa réponse.")) return;
    setTypeLoading(true);
    setTypeMsg(null);
    const r = await memberSetType(session.email, codeMembre(), session.membreId, t);
    setTypeLoading(false);
    if (!r.ok) { setTypeMsg(r.reason || "Erreur, réessayez."); return; }
    setRemiseEtat(r.remise);
    if (t === "AdulteRemise") { setTypeMsg(null); return; }
    const s = { ...session, type: t };
    setMemberSession(s);
    onSessionChange?.(s);
    setTypeMsg(t === "Etudiant" ? "C'est noté : tarif étudiant. Pensez à envoyer votre justificatif de scolarité ci-dessous." : "C'est noté : tarif adulte.");
  }

  const [showCodeForm, setShowCodeForm] = useState(false);
  const [oldCode, setOldCode] = useState("");
  const [newCode, setNewCode] = useState("");
  const [confirmCode, setConfirmCode] = useState("");
  const [showOld, setShowOld] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [codeMsg, setCodeMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [codeLoading, setCodeLoading] = useState(false);

  // Préférence news
  const [newsOptIn, setNewsOptIn] = useState(session.newsOptIn !== false);
  const [newsLoading, setNewsLoading] = useState(false);
  const [newsMsg, setNewsMsg] = useState<string | null>(null);

  // Procuration AG (peut etre auto-ouverte depuis un lien email)
  const [showProcuration, setShowProcuration] = useState(false);
  const procurationPour = (assemblees ?? []).find((ag) => !ag.annulee); // 🏛️ la procuration est remplie pour la prochaine assemblée
  useEffect(() => {
    if (autoOpenProcuration && session.paid === true) {
      setShowProcuration(true);
      onProcurationOpened?.();
    }
  }, [autoOpenProcuration, session.paid, onProcurationOpened]);

  // 🔗 Ouverture directe d'un endroit (bouton « Changer mon numéro » d'une actualité…)
  useEffect(() => {
    if (!ouvrirSur) return;
    // (juste après la connexion, la convocation met un instant à arriver du serveur : on l'attend)
    const defiler = (id: string, essais = 1) => setTimeout(() => {
      const el = document.getElementById(id);
      if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); else if (essais > 1) defiler(id, essais - 1);
    }, 150);
    if (ouvrirSur === "coordonnees") { setOnglet("compte"); if (!showContact) void ouvrirContact(); defiler("mp-coordonnees"); }
    else if (ouvrirSur === "code") { setOnglet("compte"); setShowCodeForm(true); defiler("mp-code"); }
    else if (ouvrirSur === "reinscription") { setOnglet("accueil"); defiler("mp-renouvellement"); }
    else if (ouvrirSur === "tshirt") { setOnglet("accueil"); defiler("mp-tshirt"); }
    else if (ouvrirSur === "ag") { setOnglet("accueil"); defiler("mp-ag", 40); }
    else if (ouvrirSur === "tournois") { setOnglet("tournois"); }
    else if (ouvrirSur === "procuration") { setOnglet("compte"); if (session.paid === true) setShowProcuration(true); }
    onOuvert?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ouvrirSur]);

  async function toggleNews() {
    const next = !newsOptIn;
    setNewsLoading(true);
    setNewsMsg(null);
    // On a besoin du code — stocké dans adminCode pour les admins, sinon via sessionStorage
    const code = session.memberCode || session.adminCode || sessionStorage.getItem("saccb_member_code") || "";
    const r = await memberUpdateNewsOptIn(session.email, code, session.membreId, next);
    setNewsLoading(false);
    if (r.ok) {
      setNewsOptIn(next);
      // Mettre à jour la session en localStorage
      setMemberSession({ ...session, newsOptIn: next });
      setNewsMsg(next ? "Vous recevrez les news de l’association." : "Vous ne recevrez plus les news.");
      setTimeout(() => setNewsMsg(null), 3000);
    } else {
      setNewsMsg("Erreur, réessayez.");
    }
  }

  // Historique : fusionner saison courante + archives, garder tournois passés
  const today = new Date().toISOString().slice(0, 10);

  // Strict < : un tournoi qui a lieu aujourd'hui n'est pas encore « passé ». Date illisible : jamais « passé ».
  // (dateISO comprend aussi « 27 novembre 2026 », la façon dont le bureau écrit souvent la date)
  const isDatePast = (date: string) => !!dateISO(date) && dateISO(date) < today;

  const allSeasons = useMemo(() => {
    // Tournois de la saison en cours déjà rangés dans les archives : une seule ligne pour la saison
    const memeSaison = (a: SeasonArchive) => a.y1 === y1 && a.y2 === y2;
    const dejaRanges = (archives ?? []).filter(memeSaison);
    const current = {
      y1, y2,
      config_tournois: [...dejaRanges.flatMap((a) => a.config_tournois ?? []), ...configTournois],
      inscrits_tournoi: [...dejaRanges.flatMap((a) => a.inscrits_tournoi ?? []), ...inscritsTournoi],
      membresCount: 0,
    };
    return [...(archives ?? []).filter((a) => !memeSaison(a)), current]
      .map((s) => {
        const past = (s.config_tournois ?? []).filter((t) => isDatePast(t.date));
        if (past.length === 0) return null;
        return {
          label: `${s.y1}–${s.y2}`,
          tournois: past.map((t) => {
            const inscrits = (s.inscrits_tournoi ?? []).filter((i) => i.tournoiId === t.id);
            const myEntry = inscrits.find((i) =>
              i.joueurs.toLowerCase().includes(session.nom.toLowerCase())
            );
            return { tournoi: t, myEntry, totalEquipes: inscrits.length };
          }),
        };
      })
      .filter(Boolean)
      .reverse() as { label: string; tournois: { tournoi: Tournoi; myEntry: InscritTournoi | undefined; totalEquipes: number }[] }[];
  }, [archives, configTournois, inscritsTournoi, y1, y2, today, session.nom]);

  const totalPast = allSeasons.reduce((s, a) => s + a.tournois.length, 0);

  // 📊 Stats perso de l'adhérent (saison courante + archives)
  const personalStats = useMemo(() => {
    const nomLower = session.nom.toLowerCase();
    const allInscrits = [
      ...inscritsTournoi,
      ...(archives ?? []).flatMap((a) => a.inscrits_tournoi ?? []),
    ];
    // Mes inscriptions (toutes saisons confondues)
    const mine = allInscrits.filter((i) => i.joueurs.toLowerCase().includes(nomLower));
    // Saison courante uniquement
    const mineCurrent = inscritsTournoi.filter((i) => i.joueurs.toLowerCase().includes(nomLower));
    // Podiums (rang 1-3) toutes saisons
    let podiums = 0;
    let wins = 0;
    for (const i of mine) {
      if (!i.resultat) continue;
      const rank = lireResultat(i.resultat)?.rank;
      if (!rank) continue;
      if (rank === 1) wins++;
      if (rank <= 3) podiums++;
    }
    // Équipiers uniques (sans soi-même)
    const partners = new Set<string>();
    for (const i of mine) {
      const noms = i.joueurs.split(/[\/&,+]/).map((s) => s.trim()).filter(Boolean);
      for (const n of noms) {
        if (n.toLowerCase() !== nomLower && !n.toLowerCase().includes(nomLower)) {
          partners.add(n);
        }
      }
    }
    return {
      totalAllTime: mine.length,
      currentSeason: mineCurrent.length,
      podiums,
      wins,
      partners: partners.size,
    };
  }, [inscritsTournoi, archives, session.nom]);

  // Classement binômes saison courante
  const classement = useMemo(() => {
    const withResults = inscritsTournoi.filter((i) => lireResultat(i.resultat));
    if (withResults.length === 0) return null;

    // Par tournoi
    const parTournoi = configTournois
      .map((t) => {
        const inscrits = withResults
          .filter((i) => i.tournoiId === t.id)
          .map((i) => {
            return { joueurs: i.joueurs, ...lireResultat(i.resultat)! };
          })
          .sort((a, b) => a.rank - b.rank);
        return inscrits.length > 0 ? { tournoi: t, inscrits } : null;
      })
      .filter(Boolean) as { tournoi: Tournoi; inscrits: { joueurs: string; rank: number; total: number }[] }[];

    // Stats globales par binôme
    const duoMap = new Map<string, { joueurs: string; participations: number; podiums: number; scoreTotal: number }>();
    for (const t of parTournoi) {
      for (const i of t.inscrits) {
        const key = i.joueurs;
        const existing = duoMap.get(key);
        // Score : plus le rang est bas et le total élevé, meilleur c'est
        const score = i.total - i.rank + 1;
        if (!existing) {
          duoMap.set(key, { joueurs: key, participations: 1, podiums: i.rank <= 3 ? 1 : 0, scoreTotal: score });
        } else {
          existing.participations++;
          if (i.rank <= 3) existing.podiums++;
          existing.scoreTotal += score;
        }
      }
    }
    const duos = Array.from(duoMap.values()).sort((a, b) =>
      b.podiums - a.podiums || b.scoreTotal - a.scoreTotal || b.participations - a.participations
    );

    return { parTournoi, duos };
  }, [inscritsTournoi, configTournois]);

  // Calcul du nombre de jours avant la date limite d'inscription (uniquement si non payé)
  const deadlineBanner = useMemo(() => {
    if (session.paid === true || !inscCloseDate) return null;
    const closeTs = new Date(inscCloseDate).getTime();
    const todayTs = new Date(new Date().toISOString().slice(0, 10)).getTime();
    const daysLeft = Math.round((closeTs - todayTs) / (1000 * 60 * 60 * 24));
    if (daysLeft < 0 || daysLeft > 30) return null;
    const dateFormatted = premierDuMois(new Date(inscCloseDate).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }));
    return { daysLeft, dateFormatted, urgent: daysLeft <= 5 };
  }, [session.paid, inscCloseDate]);

  function logout() {
    clearMemberSession();
    onClose();
  }

  async function handleChangeCode(e: React.FormEvent) {
    e.preventDefault();
    if (newCode !== confirmCode) {
      setCodeMsg({ ok: false, text: "Les deux nouveaux codes ne correspondent pas." });
      return;
    }
    setCodeLoading(true);
    setCodeMsg(null);
    const r = await memberChangeCode(session.email, oldCode, newCode);
    setCodeLoading(false);
    if (r.ok) {
      // 🎫 Nouveau mot de passe = nouveau jeton et nouvelle clé de session (les anciens ne marchent plus)
      const enCours = getMemberSession();
      if (enCours) {
        const suivante = { ...enCours, jeton: r.jeton ?? enCours.jeton, adminCode: undefined, memberCode: r.cle };
        setMemberSession(suivante);
        onSessionChange?.(suivante); // (sinon la page garderait l'ancienne clé jusqu'au prochain chargement)
      }
      garderCleOnglet(r.cle);
      setCodeMsg({ ok: true, text: "Code modifié avec succès !" });
      setOldCode(""); setNewCode(""); setConfirmCode("");
      setTimeout(() => setShowCodeForm(false), 1500);
    } else {
      setCodeMsg({ ok: false, text: r.reason || "Erreur." });
    }
  }

  return (
    <div
      className="fixed inset-0 z-[4500] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
      style={{ overscrollBehavior: "contain" }}
    >
      {/* 🔧 UN SEUL conteneur scrollable : la carte intérieure. Le wrapper externe ne scrolle
          plus pour éviter le conflit qui obligeait à swiper 2 fois pour naviguer. */}
      <div
        className="bg-white rounded-[34px] p-5 sm:p-8 w-full max-w-2xl max-h-[94vh] overflow-y-auto"
        style={{
          WebkitOverflowScrolling: "touch",
          overscrollBehavior: "contain",
        }}
      >
        <div className="flex items-center justify-between gap-2 mb-6">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-full bg-clair hidden sm:flex items-center justify-center shrink-0">
              <UserCircle2 className="w-6 h-6 text-fort" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-2xl leading-tight">Espace adhérent</h3>
              <p className="text-sm">Saison {y1}–{y2}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={logout}
              className="flex shrink-0 whitespace-nowrap items-center gap-1.5 text-sm font-semibold underline underline-offset-4 min-h-[44px] px-2"
              title="Se déconnecter" aria-label="Se déconnecter"
            >
              <LogOut className="w-4 h-4" />
              Déco
            </button>
            {onBack && (
              <button
                onClick={onBack}
                className="w-11 h-11 shrink-0 rounded-full bg-clair hover:bg-encre hover:text-white flex items-center justify-center"
                title="Fermer" aria-label="Fermer"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>

        {profils.length > 1 && onChangerProfil && <ChoixPersonne profils={profils} session={session} code={storedCode} onChange={onChangerProfil} />}

        {/* 🗂 Onglets de l'espace membre */}
        <div className="flex gap-1 p-1 mb-6 bg-clair rounded-full sticky top-0 z-10">
          {([
            ["accueil", "Accueil", UserCircle2],
            ["tournois", "Mes tournois", Trophy],
            ["compte", "Mon compte", KeyRound],
          ] as const).map(([id, label, Icone]) => (
            <button
              key={id}
              onClick={() => setOnglet(id)}
              className={`flex-1 flex items-center justify-center gap-1 sm:gap-1.5 px-1 min-h-[46px] rounded-full text-sm sm:text-base font-semibold transition ${onglet === id ? "bg-encre text-white" : "hover:bg-white"}`}
            >
              <Icone className="w-4 h-4 shrink-0 hidden min-[360px]:block" /> {label}
              {id === "tournois" && tournoiEnDirect && <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />}
            </button>
          ))}
        </div>

        {onglet === "accueil" && (
          <>
            <div className="mb-5 flex items-center justify-between gap-3 flex-wrap">
              <div>
                <p className="text-2xl font-bold text-slate-800">Bonjour {(session.nom || "").trim().split(/\s+/)[0]} 👋</p>
                <p className="text-sm text-slate-500">Bienvenue dans ton espace adhérent.</p>
              </div>
              <span className={`text-xs font-bold px-3 py-1.5 rounded-full ${session.paid === false ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-700"}`}>
                {session.paid === false ? "⏳ Adhésion à régler" : `✓ Adhérent ${y1}–${y2}`}
              </span>
            </div>
            {session.paid !== false && <Astreinte tel={astreinte?.tel} note={astreinte?.note} />}
            {(adherent?.conditionsAFaire || condFaites) && <BandeauConditions fait={condFaites} lienReglement={lienReglement} onAccepter={accepterBandeau} />}
            {/* 🏛️ Assemblée générale : je viens, ou je donne mon pouvoir */}
            {(assemblees ?? []).map((ag) => <ConvocationAG key={`${ag.id}-${session.membreId}`} ag={ag} session={session} y1={y1} y2={y2} president={presidentName} onAssemblees={(l) => onAssemblees?.(l)} />)}
            {/* 🏸 Tournois du club : bandeau d'inscription, et le direct quand je joue */}
            <TournoisInternes email={session.email} codeInitial={codePerso} mode="accueil" onVoirTout={() => setOnglet("tournois")} />
        {/* 👑 Bouton d'accès admin (uniquement si le compte a les droits) */}
        {session.isAdmin && (
          <Link
            href="/admin"
            onClick={onBack}
            className="group mb-6 block bg-encre hover:bg-fort text-white rounded-3xl p-4 transition"
          >
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-6 h-6 text-white" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-bold text-sm leading-tight">Accéder à l&apos;admin</p>
                <p className="text-[12.5px] text-white/85 leading-tight mt-0.5">
                  Tu devras juste confirmer ton mot de passe
                </p>
              </div>
              <ArrowRight className="w-5 h-5 text-white group-hover:translate-x-1 transition" />
            </div>
          </Link>
        )}

        {/* Renouvellement si non payé pour cette saison */}
        {session.paid === false && !renewalSkipped && (
          <div id="mp-renouvellement" className="mb-6 bg-amber-50 border border-amber-200 rounded-xl p-4 scroll-mt-4">
            <p className="text-amber-800 font-semibold text-sm mb-1">⏳ Adhésion à renouveler</p>
            <p className="text-amber-700 text-xs mb-3">
              Votre adhésion pour la saison {y1}–{y2} n&apos;est pas encore réglée.
            </p>
            {/* ✅ 1. Vérifier ses informations avant de se réinscrire */}
            {!infosOk ? (
              <div className="bg-white border border-amber-300 rounded-xl p-3 mb-1">
                <p className="text-amber-800 text-xs font-semibold mb-2">Vérifiez vos informations :</p>
                <div className="space-y-2">
                  <label className="block text-[12.5px] text-slate-500">Prénom et nom
                    <input className="input !text-sm" value={renNom} onChange={(e) => setRenNom(e.target.value)} placeholder={renCharge ? "" : "Chargement…"} />
                  </label>
                  <label className="block text-[12.5px] text-slate-500">Adresse mail (sert aussi à vous connecter)
                    <input className="input !text-sm" type="email" value={renEmail} onChange={(e) => setRenEmail(e.target.value)} />
                  </label>
                  <label className="block text-[12.5px] text-slate-500">Téléphone
                    <input className="input !text-sm" type="tel" value={renTel} onChange={(e) => setRenTel(e.target.value)} />
                  </label>
                </div>
                <label className="flex items-start gap-2 mt-3 cursor-pointer select-none text-xs text-slate-600 leading-snug">
                  <input type="checkbox" checked={renCond} onChange={(e) => setRenCond(e.target.checked)} className="mt-0.5 w-4 h-4 shrink-0 accent-emerald-600" />
                  <span>
                    J&apos;accepte les{" "}
                    <a href="/cgu" target="_blank" rel="noopener noreferrer" className="underline text-blue-600 hover:text-blue-700">CGU</a>,{" "}
                    les <a href="/cgv" target="_blank" rel="noopener noreferrer" className="underline text-blue-600 hover:text-blue-700">CGV</a>
                    {lienReglement && <>, le <a href={lienReglement} target="_blank" rel="noopener noreferrer" className="underline text-blue-600 hover:text-blue-700">règlement intérieur</a></>}
                    {" "}et la{" "}
                    <a href="/politique-confidentialite" target="_blank" rel="noopener noreferrer" className="underline text-blue-600 hover:text-blue-700">politique de confidentialité</a>. <span className="text-red-500">*</span>
                  </span>
                </label>
                {renMsg && <p className="text-xs text-center font-semibold text-red-500 mt-2">{renMsg}</p>}
                <button onClick={confirmerInfos} disabled={renLoading || !renCharge} className="mt-3 w-full text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl py-2.5 disabled:opacity-50">
                  {renLoading ? "Enregistrement…" : "✅ Mes informations sont correctes"}
                </button>
              </div>
            ) : (
              <p className="text-xs text-emerald-700 mb-3">
                ✅ Informations confirmées, conditions acceptées · <button onClick={() => { setInfosOk(false); setRenCond(false); chargerInfos(true); }} className="underline">modifier</button>
              </p>
            )}
            {infosOk && (
            <>
            {/* 🎓 La situation a pu changer depuis la saison dernière (fin des études…) */}
            <p className="text-amber-800 text-xs font-semibold mb-1.5">Cette saison, vous êtes :</p>
            <div className="grid grid-cols-2 gap-2 mb-3">
              {(["Adulte", "Etudiant", "AdulteRemise"] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => choisirType(t)}
                  disabled={typeLoading || (t === "AdulteRemise" && remiseEtat === "refusee")}
                  className={`text-sm font-semibold px-3 py-2 rounded-xl border-2 transition disabled:opacity-50 ${t === "AdulteRemise" ? "col-span-2" : ""} ${typeChoisi === t ? "bg-amber-500 border-amber-500 text-white" : "bg-white border-amber-200 text-amber-800 hover:bg-amber-100"}`}
                >
                  {t === "AdulteRemise"
                    ? "Adulte — tarif réduit (sur accord du bureau)"
                    : `${t === "Adulte" ? "Adulte" : "Étudiant(e)"} · ${t === "Adulte" ? (clubConfig?.prixAdulte ?? PRIX.Adulte) : (clubConfig?.prixEtudiant ?? PRIX.Etudiant)} €`}
                </button>
              ))}
            </div>
            {typeMsg && <p className="text-xs text-center text-amber-800 mb-2">{typeMsg}</p>}
            {remiseEtat === "refusee" && (
              <p className="text-xs text-center font-semibold text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2 mb-3">❌ Tarif réduit refusé par le bureau : choisis Adulte ou Étudiant(e).</p>
            )}
            {remiseEtat === "demandee" ? (
              <p className="text-sm text-center text-amber-800 bg-white border border-amber-300 rounded-xl px-3 py-3">
                ⏳ Ta demande de tarif réduit est envoyée au bureau. Tu recevras un mail avec sa réponse et le lien pour payer.
              </p>
            ) : (
            <>
            {remiseEtat === "acceptee" && (
              <p className="text-xs text-center font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 mb-3">✅ Tarif réduit accepté par le bureau</p>
            )}
            <p className="text-amber-700 text-xs mb-3">Choisissez votre mode de paiement :</p>
            <div className="space-y-2">
              <a
                href={remiseEtat === "acceptee" && adherent?.lienRemise ? adherent.lienRemise : session.type === "Etudiant"
                  ? (helloassoUrls?.etudiant || "https://www.helloasso.com/associations/sainte-adresse-club-de-competition-du-badminton-s-a-c-c-b/evenements/tarif-etudiant")
                  : (helloassoUrls?.adulte || "https://www.helloasso.com/associations/sainte-adresse-club-de-competition-du-badminton-s-a-c-c-b/evenements/tarif-adulte-1")}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-center gap-2 bg-emerald-500 hover:bg-emerald-600 text-white font-semibold px-4 py-2.5 rounded-xl transition text-sm w-full shadow-sm"
              >
                💳 Payer en ligne (HelloAsso)
              </a>
              <a
                href="/contact"
                className="flex items-center justify-center gap-2 bg-white hover:bg-amber-100 border-2 border-amber-300 text-amber-800 font-semibold px-4 py-2.5 rounded-xl transition text-sm w-full"
              >
                💵 Régler par virement — Nous contacter
              </a>
            </div>
            </>
            )}
            </>
            )}
            <p className="text-xs text-amber-600 mt-3 text-center">
              <RefreshCw className="w-3 h-3 inline mr-1" />
              Vos infos sont déjà enregistrées : il suffit de les vérifier
            </p>
            {/* 🚪 Case "je ne renouvelle pas" */}
            <div className="mt-3 pt-3 border-t border-amber-200">
              <button
                onClick={toggleRenewalSkip}
                disabled={togglingSkip}
                className="w-full text-left text-xs text-amber-700 hover:text-amber-900 disabled:opacity-50 flex items-start gap-2"
                title="Ne plus recevoir les rappels de cotisation pour la saison en cours"
              >
                <BellOff className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{togglingSkip ? "..." : "Je ne souhaite pas reconduire mon adhésion pour cette saison — ne plus me rappeler"}</span>
              </button>
            </div>
          </div>
        )}

        {/* 🚪 Bandeau confirmant le choix "je ne renouvelle pas" */}
        {session.paid === false && renewalSkipped && (
          <div className="mb-6 bg-slate-50 border border-slate-200 rounded-xl p-4">
            <div className="flex items-start gap-2">
              <BellOff className="w-5 h-5 text-slate-500 shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="text-slate-700 font-semibold text-sm mb-1">Vous ne renouvelez pas cette saison</p>
                <p className="text-slate-500 text-xs mb-3">
                  Vous ne recevrez plus de rappels pour la saison {y1}–{y2}. Vous pouvez revenir sur cette décision à tout moment.
                </p>
                <button
                  onClick={toggleRenewalSkip}
                  disabled={togglingSkip}
                  className="text-xs bg-emerald-500 hover:bg-emerald-600 text-white font-semibold px-3 py-1.5 rounded-lg inline-flex items-center gap-1 disabled:opacity-50"
                >
                  <Bell className="w-3 h-3" />
                  {togglingSkip ? "..." : "Je change d'avis, réactiver"}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Bandeau deadline — uniquement si non payé et deadline dans les 30 jours */}
        {deadlineBanner && (
          <div className={`mb-4 rounded-xl p-4 border ${deadlineBanner.urgent ? "bg-red-50 border-red-200" : "bg-orange-50 border-orange-200"}`}>
            <p className={`font-semibold text-sm mb-1 ${deadlineBanner.urgent ? "text-red-800" : "text-orange-800"}`}>
              {deadlineBanner.daysLeft === 1 ? "🚨 Dernière chance — plus que 24h !" : `⏰ Plus que ${deadlineBanner.daysLeft} jour${deadlineBanner.daysLeft > 1 ? "s" : ""} !`}
            </p>
            <p className={`text-xs ${deadlineBanner.urgent ? "text-red-700" : "text-orange-700"}`}>
              Votre adhésion doit être finalisée avant le <strong>{deadlineBanner.dateFormatted}</strong>.
              Passé cette date, votre inscription sera annulée.
            </p>
          </div>
        )}

        {/* 🎓 Justificatif de scolarité manquant (tarif étudiant) */}
        {(justificatifManquant || justificatifInfo || justifMsg?.ok) && (
          <div className={`mb-4 rounded-2xl p-4 border ${justificatifInfo?.fourni && !justificatifManquant ? "bg-emerald-50 border-emerald-300" : "bg-amber-50 border-amber-300"}`}>
            <p className="text-xs uppercase tracking-widest text-emerald-800 font-semibold mb-1">🎓 Justificatif de scolarité</p>
            {justifMsg?.ok ? (
              <p className="text-sm text-emerald-700">✓ {justifMsg.text}</p>
            ) : justificatifInfo?.fourni && !justificatifManquant && !justifReplace ? (
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-sm text-emerald-700">
                  ✓ Fourni{justificatifInfo.date ? ` le ${new Date(justificatifInfo.date).toLocaleDateString("fr-FR")}` : ""} — merci !
                </p>
                <button onClick={() => setJustifReplace(true)} className="text-xs text-emerald-800 underline">Remplacer le document</button>
              </div>
            ) : (
              <>
                <p className="text-sm text-slate-600 mb-2">Le tarif étudiant nécessite un certificat de scolarité ou une carte étudiante de l&apos;année en cours (PDF, JPG ou PNG).</p>
                {!storedCode && (
                  <input
                    type="password"
                    value={justifCode}
                    onChange={(e) => setJustifCode(e.target.value)}
                    placeholder="Votre code personnel (ou admin)"
                    className="w-full mb-2 border border-emerald-300 rounded-lg px-3 py-1.5 text-sm bg-white"
                  />
                )}
                <input
                  type="file"
                  accept="application/pdf,image/jpeg,image/png"
                  disabled={justifSending}
                  onChange={(e) => sendJustificatif(e.target.files?.[0])}
                  className="text-xs w-full"
                />
                {justifSending && <p className="text-xs text-slate-500 mt-1">Envoi en cours…</p>}
                {justifMsg && !justifMsg.ok && <p className="text-xs text-red-600 mt-1">{justifMsg.text}</p>}
              </>
            )}
          </div>
        )}


            <div className="grid sm:grid-cols-2 gap-5 mb-2">
              <div>
        {/* Badge membre : seulement quand l'adhésion est payée */}
        {session.paid !== false && <div className="mb-6">
          <p className="text-xs uppercase tracking-widest text-slate-400 mb-3 flex items-center gap-1">
            <Trophy className="w-3.5 h-3.5" /> Votre carte membre
          </p>
          <Badge nom={session.nom} type={session.type} y1={y1} y2={y2} onCelebrate={celebrateBadge} />
          <p className="text-xs text-slate-400 text-center mt-2">
            Faites une capture d&apos;écran pour la conserver.
          </p>
        </div>}

              </div>
              <div className="flex flex-col">
                <p className="text-xs uppercase tracking-widest text-slate-400 mb-3">Raccourcis</p>
        {/* 📱 Seulement sur un téléphone, et tant que le site n'est pas ouvert depuis l'icône */}
        {telSansIcone && (
          <a href="/faq/#telephone" className="w-full mb-3 min-h-[48px] flex items-center justify-center gap-2 bg-clair text-encre font-semibold rounded-xl px-4 py-2.5 text-center">
            <Smartphone className="w-5 h-5 shrink-0 text-fort" aria-hidden="true" />
            Mettre SACCB sur mon téléphone
          </a>
        )}
        {/* WhatsApp — uniquement pour les membres ayant payé */}
        {whatsappLink && session.paid === true ? (
          <a
            href={whatsappLink}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-center gap-2 bg-[#25D366] hover:bg-[#20ba59] text-white font-semibold px-5 py-3 rounded-xl transition w-full"
          >
            <MessageCircle className="w-5 h-5" />
            Rejoindre le groupe WhatsApp
          </a>
        ) : session.paid !== true ? (
          <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm text-slate-500 text-center">
            🔒 Le lien du groupe WhatsApp vous sera transmis une fois votre paiement validé.
          </div>
        ) : (
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-center">
            <MessageCircle className="w-6 h-6 text-slate-300 mx-auto mb-1" />
            <p className="text-xs text-slate-400">
              Le lien WhatsApp sera disponible prochainement.
            </p>
          </div>
        )}

                <div className="h-3" />
        {/* 📄 Justificatif d'adhésion (uniquement pour les membres payés) */}
        {session.paid !== false && (
          <button
            onClick={() => setRecuOpen(true)}
            className="w-full mb-3 flex items-center justify-center gap-2 bg-white border-2 border-blue-300 hover:border-blue-500 text-blue-700 hover:text-blue-900 font-semibold rounded-xl py-2.5 text-sm transition hover:bg-blue-50"
          >
            <FileSignature className="w-4 h-4" />
            Mon justificatif d&apos;adhésion
          </button>
        )}

        {/* 📑 Documents officiels (comptes-rendus + rapport financier + charte + rapport moral)
            Visible si au moins un document existe — peu importe le toggle officialDocsOpen
            (legacy : on garde reunionReports comme source unique). */}
        {reunionReports.length > 0 && (
          <button
            onClick={() => setReportsModalOpen(true)}
            className="w-full mb-4 flex items-center justify-center gap-2 bg-white border-2 border-blue-300 hover:border-blue-500 text-blue-700 hover:text-blue-900 font-semibold rounded-xl py-2.5 text-sm transition hover:bg-blue-50"
          >
            <FileSignature className="w-4 h-4" />
            📑 Documents officiels ({reunionReports.length})
          </button>
        )}

        {/* 🏆 Mini-tournoi entre nous — lien Smash partagé pour créer un tournoi
            à la volée pendant l'entraînement. Visible uniquement si l'admin a
            renseigné l'URL Smash dans Paramètres saison. */}
        {smashUrl && (
          <a
            href={smashUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full mb-3 flex items-center justify-center gap-2 bg-gradient-to-r from-amber-50 to-orange-50 border-2 border-amber-300 hover:border-amber-500 text-amber-800 hover:text-amber-900 font-semibold rounded-xl py-2.5 text-sm transition"
          >
            <Trophy className="w-4 h-4" />
            Mini-tournoi entre nous
            <ArrowRight className="w-3.5 h-3.5" />
          </a>
        )}

        {/* ❓ Lien vers la FAQ — visible pour tous les membres */}
        <a
          href="/faq"
          className="w-full mb-3 flex items-center justify-center gap-2 bg-white border-2 border-indigo-300 hover:border-indigo-500 text-indigo-700 hover:text-indigo-900 font-semibold rounded-xl py-2.5 text-sm transition hover:bg-indigo-50"
        >
          <HelpCircle className="w-4 h-4" />
          Questions fréquentes
        </a>

              </div>
            </div>
        {/* 👕 Commande T-shirt (visible uniquement si admin a ouvert la section) */}
        <div id="mp-tshirt" className="scroll-mt-4">
        {(() => {
          // Code vide (ex : session admin) → le formulaire le redemande lui-même
          const code = session.memberCode || session.adminCode || sessionStorage.getItem("saccb_member_code") || "";
          // Split du nom complet en prénom + nom (le 1er mot = prénom, le reste = nom)
          const fullName = (session.nom || "").trim();
          const parts = fullName.split(/\s+/);
          const prenom = parts[0] || "";
          const nom = parts.slice(1).join(" ") || "";
          return (
            <TshirtOrderForm
              email={session.email}
              code={code}
              membreId={session.membreId}
              defaultNom={nom}
              defaultPrenom={prenom}
            />
          );
        })()}
        </div>

          </>
        )}

        {onglet === "tournois" && (
          <>
            {/* 🏠 Tournois du club (entre adhérents) : inscription, direct, saisie de ses scores */}
            <TournoisInternes email={session.email} codeInitial={codePerso} />
        {/* 📊 Stats perso (uniquement si au moins une participation) */}
        {personalStats.totalAllTime > 0 && (
          <div className="mb-6 bg-gradient-to-br from-blue-50 to-emerald-50 border border-blue-200 rounded-2xl p-4">
            <p className="text-xs uppercase tracking-widest text-blue-700 font-semibold mb-3 flex items-center gap-1">
              <Star className="w-3.5 h-3.5" /> Vos statistiques
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-white rounded-xl p-3 text-center border border-slate-100">
                <p className="text-2xl font-bold text-encre">{personalStats.currentSeason}</p>
                <p className="text-[12px] uppercase tracking-widest text-slate-500 mt-0.5">Cette saison</p>
              </div>
              <div className="bg-white rounded-xl p-3 text-center border border-slate-100">
                <p className="text-2xl font-bold text-encre">{personalStats.totalAllTime}</p>
                <p className="text-[12px] uppercase tracking-widest text-slate-500 mt-0.5">Total tournois</p>
              </div>
              <div className="bg-white rounded-xl p-3 text-center border border-slate-100">
                <p className="text-2xl font-bold text-amber-600">
                  {personalStats.wins > 0 && "🥇"} {personalStats.podiums}
                </p>
                <p className="text-[12px] uppercase tracking-widest text-slate-500 mt-0.5">
                  Podium{personalStats.podiums > 1 ? "s" : ""}
                </p>
              </div>
              <div className="bg-white rounded-xl p-3 text-center border border-slate-100">
                <p className="text-2xl font-bold text-emerald-600">{personalStats.partners}</p>
                <p className="text-[12px] uppercase tracking-widest text-slate-500 mt-0.5">
                  Équipier{personalStats.partners > 1 ? "s différents" : " différent"}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* 🏅 Mon parcours : tous mes tournois, saison par saison */}
        <MonParcours nom={session.nom} saisons={[...(archives ?? []), { y1, y2, config_tournois: configTournois, inscrits_tournoi: inscritsTournoi }]} />

        {/* Classement de la saison */}
        {classement && (
          <div className="mb-4">
            <button
              onClick={() => setClassementOpen(!classementOpen)}
              className="flex items-center justify-between w-full text-sm font-medium text-slate-700 border border-slate-200 rounded-xl px-4 py-2.5 hover:bg-slate-50 transition"
            >
              <span className="flex items-center gap-2">
                <Star className="w-4 h-4 text-amber-500" />
                Classement de la saison
              </span>
              {classementOpen ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
            </button>
            {classementOpen && (
              <div className="mt-2 space-y-4">
                {/* Meilleur binôme */}
                {classement.duos.length > 0 && (
                  <div className="bg-gradient-to-br from-amber-50 to-yellow-50 border border-amber-200 rounded-xl p-4">
                    <p className="text-xs uppercase tracking-widest text-amber-600 font-semibold mb-3 flex items-center gap-1">
                      <Trophy className="w-3.5 h-3.5" /> Meilleur binôme de la saison
                    </p>
                    <div className="space-y-2">
                      {classement.duos.slice(0, 3).map((duo, i) => (
                        <div key={duo.joueurs} className="flex items-center justify-between bg-white/70 rounded-lg px-3 py-2">
                          <div className="flex items-center gap-2">
                            <span className="text-base">{i === 0 ? "🥇" : i === 1 ? "🥈" : "🥉"}</span>
                            <div>
                              <p className="text-sm font-semibold text-slate-800">{joueursCourts(duo.joueurs)}</p>
                              <p className="text-xs text-slate-400">
                                {duo.participations} tournoi{duo.participations > 1 ? "s" : ""}
                                {duo.podiums > 0 && ` · ${duo.podiums} podium${duo.podiums > 1 ? "s" : ""}`}
                              </p>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Résultats par tournoi (accordéon) */}
                {classement.parTournoi.map(({ tournoi, inscrits }) => {
                  const isOpen = openTournois.has(tournoi.id);
                  return (
                    <div key={tournoi.id} className="bg-slate-50 rounded-xl border border-slate-200 overflow-hidden">
                      <button
                        onClick={() => toggleTournoi(tournoi.id)}
                        className="w-full flex items-center justify-between px-3 py-2.5 bg-slate-100 hover:bg-slate-200 transition text-left"
                      >
                        <span className="text-xs font-semibold text-slate-600 uppercase tracking-widest">
                          🏸 {tournoi.name}
                        </span>
                        <span className="flex items-center gap-2 text-xs text-slate-400 shrink-0">
                          {inscrits.length} équipe{inscrits.length > 1 ? "s" : ""}
                          {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                        </span>
                      </button>
                      {isOpen && (
                        <div className="divide-y divide-slate-100">
                          {inscrits.map((insc) => (
                            <div key={insc.joueurs} className="flex items-center justify-between px-3 py-2">
                              <span className="text-sm text-slate-700 flex items-center gap-2">
                                <span className="text-slate-400 font-mono text-xs w-5 text-right">{insc.rank}.</span>
                                {joueursCourts(insc.joueurs)}
                              </span>
                              <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                                insc.rank === 1 ? "bg-yellow-100 text-yellow-700" :
                                insc.rank === 2 ? "bg-slate-200 text-slate-600" :
                                insc.rank === 3 ? "bg-amber-100 text-amber-700" :
                                "bg-slate-100 text-slate-500"
                              }`}>
                                {insc.rank === 1 ? "🥇" : insc.rank === 2 ? "🥈" : insc.rank === 3 ? "🥉" : ""} {insc.rank}e/{insc.total}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Historique des tournois */}
        {totalPast > 0 && (
          <div className="mb-4">
            <button
              onClick={() => setHistOpen(!histOpen)}
              className="flex items-center justify-between w-full text-sm font-medium text-slate-700 border border-slate-200 rounded-xl px-4 py-2.5 hover:bg-slate-50 transition"
            >
              <span className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-amber-500" />
                Tournois passés ({totalPast})
              </span>
              {histOpen ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
            </button>
            {histOpen && (
              <div className="mt-2 space-y-3">
                {allSeasons.map((season) => (
                  <div key={season.label}>
                    <p className="text-xs uppercase tracking-widest text-slate-400 mb-1.5 px-1">Saison {season.label}</p>
                    <div className="space-y-1.5">
                      {season.tournois.map(({ tournoi, myEntry, totalEquipes }) => (
                        <div key={tournoi.id} className="bg-slate-50 rounded-lg px-3 py-2 border border-slate-100">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-slate-800 truncate">{tournoi.name}</p>
                              <p className="text-xs text-slate-400">{tournoi.date}</p>
                              {myEntry && (
                                <p className="text-xs text-slate-500 mt-0.5 truncate">
                                  🎾 {joueursCourts(myEntry.joueurs)}
                                </p>
                              )}
                            </div>
                            <div className="shrink-0 text-right">
                              {myEntry?.resultat ? (
                                <ResultBadge resultat={myEntry.resultat} total={totalEquipes} />
                              ) : myEntry ? (
                                <span className="text-xs text-slate-400">Participé</span>
                              ) : (
                                <span className="text-xs text-slate-300">—</span>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

            {personalStats.totalAllTime === 0 && !classement && totalPast === 0 && (
              <div className="text-center py-10">
                <Trophy className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                <p className="font-semibold text-slate-700">Pas encore de tournoi</p>
                <p className="text-sm text-slate-500 mb-4">Tes résultats et tes statistiques apparaîtront ici.</p>
                <a href="/tournois" className="btn-primary !text-xs inline-flex">Voir les prochains tournois</a>
              </div>
            )}
            <a href="/tournois" className="mt-2 flex items-center justify-center gap-2 text-sm font-semibold text-encre border border-slate-200 rounded-xl py-2.5 hover:bg-slate-50">
              <Trophy className="w-4 h-4 text-amber-500" /> S&apos;inscrire à un tournoi <ArrowRight className="w-4 h-4" />
            </a>
          </>
        )}

        {onglet === "compte" && (
          <>
            <div className="mb-4 rounded-xl border border-slate-200 p-4 text-sm">
              <p className="font-semibold text-slate-800">{session.nom}</p>
              <p className="text-slate-500">{session.email}</p>
              <p className="text-slate-500">Tarif {session.type === "Etudiant" ? "étudiant" : "adulte"} · saison {y1}–{y2}</p>
            </div>
        {/* Préférences news */}
        <div className="mb-4 bg-slate-50 border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              {newsOptIn
                ? <Bell className="w-4 h-4 text-emerald-500 shrink-0" />
                : <BellOff className="w-4 h-4 text-slate-400 shrink-0" />}
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-700">News de l’association</p>
                <p className="text-xs text-slate-400">
                  {newsOptIn ? "Activées — tournois, rappels, infos" : "Désactivées"}
                </p>
              </div>
            </div>
            <button
              onClick={toggleNews}
              disabled={newsLoading}
              className={`relative shrink-0 w-11 h-6 rounded-full transition-colors ${newsOptIn ? "bg-emerald-500" : "bg-slate-300"}`}
              title={newsOptIn ? "Désactiver les news" : "Activer les news"}
            >
              <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${newsOptIn ? "translate-x-5" : "translate-x-0"}`} />
            </button>
          </div>
          {newsMsg && (
            <p className="text-xs text-slate-500 mt-2 text-center">{newsMsg}</p>
          )}
        </div>

        {/* ✏️ Mes coordonnées */}
        <div id="mp-coordonnees" className="mb-4 scroll-mt-4">
          <button
            onClick={ouvrirContact}
            className="flex items-center gap-2 text-sm text-slate-500 hover:text-slate-700 transition w-full justify-center border border-slate-200 rounded-xl px-3 py-2 hover:bg-slate-50"
          >
            <Mail className="w-4 h-4 shrink-0" />
            Changer mon adresse mail ou mon téléphone
          </button>
          {showContact && (
            <form onSubmit={enregistrerContact} className="mt-3 space-y-2">
              <label className="block text-[12.5px] text-slate-500">Adresse mail (sert aussi à te connecter)
                <input className="input" type="email" value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} required />
              </label>
              <label className="block text-[12.5px] text-slate-500">Téléphone
                <input className="input" type="tel" value={contactTel} onChange={(e) => setContactTel(e.target.value)} placeholder={telActuel === null ? "Chargement…" : "06 12 34 56 78"} />
              </label>
              {contactMsg && (
                <p className={`text-xs text-center font-semibold ${contactMsg.ok ? "text-emerald-600" : "text-red-500"}`}>{contactMsg.text}</p>
              )}
              <button type="submit" className="btn-primary w-full !text-sm" disabled={contactLoading || telActuel === null}>
                {contactLoading ? "Enregistrement..." : "Enregistrer mes coordonnées"}
              </button>
              <p className="text-[12.5px] text-slate-400 text-center">Le bureau est prévenu du changement.</p>
            </form>
          )}
        </div>

        {/* Changer le code */}
        <div id="mp-code" className="mb-4 scroll-mt-4">
          <button
            onClick={() => { setShowCodeForm(!showCodeForm); setCodeMsg(null); }}
            className="flex items-center gap-2 text-sm text-slate-500 hover:text-slate-700 transition w-full justify-center border border-slate-200 rounded-xl py-2 hover:bg-slate-50"
          >
            <KeyRound className="w-4 h-4" />
            Changer mon code personnel
          </button>
          {showCodeForm && (
            <form onSubmit={handleChangeCode} className="mt-3 space-y-2">
              <div className="relative">
                <input
                  className="input pr-10"
                  type={showOld ? "text" : "password"}
                  placeholder="Code actuel"
                  value={oldCode}
                  onChange={(e) => setOldCode(e.target.value)}
                  required
                />
                <button aria-label={showOld ? "Cacher le code" : "Voir le code"} type="button" onClick={() => setShowOld(!showOld)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400">
                  {showOld ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <div className="relative">
                <input
                  className="input pr-10"
                  type={showNew ? "text" : "password"}
                  placeholder="Nouveau mot de passe (8 caractères ou plus)"
                  minLength={8}
                  value={newCode}
                  onChange={(e) => setNewCode(e.target.value)}
                  required
                />
                <button aria-label={showNew ? "Cacher le code" : "Voir le code"} type="button" onClick={() => setShowNew(!showNew)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400">
                  {showNew ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <input
                className="input"
                type="password"
                placeholder="Confirmer le nouveau code"
                value={confirmCode}
                onChange={(e) => setConfirmCode(e.target.value)}
                required
              />
              {codeMsg && (
                <p className={`text-xs text-center font-semibold ${codeMsg.ok ? "text-emerald-600" : "text-red-500"}`}>
                  {codeMsg.text}
                </p>
              )}
              <button type="submit" className="btn-primary w-full !text-sm" disabled={codeLoading}>
                {codeLoading ? "Enregistrement..." : "Enregistrer le nouveau code"}
              </button>
            </form>
          )}
        </div>

        {/* Procuration AG — uniquement pour les membres payés */}
        {session.paid === true && (
          <div className="mb-4">
            <button
              onClick={() => setShowProcuration(true)}
              className="flex items-center justify-center gap-2 w-full text-sm font-medium text-slate-700 border border-slate-200 rounded-xl px-4 py-2.5 hover:bg-slate-50 transition"
              title="Génère une procuration si tu ne peux pas être présent(e) à l'Assemblée Générale"
            >
              <FileSignature className="w-4 h-4 text-encre" />
              Procuration Assemblée Générale
            </button>
          </div>
        )}

            <button
              onClick={logout}
              className="mt-2 w-full flex items-center justify-center gap-2 text-sm font-semibold text-red-600 border border-red-200 rounded-xl py-2.5 hover:bg-red-50"
            >
              <LogOut className="w-4 h-4" /> Se déconnecter
            </button>
          </>
        )}
      </div>

      {/* Modal procuration AG */}
      {showProcuration && (
        <ProcurationModal
          session={session}
          y1={y1}
          y2={y2}
          onClose={() => setShowProcuration(false)}
          dateAG={procurationPour?.date}
          aQui={procurationPour && !procurationPour.annulee && !procurationPour.perdu ? procurationPour.a : undefined}
        />
      )}

      {/* 📄 Justificatif d'adhésion (mêmes données que côté admin) */}
      {recuOpen && (
        <RecuModal
          membre={{
            id: session.membreId,
            // Fiche adhérent réelle si connue (un compte admin a l'email comme « nom » de session)
            nom: adherent?.nom || session.nom,
            email: session.email,
            type: adherent?.type || (session.type as "Adulte" | "Etudiant") || "Adulte",
            montantPaye: adherent?.montantPaye,
            ok: true,
          } as Membre}
          overrides={{
            y1,
            y2,
            presidentName,
            montantAdulte: clubConfig?.prixAdulte ?? PRIX.Adulte,
            montantEtudiant: clubConfig?.prixEtudiant ?? PRIX.Etudiant,
          }}
          onClose={() => setRecuOpen(false)}
        />
      )}

      {/* 📋 Modale des comptes-rendus */}
      {reportsModalOpen && (
        <ReportsModal
          reports={reunionReports}
          onClose={() => setReportsModalOpen(false)}
        />
      )}

      {/* 📑 Modale des documents officiels */}
      {officialDocsModalOpen && (
        <OfficialDocsModal
          docs={officialDocs}
          onClose={() => setOfficialDocsModalOpen(false)}
        />
      )}
    </div>
  );
}

function Badge({ nom, type, y1, y2, onCelebrate }: { nom: string; type: string; y1: number; y2: number; onCelebrate?: () => void }) {
  return (
    <button
      type="button"
      onClick={onCelebrate}
      aria-label="Faire pleuvoir des confettis 🎉"
      className="relative max-w-sm mx-auto block w-full text-left qs-carte rounded-[28px] p-6 overflow-hidden cursor-pointer hover:scale-[1.02] active:scale-[0.98] transition-transform"
    >
      <div className="text-lg font-semibold mb-3">Membre officiel du SACCB</div>
      <div className="text-3xl leading-tight font-bold [overflow-wrap:anywhere]">{nom}</div>
      <div className="text-lg mt-1">
        Saison {y1}–{y2}
      </div>
      <div className="flex items-end justify-between mt-6">
        <span className="text-lg font-semibold">{type}</span>
        <span className="text-lg font-semibold">Sainte-Adresse</span>
      </div>
    </button>
  );
}

function ResultBadge({ resultat, total }: { resultat: string; total: number }) {
  const lu = lireResultat(resultat);
  const rank = lu?.rank ?? parseInt(resultat);
  const tot = lu?.total ?? total;
  if (isNaN(rank)) return <span className="text-xs text-slate-500">{resultat}</span>;
  if (rank === 1) return <span className="text-sm font-bold text-yellow-500">🥇 1er / {tot}</span>;
  if (rank === 2) return <span className="text-sm font-bold text-slate-400">🥈 2e / {tot}</span>;
  if (rank === 3) return <span className="text-sm font-bold text-amber-600">🥉 3e / {tot}</span>;
  return <span className="text-xs font-semibold text-slate-600">{rank}e / {tot}</span>;
}


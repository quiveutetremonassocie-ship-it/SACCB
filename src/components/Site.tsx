"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { DB, QUOTA_DEFAULT, getEffectiveConfig, getEffectiveHoraires, getEffectivePrix } from "@/lib/types";
import { emptyDB, fetchAdminDBByMember, fetchPublicDB, saveDBByMember, checkMemberSession, rendreMotDePasse, fetchPrivateActualites, trackView, membreInterne, type ProfilCompte, type AgendaAdherent, type QuestionAdherent } from "@/lib/db";
import { oublierAncienneConnexion } from "@/lib/supabase";
import ResetCodeLinkModal from "./modals/ResetCodeLinkModal";
import { astreinteGardee, garderAstreinte, getMemberSession, clearMemberSession, setMemberSession as persistMemberSession, MemberSession } from "@/lib/useMemberSession";
import Navbar from "./Navbar";
import AccueilHero from "./AccueilHero";
import Agenda from "./Agenda";
import QuestionsBureau from "./QuestionsBureau";
import { evenementsAgenda } from "@/lib/agenda";
import Presentation from "./Presentation";
import Actualites from "./Actualites";
import { estDestinationEspace, type DestinationEspace } from "@/lib/liensActu";
import Horaires from "./Horaires";
import Tournois from "./Tournois";
import Inscription from "./Inscription";
import Footer from "./Footer";
import MemberLoginModal from "./modals/MemberLoginModal";
// ⚡ L'admin et l'espace adhérent ne sont téléchargés que quand on les ouvre (site plus léger pour les visiteurs)
const Chargement = () => (
  <div className="fixed inset-0 z-[2000] bg-slate-50/90 flex items-center justify-center text-slate-600 font-semibold" role="status">Chargement…</div>
);
const AdminPanel = dynamic(() => import("./admin/AdminPanel"), { ssr: false, loading: Chargement });
const MemberPanel = dynamic(() => import("./MemberPanel"), { ssr: false, loading: Chargement });
import Palmares, { aUnPalmares } from "./Palmares";
import Engagement from "./Engagement";
import Rules from "./Rules";
import ContactSection from "./ContactSection";
import FAQ from "./FAQ";
import BureauPublic from "./BureauPublic";
import ScrollButton from "./ScrollButton";
import FadeInSection from "./FadeInSection";
import { EnTetePage, Paysage } from "./decor/Paysage";
import type { NomObjet } from "./decor/dessins";
import ClassementAccueil from "./ClassementAccueil";
import SondageSemaine from "./SondageSemaine";
import BandeauAG from "./BandeauAG";
import type { AssembleeAdherent, SondageSemaine as Sondage } from "@/lib/db";

type SiteMode = "full" | "actualites" | "tournois" | "inscription" | "contact" | "faq";

/** 🌊 Haut de chaque page : le titre principal (h1), une phrase et l'objet qui flotte sur l'eau */
const ENTETES: Record<Exclude<SiteMode, "full">, (etatInscriptions: string) => { titre: string; texte: string; objet: NomObjet }> = {
  tournois: () => ({ titre: "Tournois", texte: "En double, au club et contre d'autres clubs.", objet: "tournois" }),
  actualites: () => ({ titre: "Actualités", texte: "La vie du club, en quelques lignes et en photos.", objet: "actualites" }),
  inscription: (etat) => ({ titre: "Rejoindre le club", texte: etat || "Débutant ou confirmé, tout le monde est le bienvenu.", objet: "inscription" }),
  contact: () => ({ titre: "Nous écrire", texte: "Le bureau te répond par mail.", objet: "contact" }),
  faq: () => ({ titre: "Questions fréquentes", texte: "Cherche un mot, la réponse est sûrement ici.", objet: "aide" }),
};

export default function Site({ mode = "full" }: { mode?: SiteMode } = {}) {
  const [db, setDb] = useState<DB>(emptyDB());
  const [publicCharge, setPublicCharge] = useState(false); // ✅ vraies infos (saison, inscriptions) arrivées du serveur
  const [membresCount, setMembresCount] = useState(0);
  const [sondage, setSondage] = useState<Sondage | null>(null); // 🏸 sondage de la semaine (null : éteint)
  const [assemblees, setAssemblees] = useState<AssembleeAdherent[]>([]); // 🏛️ assemblées générales à venir où l'adhérent connecté est convoqué
  const [nbEngagementReserve, setNbEngagementReserve] = useState(0); // visiteur : sondages / questions / comptes-rendus réservés
  const [adminOpen, setAdminOpen] = useState(false);
  // 🔒 L'administration passe uniquement par /admin (code admin + vérification par mail).
  // L'ancienne connexion par mot de passe Supabase (accès direct à toute la base) est supprimée.
  const ouvrirAdmin = () => { window.location.href = "/admin"; };
  const [memberLoginOpen, setMemberLoginOpen] = useState(false);
  const [memberPanelOpen, setMemberPanelOpen] = useState(false);
  // 🔗 Endroit de l'espace adhérent à ouvrir directement (bouton d'une actu, lien ?ouvrir=…)
  const [ouvrirMembre, setOuvrirMembre] = useState<DestinationEspace | null>(null);
  // Quand un mail "engagement AG" est cliqué via ?member=1&procuration=1, on ouvre le panneau membre
  // PUIS on auto-ouvre la modale procuration. Cet etat est consume par MemberPanel via une prop.
  const [autoOpenProcuration, setAutoOpenProcuration] = useState(false);
  const [demoPanelOpen, setDemoPanelOpen] = useState(false);
  const [memberSession, setMemberSession] = useState<MemberSession | null>(null);
  const [codeResetLink, setCodeResetLink] = useState<{ token: string; email: string } | null>(null);
  // 💬 Lien WhatsApp : plus public, récupéré uniquement pour une session adhérent payé (ou admin)
  const [memberWhatsapp, setMemberWhatsapp] = useState<string | undefined>(undefined);
  const [memberAstreinte, setMemberAstreinte] = useState<{ tel: string; note?: string } | undefined>(undefined);
  // 📅 Agenda : réservé aux adhérents connectés (envoyé par le serveur avec la session)
  const [memberAgenda, setMemberAgenda] = useState<AgendaAdherent | undefined>(undefined);
  const [memberQuestions, setMemberQuestions] = useState<QuestionAdherent[] | undefined>(undefined); // ❓ questions au bureau
  const [profils, setProfils] = useState<ProfilCompte[]>([]); // 👥 personnes du même compte
  const [membreNoms, setMembreNoms] = useState<string[]>([]); // 🔒 noms des adhérents : seulement une fois connecté
  // 🎓 Étudiant sans justificatif pour la saison en cours
  const [justificatifManquant, setJustificatifManquant] = useState(false);
  const [justificatifInfo, setJustificatifInfo] = useState<{ fourni: boolean; date?: string; nom?: string } | undefined>(undefined);
  // 📄 Fiche adhérent réelle (nom, type, montant payé) pour le reçu d'adhésion
  // 👁 Rubriques activées/désactivées dans l'admin : une rubrique cachée n'a plus de lien nulle part
  const visibleRubrique = (k: "presentation" | "actualites" | "horaires" | "tournois" | "palmares" | "inscription" | "agenda" | "questions" | "classementBwf") =>
    db.presentationMode === true || db.sectionsVisible?.[k] !== false;
  const rubriques = {
    presentation: visibleRubrique("presentation"), actualites: visibleRubrique("actualites"), horaires: visibleRubrique("horaires"),
    tournois: visibleRubrique("tournois"), palmares: visibleRubrique("palmares") && aUnPalmares(db), inscription: visibleRubrique("inscription"),
    agenda: visibleRubrique("agenda") && !!memberSession,
  };

  // 🏸 Tournoi du club (interne) à signaler à l'adhérent connecté : en cours où il joue, ou ouvert aux inscriptions
  const [bandeauTournoi, setBandeauTournoi] = useState<{ direct: boolean; nom: string } | null>(null);
  useEffect(() => {
    if (!memberSession) { setBandeauTournoi(null); return; }
    let code = memberSession.memberCode || "";
    try { code = code || sessionStorage.getItem("saccb_member_code") || ""; } catch { /* ignore */ }
    if (!code) return;
    try { if (sessionStorage.getItem("saccb_bandeau_tournoi_ferme")) return; } catch { /* ignore */ }
    membreInterne("membre_interne", memberSession.email, code).then((r) => {
      const ts = r.tournois || [];
      const direct = ts.find((t) => t.monBinome && t.live && !t.live.termine);
      const ouvert = ts.find((t) => !t.live && t.ouvert && !t.monBinome && !t.auTirage && t.nbBinomes < t.quota);
      setBandeauTournoi(direct ? { direct: true, nom: direct.name } : ouvert ? { direct: false, nom: ouvert.name } : null);
    });
  }, [memberSession?.email, memberSession?.membreId]); // eslint-disable-line react-hooks/exhaustive-deps
  const [memberAdherent, setMemberAdherent] = useState<{ id?: string; nom: string; type: "Adulte" | "Etudiant"; montantPaye?: number; ok: boolean; remise?: "demandee" | "acceptee" | "refusee"; lienRemise?: string; infosConfirmees?: boolean; conditionsAFaire?: boolean } | undefined>(undefined);
  useEffect(() => {
    setMemberAstreinte(memberSession ? astreinteGardee() : undefined); // ☎️ tout de suite, même sans réseau
    if (!memberSession) { setMemberWhatsapp(undefined); setJustificatifManquant(false); setJustificatifInfo(undefined); setMembreNoms([]); setMemberAgenda(undefined); setMemberQuestions(undefined); setProfils([]); return; }
    let cancelled = false;
    // Compte admin : le code permet de retrouver sa fiche adhérent même avec une ancienne session
    let adminSessionCode: string | undefined;
    if (memberSession.isAdmin) {
      try { adminSessionCode = sessionStorage.getItem("saccb_member_code") || undefined; } catch { /* ignore */ }
      adminSessionCode = adminSessionCode || memberAdminCode.current || undefined;
    }
    checkMemberSession(memberSession.email, memberSession.membreId, adminSessionCode).then((res) => {
      if (cancelled) return;
      setMemberWhatsapp(res.valid ? res.whatsappLink : undefined);
      if (!res.valid || res.adherent) { garderAstreinte(res.astreinte); setMemberAstreinte(res.astreinte); } // (pas de réseau : le dernier numéro connu reste)
      setMemberAgenda(res.valid ? res.agenda : undefined);
      if (res.valid) setProfils(res.profils ?? []);
      setMemberQuestions(res.valid ? res.questions : undefined);
      setMembreNoms(res.valid && res.membreNoms ? res.membreNoms : []);
      setJustificatifManquant(res.valid && res.justificatifManquant === true);
      setJustificatifInfo(res.valid ? res.justificatif : undefined);
      setMemberAdherent(res.valid ? res.adherent : undefined);
      // 👤 Admin = adhérent : la session prend l'identité de sa fiche (id, nom, statut payé)
      // pour voir exactement l'espace membre d'un adhérent (inscriptions, t-shirt, reçu…)
      const a = res.adherent;
      if (memberSession.isAdmin && res.valid && a?.id && (a.id !== memberSession.membreId || a.nom !== memberSession.nom || a.type !== memberSession.type || a.ok !== memberSession.paid)) {
        const updated = { ...memberSession, membreId: a.id, nom: a.nom, type: a.type, paid: a.ok };
        persistMemberSession(updated);
        setMemberSession(updated);
      }
    });
    return () => { cancelled = true; };
  }, [memberSession?.email, memberSession?.membreId, memberSession?.paid, memberSession?.type]);
  const [privateActualites, setPrivateActualites] = useState<import("@/lib/types").Actualite[]>([]);

  // Credentials admin via espace membre (stockés en mémoire uniquement, jamais en localStorage)
  const memberAdminCode = useRef<string | null>(null);
  const [isMemberAdmin, setIsMemberAdmin] = useState(false); // true = admin via membre (pas Supabase Auth)
  const [isReadOnlyAdmin, setIsReadOnlyAdmin] = useState(false);
  const [adminPermissions, setAdminPermissions] = useState<string[] | undefined>(undefined);
  const [supabaseAdminEmail, setSupabaseAdminEmail] = useState<string | undefined>(undefined);

  // 🔒 Copie de la base telle que l'admin l'a chargée : envoyée avec chaque sauvegarde
  // pour que le serveur n'applique QUE les changements de l'admin (rien d'autre n'est écrasé).
  const adminBaseRef = useRef<DB | null>(null);

  // 🔒 Ce que le site réserve aux adhérents (noms des binômes, covoiturages, sondages, questions AG,
  // comptes-rendus) n'arrive du serveur qu'avec l'identité de l'adhérent connecté : on recharge
  // donc à la connexion et à la déconnexion. Un visiteur ne reçoit que des nombres.
  const sessionRef = useRef<MemberSession | null>(null);
  sessionRef.current = memberSession;
  const lecteurDemandeRef = useRef<string | null>(null); // identité de la dernière demande (null = pas encore chargé)
  const demandePublicRef = useRef(0);
  const cleLecteur = (s: MemberSession | null) => (s ? `${s.email}|${s.membreId}` : "");

  // 🔁 Chargement raté (réseau, serveur occupé) : on garde ce qui est affiché et on réessaie tout seul, de moins en moins souvent
  const [publicErreur, setPublicErreur] = useState(false);
  const essaisRef = useRef(0);
  const nouvelEssaiRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(nouvelEssaiRef.current), []);

  const refreshPublic = useCallback(async () => {
    const n = ++demandePublicRef.current;
    clearTimeout(nouvelEssaiRef.current);
    try {
      const s = sessionRef.current || getMemberSession();
      let code: string | undefined;
      if (s?.isAdmin) {
        try { code = sessionStorage.getItem("saccb_member_code") || undefined; } catch { /* ignore */ }
        code = code || memberAdminCode.current || undefined;
      }
      lecteurDemandeRef.current = cleLecteur(s);
      const d = await fetchPublicDB(s ? { email: s.email, membreId: s.membreId, code } : null);
      if (n !== demandePublicRef.current) return; // une demande plus récente (connexion / déconnexion) l'emporte
      setMembresCount(d.membresCount);
      setNbEngagementReserve(d.nbEngagementReserve ?? 0);
      setSondage(d.sondageSemaine ?? null);
      setAssemblees(d.assembleesAG ?? []);
      setPublicCharge(true);
      setPublicErreur(false);
      essaisRef.current = 0;
      // Admin connecté : on ne mélange pas la version publique (filtrée) dans sa copie complète
      if (adminBaseRef.current) return;
      setDb((prev) => ({ ...prev, ...d, membres: prev.membres, factures: prev.factures }));
    } catch {
      if (n !== demandePublicRef.current) return;
      setPublicErreur(true);
      if (essaisRef.current >= 10) return;
      const attente = Math.min(30_000, 4_000 * 2 ** essaisRef.current++) * (0.8 + Math.random() * 0.4); // (décalé : pas tous les téléphones en même temps)
      nouvelEssaiRef.current = setTimeout(() => refreshPublicRef.current(), attente);
    }
  }, []);
  const refreshPublicRef = useRef(refreshPublic);
  refreshPublicRef.current = refreshPublic;

  // Connexion / déconnexion d'un adhérent : recharger la bonne version (pas au tout premier affichage)
  useEffect(() => {
    if (lecteurDemandeRef.current === null) return;
    if (lecteurDemandeRef.current === cleLecteur(memberSession || getMemberSession())) return;
    setAssemblees([]); // (la convocation de la personne d'avant, jamais montrée à la suivante)
    refreshPublic();
  }, [memberSession?.email, memberSession?.membreId]); // eslint-disable-line react-hooks/exhaustive-deps

  const refreshAdmin = useCallback(async () => {
    if (isMemberAdmin && memberSession && memberAdminCode.current) {
      const result = await fetchAdminDBByMember(memberSession.email, memberAdminCode.current);
      if (result) { adminBaseRef.current = result.db; setDb(result.db); setMembresCount(result.db.membres.length); setIsReadOnlyAdmin(result.readOnly); setAdminPermissions(result.permissions); }
    }
  }, [isMemberAdmin, memberSession]);

  const persist = useCallback(async (next: DB) => {
    setDb(next);
    setMembresCount(next.membres.length);
    if (isMemberAdmin && memberSession && memberAdminCode.current) {
      const r = await saveDBByMember(memberSession.email, memberAdminCode.current, next, adminBaseRef.current ?? undefined);
      if (r.ok) adminBaseRef.current = next;
      if (!r.ok) alert("⚠️ La modification n'a PAS été enregistrée : " + (r.reason || "erreur inconnue") + "\nRechargez la page et réessayez.");
    } else {
      // 🔒 Plus d'écriture directe dans la base : tout passe par le serveur (journal, fusion, contrôles)
      alert("⚠️ Session admin expirée : reconnecte-toi sur saccb.fr/admin puis recommence.");
    }
  }, [isMemberAdmin, memberSession]);

  // Restaurer la session membre depuis localStorage + code admin depuis localStorage
  useEffect(() => {
    const session = getMemberSession();
    if (!session) return;

    // Afficher d'abord la session (UX instantanée), puis vérifier en arrière-plan
    setMemberSession(session);
    // 🗝️ Connecté avec une ancienne version du site : le mot de passe gardé sur l'appareil est remplacé par une clé
    const cleRangee = rendreMotDePasse().then((neuve) => {
      if (neuve) setMemberSession((s) => (s && s.email === neuve.email ? { ...s, adminCode: undefined, memberCode: neuve.memberCode } : s));
    });

    if (session.isAdmin) {
      // 🔒 NOUVEAU : on n'auto-ouvre PLUS l'admin au boot.
      // L'admin doit aller sur /admin et retaper son mot de passe.
      // (Le code admin n'est plus stocké en cache localStorage.)
      localStorage.removeItem("saccb_admin_code");
    } else {
      // Membre normal : vérifier en arrière-plan que le compte existe toujours en DB
      // Et synchroniser le statut paid (peut avoir changé si nouvelle saison ou validation admin)
      // (pas encore de jeton : on attend la clé, c'est elle qui fait reconnaître l'appareil)
      (session.jeton ? Promise.resolve() : cleRangee).then(() => checkMemberSession(session.email, session.membreId)).then((res) => {
        if (!res.valid) {
          clearMemberSession();
          setMemberSession(null);
          return;
        }
        // Si le statut paid a changé, mettre à jour la session locale
        if (res.paid !== undefined && res.paid !== session.paid) {
          const updated = { ...session, paid: res.paid };
          persistMemberSession(updated);
          setMemberSession(updated);
        }
      });
    }
  }, []);

  // Analytics : ping discret au chargement (best-effort)
  useEffect(() => {
    if (typeof window === "undefined") return;
    // Évite de logger les visites admin/membre via params
    const params = new URLSearchParams(window.location.search);
    if (params.get("admin") === "1" || params.get("member") === "1") return;
    const path = window.location.pathname + (window.location.hash || "");
    trackView(path, document.referrer || "");
  }, []);

  useEffect(() => {
    refreshPublic();
    if (typeof window !== "undefined") {
      oublierAncienneConnexion();
      // Auto-ouverture de l'espace membre depuis un lien email (?member=1)
      // + auto-ouverture de la procuration AG via ?member=1&procuration=1
      const params = new URLSearchParams(window.location.search);
      // 🔑 Lien « Code oublié ? » (?reset=<jeton>) → choix direct du nouveau code
      // (les liens d'avant le 2026-12-22 contenaient aussi l'adresse)
      const resetToken = params.get("reset");
      if (resetToken) {
        setCodeResetLink({ token: resetToken, email: params.get("email") || "" });
        window.history.replaceState({}, "", window.location.pathname);
        return;
      }
      if (params.get("member") === "1" || params.get("member") === "true") {
        const sess = getMemberSession();
        if (params.get("procuration") === "1") {
          setAutoOpenProcuration(true);
        }
        const ouvrir = params.get("ouvrir");
        if (estDestinationEspace(ouvrir)) setOuvrirMembre(ouvrir);
        if (sess) {
          setMemberPanelOpen(true);
        } else {
          setMemberLoginOpen(true);
        }
        // Nettoyer l'URL
        window.history.replaceState({}, "", window.location.pathname + window.location.hash);
      }
    }
  }, [refreshPublic]);

  // Raccourci clavier admin : Ctrl+Shift+A
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === "A") {
        e.preventDefault();
        if (!adminOpen) ouvrirAdmin();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [adminOpen]);

  // Charger les actualités privées quand un membre est connecté
  useEffect(() => {
    if (!memberSession) {
      setPrivateActualites([]);
      return;
    }
    // 🔑 Priorité : code en session persistante (localStorage), sinon sessionStorage de l'onglet,
    // sinon code admin en mémoire (un admin doit aussi voir les actus réservées aux membres)
    const savedCode = memberSession.memberCode || sessionStorage.getItem("saccb_member_code") || memberAdminCode.current;
    if (!savedCode) { setPrivateActualites([]); return; }
    fetchPrivateActualites(memberSession.email, savedCode, memberSession.membreId)
      .then(setPrivateActualites)
      .catch(() => {});
  }, [memberSession]);

  // Bloque le scroll quand admin est ouvert
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.body.style.overflow = adminOpen ? "hidden" : "";
    return () => { document.body.style.overflow = ""; };
  }, [adminOpen]);


  const onCloseAdmin = async () => {
    if (!isMemberAdmin) {
      setIsMemberAdmin(false);
      setSupabaseAdminEmail(undefined);
      setIsReadOnlyAdmin(false);
      setAdminPermissions(undefined);
      memberAdminCode.current = null;
      localStorage.removeItem("saccb_admin_code");
      adminBaseRef.current = null;
      setDb((d) => ({ ...d, membres: [], factures: [] }));
    }
    // Admin via membre : on garde le code en mémoire + localStorage, bouton Admin reste visible
    setAdminOpen(false);
  };

  const onReopenAdmin = async () => {
    setAdminOpen(true);
    await refreshAdmin();
  };

  const onMemberButtonClick = async () => {
    if (memberSession) {
      // Re-vérifier que le membre existe toujours en DB et que le statut paid est à jour
      if (!memberSession.isAdmin) {
        const res = await checkMemberSession(memberSession.email, memberSession.membreId);
        if (!res.valid) {
          clearMemberSession();
          setMemberSession(null);
          setMemberLoginOpen(true);
          return;
        }
        // Mettre à jour le statut paid si différent (ex: après démarrage nouvelle saison)
        if (res.paid !== undefined && res.paid !== memberSession.paid) {
          const updated = { ...memberSession, paid: res.paid };
          persistMemberSession(updated);
          setMemberSession(updated);
        }
      }
      setMemberPanelOpen(true);
    } else {
      setMemberLoginOpen(true);
    }
  };

  const onMemberLoginSuccess = async (session: MemberSession) => {
    setMemberSession(session);
    setMemberLoginOpen(false);

    // 🔒 NOUVEAU : même si admin, on n'ouvre PLUS l'overlay admin automatiquement.
    // Pour aller dans l'admin → cliquer sur le bouton "Admin" dans la navbar → /admin
    // (qui demandera de retaper le mot de passe).
    setMemberPanelOpen(true);
    // On vide aussi tout cache éventuel
    localStorage.removeItem("saccb_admin_code");
  };

  // 👥 Autre personne du même compte : tout l'espace se recharge pour elle (rien de la précédente ne reste)
  const onChangerProfil = (s: MemberSession) => {
    setMemberAdherent(undefined);
    setJustificatifManquant(false);
    setJustificatifInfo(undefined);
    setMemberQuestions(undefined);
    setBandeauTournoi(null);
    setMemberSession(s);
  };

  const onMemberPanelClose = () => {
    setMemberSession(null);
    setMemberPanelOpen(false);
    setIsMemberAdmin(false);
    setIsReadOnlyAdmin(false);
    setAdminPermissions(undefined);
    memberAdminCode.current = null;
    localStorage.removeItem("saccb_admin_code");
    sessionStorage.removeItem("saccb_member_code");
    setPrivateActualites([]);
  };

  // Fermer le panneau sans se déconnecter
  const onMemberPanelBack = () => {
    setMemberPanelOpen(false);
  };

  // 🎤 Session fictive pour le mode présentation (tout afficher comme un adhérent payé)
  const presentationSession: MemberSession | null = db.presentationMode ? {
    membreId: "presentation",
    nom: "Visiteur",
    type: "Adulte",
    email: "presentation@saccb.fr",
    expiry: Date.now() + 86400000,
    paid: true,
    isAdmin: false,
  } : null;
  // En mode présentation, on utilise la fausse session pour l'affichage
  const displaySession = db.presentationMode ? presentationSession : memberSession;

  // 🔧 Mode maintenance : page bloquante pour les visiteurs (admin reste accessible)
  if (db.maintenanceMode && !adminOpen) {
    return (
      <>
        <Navbar
          rubriques={rubriques}
          onMember={() => {}}
          isMember={false}
          isAdmin={isMemberAdmin}
          onAdmin={onReopenAdmin}
          onAdminLogin={() => ouvrirAdmin()}
        />
        <div className="qs-hero">
          <Paysage volant />
          <div className="qs-accueil">
            <h1 className="!text-6xl sm:!text-8xl">Maintenance en cours</h1>
            <p>
              Le site est temporairement indisponible pour maintenance.
            </p>
            <p>
              Nous serons de retour très bientôt. Merci de votre patience !
            </p>
            {/* Bouton admin discret */}
            <button
              onClick={() => ouvrirAdmin()}
              className="mt-4 text-base flex items-center gap-1.5 mx-auto underline underline-offset-4 min-h-[44px]"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
              Administration
            </button>
          </div>
        </div>
        {/* Modales admin toujours accessibles */}
        <MemberLoginModal open={memberLoginOpen} onClose={() => setMemberLoginOpen(false)} onSuccess={onMemberLoginSuccess} />
        {adminOpen && (
          <AdminPanel
            db={db}
            onClose={onCloseAdmin}
            onPersist={persist}
            onRefresh={refreshAdmin}
            adminEmail={isMemberAdmin ? memberSession?.email : supabaseAdminEmail}
            adminCode={isMemberAdmin ? (memberAdminCode.current ?? undefined) : undefined}
            readOnly={isMemberAdmin ? isReadOnlyAdmin : false}
            permissions={isMemberAdmin ? adminPermissions : undefined}
          />
        )}
      </>
    );
  }

  // ⏳ Adhésion à renouveler : rappel en haut de chaque page, pour l'adhérent connecté qui n'a pas encore payé
  const aRenouveler = !db.presentationMode && memberSession && memberSession.paid !== true && db.insc_open ? (
    <div className="mx-auto mb-5 max-w-xl rounded-3xl bg-[#FFE0A6] text-[#3A2400] px-5 py-4 flex flex-wrap items-center justify-center gap-3 text-center">
      <span className="text-lg font-bold">Adhésion {db.y1}-{db.y2} à renouveler</span>
      <button type="button" onClick={() => setMemberPanelOpen(true)} className="btn bg-[#3A2400] text-white">Renouveler maintenant</button>
    </div>
  ) : null;

  // 🏛️ Assemblée générale : tant que l'adhérent connecté n'a pas répondu (le renouvellement passe avant)
  const agSansReponse = memberSession ? assemblees.find((ag) => !ag.annulee && ag.ouverte && (!ag.choix || !!ag.perdu)) : undefined;
  const bandeauAG = agSansReponse ? <BandeauAG ag={agSansReponse} onRepondre={() => { setOuvrirMembre("ag"); setMemberPanelOpen(true); }} /> : null;

  // Titre principal (h1) et petit dessin de chaque page
  const connu = publicCharge || !!adminBaseRef.current;
  const entete = mode === "full" ? null : ENTETES[mode](!connu ? "" : db.insc_open
    ? `Saison ${db.y1}-${db.y2} : inscription en ligne en quelques minutes.`
    : `Les inscriptions de la saison ${db.y1}-${db.y2} sont fermées pour le moment.`);

  return (
    <>
      {/* Bandeau mode présentation */}
      {db.presentationMode && (
        <div className="fixed top-0 inset-x-0 z-[60] bg-gradient-to-r from-amber-500 to-orange-500 text-white text-center py-1.5 text-xs font-bold tracking-widest uppercase shadow-md">
          Mode Présentation — Consultation uniquement
        </div>
      )}
      <Navbar
        rubriques={rubriques}
        decale={db.presentationMode === true}
        onMember={db.presentationMode ? () => setDemoPanelOpen(true) : onMemberButtonClick}
        isMember={db.presentationMode ? true : !!memberSession}
        isAdmin={isMemberAdmin}
        onAdmin={onReopenAdmin}
        onAdminLogin={() => memberSession?.isAdmin ? setMemberLoginOpen(true) : ouvrirAdmin()}
      />
      <main className={mode !== "full" ? "qs-seule" : ""}>
        {entete && <EnTetePage {...entete} panneau={!connu ? "Bienvenue" : db.insc_open ? "Ouvert" : "Fermé"} bandeau={aRenouveler || bandeauAG} />}
        {mode === "full" && (
          <AccueilHero
            bandeau={aRenouveler || bandeauAG}
            seasonY1={db.y1}
            seasonY2={db.y2}
            inscOpen={db.insc_open}
            statutConnu={publicCharge || !!adminBaseRef.current}
            isMember={!!memberSession}
            horaires={getEffectiveHoraires(db)}
            sondage={(memberSession || db.presentationMode) && sondage && <SondageSemaine key={displaySession?.membreId ?? "visiteur"} sondage={sondage} session={db.presentationMode ? null : memberSession} onSondage={setSondage} />}
          />
        )}

        {/* Mode présentation : toutes les sections visibles. Sinon on respecte les toggles. */}
        {mode === "full" && (db.presentationMode || db.sectionsVisible?.presentation !== false) && (
          <FadeInSection><Presentation membresCount={membresCount} /></FadeInSection>
        )}

        {mode === "full" && visibleRubrique("classementBwf") && <ClassementAccueil data={db.classementBwf} haut />}

        {/* 📅 Agenda du club : tournois (automatique) + événements ajoutés par le bureau */}
        {mode === "full" && rubriques.agenda && memberAgenda && (
          <FadeInSection>
            <Agenda
              evenements={evenementsAgenda({ config_tournois: db.config_tournois, agendaEvents: memberAgenda.events, agendaTournois: memberAgenda.tournois, agendaMasques: memberAgenda.masques })}
              onAdmin={isMemberAdmin ? () => { try { localStorage.setItem("saccb_admin_section", "admin-agenda"); } catch { /* ignore */ } onReopenAdmin?.(); } : undefined}
              lienAbonnement={memberAgenda.lien?.startsWith("https://") ? memberAgenda.lien : undefined}
            />
          </FadeInSection>
        )}

        {/* ❓ Questions au bureau : réservé aux adhérents à jour (toute l'année, hors AG) */}
        {mode === "full" && !db.presentationMode && visibleRubrique("questions") && memberSession?.paid === true && memberQuestions && (
          <FadeInSection>
            <QuestionsBureau session={memberSession} questions={memberQuestions} onNouvelle={(q) => setMemberQuestions((l) => [q, ...(l || [])])} />
          </FadeInSection>
        )}

        {(mode === "actualites" || (mode === "full" && (db.presentationMode || db.sectionsVisible?.actualites !== false))) && (
          <FadeInSection>
            <Actualites actualites={[...(db.actualites || []), ...privateActualites].filter((a) => !a.masquee)} onOuvrirEspace={(dest) => { setOuvrirMembre(dest); if (memberSession) setMemberPanelOpen(true); else setMemberLoginOpen(true); }} nbReserveesCachees={privateActualites.length === 0 ? (db.actualitesReservees ?? 0) : 0} onConnexion={() => setMemberLoginOpen(true)} memberSession={displaySession} limite={mode === "full" ? 3 : undefined} titrePrincipal={mode === "actualites"} />
          </FadeInSection>
        )}

        {mode === "full" && (
          <FadeInSection>
            <Engagement
              polls={(db as unknown as { polls?: import("@/lib/types").Poll[] & { voteCounts?: Record<number, number>; totalVotes?: number }[] }).polls ?? []}
              agItems={db.agItems ?? []}
              reunionReports={db.reunionReports ?? []}
              nbReserve={nbEngagementReserve}
              archives={db.archives ?? []}
              pollsOpen={db.pollsOpen === true || db.engagementOpen === true}
              agOpen={db.agOpen === true || db.engagementOpen === true}
              reportsOpen={db.reportsOpen === true || (db.reportsOpen === undefined && (db.pollsOpen === true || db.engagementOpen === true))}
              memberSession={displaySession}
              onLoginRequest={db.presentationMode ? () => {} : () => setMemberLoginOpen(true)}
              onRefresh={async () => { await refreshPublic(); }}
            />
          </FadeInSection>
        )}
        {mode === "full" && (db.presentationMode || db.sectionsVisible?.rules !== false) && (
          <FadeInSection>
            <Rules
              clubRules={db.clubRules ?? ""}
              clubRulesPdfUrl={db.clubRulesPdfUrl}
              clubRulesPdfName={db.clubRulesPdfName}
            />
          </FadeInSection>
        )}
        {mode === "full" && (db.presentationMode || db.sectionsVisible?.horaires !== false) && (
          <FadeInSection>
            <Horaires
              horaires={getEffectiveConfig(db).horaires}
              prixAdulte={getEffectiveConfig(db).prix.Adulte}
              prixEtudiant={getEffectiveConfig(db).prix.Etudiant}
              salleName={getEffectiveConfig(db).salleName}
              salleAdresse={getEffectiveConfig(db).salleAdresse}
            />
          </FadeInSection>
        )}

        {(mode === "tournois" || (mode === "full" && (db.presentationMode || db.sectionsVisible?.tournois !== false))) && (
          <FadeInSection>
            <Tournois
              key={memberSession?.membreId ?? "visiteur"}
              titrePrincipal={mode === "tournois"}
              etat={publicCharge || adminBaseRef.current ? "ok" : publicErreur ? "erreur" : "chargement"}
              db={db}
              memberSession={displaySession}
              onLoginRequest={db.presentationMode ? () => {} : () => setMemberLoginOpen(true)}
              membreNoms={membreNoms}
              readOnly={db.presentationMode === true}
            />
          </FadeInSection>
        )}
        {mode === "full" && (db.presentationMode || db.sectionsVisible?.palmares !== false) && (
          <FadeInSection>
            <Palmares db={db} memberSession={displaySession} onLoginRequest={db.presentationMode ? () => {} : () => setMemberLoginOpen(true)} />
          </FadeInSection>
        )}
        {mode === "full" && visibleRubrique("classementBwf") && <FadeInSection><ClassementAccueil data={db.classementBwf} /></FadeInSection>}
        {/* Bureau — visible pour membres connectés OU mode présentation */}
        {mode === "full" && (memberSession || db.presentationMode) && (db.bureauMembers ?? []).length > 0 && (
          <FadeInSection>
            <BureauPublic members={db.bureauMembers!} />
          </FadeInSection>
        )}

        {/* Section inscription : sur l'accueil, seulement quand les inscriptions sont ouvertes (sinon : la page Adhésion et « Nous écrire ») */}
        {(mode === "inscription" || (mode === "full" && (!memberSession || db.presentationMode) && db.insc_open && (db.presentationMode || db.sectionsVisible?.inscription !== false))) && (
          <FadeInSection>
            <Inscription
              titrePrincipal={mode === "inscription"}
              db={db}
              membresCount={membresCount}
              quota={db.quota ?? QUOTA_DEFAULT}
              prix={getEffectiveConfig(db).prix}
              onMembreAdded={db.presentationMode ? () => {} : () => setMembresCount((n) => n + 1)}
              replie={mode === "full"}
            />
          </FadeInSection>
        )}

        {mode === "contact" && (
          <FadeInSection>
            <ContactSection />
          </FadeInSection>
        )}

        {/* ❓ FAQ — section sur la home (mode preview) + page complète (mode full) */}
        {mode === "full" && db.faqOpen && (db.faqItems ?? []).length > 0 && (
          <FadeInSection>
            <FAQ items={db.faqItems ?? []} mode="preview" />
          </FadeInSection>
        )}
        {mode === "faq" && (
          <FadeInSection>
            <FAQ items={db.faqItems ?? []} mode="full" memberSession={displaySession} />
          </FadeInSection>
        )}

        {/* Si membre connecté arrive sur /inscription, on lui montre un message */}
        {mode === "inscription" && memberSession && (
          <div className="bg-clair text-center px-6 pb-24">
            <h2 className="qs-h2 mb-3">Tu es déjà adhérent !</h2>
            <p className="text-lg mb-6">Tu peux gérer ton adhésion depuis ton espace adhérent.</p>
            <a href="/" className="btn-primary">← Retour à l'accueil</a>
          </div>
        )}
      </main>
      <FadeInSection>
        <Footer year={db.y1} formulaire={mode !== "contact"} onAdmin={() => ouvrirAdmin()} />
        {/* 🏸 Bandeau « tournoi du club » : uniquement pour un adhérent connecté */}
        {bandeauTournoi && !memberPanelOpen && (
          <div className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:right-6 sm:max-w-sm z-[60]">
            <div className={`rounded-2xl shadow-2xl text-white p-4 flex items-center gap-3 ${bandeauTournoi.direct ? "bg-gradient-to-r from-red-500 to-orange-500" : "bg-encre"}`}>
              <span className="text-2xl">{bandeauTournoi.direct ? "🔴" : "🏸"}</span>
              <button onClick={onMemberButtonClick} className="flex-1 min-w-0 text-left">
                <span className="block text-sm font-bold truncate">{bandeauTournoi.direct ? "Ton tournoi est en cours" : "Nouveau tournoi du club"}</span>
                <span className="block text-xs text-white/85 truncate">{bandeauTournoi.nom} · {bandeauTournoi.direct ? "voir mes matchs" : "je m'inscris"} →</span>
              </button>
              <button
                onClick={() => { setBandeauTournoi(null); try { sessionStorage.setItem("saccb_bandeau_tournoi_ferme", "1"); } catch { /* ignore */ } }}
                className="text-white/70 hover:text-white text-lg leading-none px-1"
                aria-label="Fermer"
              >
                ×
              </button>
            </div>
          </div>
        )}
      </FadeInSection>

      {codeResetLink && (
        <ResetCodeLinkModal
          email={codeResetLink.email}
          token={codeResetLink.token}
          onClose={() => setCodeResetLink(null)}
          onLoginRequest={() => { setCodeResetLink(null); setMemberLoginOpen(true); }}
        />
      )}
      <MemberLoginModal
        open={memberLoginOpen}
        onClose={() => setMemberLoginOpen(false)}
        onSuccess={onMemberLoginSuccess}
      />
      {memberSession && memberPanelOpen && (
        <MemberPanel
          key={memberSession.membreId}
          profils={profils}
          onChangerProfil={onChangerProfil}
          session={memberSession}
          y1={db.y1}
          y2={db.y2}
          whatsappLink={memberWhatsapp}
          astreinte={memberAstreinte}
          justificatifManquant={justificatifManquant}
          justificatifInfo={justificatifInfo}
          adherent={memberAdherent}
          onConditionsAcceptees={() => setMemberAdherent((a) => a && { ...a, conditionsAFaire: false })}
          onJustificatifSent={() => { setJustificatifManquant(false); setJustificatifInfo({ fourni: true, date: new Date().toISOString() }); }}
          inscCloseDate={db.insc_close_date}
          configTournois={db.config_tournois ?? []}
          inscritsTournoi={db.inscrits_tournoi ?? []}
          archives={db.archives ?? []}
          onClose={onMemberPanelClose}
          onBack={onMemberPanelBack}
          autoOpenProcuration={autoOpenProcuration}
          onProcurationOpened={() => setAutoOpenProcuration(false)}
          helloassoUrls={db.clubConfig?.helloassoUrls}
          presidentName={db.presidentName}
          clubConfig={db.clubConfig}
          reunionReports={(db.reunionReports ?? []).filter((r) => r.visible !== false)}
          officialDocs={db.officialDocs ?? []}
          officialDocsOpen={db.officialDocsOpen === true}
          smashUrl={db.smashUrl}
          lienReglement={db.clubRulesPdfUrl || (db.clubRules?.trim() ? "/#rules" : "")}
          onSessionChange={setMemberSession}
          assemblees={assemblees}
          onAssemblees={setAssemblees}
          ouvrirSur={ouvrirMembre}
          onOuvert={() => setOuvrirMembre(null)}
        />
      )}
      {/* Panneau démo en mode présentation */}
      {db.presentationMode && demoPanelOpen && (
        <div className="fixed inset-0 z-[4500] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl p-8 w-full max-w-sm my-auto">
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-encre flex items-center justify-center">
                  <svg className="w-5 h-5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>
                </div>
                <div>
                  <h3 className="font-display text-xl tracking-wider text-slate-800">Espace adhérent</h3>
                  <p className="text-xs text-slate-400">Mode présentation</p>
                </div>
              </div>
              <button aria-label="Fermer" onClick={() => setDemoPanelOpen(false)} className="text-slate-400 hover:text-slate-600 transition">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>

            {/* Carte membre démo */}
            <div className="mb-6">
              <div className="relative max-w-sm mx-auto qs-carte rounded-[28px] p-6 overflow-hidden">
                <div className="text-lg font-semibold mb-3">Membre officiel du SACCB</div>
                <div className="text-3xl leading-tight font-bold [overflow-wrap:anywhere]">Visiteur Démo</div>
                <div className="text-lg mt-1">Saison {db.y1}–{db.y2}</div>
                <div className="flex items-end justify-between mt-6">
                  <span className="text-lg font-semibold">Adulte</span>
                  <span className="text-lg font-semibold">Sainte-Adresse</span>
                </div>
              </div>
            </div>

            {/* Bouton admin visiteur */}
            <Link
              href="/admin"
              onClick={() => setDemoPanelOpen(false)}
              className="group mb-4 block bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white rounded-2xl p-4 shadow-md hover:shadow-lg transition"
            >
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
                  <svg className="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-bold text-sm leading-tight">Voir le panneau admin</p>
                  <p className="text-[12.5px] text-white/85 leading-tight mt-0.5">Mode visiteur — consultation uniquement</p>
                </div>
                <svg className="w-5 h-5 text-white group-hover:translate-x-1 transition" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
              </div>
            </Link>

            <p className="text-xs text-center text-slate-400 mt-4">
              Ceci est un aperçu en mode présentation.
              <br />Les données sensibles ne sont pas affichées.
            </p>
          </div>
        </div>
      )}

      {adminOpen && (
        <AdminPanel
          db={db}
          onClose={onCloseAdmin}
          onPersist={persist}
          onRefresh={refreshAdmin}
          adminEmail={isMemberAdmin ? memberSession?.email : supabaseAdminEmail}
          adminCode={isMemberAdmin ? (memberAdminCode.current ?? undefined) : undefined}
          readOnly={isMemberAdmin ? isReadOnlyAdmin : false}
          permissions={isMemberAdmin ? adminPermissions : undefined}
        />
      )}
      <ScrollButton />
    </>
  );
}

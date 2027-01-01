"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ShieldCheck, Eye, EyeOff, ArrowLeft, RefreshCw, LogOut, Users } from "lucide-react";
import { DB } from "@/lib/types";
import { emptyDB, fetchAdminDBByMember, saveDBByMember, clearTrustToken, fetchPublicDB } from "@/lib/db";
import { getMemberSession, MemberSession, setMemberSession, clearMemberSession, sessionDurationMs, garderCleOnglet, CLE_ADMIN_EN_ATTENTE, ADMIN_EN_ATTENTE_MAX_MS } from "@/lib/useMemberSession";
import { rendreMotDePasse, verifyMembre } from "@/lib/db";
import AdminPanel from "@/components/admin/AdminPanel";
import { suiviVersionsAdmin } from "@/lib/versionsAdmin";
import Link from "next/link";
import { Paysage } from "@/components/decor/Paysage";
import { Accessoires } from "@/components/decor/Logo";
import { Destination, SIGNAL_DESTINATION, garderDestination, lireLien, nomDestination, prendrePostIt, voirDestination } from "@/lib/destinationAdmin";

// 🔒 SÉCURITÉ : le code admin n'est PLUS persistant.
// Il vit uniquement en mémoire (React ref) tant que la page admin est ouverte.
// Dès qu'on quitte /admin ou recharge → re-saisie obligatoire du mot de passe.
// Cleanup d'anciens caches au démarrage de la page (migration douce).
function cleanupOldAdminCodeCache() {
  if (typeof window === "undefined") return;
  localStorage.removeItem("saccb_admin_code");
  sessionStorage.removeItem("saccb_admin_code");
}

export default function AdminPage() {
  const [memberSession, setMemberSessionState] = useState<MemberSession | null>(null);
  const [db, setDb] = useState<DB>(emptyDB());
  const [adminReady, setAdminReady] = useState(false);
  const [bootChecking, setBootChecking] = useState(true); // évite un flash de la page de login
  const memberAdminCode = useRef<string | null>(null);

  // Form
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  // 🔑 2FA
  const [needs2FA, setNeeds2FA] = useState(false);
  const [code2fa, setCode2fa] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);
  // 🚀 Mode "déjà connecté en tant qu'admin mais pas de code admin en cache" :
  // l'utilisateur saisit juste son mot de passe pour ré-authentifier
  const [quickAuthMode, setQuickAuthMode] = useState(false);
  // 🎤 Mode visiteur (présentation) : admin en lecture seule sans login
  const [presentationMode, setPresentationMode] = useState(false);
  const [visitorMode, setVisitorMode] = useState(false);

  // 🔄 Au chargement : tenter d'utiliser la session existante + vérifier mode présentation
  useEffect(() => {
    cleanupOldAdminCodeCache();
    rendreMotDePasse(); // 🗝️ mot de passe gardé par une ancienne version du site : remplacé par une clé
    const session = getMemberSession();

    if (session?.isAdmin) {
      setEmail(session.email);
      setMemberSessionState(session);
      setQuickAuthMode(true);
    }

    // Vérifier si le mode présentation est actif
    fetchPublicDB().then((d) => {
      if (d.presentationMode) setPresentationMode(true);
    }).catch(() => {});

    setBootChecking(false);
  }, []);

  // 🎯 Notification touchée : on retient où aller. L'admin déjà ouvert y va tout de suite, sinon ce sera juste après la connexion.
  const [destination, setDestination] = useState<Destination | null>(null);
  useEffect(() => {
    let derniere = "", quand = 0;
    const arrivee = (lien: string | null): boolean => {
      const d = lien ? lireLien(lien) : null;
      if (!d) return false;
      // (la même notification arrive parfois par l'adresse ET par le post-it)
      const cle = `${d.page} ${d.id ?? ""}`;
      if (cle === derniere && Date.now() - quand < 4000) return true;
      derniere = cle; quand = Date.now();
      garderDestination(d);
      setDestination(d);
      window.dispatchEvent(new Event(SIGNAL_DESTINATION));
      return true;
    };
    const parAdresse = () => { if (arrivee(window.location.hash)) window.history.replaceState({}, "", window.location.pathname); };
    const parPostIt = () => { if (document.visibilityState === "visible") void prendrePostIt().then(arrivee); };
    setDestination(voirDestination()); // page rechargée pendant la connexion (code reçu par mail)
    parAdresse();
    parPostIt();
    window.addEventListener("hashchange", parAdresse);
    document.addEventListener("visibilitychange", parPostIt);
    navigator.serviceWorker?.addEventListener("message", parPostIt);
    return () => {
      window.removeEventListener("hashchange", parAdresse);
      document.removeEventListener("visibilitychange", parPostIt);
      navigator.serviceWorker?.removeEventListener("message", parPostIt);
    };
  }, []);

  // 🔒 Copie de la base telle que chargée : envoyée avec chaque sauvegarde pour que le
  // serveur n'applique QUE les changements de l'admin (inscriptions, commandes… arrivées
  // entre-temps ne sont pas écrasées).
  const adminBaseRef = useRef<DB | null>(null);
  // 🧭 De quelle version part chaque modification (voir src/lib/versionsAdmin.ts)
  const versions = useRef(suiviVersionsAdmin<DB>());
  const nbModifs = useRef(0); // modifications faites dans cette page : une lecture commencée avant la dernière est dépassée
  const nbLectures = useRef(0), derniereLecture = useRef(0);
  const recevoir = (d: DB) => { versions.current.recue(d); adminBaseRef.current = d; setDb(d); };

  // 📴 Hors connexion (wifi du gymnase coupé…) : la dernière version est gardée sur l'appareil
  // et envoyée dès que le réseau revient. Le serveur fusionne avec ce qui a été saisi entre-temps.
  const enAttenteRef = useRef<DB | null>(null);
  const [horsLigne, setHorsLigne] = useState<string | null>(null); // heure de la 1ʳᵉ modification en attente
  const envoiEnCours = useRef(false);
  const CLE_ATTENTE = CLE_ADMIN_EN_ATTENTE;
  const garderSurAppareil = (next: DB) => {
    enAttenteRef.current = next;
    setHorsLigne((h) => h || new Date().toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }));
    try { localStorage.setItem(CLE_ATTENTE, JSON.stringify({ email: memberSession?.email, db: next, base: versions.current.base(next) ?? adminBaseRef.current, at: new Date().toISOString() })); } catch { /* stockage plein ou bloqué */ }
  };
  const envoyerAttente = useCallback(async (): Promise<boolean> => {
    const next = enAttenteRef.current;
    if (!next || envoiEnCours.current || !memberSession || !memberAdminCode.current) return !next;
    envoiEnCours.current = true;
    try {
      const r = await saveDBByMember(memberSession.email, memberAdminCode.current, next, versions.current.base(next) ?? adminBaseRef.current ?? undefined);
      if (!r.ok) {
        if (!r.aReessayer) { enAttenteRef.current = null; setHorsLigne(null); try { localStorage.removeItem(CLE_ATTENTE); } catch { /* ignore */ } alert("⚠️ Les modifications faites hors connexion n'ont pas pu être enregistrées : " + (r.reason || "erreur inconnue")); }
        return false;
      }
      versions.current.enregistree(next);
      adminBaseRef.current = next;
      if (enAttenteRef.current === next) {
        enAttenteRef.current = null;
        setHorsLigne(null);
        try { localStorage.removeItem(CLE_ATTENTE); } catch { /* ignore */ }
      }
      // On recharge la version fusionnée (scores saisis par les clubs pendant la coupure)
      const n = nbModifs.current;
      const data = await fetchAdminDBByMember(memberSession.email, memberAdminCode.current).catch(() => null);
      if (data && !enAttenteRef.current && n === nbModifs.current) recevoir(data.db);
      return true;
    } finally {
      envoiEnCours.current = false;
    }
  }, [memberSession]);

  useEffect(() => {
    if (!adminReady) return;
    const essai = () => { if (enAttenteRef.current) envoyerAttente(); };
    window.addEventListener("online", essai);
    const iv = setInterval(essai, 10_000);
    return () => { window.removeEventListener("online", essai); clearInterval(iv); };
  }, [adminReady, envoyerAttente]);

  // Page fermée pendant une coupure : à la reconnexion, on renvoie ce qui était resté sur l'appareil
  useEffect(() => {
    if (!adminReady || !memberSession) return;
    try {
      const brut = localStorage.getItem(CLE_ATTENTE);
      if (!brut) return;
      const s = JSON.parse(brut) as { email?: string; db: DB; base: DB | null; at: string };
      // 🔒 Copie trop ancienne (ou illisible) : effacée, pour ne pas laisser les données des adhérents sur un appareil
      const age = Date.now() - new Date(s.at).getTime();
      if (!(age >= 0 && age <= ADMIN_EN_ATTENTE_MAX_MS)) {
        localStorage.removeItem(CLE_ATTENTE);
        alert(`Des modifications faites hors connexion le ${new Date(s.at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} n'avaient jamais pu être envoyées. Elles avaient plus de 3 jours et ont été effacées de cet appareil.`);
        return;
      }
      if (s.email !== memberSession.email) return;
      if (!confirm(`Des modifications faites hors connexion le ${new Date(s.at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} n'ont pas été envoyées.\n\nLes envoyer maintenant ? (ce qui a été fait depuis par d'autres est conservé)`)) {
        localStorage.removeItem(CLE_ATTENTE);
        return;
      }
      if (s.base) { versions.current.recue(s.base); adminBaseRef.current = s.base; versions.current.modifiee(s.db); }
      enAttenteRef.current = s.db;
      envoyerAttente();
    } catch { /* ignore */ }
  }, [adminReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // 📮 File d'enregistrement : UN SEUL envoi au serveur à la fois. Si d'autres modifications arrivent
  // pendant un envoi, seule la plus récente part ensuite (elle contient toutes les précédentes).
  // Avant : une frappe = un envoi en parallèle → serveur saturé (erreur 546) et lettres qui disparaissaient.
  const fileEnvoi = useRef<{ db: DB; fins: (() => void)[] } | null>(null);
  const envoiFileEnCours = useRef(false);
  const viderFile = useCallback(async () => {
    if (envoiFileEnCours.current) return;
    envoiFileEnCours.current = true;
    try {
      while (fileEnvoi.current) {
        const { db: aEnvoyer, fins } = fileEnvoi.current;
        fileEnvoi.current = null;
        if (memberSession && memberAdminCode.current) {
          // Déjà des modifications en attente du réseau : celle-ci part avec elles
          if (enAttenteRef.current) { garderSurAppareil(aEnvoyer); envoyerAttente(); }
          else {
            const r = await saveDBByMember(memberSession.email, memberAdminCode.current, aEnvoyer, versions.current.base(aEnvoyer) ?? adminBaseRef.current ?? undefined);
            if (r.ok) { versions.current.enregistree(aEnvoyer); adminBaseRef.current = aEnvoyer; }
            else if (r.aReessayer || (typeof navigator !== "undefined" && !navigator.onLine)) garderSurAppareil(aEnvoyer);
            else if (!fileEnvoi.current) alert("⚠️ La modification n'a PAS été enregistrée : " + (r.reason || "erreur inconnue") + "\nRechargez la page et réessayez.");
            // (si une version plus récente attend déjà, elle repart tout de suite et contient celle-ci)
          }
        }
        fins.forEach((f) => f());
      }
    } finally {
      envoiFileEnCours.current = false;
    }
  }, [memberSession, envoyerAttente]); // eslint-disable-line react-hooks/exhaustive-deps

  const persist = useCallback((next: DB) => {
    nbModifs.current++;
    versions.current.modifiee(next);
    setDb(next);
    return new Promise<void>((fin) => {
      const fins = [...(fileEnvoi.current?.fins ?? []), fin];
      fileEnvoi.current = { db: next, fins };
      void viderFile();
    });
  }, [viderFile]);

  const refresh = useCallback(async () => {
    // Des modifications attendent le réseau : on ne les écrase pas avec la version du serveur
    if (enAttenteRef.current) { await envoyerAttente(); return; }
    // (un enregistrement est en cours : la lecture qui le suit donnera la bonne version)
    if (fileEnvoi.current || envoiFileEnCours.current) return;
    if (memberSession && memberAdminCode.current) {
      const n = nbModifs.current, lecture = ++nbLectures.current;
      const data = await fetchAdminDBByMember(memberSession.email, memberAdminCode.current);
      // Une modification faite pendant la lecture, ou une lecture plus récente déjà affichée : celle-ci est dépassée
      if (!data || enAttenteRef.current || n !== nbModifs.current || lecture < derniereLecture.current) return;
      derniereLecture.current = lecture;
      recevoir(data.db);
    }
  }, [memberSession, envoyerAttente]);

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    const r = await verifyMembre(email.trim().toLowerCase(), code.trim(), code2fa.trim());
    setLoading(false);

    if (r.requires2FA) {
      setNeeds2FA(true);
      setError(r.reason || "Un code de connexion vous a été envoyé par email.");
      if (!needs2FA) startResendCooldown();
      return;
    }

    if (!r.ok || !r.membre) {
      setError(r.reason || "Email ou code incorrect.");
      return;
    }
    if (!r.isAdmin) {
      setError(r.adminVerrouille
        ? "L'administration est verrouillée par le propriétaire du site (verrou d'urgence). Contactez-le."
        : "Ce compte n'a pas accès à l'administration.");
      return;
    }
    setNeeds2FA(false);
    setCode2fa("");

    const sess: MemberSession = {
      membreId: r.membre.id,
      nom: r.membre.nom,
      type: r.membre.type,
      email: r.membre.email,
      paid: r.paid !== false,
      isAdmin: true,
      jeton: r.jeton,
      memberCode: r.cle, // 🗝️ clé d'adhérent (n'ouvre jamais l'admin)
      expiry: Date.now() + sessionDurationMs(true),
    };
    setMemberSession(sess);
    // 🔒 PAS de cache du code admin — il reste UNIQUEMENT en mémoire
    memberAdminCode.current = code.trim();
    garderCleOnglet(r.cle); // en revenant sur le site, l'admin voit aussi les contenus adhérents
    setMemberSessionState(sess);

    const data = await fetchAdminDBByMember(sess.email, code.trim());
    if (data) {
      recevoir(data.db);
      setAdminReady(true);
      setQuickAuthMode(false);
    } else {
      setError("Impossible de charger les données admin.");
    }
  }

  function startResendCooldown() {
    setResendCooldown(60);
    const interval = setInterval(() => {
      setResendCooldown((s) => { if (s <= 1) { clearInterval(interval); return 0; } return s - 1; });
    }, 1000);
  }

  async function handleResendCode() {
    if (resendCooldown > 0) return;
    setError("");
    setCode2fa("");
    const r = await verifyMembre(email.trim().toLowerCase(), code.trim(), "", true);
    if (r.requires2FA) {
      setError(r.reason || "Nouveau code envoyé.");
      startResendCooldown();
    } else if (!r.ok) {
      setError(r.reason || "Erreur lors de l'envoi du nouveau code.");
    }
  }

  function handleClose() {
    // Ferme le panel admin et oublie le code en mémoire → re-saisie au prochain accès
    memberAdminCode.current = null;
    setAdminReady(false);
    setCode("");
    // Retour direct à l'accueil du site (on reste connecté comme adhérent)
    window.location.href = "/";
  }

  function handleFullLogout() {
    // 📴 Modifications pas encore envoyées (coupure réseau) : elles seraient effacées avec la déconnexion
    let enAttente = !!enAttenteRef.current;
    try { enAttente = enAttente || !!localStorage.getItem(CLE_ATTENTE); } catch { /* ignore */ }
    if (enAttente && !confirm("⚠️ Des modifications faites sans connexion n'ont pas encore été envoyées.\n\nSi tu te déconnectes maintenant, elles seront perdues.\nSe déconnecter quand même ?")) return;
    enAttenteRef.current = null;
    setHorsLigne(null);
    // Déconnexion totale : session + code admin + trust token 2FA
    cleanupOldAdminCodeCache();
    clearTrustToken(); // tous les comptes
    clearMemberSession();
    setAdminReady(false);
    setMemberSessionState(null);
    setQuickAuthMode(false);
    memberAdminCode.current = null;
    setDb(emptyDB());
    setEmail("");
    setCode("");
    setNeeds2FA(false);
    setCode2fa("");
  }

  // 🟢 Accès admin OK
  if (adminReady && memberSession) {
    return (
      <>
      {horsLigne && (
        <div className="fixed top-0 inset-x-0 z-[100] bg-red-600 text-white text-center text-sm font-semibold px-4 py-2 shadow-lg">
          📴 Pas de connexion (ou serveur occupé) — tes modifications depuis {horsLigne} sont gardées sur cet appareil et partiront toutes seules dès le retour du réseau. Ne ferme pas cette page.
        </div>
      )}
      <AdminPanel
        db={db}
        onClose={handleClose}
        onPersist={persist}
        onRefresh={refresh}
        adminEmail={memberSession.email}
        adminCode={memberAdminCode.current ?? undefined}
      />
      </>
    );
  }

  // 🎤 Mode visiteur : admin en lecture seule (présentation)
  if (visitorMode) {
    return (
      <AdminPanel
        db={db}
        onClose={() => { window.location.href = "/"; }}
        onPersist={async () => {}}
        onRefresh={async () => {}}
        readOnly={true}
      />
    );
  }

  // ⏳ Pendant le boot (évite le flash de la page de login)
  if (bootChecking) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <RefreshCw className="w-6 h-6 animate-spin text-slate-400" />
      </div>
    );
  }

  // 🚧 Cas "membre simple" connecté mais pas admin → on bloque clairement
  if (memberSession && !memberSession.isAdmin && !quickAuthMode) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="w-full max-w-sm text-center">
          <div className="w-14 h-14 rounded-2xl bg-slate-200 flex items-center justify-center mx-auto mb-4">
            <ShieldCheck className="w-7 h-7 text-slate-500" />
          </div>
          <p className="text-slate-700 font-semibold mb-2">Accès admin réservé</p>
          <p className="text-sm text-slate-500 mb-6">Ton compte membre n&apos;a pas les droits d&apos;administration.</p>
          <Link href="/" className="btn-primary">← Retour au site</Link>
        </div>
      </div>
    );
  }

  async function enterVisitorMode() {
    setLoading(true);
    try {
      const d = await fetchPublicDB();
      setDb({ ...emptyDB(), ...d } as DB);
      setVisitorMode(true);
    } catch { alert("Le site n'arrive pas à se charger. Réessaie dans un instant."); }
    setLoading(false);
  }

  return (
    <div className="qs-hero !min-h-screen flex items-center justify-center p-5 sm:p-6">
      <Paysage />
      <div className="w-full max-w-md relative z-10">
        <Link
          href="/"
          className="btn-accent mb-5"
        >
          <ArrowLeft className="w-4 h-4" /> Retour au site
        </Link>

        {/* Bouton mode visiteur si présentation active */}
        {presentationMode && (
          <button
            onClick={enterVisitorMode}
            disabled={loading}
            className="w-full mb-4 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white font-semibold rounded-2xl p-5 shadow-lg transition flex items-center gap-4"
          >
            <div className="w-12 h-12 rounded-xl bg-white/20 flex items-center justify-center shrink-0">
              <Users className="w-6 h-6 text-white" />
            </div>
            <div className="text-left">
              <p className="font-bold text-sm">Mode visiteur</p>
              <p className="text-[12.5px] text-white/80">Voir l&apos;admin en consultation uniquement</p>
            </div>
          </button>
        )}

        <div className="bg-white text-encre rounded-[34px] p-6 sm:p-9">
          <div className="flex items-center gap-3 mb-6">
            <span className="qs-logo-carte">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo.png" alt="" width={84} height={66} />
              <Accessoires />
            </span>
            <div>
              <h1 className="!text-3xl !text-inherit !m-0">Admin SACCB</h1>
              <p className="text-base break-words">
                {quickAuthMode ? `Connecté en tant que ${email}` : "Accès réservé aux administrateurs"}
              </p>
            </div>
          </div>

          {destination && nomDestination(destination) && (
            <p className="mb-5 rounded-[20px] bg-clair px-4 py-3 text-base leading-snug">
              🔔 Connecte-toi : tu arriveras directement au bon endroit, dans <b>{nomDestination(destination)}</b>.
            </p>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            {!quickAuthMode && (
              <div>
                <label className="label">Email</label>
                <input
                  type="email"
                  className="input w-full"
                  placeholder="votre@email.fr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                />
              </div>
            )}
            <div>
              <label className="label">
                {quickAuthMode ? "Confirmer votre mot de passe" : "Code personnel"}
              </label>
              <div className="relative">
                <input
                  type={showCode ? "text" : "password"}
                  className="input w-full pr-10"
                  placeholder="Votre code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  required
                  autoComplete="current-password"
                  autoFocus={quickAuthMode}
                />
                <button aria-label={showCode ? "Cacher le code" : "Voir le code"}
                  type="button"
                  onClick={() => setShowCode((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition"
                >
                  {showCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {needs2FA && (
              <div>
                <label className="label">
                  🔑 Code reçu par email
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  className="input w-full text-center text-2xl tracking-[8px] font-mono"
                  placeholder="000000"
                  value={code2fa}
                  onChange={(e) => setCode2fa(e.target.value.replace(/\D/g, ""))}
                  autoFocus
                  required
                />
                <div className="flex items-center justify-between mt-1.5">
                  <p className="text-[12.5px] text-slate-500">Code valable 10 min.</p>
                  <button
                    type="button"
                    onClick={handleResendCode}
                    disabled={resendCooldown > 0}
                    className="text-[12.5px] text-emerald-600 hover:text-emerald-700 disabled:text-slate-300 disabled:cursor-not-allowed underline"
                  >
                    {resendCooldown > 0 ? `Renvoyer dans ${resendCooldown}s` : "📩 Renvoyer un code"}
                  </button>
                </div>
              </div>
            )}

            {error && (
              <p className={`text-xs rounded-lg px-3 py-2 ${needs2FA ? "text-emerald-700 bg-emerald-50 border border-emerald-200" : "text-red-500 bg-red-50 border border-red-200"}`}>
                {error}
              </p>
            )}

            <button type="submit" disabled={loading} className="btn-primary w-full">
              {loading ? (
                <><RefreshCw className="w-4 h-4 animate-spin" /> Connexion...</>
              ) : (
                <><ShieldCheck className="w-4 h-4" /> Accéder à l&apos;admin</>
              )}
            </button>

            {quickAuthMode && (
              <button
                type="button"
                onClick={handleFullLogout}
                className="w-full text-base underline underline-offset-4 flex items-center justify-center gap-2 min-h-[44px]"
              >
                <LogOut className="w-3 h-3" /> Se déconnecter de ce compte
              </button>
            )}
          </form>
        </div>

      </div>
    </div>
  );
}

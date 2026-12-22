"use client";

import { useEffect, useRef, useState } from "react";
import { Bell, BellOff, X } from "lucide-react";
import { adminAlertesAbonner, adminAlertesChoix, adminAlertesCle, adminAlertesDesabonner, adminAlertesEtat } from "@/lib/db";

/**
 * 🔔 Alertes sur le téléphone de l'admin : une notification à chaque chose à traiter (question, message, demande)
 * et le chiffre rouge sur le logo de l'appli SACCB. Le propriétaire du site reçoit tout ce qui se passe, et choisit ici.
 * Chaque admin l'active sur SES appareils ; les adhérents ne reçoivent jamais rien.
 */
type Etat = "chargement" | "cache" | "indisponible" | "installer" | "refusees" | "inactives" | "actives";
const FAMILLES = [
  ["problemes", "Problèmes du site", "sauvegarde manquante, site en panne, mail ou paiement en échec, connexion d'un admin"],
  ["adherents", "Adhérents", "demandes et inscriptions, cotisations, coordonnées changées"],
  ["tournois", "Tournois", "inscriptions et retraits de binômes, équipes des clubs"],
  ["tshirts", "T-shirts", "commandes, paiements, demandes de changement"],
  ["messages", "Messages", "formulaire de contact, questions au bureau, AG et FAQ"],
] as const;
const CLE_MASQUE = "saccb_alertes_plus_tard";
/** « Plus tard » : la carte revient au bout de 30 jours */
const masqueeRecemment = () => Date.now() - Number(localStorage.getItem(CLE_MASQUE) || 0) < 30 * 86_400_000;

const deB64u = (s: string) => {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  const o = new Uint8Array(new ArrayBuffer(b.length));
  for (let i = 0; i < b.length; i++) o[i] = b.charCodeAt(i);
  return o;
};
function memeCle(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a) return false;
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
}
function nomAppareil(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) return "iPad";
  if (/Android/.test(ua)) return "Android";
  return "Ordinateur";
}
type NavBadge = Navigator & { clearAppBadge?: () => Promise<void>; standalone?: boolean };

export default function AlertesTelephone({ adminEmail, adminCode }: { adminEmail?: string; adminCode?: string }) {
  const [etat, setEtat] = useState<Etat>("chargement");
  const [enCours, setEnCours] = useState(false);
  const [erreur, setErreur] = useState("");
  const [coupees, setCoupees] = useState<string[] | null>(null); // null : pas le propriétaire, rien à choisir
  const [choix, setChoix] = useState(false);
  async function basculer(famille: string) {
    const sub = await regRef.current?.pushManager.getSubscription();
    if (!adminEmail || !adminCode || !coupees || !sub) return;
    const avant = coupees;
    const suivantes = avant.includes(famille) ? avant.filter((f) => f !== famille) : [...avant, famille];
    setErreur("");
    setCoupees(suivantes); // tout de suite à l'écran, remis comme avant si le serveur refuse
    const r = await adminAlertesChoix(adminEmail, adminCode, sub.endpoint, suivantes);
    if (!r.ok) { setCoupees(avant); setErreur(r.reason || "Pas enregistré, réessaie."); }
  }
  const regRef = useRef<ServiceWorkerRegistration | null>(null);
  const cleRef = useRef<string | null>(null);

  useEffect(() => {
    let annule = false;
    const fixer = (e: Etat) => { if (!annule) setEtat(e); };
    (async () => {
      if (!adminEmail || !adminCode) return fixer("cache");
      const nav = navigator as NavBadge;
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
      const autonome = window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
      const possible = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
      if (!possible) return fixer(ios && !autonome ? "installer" : "indisponible");
      if (Notification.permission === "denied") return fixer("refusees");
      try {
        const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
        regRef.current = reg;
        const r = await adminAlertesCle(adminEmail, adminCode);
        if (r.ok && r.cle) cleRef.current = r.cle;
        const sub = await reg.pushManager.getSubscription();
        if (sub && Notification.permission === "granted") {
          const e = await adminAlertesEtat(adminEmail, adminCode, sub.endpoint);
          if (!annule) setCoupees(e.coupees ?? null);
          if (e.ok && e.actif) return fixer("actives");
        }
      } catch { /* on propose quand même le bouton */ }
      fixer(masqueeRecemment() ? "cache" : "inactives");
    })();
    return () => { annule = true; };
  }, [adminEmail, adminCode]);

  async function activer() {
    if (!adminEmail || !adminCode) return;
    setEnCours(true);
    setErreur("");
    try {
      // (iPhone : la demande d'autorisation doit venir tout de suite après le clic)
      const permission = await Notification.requestPermission();
      if (permission !== "granted") { setEtat(permission === "denied" ? "refusees" : "inactives"); return; }
      const reg = regRef.current ?? (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
      await navigator.serviceWorker.ready;
      let cle = cleRef.current;
      if (!cle) {
        const r = await adminAlertesCle(adminEmail, adminCode);
        if (!r.ok || !r.cle) throw new Error(r.reason || "Le serveur n'a pas répondu, réessaie.");
        cle = r.cle;
      }
      const cleOctets = deB64u(cle);
      let sub = await reg.pushManager.getSubscription();
      if (sub && !memeCle(sub.options.applicationServerKey, cleOctets)) { await sub.unsubscribe(); sub = null; }
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: cleOctets });
      const r = await adminAlertesAbonner(adminEmail, adminCode, sub.toJSON(), nomAppareil());
      if (!r.ok) throw new Error(r.reason || "Activation impossible, réessaie.");
      localStorage.removeItem(CLE_MASQUE);
      regRef.current = reg;
      setCoupees((await adminAlertesEtat(adminEmail, adminCode, sub.endpoint)).coupees ?? null);
      setEtat("actives");
    } catch (e) {
      setErreur(e instanceof Error && e.message ? e.message : "Activation impossible, réessaie.");
    } finally {
      setEnCours(false);
    }
  }

  async function desactiver() {
    if (!adminEmail || !adminCode) return;
    if (!confirm("Ne plus recevoir les alertes de l'admin sur cet appareil ?")) return;
    setEnCours(true);
    try {
      const reg = regRef.current ?? (await navigator.serviceWorker.getRegistration("/")) ?? null;
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      if (sub) {
        await adminAlertesDesabonner(adminEmail, adminCode, sub.endpoint);
        await sub.unsubscribe().catch(() => false);
      }
      await (navigator as NavBadge).clearAppBadge?.().catch(() => {});
      setEtat("inactives");
    } finally {
      setEnCours(false);
    }
  }

  function plusTard() {
    localStorage.setItem(CLE_MASQUE, String(Date.now()));
    setEtat("cache");
  }

  if (etat === "chargement" || etat === "cache") return null;

  if (etat === "actives") {
    return (
      <div>
        <p className="flex items-center gap-3 text-sm text-slate-600 px-1">
          <Bell className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
          <span className="flex-1">Alertes activées sur cet appareil.</span>
          {coupees && <button onClick={() => setChoix(!choix)} aria-expanded={choix} className="font-semibold text-[#007DB0] underline underline-offset-4">Choisir</button>}
          <button onClick={desactiver} disabled={enCours} className="text-slate-500 underline underline-offset-4 hover:text-slate-700 disabled:opacity-50">Désactiver</button>
        </p>
        {coupees && choix && (
          <fieldset className="mt-2 bg-white rounded-xl border border-[#D3DEE6] divide-y divide-[#E3EBF1]">
            <legend className="sr-only">Alertes à recevoir sur cet appareil</legend>
            {FAMILLES.map(([id, nom, detail]) => (
              <label key={id} className="grid grid-cols-[auto_1fr] gap-3 px-4 py-3 cursor-pointer">
                <input type="checkbox" className="mt-0.5 w-5 h-5 shrink-0" checked={!coupees.includes(id)} onChange={() => basculer(id)} />
                <span className="text-sm"><b className="text-[#0F1B26]">{nom}</b><span className="block text-slate-600">{detail}</span></span>
              </label>
            ))}
          </fieldset>
        )}
        {erreur && <p className="text-sm text-red-700 mt-2 px-1" role="alert">{erreur}</p>}
      </div>
    );
  }

  return (
    <section className="bg-white rounded-xl border border-[#D3DEE6] px-5 py-4 flex items-start gap-3" aria-labelledby="titre-alertes">
      {etat === "refusees" || etat === "indisponible"
        ? <BellOff className="w-6 h-6 text-slate-400 shrink-0 mt-0.5" aria-hidden="true" />
        : <Bell className="w-6 h-6 text-[#007DB0] shrink-0 mt-0.5" aria-hidden="true" />}
      <div className="flex-1 min-w-0">
        <h2 id="titre-alertes" className="font-bold text-[#0F1B26]">Alertes sur ton téléphone</h2>
        {etat === "inactives" && (
          <>
            <p className="text-sm text-slate-600 mt-0.5">Une notification et un chiffre rouge sur le logo SACCB dès qu&apos;il y a quelque chose à traiter : demande d&apos;inscription, message, question, changement de t-shirt.</p>
            <button onClick={activer} disabled={enCours} className="btn-primary mt-3 !py-2 !px-4 text-sm disabled:opacity-50">
              {enCours ? "Activation…" : "Activer les alertes"}
            </button>
          </>
        )}
        {etat === "installer" && (
          <p className="text-sm text-slate-600 mt-0.5">Sur iPhone, ouvre l&apos;admin depuis l&apos;appli SACCB de ton écran d&apos;accueil, pas depuis Safari. Pas encore d&apos;appli ? Dans Safari : bouton Partager, puis « Sur l&apos;écran d&apos;accueil ».</p>
        )}
        {etat === "refusees" && (
          <p className="text-sm text-slate-600 mt-0.5">Les notifications sont bloquées pour SACCB. Réautorise-les dans les réglages du téléphone (Notifications, puis SACCB), puis reviens ici.</p>
        )}
        {etat === "indisponible" && (
          <p className="text-sm text-slate-600 mt-0.5">Cet appareil ne permet pas les alertes. Sur iPhone, il faut iOS 16.4 ou plus récent.</p>
        )}
        {erreur && <p className="text-sm text-red-700 mt-2" role="alert">{erreur}</p>}
      </div>
      <button onClick={plusTard} className="p-1 -m-1 rounded text-slate-400 hover:text-slate-600" aria-label="Masquer, plus tard" title="Plus tard">
        <X className="w-4 h-4" />
      </button>
    </section>
  );
}

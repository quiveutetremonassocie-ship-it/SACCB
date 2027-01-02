"use client";

import { useState } from "react";
import { Plus, Trash2, Copy, Check, RefreshCw, ExternalLink, Upload, ChevronDown, ChevronUp, Lock, Unlock, ClipboardList } from "lucide-react";
import { DB, InterClub, InterClubClub, INTERCLUB_NIVEAUX, getEffectiveConfig, joueursCourts } from "@/lib/types";
import { EDGE_FUNCTION_URL, SUPA_KEY } from "@/lib/supabase";
import { corpsDemande } from "@/lib/db";
import { adminInterneNotifier } from "@/lib/db";
import InterclubLiveAdmin from "./InterclubLiveAdmin";
import { imprimerQrCodes } from "@/lib/interclubQr";
import ProgrammeEditor from "./ProgrammeEditor";
import BinomesInternes from "./BinomesInternes";
import NombreInput from "./NombreInput";
import { PROGRAMME_DEFAUT, classementFinal, equipesDuTournoi } from "@/lib/interclubLive";
import { estDemo } from "@/lib/agenda";
import { auTirage } from "@/lib/tirage";

const SITE = "https://saccb.fr";

function nouveauJeton(): string {
  const b = new Uint8Array(18);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...Array.from(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
// Code d'accès lisible (sans 0/O, 1/I/L pour éviter les confusions)
function nouveauCode(): string {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const b = new Uint8Array(6);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => alphabet[x % alphabet.length]).join("");
}
// 📝 Modèle de déroulement pré-rempli : il suffit de compléter les pointillés
const MODELE_DEROULEMENT = `🕗 HORAIRES
• ...h... : accueil des joueurs et pointage
• ...h... : échauffement
• ...h... : début du brassage
• ...h... : pause déjeuner
• ...h... : 2ᵉ tour puis finale
• ...h... : remise des récompenses

🏸 MATÉRIEL
• Volants fournis : ............ (plumes / plastique)

📋 À SAVOIR
• Arrivée au plus tard à ...h... pour le pointage
• Tenue de sport et chaussures de salle obligatoires
• Buvette sur place : ............
• Parking : ............

📞 CONTACT LE JOUR J
• ............ — ... .. .. .. ..`;

const lienClub = (c: InterClubClub) => `${SITE}/interclub/#${c.token}`;
function messageClub(t: InterClub, c: InterClubClub): string {
  return [
    `Bonjour ${c.nom},`,
    "",
    `Voici votre accès pour inscrire vos binômes au tournoi « ${t.name} »${t.date ? ` du ${new Date(t.date + "T12:00:00").toLocaleDateString("fr-FR")}` : ""} :`,
    `🔗 Lien : ${lienClub(c)}`,
    ...(c.code ? [`🔑 Code d'accès : ${c.code}`] : []),
    `👥 Jusqu'à ${c.quota} binôme${c.quota > 1 ? "s" : ""}${t.dateLimit ? `, inscriptions jusqu'au ${new Date(t.dateLimit + "T12:00:00").toLocaleDateString("fr-FR")}` : ""}.`,
    "",
    "Sportivement,",
    "Le SACCB",
  ].join("\n");
}
const uid = () => (typeof crypto.randomUUID === "function" ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2));

export default function InterclubsAdmin({
  db,
  onPersist,
  adminEmail,
  adminCode,
  readOnly,
  onRefresh,
  ligne,
}: {
  db: DB;
  onPersist: (db: DB) => Promise<void>;
  adminEmail?: string;
  adminCode?: string;
  readOnly?: boolean;
  onRefresh?: () => Promise<void>;
  ligne?: string; // 🎯 tournoi ou club d'une notification : sa fiche s'ouvre toute seule
}) {
  const list = db.interclubs || [];
  const vise = ligne ? list.find((x) => x.id === ligne || x.clubs.some((c) => c.id === ligne)) : undefined;
  // 🏁 Tournoi dont la table de marque (jour J) est ouverte
  const [jourJ, setJourJ] = useState<string | null>(null);
  // 📂 Clubs dépliés dans la fiche du tournoi
  const [clubsOuverts, setClubsOuverts] = useState<Set<string>>(() => new Set(vise && ligne ? [ligne] : []));
  const basculerClub = (id: string) => setClubsOuverts((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const tJourJ = list.find((x) => x.id === jourJ);
  const [ouvert, setOuvert] = useState<string | null>(vise?.id ?? null);
  // 🏁 Tournois terminés rangés à part (rien n'est supprimé, juste replié)
  const [voirFinis, setVoirFinis] = useState(false);
  const [draft, setDraft] = useState<InterClub | null>(() => (vise ? JSON.parse(JSON.stringify(vise)) : null));
  const [copie, setCopie] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cfg = getEffectiveConfig(db);

  async function persist(next: InterClub[]) {
    await onPersist({ ...db, interclubs: next });
  }

  // 🧪 Tournoi de démonstration : 4 clubs × 5 binômes fictifs, pour essayer le jour J
  async function creerDemo() {
    if (!confirm("Créer un tournoi de démonstration avec 20 équipes fictives (4 clubs) ?\n\nTant que son nom commence par « DÉMO », les adhérents ne le voient ni dans l'agenda ni dans le palmarès. Tu pourras le supprimer ensuite.")) return;
    const prenoms = [
      ["Lucas", "Emma"], ["Hugo", "Léa"], ["Louis", "Chloé"], ["Nathan", "Manon"], ["Enzo", "Camille"],
      ["Théo", "Sarah"], ["Tom", "Inès"], ["Maxime", "Jade"], ["Paul", "Lola"], ["Axel", "Zoé"],
      ["Noah", "Clara"], ["Jules", "Alice"], ["Victor", "Anaïs"], ["Gabriel", "Lucie"], ["Arthur", "Julie"],
      ["Raphaël", "Margaux"], ["Adam", "Eva"], ["Antoine", "Pauline"], ["Martin", "Océane"], ["Simon", "Mathilde"],
    ];
    const noms = ["Martin", "Bernard", "Dubois", "Durand", "Leroy", "Moreau", "Simon", "Laurent", "Lefebvre", "Michel", "Garcia", "David", "Bertrand", "Roux", "Vincent", "Fournier", "Morel", "Girard", "André", "Mercier"];
    const clubsDemo = ["SACCB", "Badminton Club Le Havre", "Montivilliers Bad", "Fécamp BC"];
    const dans = (j: number) => new Date(Date.now() + j * 86_400_000).toISOString().slice(0, 10);
    const now = new Date().toISOString();
    const precedent = list.find((x) => x.sallePhotoUrl) || list[0];
    const t: InterClub = {
      id: uid(),
      name: "DÉMO — Tournoi SACCB (à supprimer)",
      date: dans(14),
      type: "Mixte",
      niveaux: [...INTERCLUB_NIVEAUX],
      dateLimit: dans(7),
      deroulement: MODELE_DEROULEMENT,
      programme: PROGRAMME_DEFAUT.map((p) => ({ ...p, format: { ...p.format } })),
      salleNom: precedent?.salleNom || cfg.salleName,
      salleAdresse: precedent?.salleAdresse || cfg.salleAdresse,
      sallePhotoUrl: precedent?.sallePhotoUrl,
      sallePhotoPath: precedent?.sallePhotoPath,
      clubs: clubsDemo.map((nom, ci) => ({
        id: uid(),
        nom,
        token: nouveauJeton(),
        code: nouveauCode(),
        quota: 5,
        binomes: Array.from({ length: 5 }, (_, k) => {
          const i = ci * 5 + k;
          return {
            id: uid(),
            joueur1: `${prenoms[i][0]} ${noms[i]}`,
            joueur2: `${prenoms[i][1]} ${noms[(i + 7) % noms.length]}`,
            niveau: INTERCLUB_NIVEAUX[(i + ci) % INTERCLUB_NIVEAUX.length],
            createdAt: now,
          };
        }),
        updatedAt: now,
      })),
      createdAt: now,
    };
    await persist([t, ...list]);
    setOuvert(t.id);
    setDraft(JSON.parse(JSON.stringify(t)));
  }

  // 🏠 Tournoi interne : entre adhérents du SACCB, sans clubs invités
  async function creerInterne() {
    const precedent = list.find((x) => x.sallePhotoUrl) || list[0];
    const t: InterClub = {
      id: uid(),
      name: "Tournoi interne SACCB",
      date: "",
      type: "",
      niveaux: [...INTERCLUB_NIVEAUX],
      dateLimit: "",
      deroulement: MODELE_DEROULEMENT,
      salleNom: precedent?.salleNom || cfg.salleName,
      salleAdresse: precedent?.salleAdresse || cfg.salleAdresse,
      sallePhotoUrl: precedent?.sallePhotoUrl,
      sallePhotoPath: precedent?.sallePhotoPath,
      programme: PROGRAMME_DEFAUT.map((p) => ({ ...p, format: { ...p.format } })),
      interne: true,
      visible: false, // en préparation : les adhérents ne le voient qu'une fois rendu visible
      clubs: [{ id: uid(), nom: "SACCB", token: nouveauJeton(), quota: 16, binomes: [] }],
      createdAt: new Date().toISOString(),
    };
    await persist([t, ...list]);
    setOuvert(t.id);
    setDraft(JSON.parse(JSON.stringify(t)));
  }

  // Binômes d'un tournoi interne : enregistrés tout de suite (sans passer par « Enregistrer »)
  async function enregistrerBinomesInternes(tId: string, binomes: InterClub["clubs"][number]["binomes"], aTirer?: InterClub["aTirer"]) {
    await persist(list.map((x) => (x.id !== tId ? x : { ...x, ...(aTirer && (aTirer.length || x.aTirer) ? { aTirer } : {}), clubs: x.clubs.map((c, i) => (i === 0 ? { ...c, binomes, updatedAt: new Date().toISOString() } : c)) })));
  }

  // 👁 Montrer / cacher un tournoi interne aux adhérents (enregistré tout de suite)
  async function basculerVisible(t: InterClub) {
    if (!t.visible) {
      if (!t.type) { alert("Choisis d'abord le type du tournoi et enregistre la fiche."); return; }
      if (!confirm(`Rendre « ${t.name} » visible par tous les adhérents ?\n\nIls pourront s'inscrire depuis leur espace adhérent.`)) return;
    } else if (!confirm("Cacher ce tournoi aux adhérents ? Les inscriptions déjà faites sont conservées.")) return;
    await persist(list.map((x) => (x.id === t.id ? { ...x, visible: !t.visible } : x)));
    if (draft?.id === t.id) setDraft({ ...draft, visible: !t.visible });
  }

  // 📣 Prévenir les adhérents par mail (toujours sur demande et après confirmation)
  async function prevenirAdherents(t: InterClub) {
    if (!adminEmail || !adminCode) { alert("Identifiants admin manquants."); return; }
    const deja = t.notifieLe ? `\n\n⚠️ Un mail a déjà été envoyé le ${new Date(t.notifieLe).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}.` : "";
    if (!confirm(`Envoyer un mail aux adhérents (à jour de cotisation, news activées${t.type === "Femmes" ? ", filles uniquement" : t.type === "Hommes" ? ", garçons uniquement" : ""}) pour leur annoncer « ${t.name} » ?${deja}`)) return;
    setBusy(true);
    try {
      const r = await adminInterneNotifier(adminEmail, adminCode, t.id);
      alert(r.ok ? `✅ Mail envoyé à ${r.sent} adhérent${(r.sent || 0) > 1 ? "s" : ""}.` : `❌ ${r.reason || "Erreur lors de l'envoi."}`);
    } finally {
      setBusy(false);
    }
  }

  // 🏆 Jour J enregistré ; à la fin du tournoi, le classement part au palmarès du club.
  // Tournoi interne : tout le monde. Inter-clubs : seulement les binômes du SACCB.
  async function enregistrerJourJ(t0: InterClub, live: InterClub["live"], clubs?: InterClub["clubs"], garderAvant = false) {
    const t = clubs ? { ...t0, clubs } : t0; // ➕ binôme ajouté en retard
    // La fiche ouverte derrière suit (club recréé, nombre de places monté) : sinon son bouton « Enregistrer » remettrait l'ancienne liste
    if (clubs && draft?.id === t.id) {
      setDraft({ ...draft, clubs: [
        ...draft.clubs.map((c) => { const n = clubs.find((x) => x.id === c.id); return n ? { ...c, binomes: n.binomes, quota: Math.max(c.quota, n.quota) } : c; }),
        ...clubs.filter((n) => !draft.clubs.some((c) => c.id === n.id)),
      ] });
    }
    const idPalmares = "ic-" + t.id;
    const avant = t.live?.termine === true;
    const apres = live?.termine === true;
    let config = db.config_tournois || [];
    let inscrits = db.inscrits_tournoi || [];
    let archives = db.archives;
    if (avant || apres) {
      // … y compris s'il a déjà été rangé dans une archive (sinon il compterait deux fois)
      if (archives?.some((a) => (a.config_tournois || []).some((c) => c.id === idPalmares))) {
        archives = archives.map((a) => ({
          ...a,
          config_tournois: (a.config_tournois || []).filter((c) => c.id !== idPalmares),
          inscrits_tournoi: (a.inscrits_tournoi || []).filter((i) => i.tournoiId !== idPalmares),
        }));
      }
      // On repart propre : l'ancienne version de ce tournoi est retirée du palmarès
      config = config.filter((c) => c.id !== idPalmares);
      inscrits = inscrits.filter((i) => i.tournoiId !== idPalmares);
    }
    if (apres && live && !estDemo(t)) { // (une démonstration ne va jamais au palmarès du site)
      const derniere = live.phases[live.phases.length - 1];
      const ordre = derniere ? classementFinal(derniere) : [];
      const eq = equipesDuTournoi(t);
      const duClub = (club: string) => t.interne === true || /saccb|sainte[\s-]?adresse/i.test(club);
      const dateFr = /^\d{4}-\d{2}-\d{2}$/.test(t.date) ? t.date.split("-").reverse().join("/") : t.date;
      config = [...config, {
        id: idPalmares, name: t.name, date: dateFr, type: t.type || null, saison: `${db.y1}-${db.y2}`, closed: true,
        description: t.interne ? "Tournoi interne du club" : "Tournoi inter-clubs organisé par le SACCB",
      }];
      inscrits = [...inscrits, ...ordre.flatMap((id, i) => {
        const e = eq[id];
        if (!e || !duClub(e.club)) return [];
        return [{ id: `${idPalmares}-${id}`, tournoiId: idPalmares, joueurs: `${e.joueur1} / ${e.joueur2}`, resultat: `${i + 1}/${ordre.length}` }];
      })];
    }
    await onPersist({
      ...db,
      // ♻️ « Arrêter et réinitialiser » : on garde le jour J effacé pour pouvoir le remettre
      interclubs: list.map((x) => (x.id === t.id ? {
        ...x, live, ...(clubs ? { clubs } : {}),
        ...(!live && t.live ? { liveAvantReset: { at: new Date().toISOString(), live: t.live, origine: "reset" as const } } : {}),
        // ♻️ Restauration : la version remplacée est gardée pour pouvoir l'annuler
        ...(garderAvant && live && t.live ? { liveAvantReset: { at: new Date().toISOString(), live: t.live, origine: "restauration" as const } } : {}),
      } : x)),
      config_tournois: config,
      inscrits_tournoi: inscrits,
      ...(archives ? { archives } : {}),
    });
  }

  async function creer() {
    // 🏟 Reprend la salle et la photo du dernier tournoi (modifiables ensuite)
    const precedent = list.find((x) => x.sallePhotoUrl) || list[0];
    const t: InterClub = {
      id: uid(),
      name: "Tournoi SACCB",
      date: "",
      type: "",
      niveaux: [...INTERCLUB_NIVEAUX],
      dateLimit: "",
      deroulement: MODELE_DEROULEMENT,
      programme: PROGRAMME_DEFAUT.map((p) => ({ ...p, format: { ...p.format } })),
      salleNom: precedent?.salleNom || cfg.salleName,
      salleAdresse: precedent?.salleAdresse || cfg.salleAdresse,
      sallePhotoUrl: precedent?.sallePhotoUrl,
      sallePhotoPath: precedent?.sallePhotoPath,
      clubs: [],
      createdAt: new Date().toISOString(),
    };
    await persist([t, ...list]);
    setOuvert(t.id);
    setDraft(t);
  }

  function ouvrir(t: InterClub) {
    if (ouvert === t.id) { setOuvert(null); setDraft(null); return; }
    setOuvert(t.id);
    setDraft(JSON.parse(JSON.stringify(t)));
  }

  // Compare uniquement ce que l'admin modifie dans la fiche (pas les binômes ni le jour J, qui
  // évoluent côté serveur), clés triées : la base peut renvoyer les champs dans un autre ordre.
  const empreinte = (x: InterClub) => {
    const tri = (v: unknown): unknown =>
      Array.isArray(v) ? v.map(tri)
      : v && typeof v === "object" ? Object.fromEntries(Object.keys(v as object).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => [k, tri((v as Record<string, unknown>)[k])]))
      : v;
    const { live: _l, closed: _c, visible: _v, notifieLe: _n, liveAvantReset: _r, aTirer: _a, ...reste } = x;
    return JSON.stringify(tri({ ...reste, clubs: x.clubs.map(({ binomes: _b, updatedAt: _u, ...c }) => c) }));
  };
  const modifie = (t: InterClub) => !!draft && draft.id === t.id && empreinte(draft) !== empreinte(t);

  async function enregistrer(): Promise<boolean> {
    if (!draft) return false;
    if (!draft.name.trim()) { alert("Donne un nom au tournoi."); return false; }
    if (!draft.type) { alert("Choisis le type du tournoi (mixte, hommes, dames ou libre)."); return false; }
    const bad = draft.clubs.find((c) => !c.nom.trim());
    if (bad) { alert("Chaque club doit avoir un nom."); return false; }
    if (draft.date && draft.dateLimit && draft.dateLimit > draft.date) { alert("La fin des inscriptions est après le jour du tournoi : corrige une des deux dates."); return false; }
    setBusy(true);
    try {
      // On n'écrase pas les binômes saisis par les clubs entre-temps
      const actuel = list.find((x) => x.id === draft.id);
      const clubs = draft.clubs.map((c) => {
        const live = actuel?.clubs.find((x) => x.id === c.id);
        return live ? { ...c, binomes: live.binomes, updatedAt: live.updatedAt } : c;
      });
      // Le jour J et l'ouverture/fermeture sont gérés à part : on garde la version actuelle
      await persist(list.map((x) => (x.id === draft.id ? { ...draft, clubs, live: actuel?.live, closed: actuel?.closed, visible: actuel?.visible, notifieLe: actuel?.notifieLe, liveAvantReset: actuel?.liveAvantReset, aTirer: actuel?.aTirer } : x)));
      return true;
    } catch {
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function supprimer(t: InterClub) {
    const n = t.clubs.reduce((s, c) => s + c.binomes.length, 0);
    const demo = estDemo(t);
    if (!confirm(demo ? `Supprimer le tournoi de démonstration « ${t.name} » ?` : `Supprimer « ${t.name} » ?${n ? `\n\n⚠️ ${n} binôme(s) inscrit(s) et leurs scores seront perdus.` : ""}\nLes liens envoyés aux clubs ne fonctionneront plus.${t.live?.termine ? "\n\nLe classement déjà envoyé au palmarès du site y reste." : ""}`)) return;
    // Démonstration jouée avant que le palmarès les refuse : ses équipes inventées partent aussi
    const idPalmares = "ic-" + t.id;
    await onPersist({
      ...db, interclubs: list.filter((x) => x.id !== t.id),
      ...(demo ? { config_tournois: (db.config_tournois || []).filter((c) => c.id !== idPalmares), inscrits_tournoi: (db.inscrits_tournoi || []).filter((i) => i.tournoiId !== idPalmares) } : {}),
    });
    setOuvert(null);
    setDraft(null);
  }

  async function basculerFerme(t: InterClub) {
    await persist(list.map((x) => (x.id === t.id ? { ...x, closed: !x.closed } : x)));
    if (draft?.id === t.id) setDraft({ ...draft, closed: !t.closed });
  }

  function majDraft(p: Partial<InterClub>) {
    if (draft) setDraft({ ...draft, ...p });
  }
  function majClub(id: string, p: Partial<InterClubClub>) {
    if (draft) setDraft({ ...draft, clubs: draft.clubs.map((c) => (c.id === id ? { ...c, ...p } : c)) });
  }

  async function copier(texte: string, cle: string) {
    try {
      await navigator.clipboard.writeText(texte);
    } catch {
      window.prompt("Copie ce texte :", texte);
    }
    setCopie(cle);
    setTimeout(() => setCopie((c) => (c === cle ? null : c)), 2000);
  }

  async function envoyerPhoto(file: File | undefined) {
    if (!file || !draft || !adminEmail || !adminCode) return;
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let bin = "";
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      const res = await fetch(EDGE_FUNCTION_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
        body: corpsDemande({
          action: "upload_image", email: adminEmail, code: adminCode, fileData: btoa(bin),
          fileName: file.name.replace(/[^a-zA-Z0-9._-]/g, "_"), contentType: file.type || "image/jpeg",
          bucket: "actualities", pathPrefix: "interclub",
        }),
      });
      const r = await res.json();
      if (!r.ok) { alert("Erreur photo : " + (r.reason || "inconnue")); return; }
      majDraft({ sallePhotoUrl: r.url, sallePhotoPath: r.path });
    } finally {
      setBusy(false);
    }
  }

  function texteBinomes(t: InterClub): string {
    const lignes: string[] = [`${t.name}${t.date ? " — " + t.date : ""}`];
    const niveaux = t.niveaux.length ? [...t.niveaux] : [""];
    // (binômes tirés au sort sans niveau précis : dans leur propre paragraphe, sinon ils manqueraient)
    if (t.niveaux.length && t.clubs.some((c) => c.binomes.some((b) => !t.niveaux.includes(b.niveau)))) niveaux.push("Niveau mélangé");
    for (const n of niveaux) {
      const items = t.clubs.flatMap((c) => c.binomes.filter((b) => !n || b.niveau === n || (n === "Niveau mélangé" && !t.niveaux.includes(b.niveau))).map((b) => `${b.joueur1} / ${b.joueur2} (${c.nom})`));
      if (!items.length) continue;
      lignes.push("", n ? `── ${n} (${items.length}) ──` : `── Binômes (${items.length}) ──`, ...items);
    }
    return lignes.join("\n");
  }

  const estFini = (t: InterClub) => t.live?.termine === true;
  const finis = list.filter(estFini);
  const carte = (t: InterClub) => {
          const isOpen = ouvert === t.id;
          const d = isOpen && draft?.id === t.id ? draft : t;
          const nbEquipes = t.clubs.reduce((s, c) => s + c.binomes.length, 0);
          const nbPlaces = t.clubs.reduce((s, c) => s + (c.quota || 0), 0);
          return (
            <div key={t.id} data-ligne={t.id} className="bg-slate-50 rounded-xl border border-slate-200 overflow-hidden">
              <button onClick={() => ouvrir(t)} className="w-full flex flex-nowrap-keep items-center gap-3 px-4 py-3 hover:bg-slate-100 transition text-left">
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-slate-800 truncate">{t.name}</p>
                  <p className="text-[12.5px] text-slate-500 flex flex-wrap gap-x-3">
                    {t.date && <span>📅 {t.date}</span>}
                    {!t.interne && <span>🏟 {t.clubs.length} club{t.clubs.length > 1 ? "s" : ""}</span>}
                    <span>👥 {nbEquipes}/{nbPlaces} binômes</span>
                    {t.interne && !t.live && auTirage(t, db.membres || []).length > 0 && <span>🎲 {auTirage(t, db.membres || []).length} à tirer au sort</span>}
                    {t.interne && <span className="text-emerald-700 font-bold">🏠 Interne{t.visible ? "" : " · caché"}</span>}
                    {t.closed && <span className="text-red-600 font-semibold">🔒 Fermé</span>}
                    {t.live && !t.live.termine && <span className="text-red-600 font-bold">🔴 En cours</span>}
                    {t.live?.termine && <span className="text-amber-600 font-bold">🏆 Terminé</span>}
                  </p>
                </div>
                {isOpen ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
              </button>

              {isOpen && draft && (
                <div className="border-t border-slate-200 p-4 space-y-5">
                  {/* ── Infos du tournoi ── */}
                  <div className="grid md:grid-cols-2 gap-3">
                    <Champ label="Nom du tournoi">
                      <input className="input w-full !text-sm" value={d.name} disabled={readOnly} onChange={(e) => majDraft({ name: e.target.value })} />
                    </Champ>
                    <Champ label="Type">
                      <select className={`input w-full !text-sm ${!d.type ? "!border-red-400 !text-slate-400" : ""}`} value={d.type || ""} disabled={readOnly} onChange={(e) => majDraft({ type: e.target.value })}>
                        <option value="" disabled>— Choisir le type (obligatoire) —</option>
                        <option value="Mixte">👫 Double mixte</option>
                        <option value="Hommes">👬 Double hommes</option>
                        <option value="Femmes">👭 Double dames</option>
                        <option value="Libre">🏸 Double libre</option>
                      </select>
                    </Champ>
                    <Champ label="Date du tournoi">
                      <input type="date" className="input w-full !text-sm" value={d.date} disabled={readOnly} onChange={(e) => majDraft({ date: e.target.value })} />
                    </Champ>
                    <Champ label="Inscriptions jusqu'au (inclus)">
                      <input type="date" className="input w-full !text-sm" value={d.dateLimit || ""} disabled={readOnly} onChange={(e) => majDraft({ dateLimit: e.target.value })} />
                    </Champ>
                  </div>

                  <Champ label="Niveaux proposés (les clubs choisissent un niveau par binôme)">
                    <div className="flex flex-wrap gap-2">
                      {INTERCLUB_NIVEAUX.map((n) => {
                        const on = d.niveaux.includes(n);
                        return (
                          <button
                            key={n}
                            disabled={readOnly}
                            onClick={() => majDraft({ niveaux: on ? d.niveaux.filter((x) => x !== n) : INTERCLUB_NIVEAUX.filter((x) => x === n || d.niveaux.includes(x)) })}
                            className={`text-xs px-3 py-1.5 rounded-full border font-semibold transition ${on ? "bg-encre text-white border-encre" : "bg-white text-slate-500 border-slate-300"}`}
                          >
                            {on ? "✓ " : ""}{n}
                          </button>
                        );
                      })}
                    </div>
                  </Champ>

                  <Champ label="Déroulement (horaires, format, règles…) — remplace les pointillés (une ligne pas complétée n'est pas montrée aux clubs)">
                    {!readOnly && (
                      <button
                        type="button"
                        onClick={() => {
                          if ((d.deroulement || "").trim() && !confirm("Remplacer le texte actuel par le modèle ?")) return;
                          majDraft({ deroulement: MODELE_DEROULEMENT });
                        }}
                        className="mb-1.5 text-[12.5px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-md px-2 py-1 hover:bg-blue-100"
                      >
                        📝 Insérer le modèle à compléter
                      </button>
                    )}
                    <textarea
                      className="input w-full !text-sm min-h-[260px] resize-y font-mono"
                      value={d.deroulement || ""}
                      disabled={readOnly}
                      placeholder={"8h30 : accueil des joueurs\n9h : début des poules\n…"}
                      onChange={(e) => majDraft({ deroulement: e.target.value })}
                    />
                  </Champ>

                  {/* ── Programme de la journée ── */}
                  <ProgrammeEditor
                    programme={d.programme || []}
                    nbEquipes={t.clubs.reduce((s, c) => s + c.binomes.length, 0) || d.clubs.reduce((s, c) => s + (c.quota || 0), 0)}
                    onChange={(p) => majDraft({ programme: p })}
                    readOnly={readOnly}
                    verrouille={t.live?.phases.length ?? 0}
                  />

                  {/* ── Salle ── */}
                  <div className="grid md:grid-cols-[1fr_auto] gap-3 items-start">
                    <div className="grid gap-3">
                      <Champ label="Salle">
                        <input className="input w-full !text-sm" value={d.salleNom || ""} disabled={readOnly} onChange={(e) => majDraft({ salleNom: e.target.value })} />
                      </Champ>
                      <Champ label="Adresse (sert pour la carte et l'itinéraire)">
                        <input className="input w-full !text-sm" value={d.salleAdresse || ""} disabled={readOnly} onChange={(e) => majDraft({ salleAdresse: e.target.value })} />
                      </Champ>
                    </div>
                    <div className="w-full md:w-48">
                      <p className="text-[12px] uppercase tracking-widest text-slate-400 font-semibold mb-1">Photo de la salle</p>
                      {d.sallePhotoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={d.sallePhotoUrl} alt="" className="w-full h-28 object-cover rounded-lg border border-slate-200" />
                      ) : (
                        <div className="w-full h-28 rounded-lg border-2 border-dashed border-slate-300 flex items-center justify-center text-xs text-slate-400">Aucune photo</div>
                      )}
                      {!readOnly && (
                        <div className="flex gap-2 mt-1.5">
                          <label className="flex-1 text-center text-[12.5px] text-blue-600 cursor-pointer bg-blue-50 border border-blue-200 rounded-md py-1 hover:bg-blue-100">
                            <Upload className="w-3 h-3 inline mr-1" />{d.sallePhotoUrl ? "Changer" : "Ajouter"}
                            <input type="file" accept="image/*" className="hidden" onChange={(e) => envoyerPhoto(e.target.files?.[0])} />
                          </label>
                          {d.sallePhotoUrl && (
                            <button onClick={() => majDraft({ sallePhotoUrl: undefined, sallePhotoPath: undefined })} className="text-[12.5px] text-red-600 bg-red-50 border border-red-200 rounded-md px-2 hover:bg-red-100">
                              Retirer
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {d.interne && !readOnly && (
                    <div className={`rounded-2xl border p-4 flex flex-wrap items-center gap-3 ${t.visible ? "bg-emerald-50 border-emerald-200" : "bg-amber-50 border-amber-200"}`}>
                      <div className="flex-1 min-w-[200px]">
                        <p className="text-sm font-bold text-slate-800">{t.visible ? "👁 Visible par les adhérents" : "🛠 En préparation (caché aux adhérents)"}</p>
                        <p className="text-xs text-slate-600">
                          {t.visible
                            ? "Les adhérents le voient dans leur espace (bandeau sur l'accueil + onglet « Mes tournois ») et peuvent s'inscrire."
                            : "Prépare tranquillement le tournoi, puis rends-le visible quand tout est prêt."}
                        </p>
                      </div>
                      <button onClick={() => basculerVisible(t)} className={`!px-4 !py-2 !text-xs ${t.visible ? "btn-ghost" : "btn-primary"}`}>
                        {t.visible ? "Cacher" : "Rendre visible"}
                      </button>
                      {t.visible && (
                        <button onClick={() => prevenirAdherents(t)} disabled={busy} className="btn-ghost !px-4 !py-2 !text-xs" title="Un mail aux adhérents à jour avec les news activées, après confirmation">
                          📣 Prévenir par mail{t.notifieLe ? " (déjà fait)" : ""}
                        </button>
                      )}
                    </div>
                  )}
                  {d.interne ? (
                    <BinomesInternes
                      t={t}
                      membres={db.membres || []}
                      type={d.type}
                      quota={d.clubs[0]?.quota ?? 16}
                      setQuota={(n) => d.clubs[0] && majClub(d.clubs[0].id, { quota: n })}
                      onSave={(b, aTirer) => enregistrerBinomesInternes(t.id, b, aTirer)}
                      onRefresh={onRefresh}
                      readOnly={readOnly}
                    />
                  ) : (<>
                  {/* ── Clubs invités ── */}
                  <div className="border-t border-slate-200 pt-4">
                    <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                      <p className="text-xs uppercase tracking-widest text-slate-500 font-semibold">Clubs invités</p>
                      {!readOnly && (
                        <button
                          onClick={() => {
                            const id = uid();
                            majDraft({ clubs: [...d.clubs, { id, nom: "", token: nouveauJeton(), code: nouveauCode(), quota: 4, binomes: [] }] });
                            setClubsOuverts((s) => new Set(s).add(id));
                          }}
                          className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-1.5 hover:bg-emerald-100 flex flex-nowrap-keep items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" /> Ajouter un club
                        </button>
                      )}
                    </div>
                    {d.clubs.length === 0 && <p className="text-sm text-slate-400 text-center py-3">Aucun club invité</p>}
                    {d.clubs.length > 1 && (
                      <div className="flex justify-end gap-3 mb-2 text-[12.5px]">
                        <button onClick={() => setClubsOuverts(new Set(d.clubs.map((c) => c.id)))} className="text-blue-600 hover:underline">Tout déplier</button>
                        <button onClick={() => setClubsOuverts(new Set())} className="text-blue-600 hover:underline">Tout replier</button>
                      </div>
                    )}
                    <div className="space-y-2">
                      {d.clubs.map((c) => {
                        const live = t.clubs.find((x) => x.id === c.id);
                        const binomes = live?.binomes || [];
                        const nouveau = !live;
                        const deplie = clubsOuverts.has(c.id);
                        const complet = binomes.length >= c.quota;
                        return (
                          <div key={c.id} data-ligne={c.id} className={"bg-white rounded-xl border overflow-hidden " + (deplie ? "border-encre/40 shadow-sm" : "border-slate-200")}>
                            {/* En-tête du club (toujours visible) */}
                            <div className="flex flex-nowrap-keep items-center gap-3 px-3 py-2.5 hover:bg-slate-50 cursor-pointer" onClick={() => basculerClub(c.id)}>
                              <span className="w-9 h-9 shrink-0 rounded-lg bg-encre text-white font-bold flex items-center justify-center">
                                {(c.nom.trim()[0] || "?").toUpperCase()}
                              </span>
                              <div className="flex-1 min-w-0">
                                <p className="font-semibold text-slate-800 truncate">{c.nom.trim() || <span className="text-slate-400 italic">Nouveau club</span>}</p>
                                <p className="text-[12.5px] text-slate-500 flex flex-wrap gap-x-2">
                                  <span className={complet ? "text-emerald-600 font-semibold" : ""}>👥 {binomes.length}/{c.quota} binômes</span>
                                  {c.code && <span>🔑 {c.code}</span>}
                                  {nouveau && <span className="text-amber-600 font-semibold">à enregistrer</span>}
                                </p>
                              </div>
                              {live && (
                                <button
                                  onClick={(e) => { e.stopPropagation(); copier(messageClub(t, live), "msg-" + c.id); }}
                                  className="hidden sm:flex text-[12.5px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-2 py-1 items-center gap-1 hover:bg-emerald-100"
                                  title="Message prêt à envoyer au club (lien + code)"
                                >
                                  {copie === "msg-" + c.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />} {copie === "msg-" + c.id ? "Copié" : "Message"}
                                </button>
                              )}
                              {deplie ? <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" /> : <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />}
                            </div>

                            {deplie && (
                            <div className="border-t border-slate-100 p-3">
                            <div className="grid sm:grid-cols-[1fr_90px_1fr_auto] gap-2 items-end">
                              <Champ label="Club">
                                <input className="input w-full !text-sm" value={c.nom} placeholder="Nom du club" disabled={readOnly} onChange={(e) => majClub(c.id, { nom: e.target.value })} />
                              </Champ>
                              <Champ label="Binômes max">
                                <NombreInput min={1} max={99} className="input w-full !text-sm" valeur={c.quota} disabled={readOnly} onChange={(n) => majClub(c.id, { quota: n })} />
                              </Champ>
                              <Champ label="Contact (facultatif)">
                                <input className="input w-full !text-sm" value={c.contact || ""} placeholder="email ou téléphone" disabled={readOnly} onChange={(e) => majClub(c.id, { contact: e.target.value })} />
                              </Champ>
                              {!readOnly && (
                                <button
                                  onClick={() => {
                                    if (binomes.length && !confirm(`Retirer ${c.nom || "ce club"} ? ${binomes.length} binôme(s) inscrit(s) seront perdus.`)) return;
                                    majDraft({ clubs: d.clubs.filter((x) => x.id !== c.id) });
                                  }}
                                  className="p-2 text-slate-400 hover:text-red-500"
                                  title="Retirer ce club"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>

                            <div className="mt-2 flex items-center gap-2 flex-wrap">
                              <span className="text-[12.5px] text-slate-500 font-semibold">🔑 Code d&apos;accès</span>
                              <input
                                className="input !py-1 !px-2 !text-sm font-mono tracking-widest uppercase w-32"
                                value={c.code || ""}
                                placeholder="aucun"
                                maxLength={40}
                                disabled={readOnly}
                                onChange={(e) => majClub(c.id, { code: e.target.value.toUpperCase().replace(/\s/g, "") })}
                              />
                              {!readOnly && (
                                <button onClick={() => majClub(c.id, { code: nouveauCode() })} className="text-[12.5px] text-slate-500 hover:text-slate-700 flex flex-nowrap-keep items-center gap-1">
                                  <RefreshCw className="w-3 h-3" /> Générer
                                </button>
                              )}
                              {!c.code && <span className="text-[12.5px] text-amber-600">Sans code, le lien suffit pour accéder</span>}
                              {live && (live.code || "") !== (c.code || "") && <span className="text-[12.5px] text-amber-600 font-semibold">Enregistre pour appliquer</span>}
                            </div>

                            <div className="mt-2 flex items-center gap-2 flex-wrap">
                              <code className="text-[12.5px] bg-slate-100 rounded px-2 py-1 text-slate-600 truncate max-w-full">{lienClub(c)}</code>
                              {nouveau ? (
                                <span className="text-[12.5px] text-amber-600 font-semibold">Enregistre pour activer ce lien</span>
                              ) : (
                                <>
                                  <button onClick={() => copier(lienClub(c), c.id)} className="text-[12.5px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-md px-2 py-1 flex items-center gap-1 hover:bg-blue-100">
                                    {copie === c.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />} {copie === c.id ? "Copié" : "Copier le lien"}
                                  </button>
                                  {live && (
                                    <button onClick={() => copier(messageClub(t, live), "msg-" + c.id)} className="text-[12.5px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-2 py-1 flex items-center gap-1 hover:bg-emerald-100" title="Message prêt à envoyer au club (lien + code)">
                                      {copie === "msg-" + c.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />} {copie === "msg-" + c.id ? "Copié" : "Copier le message (lien + code)"}
                                    </button>
                                  )}
                                  <a href={lienClub(c)} target="_blank" rel="noopener noreferrer" className="text-[12.5px] font-semibold text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-2 py-1 flex flex-nowrap-keep items-center gap-1 hover:bg-slate-100">
                                    <ExternalLink className="w-3 h-3" /> Voir la page
                                  </a>
                                </>
                              )}
                              {!readOnly && !nouveau && (
                                <button
                                  onClick={() => { if (confirm("Créer un nouveau lien ? L'ancien lien ne fonctionnera plus (les binômes déjà inscrits sont conservés).")) majClub(c.id, { token: nouveauJeton() }); }}
                                  className="text-[12.5px] text-slate-500 hover:text-slate-700 flex flex-nowrap-keep items-center gap-1"
                                  title="Si le lien a été diffusé par erreur"
                                >
                                  <RefreshCw className="w-3 h-3" /> Nouveau lien
                                </button>
                              )}
                            </div>

                            <div className="mt-3 rounded-lg border border-slate-200 overflow-hidden">
                              <p className="text-[12.5px] uppercase tracking-wider text-slate-500 font-semibold bg-slate-50 px-3 py-1.5 flex justify-between gap-2">
                                <span>Binômes inscrits ({binomes.length}/{c.quota})</span>
                                {live?.updatedAt && <span className="normal-case tracking-normal font-normal">modifié le {new Date(live.updatedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</span>}
                              </p>
                              {binomes.length === 0 ? (
                                <p className="text-xs text-slate-400 px-3 py-2">Aucun binôme inscrit pour l&apos;instant</p>
                              ) : (
                                <ol className="divide-y divide-slate-100">
                                  {binomes.map((b, i) => (
                                    <li key={b.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                                      <span className="w-5 text-[12.5px] text-slate-400 font-semibold">{i + 1}.</span>
                                      <span className="flex-1 min-w-0 truncate text-slate-700">{joueursCourts(`${b.joueur1} / ${b.joueur2}`)}</span>
                                      {b.niveau && <span className="text-[12px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 shrink-0">{b.niveau}</span>}
                                    </li>
                                  ))}
                                </ol>
                              )}
                            </div>
                            </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  </>)}

                  {/* ── Actions ── */}
                  <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-4">
                    <button
                      onClick={() => {
                        if (modifie(t)) {
                          if (!confirm("Tu as des modifications non enregistrées. Les enregistrer et ouvrir le jour J ?")) return;
                          enregistrer().then((ok) => { if (ok) setJourJ(t.id); });
                          return;
                        }
                        setJourJ(t.id);
                      }}
                      className="!px-4 !py-2 !text-xs rounded-xl font-bold uppercase tracking-widest text-white bg-gradient-to-r from-red-500 to-orange-500 hover:opacity-90 shadow flex items-center gap-1.5"
                    >
                      🏁 {t.live ? (t.live.termine ? "Résultats du jour J" : "Table de marque (jour J)") : "Jour J : poules & scores"}
                    </button>
                    {!readOnly && (
                      <button onClick={enregistrer} disabled={busy || !modifie(t)} className="btn-primary !px-4 !py-2 !text-xs">
                        <Check className="w-4 h-4" /> {modifie(t) ? "Enregistrer" : "Enregistré"}
                      </button>
                    )}
                    <button onClick={() => copier(texteBinomes(t), "liste-" + t.id)} disabled={nbEquipes === 0} className="btn-ghost !px-4 !py-2 !text-xs">
                      {copie === "liste-" + t.id ? <Check className="w-4 h-4" /> : <ClipboardList className="w-4 h-4" />} Copier tous les binômes
                    </button>
                    {!t.interne && <button
                      onClick={() => {
                        if (modifie(t) && !confirm("Des modifications ne sont pas enregistrées : les QR codes utiliseront les liens et codes déjà enregistrés. Continuer ?")) return;
                        imprimerQrCodes(t);
                      }}
                      disabled={t.clubs.length === 0}
                      className="btn-ghost !px-4 !py-2 !text-xs"
                      title="Une fiche par club avec QR code + code d'accès (et l'écran géant), à imprimer"
                    >
                      🖨 QR codes à imprimer
                    </button>}
                    {!readOnly && (
                      <button onClick={() => basculerFerme(t)} className="btn-ghost !px-4 !py-2 !text-xs">
                        {t.closed ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />} {t.closed ? "Rouvrir les inscriptions" : "Fermer les inscriptions"}
                      </button>
                    )}
                    {!readOnly && (
                      <button onClick={() => supprimer(t)} className="btn-danger !px-4 !py-2 !text-xs ml-auto">
                        <Trash2 className="w-4 h-4" /> Supprimer
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
  };

  return (
    <div className="glass p-6 border border-amber-200">
      <div className="flex items-center justify-between gap-3 flex-wrap mb-2">
        <p className="text-sm text-slate-600 max-w-xl">
          <strong>Inter-clubs</strong> : ajoute les clubs invités, chacun reçoit <strong>un lien unique</strong> vers une page où il inscrit
          ses binômes. <strong>Interne</strong> : un tournoi entre adhérents, binômes choisis dans la liste des adhérents ou tirés au sort, chacun suit et saisit ses scores dans son espace.
        </p>
        {!readOnly && (
          <button onClick={creer} className="btn-primary !px-4 !py-2 !text-xs">
            <Plus className="w-4 h-4" /> Nouveau tournoi inter-clubs
          </button>
        )}
        {!readOnly && (
          <button onClick={creerInterne} className="btn-primary !px-4 !py-2 !text-xs !bg-gradient-to-r !from-emerald-600 !to-teal-600" title="Tournoi entre adhérents du club : binômes choisis parmi les adhérents, scores saisis depuis l'espace adhérent">
            <Plus className="w-4 h-4" /> Nouveau tournoi interne
          </button>
        )}
        {!readOnly && (
          <button onClick={creerDemo} className="btn-ghost !px-4 !py-2 !text-xs" title="20 équipes fictives réparties dans 4 clubs, pour essayer">
            🧪 Tournoi de démonstration
          </button>
        )}
      </div>

      <div className="space-y-3 mt-4">
        {list.length === 0 && <p className="text-center text-slate-400 py-6 text-sm">Aucun tournoi inter-clubs pour le moment</p>}
        {list.length > 0 && finis.length === list.length && <p className="text-center text-slate-400 py-3 text-sm">Aucun tournoi en cours — les tournois terminés sont rangés plus bas.</p>}
        {list.filter((t) => !estFini(t)).map(carte)}
        {finis.length > 0 && (
          <div className="pt-2">
            <button
              onClick={() => setVoirFinis((v) => !v)}
              className="w-full flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 hover:bg-amber-100 transition text-left text-sm font-semibold text-amber-900"
            >
              🏁 Tournois finis ({finis.length})
              <span className="text-xs font-normal text-amber-700">— terminés, gardés ici avec leurs résultats</span>
              <span className="ml-auto">{voirFinis || finis.some((t) => t.id === ouvert) ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}</span>
            </button>
            {(voirFinis || finis.some((t) => t.id === ouvert)) && <div className="space-y-3 mt-3">{finis.map(carte)}</div>}
          </div>
        )}
      </div>


      {tJourJ && (
        <InterclubLiveAdmin
          t={tJourJ}
          readOnly={readOnly}
          onRefresh={onRefresh}
          onClose={() => setJourJ(null)}
          onSave={(live) => enregistrerJourJ(tJourJ, live)}
          adminEmail={adminEmail}
          adminCode={adminCode}
          onRestaurer={(live, manquants) => {
            // Binômes du PDF absents : remis dans leur club (même id, ou même nom), sinon dans un club recréé
            let clubs = tJourJ.clubs;
            for (const m of manquants) {
              const nomNorm = m.clubNom.trim().toLowerCase();
              const cible = clubs.find((c) => c.id === m.clubId) || clubs.find((c) => c.nom.trim().toLowerCase() === nomNorm);
              if (cible) clubs = clubs.map((c) => (c.id === cible.id ? { ...c, binomes: [...c.binomes, m.b], updatedAt: new Date().toISOString() } : c));
              else clubs = [...clubs, { id: m.clubId, nom: m.clubNom, token: nouveauJeton(), code: nouveauCode(), quota: 1, binomes: [m.b], updatedAt: new Date().toISOString() } as InterClubClub];
            }
            clubs = clubs.map((c) => (c.binomes.length > (c.quota || 0) ? { ...c, quota: c.binomes.length } : c));
            return enregistrerJourJ(tJourJ, live, manquants.length ? clubs : undefined, true);
          }}
          onAjouterBinome={(clubId, b, live) => enregistrerJourJ(tJourJ, live, tJourJ.clubs.map((c) => (c.id === clubId ? { ...c, binomes: [...c.binomes, b], quota: Math.max(c.quota || 0, c.binomes.length + 1), updatedAt: new Date().toISOString() } : c)))}
        />
      )}
    </div>
  );
}

function Champ({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="text-[12px] uppercase tracking-widest text-slate-400 font-semibold mb-1 block">{label}</span>
      {children}
    </label>
  );
}

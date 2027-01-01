"use client";

import { useState } from "react";
import { Plus, Trophy, Trash2, Bell, Pencil, Check, X, ChevronDown, ChevronUp, Archive, PackageCheck, Lock, Unlock, ArrowUpFromLine } from "lucide-react";
import { DB, Tournoi, InscritTournoi, binomeCourt, confirmerBinome, nomJoueurSaisi, nomsCourtsUniques, resultatSaisi } from "@/lib/types";
import { dateISO } from "@/lib/agenda";
import ChampAdherent from "../ChampAdherent";
import { notifyMembres } from "@/lib/db";

const today = new Date().toISOString().slice(0, 10);

export default function TournoisAdmin({
  db,
  onPersist,
  adminEmail,
  adminCode,
  readOnly,
}: {
  db: DB;
  onPersist: (db: DB) => Promise<void>;
  adminEmail?: string;
  adminCode?: string;
  readOnly?: boolean;
}) {
  // Formulaire nouveau tournoi
  const [n, setN] = useState("");
  const [d, setD] = useState("");
  const [dateLimit, setDateLimit] = useState("");
  const [type, setType] = useState("");
  const [q, setQ] = useState("");
  const [desc, setDesc] = useState("");

  // Edition en ligne (saison courante)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editData, setEditData] = useState<Partial<Tournoi>>({});

  // Edition archive
  const [archiveOpen, setArchiveOpen] = useState<string | null>(null); // "y1-y2"
  const [editingArchive, setEditingArchive] = useState<{ archiveKey: string; tournoiId: string } | null>(null);
  const [editArchiveData, setEditArchiveData] = useState<Partial<Tournoi>>({});

  // Edition résultat inscrit (dans archive)
  const [editingResultat, setEditingResultat] = useState<{ archiveKey: string; inscritId: string } | null>(null);
  const [editResultatVal, setEditResultatVal] = useState("");

  // Inscrits saison courante
  const [currentInscritOpen, setCurrentInscritOpen] = useState<string | null>(null);
  const [editingCurrentResultat, setEditingCurrentResultat] = useState<{ tournoiId: string; inscritId: string } | null>(null);
  const [editCurrentResultatVal, setEditCurrentResultatVal] = useState("");

  const [notifying, setNotifying] = useState<string | null>(null);

  // Une date illisible ferait disparaître le tournoi de l'agenda, des rappels et des « tournois passés »
  function datesValides(date: string, limite?: string | null) {
    const iso = dateISO(date);
    if (!iso) { alert(`Date du tournoi pas comprise : « ${date} ».\n\nÉcris par exemple 14/03/2027 ou 14 mars 2027 (tu peux ajouter l'heure après).`); return false; }
    if (limite && limite > iso) { alert("La fin des inscriptions est après le jour du tournoi : corrige une des deux dates."); return false; }
    return true;
  }

  async function add() {
    if (!n.trim() || !d.trim()) { alert("Nom et date requis."); return; }
    if (!datesValides(d, dateLimit)) return;
    const next = {
      ...db,
      config_tournois: [
        ...(db.config_tournois || []),
        {
          id: Date.now().toString(),
          name: n,
          date: d,
          dateLimit: dateLimit || null,
          type: type || null,
          quota: q ? parseInt(q) : null,
          description: desc.trim() || null,
          saison: `${db.y1}-${db.y2}`,
        },
      ],
    };
    await onPersist(next);
    setN(""); setD(""); setDateLimit(""); setType(""); setQ(""); setDesc("");
  }

  // 📋 Copie les binômes d'un tournoi en tableau (colonnes séparées par tabulation :
  // se colle directement dans Excel / Google Sheets, et reste lisible dans un mail)
  async function copyBinomes(t: Tournoi, inscrits: { joueurs: string; resultat?: string | null }[]) {
    const lines = [
      ["N°", "Joueur 1", "Joueur 2", "Résultat"].join("\t"),
      ...inscrits.map((i, idx) => {
        const [j1 = "", j2 = ""] = i.joueurs.split(" / ");
        return [String(idx + 1), j1.trim(), j2.trim(), i.resultat || ""].join("\t");
      }),
    ];
    const text = `${t.name} — ${t.date}\n${lines.join("\n")}`;
    try {
      await navigator.clipboard.writeText(text);
      alert(`✅ ${inscrits.length} binôme${inscrits.length > 1 ? "s" : ""} copié${inscrits.length > 1 ? "s" : ""}. Colle (Ctrl+V) où tu veux.`);
    } catch {
      prompt("Copie ce texte (Ctrl+C) :", text);
    }
  }

  function startEdit(t: Tournoi) {
    setEditingId(t.id);
    setEditData({ name: t.name, date: t.date, dateLimit: t.dateLimit || "", type: t.type || "", quota: t.quota ?? undefined, description: t.description || "" });
  }

  async function saveEdit(id: string) {
    if (!datesValides(editData.date || db.config_tournois.find((t) => t.id === id)?.date || "", editData.dateLimit as string)) return;
    const next = {
      ...db,
      config_tournois: db.config_tournois.map((t) =>
        t.id === id
          ? {
              ...t,
              name: editData.name || t.name,
              date: editData.date || t.date,
              dateLimit: (editData.dateLimit as string) || null,
              type: (editData.type as string) || null,
              quota: editData.quota ? Number(editData.quota) : null,
              description: ((editData.description as string) || "").trim() || null,
              // Nouvelle date : le rangement automatique reprend normalement
              ...(editData.date && editData.date !== t.date ? { archiveAuto: undefined } : {}),
            }
          : t
      ),
    };
    await onPersist(next);
    setEditingId(null);
    setEditData({});
  }

  async function del(id: string) {
    if (!confirm("Supprimer ce tournoi et toutes ses inscriptions ?")) return;
    const next = {
      ...db,
      config_tournois: db.config_tournois.filter((t) => t.id !== id),
      inscrits_tournoi: db.inscrits_tournoi.filter((i) => i.tournoiId !== id),
    };
    await onPersist(next);
  }

  async function notify(id: string, name: string) {
    if (!adminEmail || !adminCode) {
      alert("Vous devez être connecté en tant qu'admin pour envoyer des notifications.");
      return;
    }
    if (!confirm(`Envoyer un email à tous les adhérents pour le tournoi "${name}" ?`)) return;
    setNotifying(id);
    const r = await notifyMembres(id, name, adminEmail, adminCode);
    setNotifying(null);
    if (r.ok) {
      alert(`✅ Email envoyé à ${r.sent} adhérent(s) !`);
    } else {
      alert("Erreur : " + (r.reason || "Inconnue"));
    }
  }

  async function toggleClosed(id: string, name: string, currentClosed: boolean) {
    const action = currentClosed ? "rouvrir" : "fermer";
    if (!confirm(`${currentClosed ? "Rouvrir" : "Fermer"} les inscriptions du tournoi "${name}" ?`)) return;
    const next = {
      ...db,
      config_tournois: (db.config_tournois || []).map((t) =>
        t.id === id ? { ...t, closed: !currentClosed } : t
      ),
    };
    await onPersist(next);
  }

  async function archiveTournoi(tournoiId: string, name: string) {
    if (!confirm(`Archiver "${name}" ?\nIl sera déplacé vers l'historique de la saison ${db.y1}–${db.y2}.`)) return;

    const tournoi = (db.config_tournois || []).find((t) => t.id === tournoiId);
    if (!tournoi) return;
    const inscrits = (db.inscrits_tournoi || []).filter((i) => i.tournoiId === tournoiId);

    // Créer ou fusionner avec l'archive de la saison courante
    const existingIdx = (db.archives || []).findIndex((a) => a.y1 === db.y1 && a.y2 === db.y2);
    const newArchives = [...(db.archives || [])];
    if (existingIdx >= 0) {
      const existing = newArchives[existingIdx];
      newArchives[existingIdx] = {
        ...existing,
        // (déjà dans l'archive après une restauration : la version la plus récente remplace l'ancienne, sans doublon)
        config_tournois: [...existing.config_tournois.filter((t) => t.id !== tournoiId), tournoi],
        inscrits_tournoi: [...(existing.inscrits_tournoi ?? []).filter((i) => i.tournoiId !== tournoiId), ...inscrits],
      };
    } else {
      newArchives.push({
        y1: db.y1, y2: db.y2,
        membresCount: db.membres.filter((m) => m.ok).length,
        config_tournois: [tournoi],
        inscrits_tournoi: inscrits,
      });
    }

    await onPersist({
      ...db,
      config_tournois: (db.config_tournois || []).filter((t) => t.id !== tournoiId),
      inscrits_tournoi: (db.inscrits_tournoi || []).filter((i) => i.tournoiId !== tournoiId),
      archives: newArchives,
    });
  }

  // 📦 Archiver d'un coup TOUS les tournois dont la date est passée depuis 3 jours (le serveur le fait aussi chaque jour)
  // Helper pour parser la date d'un tournoi (texte libre français)
  function parseTournoiDate(dateStr: string): Date | null {
    if (!dateStr) return null;
    const s = dateStr.trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
      const d = new Date(s);
      return isNaN(d.getTime()) ? null : d;
    }
    if (/^\d{1,2}\/\d{1,2}\/\d{4}/.test(s)) {
      const [dd, mm, yyyy] = s.split("/");
      const d = new Date(`${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`);
      return isNaN(d.getTime()) ? null : d;
    }
    const months: Record<string, number> = {
      janvier: 0, fevrier: 1, février: 1, mars: 2, avril: 3, mai: 4, juin: 5,
      juillet: 6, aout: 7, août: 7, septembre: 8, octobre: 9, novembre: 10, decembre: 11, décembre: 11,
    };
    const m = s.toLowerCase().match(/(\d{1,2})(?:er|e|ème)?\s+([a-zéû]+)\s+(\d{4})/i);
    if (m) {
      const day = parseInt(m[1]);
      const month = months[m[2]];
      const year = parseInt(m[3]);
      if (month !== undefined) {
        const d = new Date(year, month, day);
        return isNaN(d.getTime()) ? null : d;
      }
    }
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  }

  async function archivePastTournois() {
    if (readOnly) return;
    const cutoffDays = 3;
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - cutoffDays);

    // Filtrer les tournois passés depuis +30 jours dont la date est parsable
    const toArchive = (db.config_tournois ?? []).filter((t) => {
      const d = parseTournoiDate(t.date);
      return d !== null && d < cutoffDate;
    });

    if (toArchive.length === 0) {
      alert(`Aucun tournoi à archiver (aucun tournoi dont la date est passée depuis plus de ${cutoffDays} jours).`);
      return;
    }

    if (!confirm(
      `Archiver ${toArchive.length} tournoi${toArchive.length > 1 ? "s" : ""} passé${toArchive.length > 1 ? "s" : ""} (depuis plus de ${cutoffDays} jours) ?\n\n` +
      toArchive.map((t) => `• ${t.name} (${t.date})`).join("\n") +
      `\n\nLes inscriptions et résultats seront archivés avec.`
    )) return;

    // Ajouter à l'archive de la saison courante (créer si besoin)
    const allInscrits = db.inscrits_tournoi ?? [];
    const inscritsToArchive = allInscrits.filter((i) => toArchive.some((t) => t.id === i.tournoiId));
    const ids = new Set(toArchive.map((t) => t.id));

    const newArchives = [...(db.archives ?? [])];
    const existingIdx = newArchives.findIndex((a) => a.y1 === db.y1 && a.y2 === db.y2);
    if (existingIdx >= 0) {
      const existing = newArchives[existingIdx];
      newArchives[existingIdx] = {
        ...existing,
        config_tournois: [...existing.config_tournois.filter((t) => !ids.has(t.id)), ...toArchive],
        inscrits_tournoi: [...(existing.inscrits_tournoi ?? []).filter((i) => !ids.has(i.tournoiId)), ...inscritsToArchive],
      };
    } else {
      newArchives.push({
        y1: db.y1, y2: db.y2,
        membresCount: db.membres.filter((m) => m.ok).length,
        config_tournois: toArchive,
        inscrits_tournoi: inscritsToArchive,
      });
    }

    await onPersist({
      ...db,
      config_tournois: (db.config_tournois ?? []).filter((t) => !ids.has(t.id)),
      inscrits_tournoi: allInscrits.filter((i) => !ids.has(i.tournoiId)),
      archives: newArchives,
    });
    alert(`✅ ${toArchive.length} tournoi${toArchive.length > 1 ? "s archivés" : " archivé"}.`);
  }

  // ── Fonctions archive ──

  function startEditArchive(archiveKey: string, t: Tournoi) {
    setEditingArchive({ archiveKey, tournoiId: t.id });
    setEditArchiveData({ name: t.name, date: t.date, dateLimit: t.dateLimit || "", type: t.type || "" });
  }

  async function saveEditArchive(archiveKey: string, tournoiId: string) {
    const [y1, y2] = archiveKey.split("-").map(Number);
    const newArchives = (db.archives ?? []).map((a) => {
      if (a.y1 !== y1 || a.y2 !== y2) return a;
      return {
        ...a,
        config_tournois: a.config_tournois.map((t) =>
          t.id === tournoiId
            ? {
                ...t,
                name: editArchiveData.name || t.name,
                date: editArchiveData.date || t.date,
                dateLimit: (editArchiveData.dateLimit as string) || null,
                type: (editArchiveData.type as string) || null,
              }
            : t
        ),
      };
    });
    await onPersist({ ...db, archives: newArchives });
    setEditingArchive(null);
    setEditArchiveData({});
  }

  async function delArchiveTournoi(archiveKey: string, tournoiId: string) {
    if (!confirm("Supprimer ce tournoi de l'archive ?")) return;
    const [y1, y2] = archiveKey.split("-").map(Number);
    const newArchives = (db.archives ?? []).map((a) => {
      if (a.y1 !== y1 || a.y2 !== y2) return a;
      return {
        ...a,
        config_tournois: a.config_tournois.filter((t) => t.id !== tournoiId),
        inscrits_tournoi: a.inscrits_tournoi.filter((i) => i.tournoiId !== tournoiId),
      };
    });
    await onPersist({ ...db, archives: newArchives });
  }

  // 📤 Remettre un tournoi archivé dans la saison courante (avec inscriptions)
  // Le tournoi est retiré de l'archive (pour éviter le doublon). Re-archivable via
  // le bouton "Archiver" existant sur chaque tournoi courant.
  async function unarchiveTournoi(archiveKey: string, tournoiId: string) {
    const [y1, y2] = archiveKey.split("-").map(Number);
    const archive = (db.archives ?? []).find((a) => a.y1 === y1 && a.y2 === y2);
    if (!archive) return;
    const tournoi = (archive.config_tournois ?? []).find((t) => t.id === tournoiId);
    if (!tournoi) return;
    const archInscrits = (archive.inscrits_tournoi ?? []).filter((i) => i.tournoiId === tournoiId);

    if (!confirm(
      `Remettre ce tournoi dans la saison courante (${db.y1}–${db.y2}) ?\n\n` +
      `🏸 ${tournoi.name}\n` +
      `📅 ${tournoi.date}\n` +
      `${archInscrits.length} équipe${archInscrits.length > 1 ? "s inscrites" : " inscrite"} suivront\n\n` +
      `Le tournoi sera retiré de l'archive ${y1}–${y2}. Il ne sera plus rangé tout seul : pour le ré-archiver, utilise le bouton "Archiver" du tournoi.`
    )) return;

    // Refus si un tournoi avec le même id existe déjà dans la saison courante
    const alreadyInCurrent = (db.config_tournois ?? []).some((t) => t.id === tournoiId);
    if (alreadyInCurrent) {
      alert("Un tournoi avec le même identifiant existe déjà dans la saison courante. Supprime-le d'abord avant de restaurer celui-ci.");
      return;
    }

    const newArchives = (db.archives ?? []).map((a) => {
      if (a.y1 !== y1 || a.y2 !== y2) return a;
      return {
        ...a,
        config_tournois: a.config_tournois.filter((t) => t.id !== tournoiId),
        inscrits_tournoi: a.inscrits_tournoi.filter((i) => i.tournoiId !== tournoiId),
      };
    });

    await onPersist({
      ...db,
      config_tournois: [...(db.config_tournois ?? []), { ...tournoi, archiveAuto: false }],
      inscrits_tournoi: [...(db.inscrits_tournoi ?? []), ...archInscrits],
      archives: newArchives,
    });
    alert(`✅ "${tournoi.name}" remis dans la saison courante.`);
  }

  // Form pour ajouter un inscrit manuellement à un tournoi existant
  const [addingInscritTo, setAddingInscritTo] = useState<string | null>(null);
  const [newInscritJoueur1, setNewInscritJoueur1] = useState("");
  const [newInscritJoueur2, setNewInscritJoueur2] = useState("");
  const [newInscritResultat, setNewInscritResultat] = useState("");

  // Affichage « Prénom N. » (le nom complet reste enregistré)
  const nomsMembres = (db.membres ?? []).map((m) => m.nom);
  const courts = nomsCourtsUniques(nomsMembres);

  async function addInscritManuel(tournoiId: string) {
    if (readOnly) return;
    const j1 = nomJoueurSaisi(newInscritJoueur1, nomsMembres);
    const j2 = nomJoueurSaisi(newInscritJoueur2, nomsMembres);
    if (!j1 || !j2) { alert("Les deux joueurs sont requis."); return; }
    const resultat = resultatSaisi(newInscritResultat);
    if (resultat === undefined) return;
    if (!confirmerBinome(db.inscrits_tournoi || [], tournoiId, [j1, j2])) return;
    const joueurs = `${j1} / ${j2}`;
    const newInscrit = {
      id: Date.now().toString(),
      tournoiId,
      joueurs,
      resultat,
    };
    const next = {
      ...db,
      inscrits_tournoi: [...(db.inscrits_tournoi || []), newInscrit],
    };
    await onPersist(next);
    setNewInscritJoueur1("");
    setNewInscritJoueur2("");
    setNewInscritResultat("");
    setAddingInscritTo(null);
  }

  async function delInscritCourant(inscritId: string) {
    if (readOnly) return;
    if (!confirm("Supprimer cet inscrit ?")) return;
    const next = {
      ...db,
      inscrits_tournoi: (db.inscrits_tournoi || []).filter((i) => i.id !== inscritId),
    };
    await onPersist(next);
  }

  async function saveCurrentResultat(tournoiId: string, inscritId: string) {
    const resultat = resultatSaisi(editCurrentResultatVal);
    if (resultat === undefined) return;
    const next = {
      ...db,
      inscrits_tournoi: db.inscrits_tournoi.map((i) =>
        i.id === inscritId && i.tournoiId === tournoiId
          ? { ...i, resultat }
          : i
      ),
    };
    await onPersist(next);
    setEditingCurrentResultat(null);
    setEditCurrentResultatVal("");
  }

  async function saveResultat(archiveKey: string, inscritId: string) {
    const resultat = resultatSaisi(editResultatVal);
    if (resultat === undefined) return;
    const [y1, y2] = archiveKey.split("-").map(Number);
    const newArchives = (db.archives ?? []).map((a) => {
      if (a.y1 !== y1 || a.y2 !== y2) return a;
      return {
        ...a,
        inscrits_tournoi: a.inscrits_tournoi.map((i) =>
          i.id === inscritId ? { ...i, resultat } : i
        ),
      };
    });
    await onPersist({ ...db, archives: newArchives });
    setEditingResultat(null);
    setEditResultatVal("");
  }

  async function delArchiveInscrit(archiveKey: string, inscritId: string) {
    if (!confirm("Supprimer cette inscription de l'archive ?")) return;
    const [y1, y2] = archiveKey.split("-").map(Number);
    const newArchives = (db.archives ?? []).map((a) => {
      if (a.y1 !== y1 || a.y2 !== y2) return a;
      return {
        ...a,
        inscrits_tournoi: a.inscrits_tournoi.filter((i) => i.id !== inscritId),
      };
    });
    await onPersist({ ...db, archives: newArchives });
  }

  return (
    <div className="glass p-4 md:p-6">
      <div className="flex items-center justify-between gap-3 mb-5 flex-wrap">
        <div className="flex flex-nowrap-keep items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 flex items-center justify-center shrink-0">
            <Trophy className="w-5 h-5 text-slate-800" />
          </div>
          <h3 className="font-display text-2xl tracking-wider text-slate-800">Liste des tournois</h3>
        </div>
        {!readOnly && (db.config_tournois ?? []).length > 0 && (
          <button
            onClick={archivePastTournois}
            className="btn-ghost !text-xs text-amber-700 border-amber-300 hover:bg-amber-50"
            title="Archiver d'un coup tous les tournois passés depuis plus de 3 jours"
          >
            <Archive className="w-3.5 h-3.5" /> Archiver les passés
          </button>
        )}
      </div>

      <p className="text-xs text-slate-500 mb-3">
        Un tournoi passé est rangé tout seul dans « Tournois archivés » 3 jours après sa date, avec ses binômes et ses résultats. Les résultats peuvent toujours être ajoutés ensuite.
      </p>

      {/* ── Saison courante ── */}
      <div className="space-y-2 mb-6">
        {(db.config_tournois || []).slice().sort((a, b) => (parseTournoiDate(a.date)?.getTime() ?? Number.MAX_SAFE_INTEGER) - (parseTournoiDate(b.date)?.getTime() ?? Number.MAX_SAFE_INTEGER)).map((t) => (
          <div key={t.id} className="bg-slate-50 rounded-xl border border-slate-200">
            {editingId === t.id ? (
              <div className="p-3 space-y-2">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input className="input !text-sm" value={editData.name || ""} onChange={(e) => setEditData({ ...editData, name: e.target.value })} placeholder="Nom du tournoi" />
                  <input className="input !text-sm" value={editData.date || ""} onChange={(e) => setEditData({ ...editData, date: e.target.value })} placeholder="Date (ex: 25 mai 2025)" />
                  <div>
                    <label className="text-xs text-slate-400 mb-1 block">Date limite</label>
                    <input className="input !text-sm" type="date" value={(editData.dateLimit as string) || ""} onChange={(e) => setEditData({ ...editData, dateLimit: e.target.value })} />
                  </div>
                  <select className="input !text-sm" value={(editData.type as string) || ""} onChange={(e) => setEditData({ ...editData, type: e.target.value })}>
                    <option value="">Type (optionnel)</option>
                    <option value="Mixte">👫 Mixte</option>
                    <option value="Hommes">👬 Hommes</option>
                    <option value="Femmes">👭 Femmes</option>
                    <option value="Libre">🏸 Libre</option>
                  </select>
                  <input className="input !text-sm" type="number" value={editData.quota ?? ""} onChange={(e) => setEditData({ ...editData, quota: e.target.value ? parseInt(e.target.value) : undefined })} placeholder="Quota max" />
                </div>
                <textarea className="input !text-sm w-full" rows={2} value={(editData.description as string) || ""} onChange={(e) => setEditData({ ...editData, description: e.target.value })} placeholder="Explication (facultatif)" />
                <div className="flex gap-2">
                  <button onClick={() => saveEdit(t.id)} className="btn-primary !px-3 !py-1.5 !text-xs flex-1"><Check className="w-3.5 h-3.5" /> Enregistrer</button>
                  <button onClick={() => setEditingId(null)} className="btn-ghost !px-3 !py-1.5 !text-xs"><X className="w-3.5 h-3.5" /> Annuler</button>
                </div>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between px-4 py-3 flex-wrap gap-2">
                  <div>
                    <p className="text-slate-800 font-semibold flex items-center gap-2">
                      {t.name}
                      {t.closed && (
                        <span className="text-[12px] uppercase tracking-widest bg-red-100 text-red-700 px-2 py-0.5 rounded-full font-bold">
                          🔒 Fermé
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-slate-400">{t.date}</p>
                    {t.dateLimit && <p className="text-xs text-amber-600">Limite : {t.dateLimit}</p>}
                    {t.type && <p className="text-xs text-blue-500">{t.type}</p>}
                    {t.description && <p className="text-xs text-slate-500 mt-1 whitespace-pre-line">{t.description}</p>}
                  </div>
                  <div className="flex gap-1.5 flex-wrap">
                    {!readOnly && <button onClick={() => startEdit(t)} className="btn-primary !px-2.5 !py-1.5 !text-xs" title="Modifier"><Pencil className="w-3.5 h-3.5" /></button>}
                    <button onClick={() => notify(t.id, t.name)} disabled={notifying === t.id} className="btn-primary !px-2.5 !py-1.5 !text-xs !bg-gradient-to-r !from-emerald-500 !to-teal-500" title="Prévenir les adhérents">
                      <Bell className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline ml-1">{notifying === t.id ? "Envoi..." : "Prévenir"}</span>
                    </button>
                    {!readOnly && (
                      <button
                        onClick={() => toggleClosed(t.id, t.name, t.closed === true)}
                        className={`btn-ghost !px-2.5 !py-1.5 !text-xs ${t.closed ? "text-emerald-700 border-emerald-300 hover:bg-emerald-50" : "text-red-700 border-red-300 hover:bg-red-50"}`}
                        title={t.closed ? "Rouvrir les inscriptions" : "Fermer les inscriptions"}
                      >
                        {t.closed ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                      </button>
                    )}
                    {!readOnly && <button onClick={() => archiveTournoi(t.id, t.name)} className="btn-ghost !px-2.5 !py-1.5 !text-xs text-amber-700 border-amber-300 hover:bg-amber-50" title="Archiver ce tournoi"><PackageCheck className="w-3.5 h-3.5" /></button>}
                    {!readOnly && <button title="Supprimer ce tournoi" onClick={() => del(t.id)} className="btn-danger !px-2.5 !py-1.5 !text-xs"><Trash2 className="w-3.5 h-3.5" /></button>}
                  </div>
                </div>
                {/* Inscrits saison courante — déroulant (toujours affiché, même si vide) */}
                {(() => {
                  const inscrits = (db.inscrits_tournoi || []).filter((i) => i.tournoiId === t.id);
                  const isOpen = currentInscritOpen === t.id;
                  return (
                    <div className="border-t border-slate-100">
                      <button
                        onClick={() => setCurrentInscritOpen(isOpen ? null : t.id)}
                        className="w-full flex flex-nowrap-keep items-center justify-between px-4 py-2 text-xs text-slate-500 hover:bg-slate-50 transition"
                      >
                        <span>🎾 {inscrits.length} binôme{inscrits.length > 1 ? "s" : ""} inscrit{inscrits.length > 1 ? "s" : ""}</span>
                        {isOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                      {isOpen && (
                        <div className="px-3 pb-3 space-y-1.5">
                          {inscrits.length > 0 && (
                            <button
                              onClick={() => copyBinomes(t, inscrits)}
                              className="w-full text-xs font-semibold text-blue-700 border border-blue-200 hover:bg-blue-50 rounded-lg py-1.5 transition"
                            >
                              📋 Copier la liste des binômes (pour Excel, mail…)
                            </button>
                          )}
                          {inscrits.map((inscrit) => {
                            const isEditing = editingCurrentResultat?.tournoiId === t.id && editingCurrentResultat?.inscritId === inscrit.id;
                            return (
                              <div key={inscrit.id} className="bg-slate-50 rounded-lg px-2.5 py-1.5 text-xs">
                                <div className="flex items-center gap-2">
                                  <span className="text-slate-600 truncate flex-1">🎾 {binomeCourt(inscrit.joueurs, courts)}</span>
                                  {!isEditing && inscrit.resultat && (
                                    <span className="font-semibold text-slate-700 shrink-0">{inscrit.resultat}</span>
                                  )}
                                  {!readOnly && !isEditing && (
                                    <>
                                      <button
                                        onClick={() => { setEditingCurrentResultat({ tournoiId: t.id, inscritId: inscrit.id }); setEditCurrentResultatVal(inscrit.resultat || ""); }}
                                        className="text-blue-500 hover:text-blue-700 px-1.5 py-0.5 rounded hover:bg-blue-50"
                                        title="Modifier le résultat"
                                      >
                                        <Pencil className="w-3 h-3" />
                                      </button>
                                      <button
                                        onClick={() => delInscritCourant(inscrit.id)}
                                        className="text-red-500 hover:text-red-700 px-1.5 py-0.5 rounded hover:bg-red-50"
                                        title="Supprimer cet inscrit"
                                      >
                                        <Trash2 className="w-3 h-3" />
                                      </button>
                                    </>
                                  )}
                                </div>
                                {isEditing && (
                                  <div className="flex items-center gap-2 mt-1.5">
                                    <input
                                      className="input !text-xs flex-1"
                                      placeholder="Résultat (ex: 3/16)"
                                      value={editCurrentResultatVal}
                                      onChange={(e) => setEditCurrentResultatVal(e.target.value)}
                                      autoFocus
                                    />
                                    <button title="Enregistrer" onClick={() => saveCurrentResultat(t.id, inscrit.id)} className="btn-primary !px-2 !py-1 !text-xs">
                                      <Check className="w-3 h-3" />
                                    </button>
                                    <button title="Annuler" onClick={() => setEditingCurrentResultat(null)} className="text-slate-400 px-1.5">
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}

                          {/* Bouton ajouter un inscrit manuellement */}
                          {!readOnly && addingInscritTo !== t.id && (
                            <button
                              onClick={() => { setAddingInscritTo(t.id); setNewInscritJoueur1(""); setNewInscritJoueur2(""); setNewInscritResultat(""); }}
                              className="w-full flex flex-nowrap-keep items-center justify-center gap-1.5 text-xs text-slate-500 hover:text-blue-600 border border-dashed border-slate-300 hover:border-blue-400 rounded-lg py-1.5 transition mt-1"
                            >
                              <Plus className="w-3 h-3" /> Ajouter un binôme manuellement
                            </button>
                          )}
                          {!readOnly && addingInscritTo === t.id && (
                            <div className="bg-blue-50 border border-blue-200 rounded-lg p-2 space-y-1.5 mt-1">
                              <div className="grid grid-cols-2 gap-1.5 items-start">
                                <ChampAdherent noms={nomsMembres} placeholder="Joueur 1" value={newInscritJoueur1} onChange={setNewInscritJoueur1} autoFocus />
                                <ChampAdherent noms={nomsMembres} placeholder="Joueur 2" value={newInscritJoueur2} onChange={setNewInscritJoueur2} />
                              </div>
                              <p className="text-[12.5px] text-slate-500">Tape le prénom ou le nom, puis choisis dans la liste.</p>
                              <input
                                className="input !text-xs w-full"
                                placeholder="Résultat (optionnel, ex: 3/16)"
                                value={newInscritResultat}
                                onChange={(e) => setNewInscritResultat(e.target.value)}
                              />
                              <div className="flex gap-2">
                                <button onClick={() => addInscritManuel(t.id)} className="btn-primary !px-3 !py-1 !text-xs flex-1">
                                  <Check className="w-3 h-3" /> Ajouter
                                </button>
                                <button title="Annuler" onClick={() => setAddingInscritTo(null)} className="btn-ghost !px-3 !py-1 !text-xs">
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        ))}
        {(!db.config_tournois || db.config_tournois.length === 0) && (
          <p className="text-slate-400 text-sm">Aucun tournoi pour cette saison.</p>
        )}
      </div>

      {/* ── Nouveau tournoi ── */}
      {!readOnly && (
        <>
          <h4 className="text-sm font-semibold text-slate-800 mb-3 uppercase tracking-widest">Nouveau tournoi</h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
            <input className="input" value={n} onChange={(e) => setN(e.target.value)} placeholder="Nom du tournoi" />
            <div>
              <label className="text-xs text-slate-400 mb-1 block">Date du tournoi</label>
              <input className="input" value={d} onChange={(e) => setD(e.target.value)} placeholder="ex: 25 mai 2025" />
            </div>
            <div>
              <label className="text-xs text-slate-400 mb-1 block">Date limite d&apos;inscription</label>
              <input className="input" type="date" aria-label="Date limite d'inscription" value={dateLimit} onChange={(e) => setDateLimit(e.target.value)} />
            </div>
            <select className="input" aria-label="Type de double" value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">Type de double (optionnel)</option>
              <option value="Mixte">👫 Double Mixte</option>
              <option value="Hommes">👬 Double Hommes</option>
              <option value="Femmes">👭 Double Femmes</option>
              <option value="Libre">🏸 Double Libre</option>
            </select>
            <input className="input" type="number" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Quota max doubles (vide = illimité)" />
          </div>
          <textarea className="input w-full mb-3" rows={3} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Explication / infos pratiques (facultatif) — ex : lieu, horaires, niveau conseillé…" />
          <button onClick={add} className="btn-primary w-full mb-8">
            <Plus className="w-4 h-4" /> Publier
          </button>
        </>
      )}

      {/* ── Tournois archivés ── */}
      {(db.archives ?? []).filter((a) => (a.config_tournois?.length ?? 0) > 0).length > 0 && (
        <div className="border-t border-slate-200 pt-6">
          <div className="flex flex-nowrap-keep items-center gap-2 mb-4">
            <Archive className="w-4 h-4 text-slate-400" />
            <h4 className="text-sm font-semibold text-slate-600 uppercase tracking-widest">Tournois archivés</h4>
          </div>
          <div className="space-y-3">
            {(db.archives ?? [])
              .filter((a) => (a.config_tournois?.length ?? 0) > 0)
              .slice().reverse()
              .map((archive) => {
                const key = `${archive.y1}-${archive.y2}`;
                const isOpen = archiveOpen === key;
                return (
                  <div key={key} className="border border-slate-200 rounded-xl overflow-hidden">
                    <button
                      onClick={() => setArchiveOpen(isOpen ? null : key)}
                      className="w-full flex items-center justify-between px-4 py-3 bg-slate-50 hover:bg-slate-100 transition text-left"
                    >
                      <span className="font-semibold text-slate-700 text-sm">Saison {archive.y1}–{archive.y2}</span>
                      <span className="flex items-center gap-2 text-xs text-slate-400">
                        {archive.config_tournois.length} tournoi{archive.config_tournois.length > 1 ? "s" : ""}
                        {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </span>
                    </button>

                    {isOpen && (
                      <div className="divide-y divide-slate-100">
                        {archive.config_tournois.map((t) => {
                          const inscrits = (archive.inscrits_tournoi ?? []).filter((i) => i.tournoiId === t.id);
                          const isEditingThis = editingArchive?.archiveKey === key && editingArchive?.tournoiId === t.id;
                          return (
                            <div key={t.id} className="p-3">
                              {isEditingThis ? (
                                <div className="space-y-2">
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    <input className="input !text-sm" value={editArchiveData.name || ""} onChange={(e) => setEditArchiveData({ ...editArchiveData, name: e.target.value })} placeholder="Nom" />
                                    <input className="input !text-sm" value={editArchiveData.date || ""} onChange={(e) => setEditArchiveData({ ...editArchiveData, date: e.target.value })} placeholder="Date" />
                                    <input className="input !text-sm" type="date" value={(editArchiveData.dateLimit as string) || ""} onChange={(e) => setEditArchiveData({ ...editArchiveData, dateLimit: e.target.value })} />
                                    <select className="input !text-sm" value={(editArchiveData.type as string) || ""} onChange={(e) => setEditArchiveData({ ...editArchiveData, type: e.target.value })}>
                                      <option value="">Type</option>
                                      <option value="Mixte">👫 Mixte</option>
                                      <option value="Hommes">👬 Hommes</option>
                                      <option value="Femmes">👭 Femmes</option>
                                      <option value="Libre">🏸 Libre</option>
                                    </select>
                                  </div>
                                  <div className="flex gap-2">
                                    <button onClick={() => saveEditArchive(key, t.id)} className="btn-primary !px-3 !py-1.5 !text-xs flex-1"><Check className="w-3.5 h-3.5" /> Enregistrer</button>
                                    <button onClick={() => setEditingArchive(null)} className="btn-ghost !px-3 !py-1.5 !text-xs"><X className="w-3.5 h-3.5" /> Annuler</button>
                                  </div>
                                </div>
                              ) : (
                                <div>
                                  <div className="flex items-start justify-between gap-2 mb-2">
                                    <div>
                                      <p className="font-semibold text-slate-800 text-sm">{t.name}</p>
                                      <p className="text-xs text-slate-400">{t.date}</p>
                                      {t.type && <p className="text-xs text-blue-500">{t.type}</p>}
                                    </div>
                                    {!readOnly && (
                                      <div className="flex gap-1 shrink-0">
                                        <button
                                          onClick={() => unarchiveTournoi(key, t.id)}
                                          className="btn-primary !px-2 !py-1 !text-xs !bg-gradient-to-r !from-emerald-500 !to-teal-500"
                                          title="Remettre dans la saison courante"
                                        >
                                          <ArrowUpFromLine className="w-3 h-3" />
                                        </button>
                                        <button onClick={() => startEditArchive(key, t)} className="btn-primary !px-2 !py-1 !text-xs" title="Modifier"><Pencil className="w-3 h-3" /></button>
                                        <button onClick={() => delArchiveTournoi(key, t.id)} className="btn-danger !px-2 !py-1 !text-xs" title="Supprimer"><Trash2 className="w-3 h-3" /></button>
                                      </div>
                                    )}
                                  </div>

                                  {/* Résultats — déroulant */}
                                  {inscrits.length > 0 && (
                                    <div className="mt-2 border border-slate-200 rounded-lg overflow-hidden">
                                      <button
                                        onClick={() => setCurrentInscritOpen(
                                          currentInscritOpen === `${key}-${t.id}` ? null : `${key}-${t.id}`
                                        )}
                                        className="w-full flex flex-nowrap-keep items-center justify-between px-3 py-1.5 text-xs text-slate-500 hover:bg-slate-50 transition bg-white"
                                      >
                                        <span>🎾 {inscrits.length} binôme{inscrits.length > 1 ? "s" : ""}</span>
                                        {currentInscritOpen === `${key}-${t.id}` ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                      </button>
                                      {currentInscritOpen === `${key}-${t.id}` && (
                                        <div className="divide-y divide-slate-100">
                                          {inscrits.map((inscrit) => {
                                            const isEditingRes = editingResultat?.archiveKey === key && editingResultat?.inscritId === inscrit.id;
                                            return (
                                              <div key={inscrit.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs bg-white">
                                                <span className="text-slate-600 truncate">🎾 {binomeCourt(inscrit.joueurs, courts)}</span>
                                                <div className="flex items-center gap-1.5 shrink-0">
                                                  {isEditingRes ? (
                                                    <>
                                                      <input className="input !text-xs !py-0.5 !px-2 w-20" value={editResultatVal} onChange={(e) => setEditResultatVal(e.target.value)} placeholder="ex: 3/25" autoFocus />
                                                      <button title="Enregistrer" onClick={() => saveResultat(key, inscrit.id)} className="text-emerald-600 hover:text-emerald-700"><Check className="w-3.5 h-3.5" /></button>
                                                      <button title="Annuler" onClick={() => setEditingResultat(null)} className="text-slate-400 hover:text-slate-600"><X className="w-3.5 h-3.5" /></button>
                                                    </>
                                                  ) : (
                                                    <>
                                                      <span className={`font-semibold ${inscrit.resultat ? "text-slate-700" : "text-slate-300"}`}>{inscrit.resultat || "—"}</span>
                                                      <button onClick={() => { setEditingResultat({ archiveKey: key, inscritId: inscrit.id }); setEditResultatVal(inscrit.resultat || ""); }} className="text-slate-400 hover:text-slate-600" title="Modifier"><Pencil className="w-3 h-3" /></button>
                                                      {!readOnly && <button onClick={() => delArchiveInscrit(key, inscrit.id)} className="text-red-400 hover:text-red-600" title="Supprimer"><Trash2 className="w-3 h-3" /></button>}
                                                    </>
                                                  )}
                                                </div>
                                              </div>
                                            );
                                          })}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      )}
    </div>
  );
}

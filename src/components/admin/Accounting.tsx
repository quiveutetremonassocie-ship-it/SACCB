"use client";

import { useEffect, useRef, useState } from "react";
import { Plus, Trash2, Upload, FileText, Download, Eye, Wallet, FileDown, Pencil } from "lucide-react";
import { DB, Facture, FactureFile, Recette } from "@/lib/types";
import { supabaseClient, FACTURE_BUCKET } from "@/lib/supabase";
import { adminUploadFile, adminFactureFile } from "@/lib/db";
import { ouvrirBilanFinancier } from "@/lib/pdfAdmin";

export default function Accounting({
  db,
  totals,
  onPersist,
  readOnly,
  adminEmail,
  adminCode,
}: {
  db: DB;
  totals: { totalRecolte: number; totalDepenses: number; solde: number; autresRecettes?: number };
  onPersist: (db: DB) => Promise<void>;
  readOnly?: boolean;
  adminEmail?: string;
  adminCode?: string;
}) {
  // Admin « espace membre » → fichiers via le serveur ; admin Supabase Auth → accès direct au bucket
  const viaServer = !!(adminEmail && adminCode);
  const [desc, setDesc] = useState("");
  const [montant, setMontant] = useState("");
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  // Report de trésorerie saisons précédentes
  const [reportInput, setReportInput] = useState(String(db.reportPrecedent ?? ""));
  const [reportBusy, setReportBusy] = useState(false);

  // Synchroniser le champ si db change depuis l'extérieur
  useEffect(() => {
    setReportInput(String(db.reportPrecedent ?? ""));
  }, [db.reportPrecedent]);

  async function saveReport() {
    setReportBusy(true);
    const val = parseFloat(reportInput) || 0;
    await onPersist({ ...db, reportPrecedent: val });
    setReportBusy(false);
  }

  async function resetReport() {
    if (!confirm(`Remettre le report des saisons précédentes à 0 ? (il est de ${euros(db.reportPrecedent ?? 0)})`)) return;
    setReportInput("0");
    setReportBusy(true);
    await onPersist({ ...db, reportPrecedent: 0 });
    setReportBusy(false);
  }

  // 💶 Autres recettes (argent qui entre hors cotisations)
  const [recDesc, setRecDesc] = useState("");
  const [recMontant, setRecMontant] = useState("");
  const [recBusy, setRecBusy] = useState(false);
  async function ajouterRecette() {
    const montant = Math.round(Number(recMontant.replace(",", ".")) * 100) / 100;
    if (!recDesc.trim()) { alert("Indiquez d'où vient l'argent (ex : cotisation gardée après remboursement)."); return; }
    if (!Number.isFinite(montant) || montant <= 0) { alert("Montant invalide."); return; }
    setRecBusy(true);
    const r: Recette = { id: "r" + Date.now().toString(), date: new Date().toLocaleDateString("fr-FR"), desc: recDesc.trim(), montant };
    await onPersist({ ...db, recettes: [...(db.recettes || []), r] });
    setRecDesc(""); setRecMontant("");
    setRecBusy(false);
  }
  async function supprimerRecette(r: Recette) {
    if (!confirm(`Supprimer la recette « ${r.desc} » (${euros(r.montant)}) ?`)) return;
    await onPersist({ ...db, recettes: (db.recettes || []).filter((x) => x.id !== r.id) });
  }

  async function uploadFiles(factureId: string, files: File[]): Promise<FactureFile[]> {
    const out: FactureFile[] = [];
    for (const f of files) {
      if (viaServer) {
        const r = await adminUploadFile({ adminEmail: adminEmail!, adminCode: adminCode!, file: f, bucket: FACTURE_BUCKET, pathPrefix: factureId });
        if (!r.ok || !r.path) { alert(`Erreur envoi de « ${f.name} » : ${r.reason || "inconnue"}`); continue; }
        out.push({ path: r.path, name: f.name, type: f.type, size: f.size });
        continue;
      }
      const path = `${factureId}/${Date.now()}-${f.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
      const { error } = await supabaseClient.storage
        .from(FACTURE_BUCKET)
        .upload(path, f, { upsert: false, contentType: f.type });
      if (error) {
        alert("Erreur upload : " + error.message);
        continue;
      }
      out.push({ path, name: f.name, type: f.type, size: f.size });
    }
    return out;
  }

  async function addFacture() {
    if (!desc || !montant) return;
    setBusy(true);
    const id = Date.now().toString();
    const files = pendingFiles.length ? await uploadFiles(id, pendingFiles) : [];
    const f: Facture = {
      id,
      date: new Date().toLocaleDateString("fr-FR"),
      desc,
      montant: parseFloat(montant),
      files,
    };
    const next = { ...db, factures: [...(db.factures || []), f] };
    await onPersist(next);
    setDesc("");
    setMontant("");
    setPendingFiles([]);
    if (fileInput.current) fileInput.current.value = "";
    setBusy(false);
  }

  // ✏️ Modifier une dépense (description, montant, date)
  const [editFacture, setEditFacture] = useState<{ id: string; desc: string; montant: string; date: string } | null>(null);
  async function enregistrerFacture() {
    if (!editFacture) return;
    const montant = Number(editFacture.montant.replace(",", "."));
    if (!editFacture.desc.trim()) { alert("La description ne peut pas être vide."); return; }
    if (!Number.isFinite(montant) || montant < 0) { alert("Montant invalide."); return; }
    await onPersist({
      ...db,
      factures: db.factures.map((x) => (x.id === editFacture.id ? { ...x, desc: editFacture.desc.trim(), montant: Math.round(montant * 100) / 100, date: editFacture.date.trim() || x.date } : x)),
    });
    setEditFacture(null);
  }

  async function delFacture(id: string) {
    const f = db.factures.find((x) => x.id === id);
    if (!f || !confirm(`Supprimer la dépense « ${f.desc} » (${euros(f.montant)}) ?${f.files?.length ? `\n\nSon justificatif (${f.files.length} fichier${f.files.length > 1 ? "s" : ""}) sera supprimé aussi.` : ""}`)) return;
    if (f.files?.length) {
      if (viaServer) for (const x of f.files) await adminFactureFile(adminEmail!, adminCode!, "delete", x.path);
      else await supabaseClient.storage.from(FACTURE_BUCKET).remove(f.files.map((x) => x.path));
    }
    const next = { ...db, factures: db.factures.filter((x) => x.id !== id) };
    await onPersist(next);
  }

  async function getSignedUrl(path: string): Promise<string | null> {
    if (viaServer) {
      const r = await adminFactureFile(adminEmail!, adminCode!, "url", path);
      if (!r.ok || !r.url) { alert("Impossible d'ouvrir le fichier : " + (r.reason || "erreur")); return null; }
      return r.url;
    }
    const { data, error } = await supabaseClient.storage
      .from(FACTURE_BUCKET)
      .createSignedUrl(path, 60 * 10);
    if (error || !data) {
      alert("Impossible d'ouvrir le fichier : " + (error?.message || "erreur"));
      return null;
    }
    return data.signedUrl;
  }

  async function viewFile(path: string) {
    const url = await getSignedUrl(path);
    if (url) window.open(url, "_blank");
  }

  async function downloadFile(file: FactureFile) {
    const url = await getSignedUrl(file.path);
    if (!url) return;
    const a = document.createElement("a");
    a.href = url;
    a.download = file.name;
    a.click();
  }

  async function addFilesToExisting(factureId: string, files: FileList | null) {
    if (!files || files.length === 0) return;
    setBusy(true);
    const uploaded = await uploadFiles(factureId, Array.from(files));
    const next = {
      ...db,
      factures: db.factures.map((f) =>
        f.id === factureId ? { ...f, files: [...(f.files || []), ...uploaded] } : f
      ),
    };
    await onPersist(next);
    setBusy(false);
  }

  async function removeFile(factureId: string, file: FactureFile) {
    if (!confirm("Supprimer ce fichier ?")) return;
    if (viaServer) await adminFactureFile(adminEmail!, adminCode!, "delete", file.path);
    else await supabaseClient.storage.from(FACTURE_BUCKET).remove([file.path]);
    const next = {
      ...db,
      factures: db.factures.map((f) =>
        f.id === factureId ? { ...f, files: (f.files || []).filter((x) => x.path !== file.path) } : f
      ),
    };
    await onPersist(next);
  }

  function exportBilan() {
    ouvrirBilanFinancier(db);
  }

  return (
    <div className="glass p-4 md:p-6 border border-blue-200">
      <div className="flex items-center justify-between gap-3 mb-5">
        <div className="flex flex-nowrap-keep items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500 to-emerald-500 flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5 text-white" />
          </div>
          <h3 className="font-display text-xl md:text-2xl tracking-wider text-slate-800">Comptabilité & Trésorerie</h3>
        </div>
        <button
          onClick={exportBilan}
          className="btn-ghost !px-3 !py-2 !text-xs shrink-0 flex flex-nowrap-keep items-center gap-1.5 text-blue-700 border-blue-300 hover:bg-blue-50"
          title="Télécharger le bilan PDF"
        >
          <FileDown className="w-4 h-4" />
          <span className="hidden sm:inline">Bilan PDF</span>
        </button>
      </div>

      <div className={`grid grid-cols-2 gap-2 md:gap-3 mb-5 ${(db.recettes || []).length ? "md:grid-cols-3 xl:grid-cols-5" : "md:grid-cols-4"}`}>
        <Stat label="Adhésions" value={euros(totals.totalRecolte)} accent="text-emerald-600" />
        {(db.recettes || []).length > 0 && <Stat label="Autres recettes" value={euros(totals.autresRecettes ?? 0)} accent="text-emerald-600" />}
        <Stat label="Report N-1" value={euros(db.reportPrecedent ?? 0)} accent="text-violet-600" />
        <Stat label="Dépenses" value={euros(totals.totalDepenses)} accent="text-red-500" />
        <Stat label="Solde" value={euros(totals.solde)} accent={totals.solde >= 0 ? "text-blue-600" : "text-red-600"} />
      </div>

      {/* Report saison précédente */}
      {!readOnly && (
        <div className="bg-violet-50 rounded-2xl p-4 mb-5 border border-violet-200">
          <h4 className="text-sm font-semibold text-violet-800 mb-2 uppercase tracking-widest">
            Report de trésorerie (saisons précédentes)
          </h4>
          <div className="flex gap-2 items-center">
            <input
              className="input flex-1"
              type="number"
              min="0"
              placeholder="Montant en €"
              value={reportInput}
              onChange={(e) => setReportInput(e.target.value)}
            />
            <button onClick={saveReport} disabled={reportBusy} className="btn-primary !bg-gradient-to-r !from-violet-500 !to-purple-500 whitespace-nowrap">
              {reportBusy ? "Sauvegarde..." : "Enregistrer"}
            </button>
            {(db.reportPrecedent ?? 0) > 0 && (
              <button
                onClick={resetReport}
                disabled={reportBusy}
                className="btn-danger !px-3 !py-2 whitespace-nowrap"
                title="Remettre à 0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
          <p className="text-xs text-violet-500 mt-2">
            Modifiez le montant et cliquez sur <strong>Enregistrer</strong> pour le corriger, ou 🗑️ pour le supprimer.
          </p>
        </div>
      )}

      {/* 💶 Autres recettes : argent qui entre hors cotisations */}
      {(!readOnly || (db.recettes || []).length > 0) && (
        <div className="bg-emerald-50 rounded-2xl p-4 md:p-5 mb-5 border border-emerald-200">
          <h4 className="text-sm font-semibold text-emerald-800 mb-1 uppercase tracking-widest">
            Ajouter de l&apos;argent (autre recette)
          </h4>
          <p className="text-xs text-emerald-700 mb-3">
            Pour l&apos;argent qui entre hors cotisations : cotisation gardée après un remboursement partiel, don, buvette… Il s&apos;ajoute au solde.
          </p>
          {!readOnly && (
            <div className="flex flex-col sm:grid sm:grid-cols-[1fr_120px_auto] gap-2">
              <input className="input" placeholder="D'où vient l'argent (ex : cotisation gardée)" value={recDesc} onChange={(e) => setRecDesc(e.target.value)} />
              <input className="input" inputMode="decimal" placeholder="Montant €" value={recMontant} onChange={(e) => setRecMontant(e.target.value)} />
              <button onClick={ajouterRecette} disabled={recBusy} className="btn-primary !bg-gradient-to-r !from-emerald-500 !to-teal-500">
                <Plus className="w-4 h-4" /> {recBusy ? "Ajout…" : "Ajouter"}
              </button>
            </div>
          )}
          {(db.recettes || []).length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {[...(db.recettes || [])].reverse().map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 bg-white rounded-xl border border-emerald-100 px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-slate-800 font-medium text-sm truncate">{r.desc}</p>
                    <p className="text-xs text-slate-400">{r.date}</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-semibold text-emerald-600 text-sm">+{euros(r.montant)}</span>
                    {!readOnly && (
                      <button onClick={() => supprimerRecette(r)} className="btn-danger !px-2 !py-1 !text-xs" title="Supprimer cette recette">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {!readOnly && (
        <div className="bg-slate-50 rounded-2xl p-4 md:p-5 mb-5 border border-slate-200">
          <h4 className="text-sm font-semibold text-slate-800 mb-3 uppercase tracking-widest">
            Ajouter une dépense / facture
          </h4>
          <div className="flex flex-col sm:grid sm:grid-cols-[1fr_120px_auto] gap-2 mb-3">
            <input
              className="input"
              placeholder="Désignation (ex: Volants)"
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
            />
            <input
              className="input"
              type="number"
              placeholder="Montant €"
              value={montant}
              onChange={(e) => setMontant(e.target.value)}
            />
            <button onClick={addFacture} disabled={busy} className="btn-primary">
              <Plus className="w-4 h-4" /> Ajouter
            </button>
          </div>
          <label className="flex flex-nowrap-keep items-center gap-3 text-sm text-slate-500 cursor-pointer hover:text-slate-700 transition">
            <Upload className="w-4 h-4" />
            <span>
              Joindre PDF / images (factures, justificatifs)
              {pendingFiles.length > 0 && (
                <span className="ml-2 text-blue-600 font-semibold">{pendingFiles.length} fichier(s)</span>
              )}
            </span>
            <input
              ref={fileInput}
              type="file"
              multiple
              accept=".pdf,image/*"
              className="hidden"
              onChange={(e) => setPendingFiles(Array.from(e.target.files || []))}
            />
          </label>
        </div>
      )}

      {/* Factures : cartes */}
      <div className="max-h-[400px] overflow-y-auto space-y-2 pr-1">
        {[...(db.factures || [])].reverse().map((f) => (
          <div key={f.id} className="bg-slate-50 rounded-xl border border-slate-200 p-3">
            <div className="flex items-start justify-between gap-2 mb-2">
              <div className="min-w-0">
                <p className="text-slate-800 font-medium text-sm truncate">{f.desc}</p>
                <p className="text-xs text-slate-400">{f.date}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-semibold text-red-500 text-sm">{euros(f.montant)}</span>
                {!readOnly && (
                  <button onClick={() => setEditFacture({ id: f.id, desc: f.desc, montant: String(f.montant), date: f.date })} className="btn-ghost !px-2 !py-1 !text-xs" title="Modifier cette dépense">
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                )}
                {!readOnly && (
                  <button title="Supprimer cette dépense" onClick={() => delFacture(f.id)} className="btn-danger !px-2 !py-1 !text-xs">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
            {editFacture?.id === f.id && (
              <div className="mt-2 mb-2 grid sm:grid-cols-[1fr_110px_150px_auto] gap-2 items-center bg-white border border-blue-200 rounded-xl p-2">
                <input className="input !py-1.5 !text-sm" value={editFacture.desc} onChange={(e) => setEditFacture({ ...editFacture, desc: e.target.value })} placeholder="Description" />
                <input className="input !py-1.5 !text-sm" inputMode="decimal" value={editFacture.montant} onChange={(e) => setEditFacture({ ...editFacture, montant: e.target.value })} placeholder="Montant" />
                <input className="input !py-1.5 !text-sm" value={editFacture.date} onChange={(e) => setEditFacture({ ...editFacture, date: e.target.value })} placeholder="Date" />
                <div className="flex gap-1">
                  <button onClick={enregistrerFacture} className="btn-primary !px-3 !py-1.5 !text-xs">OK</button>
                  <button onClick={() => setEditFacture(null)} className="btn-ghost !px-3 !py-1.5 !text-xs">Annuler</button>
                </div>
              </div>
            )}
            {(f.files || []).length > 0 && (
              <div className="space-y-1 mt-2">
                {(f.files || []).map((file) => (
                  <div key={file.path} className="flex flex-nowrap-keep items-center gap-2 bg-white rounded-lg px-2 py-1 text-xs border border-slate-100">
                    <FileText className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                    <span className="truncate flex-1 text-slate-600">{file.name}</span>
                    <button onClick={() => viewFile(file.path)} className="text-slate-400 hover:text-slate-700" title="Voir">
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                    <button onClick={() => downloadFile(file)} className="text-slate-400 hover:text-slate-700" title="Télécharger">
                      <Download className="w-3.5 h-3.5" />
                    </button>
                    {!readOnly && (
                      <button onClick={() => removeFile(f.id, file)} className="text-red-400 hover:text-red-500" title="Supprimer">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
            {!readOnly && (
              <label className="inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-500 cursor-pointer mt-1">
                <Upload className="w-3 h-3" /> Ajouter fichier
                <input type="file" multiple accept=".pdf,image/*" className="hidden"
                  onChange={(e) => addFilesToExisting(f.id, e.target.files)} />
              </label>
            )}
          </div>
        ))}
        {(!db.factures || db.factures.length === 0) && (
          <p className="text-center text-slate-400 py-6 text-sm">Aucune facture enregistrée</p>
        )}
      </div>
    </div>
  );
}

// 💶 Montant en euros, toujours avec 2 décimales (ex. 290,50 €)
function euros(n: number): string {
  return `${(Math.round((Number(n) || 0) * 100) / 100).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

function Stat({ label, value, accent }: { label: string; value: string; accent: string }) {
  return (
    <div className="bg-slate-50 rounded-xl p-4 border border-slate-200">
      <p className="text-[12px] uppercase tracking-widest text-slate-400 font-semibold">{label}</p>
      <p className={`text-[1.35rem] sm:text-3xl whitespace-nowrap font-display tracking-wider mt-1 ${accent}`}>{value}</p>
    </div>
  );
}

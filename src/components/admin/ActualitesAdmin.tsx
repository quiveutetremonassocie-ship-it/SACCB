"use client";

import { useRef, useState } from "react";
import {
  Newspaper,
  Plus,
  Trash2,
  Upload,
  ArrowUp,
  ArrowDown,
  Eye,
  EyeOff,
  X,
  Lock,
  Globe,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { DB, Actualite, ActualiteImage, actualiteImages } from "@/lib/types";
import { supabaseClient, ACTU_BUCKET, EDGE_FUNCTION_URL, SUPA_KEY } from "@/lib/supabase";
import { corpsDemande } from "@/lib/db";
import Actualites from "../Actualites";
import PhotoPeopleModal, { sansAccordPhoto } from "./PhotoPeopleModal";
import FloutageModal from "./FloutageModal";
import ChampDiffere from "./ChampDiffere";
import { adminPhotoFloue } from "@/lib/db";
import type { ZoneFlou } from "@/lib/types";
import { LIENS_ACTU, lienActu } from "@/lib/liensActu";

export default function ActualitesAdmin({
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
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [categorie, setCategorie] = useState("");
  const [lien, setLien] = useState("");
  const [lienTexte, setLienTexte] = useState("");
  const [isPrivate, setIsPrivate] = useState(false);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [expandedActu, setExpandedActu] = useState<Set<string>>(new Set());
  // 📸 Photo dont on renseigne les personnes présentes
  const [peopleFor, setPeopleFor] = useState<{ actuId: string; idx: number } | null>(null);
  const membres = db.membres || [];
  // 🫥 Photo en cours de floutage
  const [floutage, setFloutage] = useState<{ actuId: string; idx: number; src: string; personnes: { id: string; nom: string }[] } | null>(null);
  const peutFlouter = !readOnly && !!adminEmail && !!adminCode;

  // Ouvre l'outil de floutage : on part toujours de l'ORIGINAL (si la photo a déjà été floutée, on peut ajuster)
  async function ouvrirFloutage(actuId: string, idx: number, people?: string[]) {
    const a = (db.actualites || []).find((x) => x.id === actuId);
    const img = a ? actualiteImages(a)[idx] : undefined;
    if (!img) return;
    if (!adminEmail || !adminCode) { alert("Le floutage demande d'être connecté à l'admin avec ton mail et ton code."); return; }
    if (!img.path) { alert("Cette ancienne photo ne peut pas être floutée ici : supprime-la et ajoute-la à nouveau."); return; }
    let src = img.url;
    if (img.original?.path) {
      const r = await adminPhotoFloue(adminEmail, adminCode, { op: "lien_original", actuId, path: img.path });
      if (!r.ok || !r.url) { alert(r.reason || "Impossible d'ouvrir l'original."); return; }
      src = r.url;
    }
    const ids = people ?? img.people ?? [];
    const personnes = membres.filter((m) => ids.includes(m.id) && m.photoConsent !== true).map((m) => ({ id: m.id, nom: m.nom }));
    setFloutage({ actuId, idx, src, personnes });
  }

  // Remplace l'image idx de l'actu par une nouvelle version (garde l'ordre)
  async function remplacerImage(actuId: string, idx: number, maj: (img: ActualiteImage) => ActualiteImage) {
    await onPersist({
      ...db,
      actualites: (db.actualites || []).map((x) => {
        if (x.id !== actuId) return x;
        const imgs = actualiteImages(x).map((img, i) => (i === idx ? maj(img) : img));
        return { ...x, images: imgs, imageUrl: undefined, imagePath: undefined };
      }),
    });
  }

  async function enregistrerFlou(jpeg: string, zones: ZoneFlou[], floutes: string[]) {
    if (!floutage || !adminEmail || !adminCode) return;
    const a = (db.actualites || []).find((x) => x.id === floutage.actuId);
    const img = a ? actualiteImages(a)[floutage.idx] : undefined;
    if (!img?.path) throw new Error("Photo introuvable.");
    const ancien = img.path;
    const r = await adminPhotoFloue(adminEmail, adminCode, { op: "envoyer", actuId: floutage.actuId, path: ancien, fileData: jpeg });
    if (!r.ok || !r.url || !r.path || !r.originalPath) throw new Error(r.reason || "Envoi impossible.");
    const { url, path, originalPath } = r;
    await remplacerImage(floutage.actuId, floutage.idx, (x) => ({ ...x, url, path, floutes, zonesFlou: zones, original: { path: originalPath } }));
    // L'ancienne version publique (photo nette ou ancien flou) n'est plus utilisée : on la retire du site
    await adminPhotoFloue(adminEmail, adminCode, { op: "nettoyer", bucket: "actualities", path: ancien });
    setFloutage(null);
  }

  async function restaurerOriginal() {
    if (!floutage || !adminEmail || !adminCode) return;
    const a = (db.actualites || []).find((x) => x.id === floutage.actuId);
    const img = a ? actualiteImages(a)[floutage.idx] : undefined;
    if (!img?.path || !img.original?.path) throw new Error("Pas d'original pour cette photo.");
    const floue = img.path;
    const orig = img.original.path;
    const r = await adminPhotoFloue(adminEmail, adminCode, { op: "restaurer", actuId: floutage.actuId, path: floue });
    if (!r.ok || !r.url || !r.path) throw new Error(r.reason || "Impossible de remettre l'original.");
    const { url, path } = r;
    await remplacerImage(floutage.actuId, floutage.idx, (x) => ({ url, path, ...(x.people ? { people: x.people } : {}) }));
    await adminPhotoFloue(adminEmail, adminCode, { op: "nettoyer", bucket: "actualities", path: floue });
    await adminPhotoFloue(adminEmail, adminCode, { op: "nettoyer", bucket: "factures", path: orig });
    setFloutage(null);
  }

  async function setPeople(actuId: string, imgIndex: number, ids: string[]) {
    const avant = (db.actualites || []).find((x) => x.id === actuId);
    const imgAvant = avant ? actualiteImages(avant)[imgIndex] : undefined;
    // S'il reste des personnes sans accord pas encore floutées → l'outil de floutage s'ouvre tout de suite
    const aFlouter = sansAccordPhoto(ids, membres, imgAvant?.floutes).length > 0;
    const next = {
      ...db,
      actualites: list.map((x) => {
        if (x.id !== actuId) return x;
        const imgs = actualiteImages(x).map((img, i) => (i === imgIndex ? { ...img, people: ids } : img));
        return { ...x, images: imgs, imageUrl: undefined, imagePath: undefined };
      }),
    };
    await onPersist(next);
    if (aFlouter && peutFlouter && imgAvant?.path) await ouvrirFloutage(actuId, imgIndex, ids);
  }
  const fileInput = useRef<HTMLInputElement>(null);

  function toggleExpanded(id: string) {
    setExpandedActu((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }

  const list = db.actualites || [];

  async function uploadOne(id: string, file: File): Promise<ActualiteImage | null> {
    // Si admin via espace membre (pas de JWT Supabase), on passe par l'Edge Function
    if (adminEmail && adminCode) {
      return uploadOneViaEdge(id, file);
    }
    // Admin Supabase Auth : upload direct (JWT valide)
    const path = `${id}/${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const { error } = await supabaseClient.storage
      .from(ACTU_BUCKET)
      .upload(path, file, { upsert: false, contentType: file.type });
    if (error) {
      alert("Erreur upload image : " + error.message);
      return null;
    }
    const { data } = supabaseClient.storage.from(ACTU_BUCKET).getPublicUrl(path);
    return { url: data.publicUrl, path };
  }

  async function uploadOneViaEdge(id: string, file: File): Promise<ActualiteImage | null> {
    // Convertir le fichier en base64
    const arrayBuffer = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    let binary = "";
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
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
        contentType: file.type || "image/jpeg",
        bucket: ACTU_BUCKET,
        pathPrefix: id,
      }),
    });

    const result = await res.json();
    if (!result.ok) {
      alert("Erreur upload image : " + (result.reason || "Erreur inconnue"));
      return null;
    }
    return { url: result.url, path: result.path };
  }

  async function uploadMany(id: string, files: File[]): Promise<ActualiteImage[]> {
    const out: ActualiteImage[] = [];
    for (const f of files) {
      const r = await uploadOne(id, f);
      if (r) out.push(r);
    }
    return out;
  }

  async function addActualite() {
    if (!title.trim() || !description.trim()) {
      alert("Le titre et la description sont obligatoires (les photos sont facultatives).");
      return;
    }
    setBusy(true);
    const id = Date.now().toString();
    const images = pendingFiles.length > 0 ? await uploadMany(id, pendingFiles) : [];
    if (pendingFiles.length > 0 && images.length === 0) {
      setBusy(false);
      return;
    }
    const a: Actualite = {
      id,
      title,
      description,
      ...(categorie.trim() ? { categorie: categorie.trim() } : {}),
      ...(lien ? { lien, ...(lienTexte.trim() ? { lienTexte: lienTexte.trim() } : {}) } : {}),
      images,
      createdAt: new Date().toISOString(),
      private: isPrivate,
    };
    const next = { ...db, actualites: [...list, a] };
    await onPersist(next);
    setTitle("");
    setDescription("");
    setCategorie("");
    setLien("");
    setLienTexte("");
    setIsPrivate(false);
    setPendingFiles([]);
    if (fileInput.current) fileInput.current.value = "";
    setBusy(false);
  }

  async function delActualite(id: string) {
    if (!confirm("Supprimer cette actualité ?")) return;
    const a = list.find((x) => x.id === id);
    if (a) {
      const imgs = actualiteImages(a);
      const paths = imgs.map((i) => i.path).filter(Boolean) as string[];
      if (paths.length > 0) {
        await supabaseClient.storage.from(ACTU_BUCKET).remove(paths).catch(() => {});
      }
    }
    const next = { ...db, actualites: list.filter((x) => x.id !== id) };
    await onPersist(next);
  }

  async function updateField(id: string, field: "title" | "description" | "categorie" | "lien" | "lienTexte", value: string) {
    const next = {
      ...db,
      actualites: list.map((x) => (x.id === id ? { ...x, [field]: value } : x)),
    };
    await onPersist(next);
  }

  async function addImagesTo(id: string, files: FileList | null) {
    if (!files || files.length === 0) return;
    setBusy(true);
    const uploaded = await uploadMany(id, Array.from(files));
    const next = {
      ...db,
      actualites: list.map((x) => {
        if (x.id !== id) return x;
        const existing = actualiteImages(x);
        return {
          ...x,
          images: [...existing, ...uploaded],
          // on retire les anciens champs legacy une fois migré
          imageUrl: undefined,
          imagePath: undefined,
        };
      }),
    };
    await onPersist(next);
    setBusy(false);
  }

  async function removeImage(actuId: string, imgIndex: number) {
    if (!confirm("Supprimer cette image ?")) return;
    const a = list.find((x) => x.id === actuId);
    if (!a) return;
    const imgs = actualiteImages(a);
    const target = imgs[imgIndex];
    if (!target) return;
    if (target.path) {
      await supabaseClient.storage.from(ACTU_BUCKET).remove([target.path]).catch(() => {});
    }
    const remaining = imgs.filter((_, i) => i !== imgIndex);
    const next = {
      ...db,
      actualites: list.map((x) =>
        x.id === actuId
          ? { ...x, images: remaining, imageUrl: undefined, imagePath: undefined }
          : x
      ),
    };
    await onPersist(next);
  }

  async function setMainImage(actuId: string, imgIndex: number) {
    const a = list.find((x) => x.id === actuId);
    if (!a) return;
    const imgs = actualiteImages(a);
    if (imgIndex === 0) return;
    const reordered = [imgs[imgIndex], ...imgs.filter((_, i) => i !== imgIndex)];
    const next = {
      ...db,
      actualites: list.map((x) =>
        x.id === actuId
          ? { ...x, images: reordered, imageUrl: undefined, imagePath: undefined }
          : x
      ),
    };
    await onPersist(next);
  }

  async function move(id: string, dir: -1 | 1) {
    const idx = list.findIndex((x) => x.id === id);
    if (idx < 0) return;
    const j = idx + dir;
    if (j < 0 || j >= list.length) return;
    const copy = [...list];
    [copy[idx], copy[j]] = [copy[j], copy[idx]];
    await onPersist({ ...db, actualites: copy });
  }

  async function updateMasquee(id: string, masquee: boolean) {
    await onPersist({ ...db, actualites: list.map((x) => (x.id === id ? { ...x, masquee } : x)) });
  }

  async function updatePrivate(id: string, isPrivate: boolean) {
    const next = {
      ...db,
      actualites: list.map((x) => (x.id === id ? { ...x, private: isPrivate } : x)),
    };
    await onPersist(next);
  }

  return (
    <div className="glass p-6 border border-amber-200">
      <div className="flex items-center justify-between mb-5 flex-wrap gap-3">
        <div className="flex flex-nowrap-keep items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 flex items-center justify-center shrink-0">
            <Newspaper className="w-5 h-5 text-white" />
          </div>
          <h3 className="font-display text-2xl tracking-wider text-slate-800">Actualités</h3>
          <span className="text-xs text-slate-400 font-medium">{list.length}</span>
        </div>
        <div className="flex gap-2">
          {list.length > 0 && (
            <button
              onClick={() => {
                if (expandedActu.size === list.length) setExpandedActu(new Set());
                else setExpandedActu(new Set(list.map((a) => a.id)));
              }}
              className="btn-ghost !px-3 !py-1.5 !text-xs"
            >
              {expandedActu.size === list.length ? (
                <><ChevronUp className="w-3.5 h-3.5" /> Tout replier</>
              ) : (
                <><ChevronDown className="w-3.5 h-3.5" /> Tout déplier</>
              )}
            </button>
          )}
          {list.length > 0 && (
            <button
              onClick={() => setShowPreview((s) => !s)}
              className={`!px-3 !py-1.5 !text-xs rounded-lg border font-semibold flex items-center gap-1.5 transition ${
                showPreview
                  ? "bg-amber-50 border-amber-300 text-amber-700"
                  : "bg-slate-50 border-slate-200 text-slate-500 hover:border-slate-400"
              }`}
            >
              {showPreview ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              Aperçu
            </button>
          )}
        </div>
      </div>

      <datalist id="saccb-categories-actu">
        {Array.from(new Set(["Boutique", "Assemblée générale", "Tournoi", "Vie du club", "Espace membre", "Soirée", ...list.map((a) => a.categorie).filter(Boolean) as string[]])).map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      {/* AJOUT */}
      {!readOnly && <div className="bg-slate-50 rounded-2xl p-5 mb-5 border border-slate-200">
        <h4 className="text-sm font-semibold text-slate-800 mb-3 uppercase tracking-widest">
          Nouvelle actualité
        </h4>
        <div className="space-y-3">
          <input
            className="input w-full"
            placeholder="Titre de l'actualité"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <input
            className="input w-full"
            placeholder="Catégorie (facultatif) — ex. Boutique, Assemblée générale, Tournoi"
            value={categorie}
            onChange={(e) => setCategorie(e.target.value)}
            list="saccb-categories-actu"
            maxLength={40}
          />
          <textarea
            className="input w-full min-h-[100px] resize-y"
            placeholder="Description (visible quand on clique sur l'actualité)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <div className="grid sm:grid-cols-2 gap-2">
            <select className="input w-full" value={lien} onChange={(e) => setLien(e.target.value)} aria-label="Bouton vers le site">
              <option value="">Pas de bouton (facultatif)</option>
              {LIENS_ACTU.map((l) => <option key={l.cle} value={l.cle}>{l.libelle}</option>)}
            </select>
            {lien && (
              <input className="input w-full" placeholder={`Texte du bouton : « ${lienActu(lien)?.bouton} »`} value={lienTexte} onChange={(e) => setLienTexte(e.target.value)} maxLength={50} />
            )}
          </div>
          <label className="flex flex-nowrap-keep items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={isPrivate}
              onChange={(e) => setIsPrivate(e.target.checked)}
              className="w-4 h-4 accent-purple-500"
            />
            <span className="text-sm text-slate-600">
              🔒 <strong>Membres uniquement</strong> — visible uniquement par les adhérents connectés
            </span>
          </label>
          <label className="flex flex-nowrap-keep items-center gap-3 text-sm text-slate-500 cursor-pointer hover:text-slate-700 transition">
            <Upload className="w-4 h-4" />
            <span>
              {pendingFiles.length > 0 ? (
                <span className="text-amber-400 font-semibold">
                  {pendingFiles.length} image{pendingFiles.length > 1 ? "s" : ""} sélectionnée
                  {pendingFiles.length > 1 ? "s" : ""}
                </span>
              ) : (
                "Photos (facultatif) — choisir une ou plusieurs images, la 1ère sera l'image principale"
              )}
            </span>
            <input
              ref={fileInput}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => setPendingFiles(Array.from(e.target.files || []))}
            />
          </label>
          {pendingFiles.length > 0 && (
            <div className="flex gap-2 flex-wrap">
              {pendingFiles.map((f, i) => (
                <div
                  key={i}
                  className="flex items-center gap-1 px-2 py-1 bg-amber-50 border border-amber-200 rounded text-xs text-amber-700"
                >
                  {i === 0 && <span className="text-yellow-300">★</span>}
                  <span className="truncate max-w-[140px]">{f.name}</span>
                  <button title="Retirer cette photo"
                    onClick={() => setPendingFiles((p) => p.filter((_, j) => j !== i))}
                    className="text-amber-400/60 hover:text-amber-400"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <button
            onClick={addActualite}
            disabled={busy}
            className="btn-primary w-full !bg-gradient-to-r !from-amber-500 !to-orange-500"
          >
            <Plus className="w-4 h-4" /> Ajouter l'actualité
          </button>
        </div>
      </div>}

      {/* LISTE (dépliable) */}
      <div className="space-y-2 mb-5">
        {list.length === 0 && (
          <p className="text-center text-slate-400 py-6 text-sm">Aucune actualité pour le moment</p>
        )}
        {list.map((a, i) => {
          const imgs = actualiteImages(a);
          const isOpen = expandedActu.has(a.id);
          const refusActu = new Set(imgs.flatMap((img) => sansAccordPhoto(img.people, membres, img.floutes).map((m) => m.id))).size;
          return (
            <div key={a.id} className={`rounded-xl border overflow-hidden ${a.masquee ? "bg-slate-100 border-dashed border-slate-300 opacity-70" : "bg-slate-50 border-slate-200"}`}>
              {/* En-tête cliquable (toujours visible) */}
              <button
                onClick={() => toggleExpanded(a.id)}
                className="w-full flex flex-nowrap-keep items-center gap-3 px-3 py-2.5 hover:bg-slate-100 transition text-left"
              >
                <div className="relative w-10 h-10 shrink-0 rounded-lg overflow-hidden bg-slate-200">
                  {imgs[0] ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={imgs[0].url} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <Newspaper className="w-5 h-5 text-slate-400 absolute inset-0 m-auto" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-slate-800 truncate">{a.title}</p>
                  <p className="text-[12px] text-slate-600 flex items-center gap-2">
                    {a.categorie && <span className="font-semibold text-slate-500">{a.categorie}</span>}
                    {imgs.length === 0 ? "sans photo" : `${imgs.length} image${imgs.length > 1 ? "s" : ""}`}
                    {a.masquee && <span className="text-slate-600 font-bold">🙈 Masquée</span>}
                    {a.private && <span className="text-purple-500 font-semibold">🔒 Membres</span>}
                    {refusActu > 0 && (
                      <span className="text-red-600 font-bold">
                        ⚠ {refusActu} personne{refusActu > 1 ? "s" : ""} sans accord photo
                      </span>
                    )}
                  </p>
                </div>
                <div className="flex flex-nowrap-keep items-center gap-1.5 shrink-0">
                  {!readOnly && (
                    <>
                      <span
                        onClick={(e) => { e.stopPropagation(); move(a.id, -1); }}
                        className={`p-1 rounded text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition ${i === 0 ? "opacity-30 pointer-events-none" : "cursor-pointer"}`}
                        title="Monter"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </span>
                      <span
                        onClick={(e) => { e.stopPropagation(); move(a.id, 1); }}
                        className={`p-1 rounded text-slate-400 hover:text-slate-600 hover:bg-slate-200 transition ${i === list.length - 1 ? "opacity-30 pointer-events-none" : "cursor-pointer"}`}
                        title="Descendre"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </span>
                    </>
                  )}
                  {isOpen ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                </div>
              </button>

              {/* Contenu déplié */}
              {isOpen && (
                <div className="border-t border-slate-200 p-4 space-y-3">
                  <div className="space-y-2">
                    <ChampDiffere
                      className="input w-full !text-sm"
                      aria-label="Titre"
                      valeur={a.title}
                      onSave={(v) => updateField(a.id, "title", v)}
                      disabled={readOnly}
                    />
                    <ChampDiffere
                      className="input w-full !text-sm"
                      placeholder="Catégorie (facultatif)"
                      valeur={a.categorie || ""}
                      onSave={(v) => updateField(a.id, "categorie", v)}
                      list="saccb-categories-actu"
                      maxLength={40}
                      disabled={readOnly}
                    />
                    <div className="grid sm:grid-cols-2 gap-2">
                      <select className="input w-full !text-sm" value={a.lien || ""} onChange={(e) => updateField(a.id, "lien", e.target.value)} disabled={readOnly} aria-label="Bouton vers le site">
                        <option value="">Pas de bouton</option>
                        {LIENS_ACTU.map((l) => <option key={l.cle} value={l.cle}>{l.libelle}</option>)}
                      </select>
                      {a.lien && (
                        <ChampDiffere className="input w-full !text-sm" placeholder={`Texte du bouton : « ${lienActu(a.lien)?.bouton} »`} valeur={a.lienTexte || ""} onSave={(v) => updateField(a.id, "lienTexte", v)} maxLength={50} disabled={readOnly} />
                      )}
                    </div>
                    <ChampDiffere
                      multiligne
                      className="input w-full !text-sm min-h-[90px] resize-y"
                      aria-label="Description"
                      valeur={a.description}
                      onSave={(v) => updateField(a.id, "description", v)}
                      disabled={readOnly}
                    />
                    <p className="text-[12.5px] text-slate-400">Enregistré automatiquement dès que tu fais une pause dans l&apos;écriture.</p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    {!readOnly && (
                      <button
                        onClick={() => updatePrivate(a.id, !a.private)}
                        className={`p-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition ${
                          a.private
                            ? "bg-purple-100 text-purple-700 hover:bg-purple-200 border border-purple-200"
                            : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                        }`}
                        title={a.private ? "Rendre public" : "Rendre privé (membres uniquement)"}
                      >
                        {a.private ? <Lock className="w-3.5 h-3.5" /> : <Globe className="w-3.5 h-3.5" />}
                        {a.private ? "Membres" : "Public"}
                      </button>
                    )}
                    {!readOnly && (
                      <button
                        onClick={() => updateMasquee(a.id, !a.masquee)}
                        className={`p-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition ${
                          a.masquee
                            ? "bg-slate-700 text-white hover:bg-slate-800"
                            : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                        }`}
                        title={a.masquee ? "Afficher à nouveau sur le site" : "Cacher du site (reste ici dans l'admin)"}
                      >
                        {a.masquee ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        {a.masquee ? "Masquée du site" : "Visible sur le site"}
                      </button>
                    )}
                    {!readOnly && (
                      <button
                        onClick={() => delActualite(a.id)}
                        className="btn-danger !px-3 !py-1.5 !text-xs ml-auto"
                      >
                        <Trash2 className="w-3.5 h-3.5" /> Supprimer
                      </button>
                    )}
                  </div>

                  {/* Galerie d'images */}
                  <div className="border-t border-slate-200 pt-3">
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-[12px] uppercase tracking-widest text-slate-400 font-semibold">
                        Galerie ({imgs.length})
                      </p>
                      {!readOnly && (
                        <label className="inline-flex items-center gap-1 text-xs text-blue-600 hover:text-blue-500 cursor-pointer bg-blue-50 px-3 py-1.5 rounded-lg border border-blue-200">
                          <Upload className="w-3 h-3" /> Ajouter des images
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            className="hidden"
                            onChange={(e) => addImagesTo(a.id, e.target.files)}
                          />
                        </label>
                      )}
                    </div>
                    <p className="text-[12.5px] text-slate-500 mb-2">
                      👥 Clique sous une photo pour indiquer qui est dessus — en <span className="text-red-600 font-semibold">rouge</span> les personnes qui n&apos;ont pas accepté d&apos;apparaître sur le site.
                    </p>
                    <div className="flex gap-2 flex-wrap">
                      {imgs.map((img, idx) => {
                        const refus = sansAccordPhoto(img.people, membres, img.floutes);
                        const floutee = (img.floutes || []).length > 0 || (img.zonesFlou || []).length > 0;
                        const nb = (img.people || []).length;
                        return (
                        <div key={idx} className="flex flex-col items-center gap-1 w-20">
                        <div className="relative group">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={img.url}
                            alt=""
                            className={`w-20 h-20 object-cover rounded-lg border-2 ${
                              refus.length > 0
                                ? "border-red-500 ring-2 ring-red-500/30"
                                : idx === 0
                                ? "border-yellow-400 ring-2 ring-yellow-400/20"
                                : "border-slate-200"
                            }`}
                          />
                          {idx === 0 && (
                            <div className="absolute top-0.5 left-0.5 px-1.5 py-0.5 rounded bg-yellow-400 text-black text-[12.5px] font-bold uppercase">
                              Principale
                            </div>
                          )}
                          <div className="hidden lg:flex absolute inset-0 bg-black/70 rounded-lg opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition flex-col items-center justify-center gap-1">
                            {idx !== 0 && (
                              <button
                                onClick={() => setMainImage(a.id, idx)}
                                className="text-[12.5px] uppercase tracking-wider text-yellow-300 hover:text-yellow-200 font-bold"
                              >
                                ★ Principale
                              </button>
                            )}
                            <button
                              onClick={() => removeImage(a.id, idx)}
                              className="text-red-400 hover:text-red-300"
                              title="Supprimer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                          {/* Téléphone : pas de souris à passer sur la photo, donc les deux boutons sont dessous */}
                          <div className="lg:hidden flex flex-nowrap-keep w-full gap-1">
                            {idx !== 0 && (
                              <button onClick={() => setMainImage(a.id, idx)} aria-label="Mettre en photo principale" className="flex-1 min-h-[36px] rounded-md border border-yellow-400 bg-yellow-50 text-yellow-800 font-bold">★</button>
                            )}
                            <button onClick={() => removeImage(a.id, idx)} aria-label="Supprimer la photo" className="flex-1 min-h-[36px] rounded-md border border-red-300 bg-red-50 text-red-700 flex items-center justify-center">
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                          <button
                            onClick={() => setPeopleFor({ actuId: a.id, idx })}
                            className={`w-full text-[12px] font-semibold rounded-md px-1 py-0.5 border transition ${
                              refus.length > 0
                                ? "bg-red-100 text-red-700 border-red-400 hover:bg-red-200"
                                : nb > 0
                                ? "bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100"
                                : "bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100"
                            }`}
                            title={refus.length > 0 ? `Sans accord : ${refus.map((m) => m.nom).join(", ")}` : "Personnes sur la photo"}
                          >
                            {refus.length > 0 ? `⚠ ${refus.length} sans accord` : nb > 0 ? `👥 ${nb}` : "👥 Qui ?"}
                          </button>
                          {peutFlouter && (
                            <button
                              onClick={() => ouvrirFloutage(a.id, idx)}
                              className={`w-full text-[12px] font-semibold rounded-md px-1 py-0.5 border transition ${
                                refus.length > 0
                                  ? "bg-red-600 text-white border-red-700 hover:bg-red-700"
                                  : floutee
                                  ? "bg-sky-50 text-sky-800 border-sky-300 hover:bg-sky-100"
                                  : "bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100"
                              }`}
                              title={floutee ? "Modifier le flou (ou remettre l'original)" : "Flouter des personnes sur cette photo"}
                            >
                              {floutee && refus.length === 0 ? "✓ Floutée" : "Flouter"}
                            </button>
                          )}
                        </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {floutage && (() => {
        const a = (db.actualites || []).find((x) => x.id === floutage.actuId);
        const img = a ? actualiteImages(a)[floutage.idx] : undefined;
        return (
          <FloutageModal
            key={floutage.actuId + "-" + floutage.idx + "-" + floutage.src}
            src={floutage.src}
            personnes={floutage.personnes}
            zonesInitiales={img?.zonesFlou}
            onSave={enregistrerFlou}
            onRestaurer={img?.original?.path ? restaurerOriginal : undefined}
            onClose={() => setFloutage(null)}
          />
        );
      })()}

      {peopleFor && (() => {
        const a = list.find((x) => x.id === peopleFor.actuId);
        const img = a ? actualiteImages(a)[peopleFor.idx] : undefined;
        if (!img) return null;
        return (
          <PhotoPeopleModal
            imageUrl={img.url}
            initial={img.people || []}
            membres={membres}
            readOnly={readOnly}
            onSave={(ids) => setPeople(peopleFor.actuId, peopleFor.idx, ids)}
            onClose={() => setPeopleFor(null)}
          />
        );
      })()}

      {/* APERCU LIVE */}
      {showPreview && list.length > 0 && (
        <div className="mt-6 pt-6 border-t border-slate-200">
          <p className="text-xs uppercase tracking-widest text-amber-600 font-semibold mb-4 flex flex-nowrap-keep items-center gap-2">
            <Eye className="w-3.5 h-3.5" /> Aperçu du rendu côté site (temps réel)
          </p>
          <div className="rounded-3xl overflow-hidden bg-slate-50 p-4 border border-slate-200">
            <Actualites actualites={list.filter((a) => !a.masquee)} />
          </div>
        </div>
      )}
    </div>
  );
}

"use client";

import { useMemo, useState } from "react";
import { Shirt, Trash2, Download, Plus } from "lucide-react";
import { type DB, type TshirtOrder, type TshirtPhoto, TSHIRT_SIZES_ALL, getTshirtSizesFor } from "@/lib/types";
import ChampAdherent from "../ChampAdherent";
import { adminDeleteTshirtOrder, adminSetTshirt, adminTshirtAjouter, adminTshirtArrivee, adminTshirtModifier, adminTshirtPaid, adminTshirtRelance, adminUploadFile } from "@/lib/db";
import { REPORTS_BUCKET, supabaseClient } from "@/lib/supabase";
import { telechargerCommandeTshirts } from "@/lib/pdfAdmin";
import { premierDuMois } from "@/lib/premierDuMois";

const TAILLES = TSHIRT_SIZES_ALL;

export default function TshirtAdmin({
  db,
  adminEmail,
  adminCode,
  onPersist,
  onRefresh,
  readOnly,
}: {
  db: DB;
  adminEmail?: string;
  adminCode?: string;
  onPersist: (db: DB) => Promise<void>;
  onRefresh?: () => Promise<void>;
  readOnly?: boolean;
}) {
  const orders = (db.tshirtOrders || []).slice().sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  const open = db.tshirtOpen === true;
  const price = typeof db.tshirtPrice === "number" ? db.tshirtPrice : null;
  const [saving, setSaving] = useState(false);
  const [priceInput, setPriceInput] = useState<string>(price !== null ? String(price) : "");
  const [savingPrice, setSavingPrice] = useState(false);

  // Totaux par taille
  const totals = useMemo(() => {
    const t: Record<string, number> = Object.fromEntries(TAILLES.map((s) => [s, 0]));
    orders.forEach((o) => { if (t[o.taille] !== undefined) t[o.taille]++; });
    return t;
  }, [orders]);

  // 📏 Tailles proposées aux adhérents, séparées par sexe (H / F).
  // On garde aussi l'union (sizesAll) pour afficher les tailles déjà commandées.
  const availableSizesH = getTshirtSizesFor(db, "H");
  const availableSizesF = getTshirtSizesFor(db, "F");
  const availableSizesAll = getTshirtSizesFor(db);
  const shownSizes = TAILLES.filter((t) => availableSizesAll.includes(t) || totals[t] > 0);
  const [savingSizesH, setSavingSizesH] = useState(false);
  const [savingSizesF, setSavingSizesF] = useState(false);

  async function toggleSize(sexe: "H" | "F", size: string) {
    if (readOnly) return;
    const current = sexe === "H" ? availableSizesH : availableSizesF;
    const next = current.includes(size) ? current.filter((s) => s !== size) : [...current, size];
    if (next.length === 0) { alert("Il faut proposer au moins une taille."); return; }
    const ordered = TAILLES.filter((t) => next.includes(t));
    const setBusy = sexe === "H" ? setSavingSizesH : setSavingSizesF;
    setBusy(true);
    if (adminEmail && adminCode) {
      const payload = sexe === "H" ? { sizesH: [...ordered] } : { sizesF: [...ordered] };
      const r = await adminSetTshirt(adminEmail, adminCode, payload);
      if (!r.ok) alert("Erreur : les tailles n'ont pas été enregistrées. " + (r.reason || ""));
      if (onRefresh) await onRefresh();
    } else {
      const patch = sexe === "H" ? { tshirtSizesH: [...ordered] } : { tshirtSizesF: [...ordered] };
      await onPersist({ ...db, ...patch });
    }
    setBusy(false);
  }

  // 🎨 Couleurs proposées aux adhérents
  const couleurs = db.tshirtColors || [];
  const [nouvelleCouleur, setNouvelleCouleur] = useState("");
  async function majCouleurs(next: string[]) {
    if (readOnly) return;
    await onPersist({ ...db, tshirtColors: next });
  }
  function ajouterCouleur() {
    const c = nouvelleCouleur.trim();
    if (!c) return;
    if (couleurs.some((x) => x.toLowerCase() === c.toLowerCase())) { alert("Cette couleur est déjà dans la liste."); return; }
    setNouvelleCouleur("");
    majCouleurs([...couleurs, c.slice(0, 40)]);
  }
  const avecCouleur = couleurs.length > 0 || orders.some((o) => o.couleur);

  // 📄 Catalogue PDF (couleurs / modèles) montré aux adhérents dans le formulaire de commande
  const catalogue = db.tshirtCatalogue;
  const [envoiCatalogue, setEnvoiCatalogue] = useState(false);
  async function envoyerCatalogue(file: File | undefined) {
    if (!file || readOnly) return;
    if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) { alert("Choisis un fichier PDF."); return; }
    if (file.size > 15_000_000) { alert("PDF trop lourd (15 Mo maximum)."); return; }
    setEnvoiCatalogue(true);
    try {
      let url = "", path = "";
      if (adminEmail && adminCode) {
        const r = await adminUploadFile({ adminEmail, adminCode, file: new File([file], file.name, { type: "application/pdf" }), bucket: REPORTS_BUCKET, pathPrefix: "tshirt" });
        if (!r.ok || !r.url || !r.path) { alert("Erreur envoi du PDF : " + (r.reason || "inconnue")); return; }
        url = r.url; path = r.path;
      } else {
        path = `tshirt/catalogue-${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
        const { error } = await supabaseClient.storage.from(REPORTS_BUCKET).upload(path, file, { upsert: false, contentType: "application/pdf" });
        if (error) { alert("Erreur envoi du PDF : " + error.message); return; }
        url = supabaseClient.storage.from(REPORTS_BUCKET).getPublicUrl(path).data.publicUrl;
      }
      // L'ancien PDF n'est pas supprimé : « Libérer de l'espace » (Journal) le proposera s'il ne sert plus
      await onPersist({ ...db, tshirtCatalogue: { url, path, name: file.name } });
    } finally {
      setEnvoiCatalogue(false);
    }
  }

  // 🖼️ Photos du catalogue (en plus ou à la place du PDF) — upload image/*
  const photos: TshirtPhoto[] = Array.isArray(db.tshirtPhotos) ? db.tshirtPhotos : [];
  const [envoiPhoto, setEnvoiPhoto] = useState(false);
  async function envoyerPhotos(files: FileList | null) {
    if (!files || files.length === 0 || readOnly) return;
    const newPhotos: TshirtPhoto[] = [];
    setEnvoiPhoto(true);
    try {
      for (const file of Array.from(files)) {
        if (!file.type.startsWith("image/")) { alert(`« ${file.name } » n'est pas une image.`); continue; }
        if (file.size > 10_000_000) { alert(`« ${file.name } » trop lourde (10 Mo max).`); continue; }
        let url = "", path = "";
        if (adminEmail && adminCode) {
          const r = await adminUploadFile({ adminEmail, adminCode, file, bucket: REPORTS_BUCKET, pathPrefix: "tshirt-photo" });
          if (!r.ok || !r.url || !r.path) { alert(`Erreur envoi de « ${file.name} » : ${r.reason || "inconnue"}`); continue; }
          url = r.url; path = r.path;
        } else {
          path = `tshirt-photo/photo-${Date.now()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
          const { error } = await supabaseClient.storage.from(REPORTS_BUCKET).upload(path, file, { upsert: false, contentType: file.type });
          if (error) { alert(`Erreur envoi de « ${file.name} » : ${error.message}`); continue; }
          url = supabaseClient.storage.from(REPORTS_BUCKET).getPublicUrl(path).data.publicUrl;
        }
        newPhotos.push({ url, path, name: file.name });
      }
      if (newPhotos.length > 0) {
        await onPersist({ ...db, tshirtPhotos: [...photos, ...newPhotos] });
      }
    } finally {
      setEnvoiPhoto(false);
    }
  }

  async function retirerPhoto(path: string) {
    if (readOnly) return;
    if (!confirm("Retirer cette photo du catalogue ?")) return;
    // On ne supprime pas le fichier dans Supabase ici (« Libérer de l'espace » du Journal s'en occupera)
    await onPersist({ ...db, tshirtPhotos: photos.filter((p) => p.path !== path) });
  }

  const totalRecette = price !== null ? orders.length * price : null;

  async function toggleOpen() {
    if (readOnly) return;
    // 🪜 Deux étapes séparées pour éviter d'envoyer un mail par réflexe :
    //   1) Confirmer l'ouverture (ou la fermeture) des commandes
    //   2) UNIQUEMENT à l'ouverture, demander SÉPARÉMENT si on prévient les adhérents
    let notify = false;
    if (!open) {
      if (!confirm("Ouvrir les commandes de t-shirts ?")) return;
      notify = confirm("Voulez-vous aussi envoyer un email à tous les adhérents (payés + news activées) pour les prévenir ?\n\nOK = envoyer l'email · Annuler = ouvrir sans envoyer d'email");
    } else {
      if (!confirm("Fermer les commandes de t-shirts ?")) return;
    }
    setSaving(true);
    if (adminEmail && adminCode) {
      // Action dédiée côté serveur : ne touche que ce champ, une copie admin périmée ne peut pas l'écraser
      const r = await adminSetTshirt(adminEmail, adminCode, { open: !open, notify });
      if (!r.ok) alert("Erreur : la section t-shirt n'a pas été modifiée. " + (r.reason || ""));
      if (onRefresh) await onRefresh();
    } else {
      await onPersist({ ...db, tshirtOpen: !open });
    }
    setSaving(false);
  }

  // 📅 Date limite des commandes
  const dateLimite = typeof db.tshirtDateLimite === "string" ? db.tshirtDateLimite : "";
  const [limiteInput, setLimiteInput] = useState(dateLimite);
  const [savingLimite, setSavingLimite] = useState(false);
  const aujourdhui = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
  const limiteDepassee = !!dateLimite && aujourdhui > dateLimite;
  const limiteLongue = (iso: string) => premierDuMois(new Date(iso + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }));
  async function saveLimite(valeur: string) {
    if (readOnly || !adminEmail || !adminCode) return;
    setSavingLimite(true);
    const r = await adminSetTshirt(adminEmail, adminCode, { dateLimite: valeur || null });
    setSavingLimite(false);
    if (!r.ok) { alert("Erreur : la date limite n'a pas été enregistrée. " + (r.reason || "")); return; }
    setLimiteInput(valeur);
    if (onRefresh) await onRefresh();
  }

  // 🏬 Lieu de retrait + 📦 mail « ton t-shirt est arrivé »
  const lieuRetrait = (db.tshirtLieuRetrait || "").trim() || "Intersport";
  const [lieuInput, setLieuInput] = useState(lieuRetrait);
  const [savingLieu, setSavingLieu] = useState(false);
  const [envoiArrivee, setEnvoiArrivee] = useState(false);
  async function saveLieu() {
    if (readOnly || !adminEmail || !adminCode) return;
    setSavingLieu(true);
    const r = await adminSetTshirt(adminEmail, adminCode, { lieuRetrait: lieuInput.trim() });
    setSavingLieu(false);
    if (!r.ok) { alert("Erreur : le lieu n'a pas été enregistré. " + (r.reason || "")); return; }
    if (onRefresh) await onRefresh();
  }
  async function prevenirArrivee(orderIds?: string[]) {
    if (readOnly || !adminEmail || !adminCode) return;
    const payesAPrevenir = (db.tshirtOrders || []).filter((o) => o.paid && !o.arriveeNotifieeLe);
    const n = orderIds ? orderIds.length : payesAPrevenir.length;
    if (n === 0) return;
    const qui = orderIds ? "à cette personne" : `aux ${n} personne${n > 1 ? "s" : ""} qui ont payé et n'ont pas encore été prévenue${n > 1 ? "s" : ""}`;
    if (!confirm(`Envoyer le mail « ton t-shirt est arrivé chez ${lieuRetrait} », avec le bon de retrait, ${qui} ?\n\nLes commandes non payées ne reçoivent rien.`)) return;
    setEnvoiArrivee(true);
    const r = await adminTshirtArrivee(adminEmail, adminCode, orderIds);
    setEnvoiArrivee(false);
    if (r.ok) alert(`✅ ${r.sent ?? 0} mail${(r.sent ?? 0) > 1 ? "s" : ""} envoyé${(r.sent ?? 0) > 1 ? "s" : ""}${(r.total ?? 0) > (r.sent ?? 0) ? ` sur ${r.total} (adresse manquante ou erreur pour les autres)` : ""}.`);
    else alert("Erreur : " + (r.reason || "inconnue"));
    if (onRefresh) await onRefresh();
  }

  async function savePrice() {
    if (readOnly) return;
    const v = priceInput.trim();
    const newPrice = v === "" ? undefined : Number(v.replace(",", "."));
    if (v !== "" && (isNaN(newPrice as number) || (newPrice as number) < 0)) {
      alert("Prix invalide.");
      return;
    }
    setSavingPrice(true);
    if (adminEmail && adminCode) {
      const r = await adminSetTshirt(adminEmail, adminCode, { price: newPrice ?? null });
      if (!r.ok) alert("Erreur : le prix n'a pas été enregistré. " + (r.reason || ""));
      if (onRefresh) await onRefresh();
    } else {
      await onPersist({ ...db, tshirtPrice: newPrice });
    }
    setSavingPrice(false);
  }

  // 💳 Paiement en ligne (lien HelloAsso) + suivi payé / non payé + relances
  const paymentUrl = typeof db.tshirtPaymentUrl === "string" ? db.tshirtPaymentUrl : "";
  const [payUrlInput, setPayUrlInput] = useState(paymentUrl);
  const [savingPayUrl, setSavingPayUrl] = useState(false);
  const [busyOrder, setBusyOrder] = useState<string | null>(null);
  const [relancing, setRelancing] = useState(false);
  const [payFilter, setPayFilter] = useState<"all" | "paid" | "unpaid">("all");
  const paidCount = orders.filter((o) => o.paid).length;
  const unpaidOrders = orders.filter((o) => !o.paid);
  const encaisse = price !== null ? paidCount * price : null;
  const shownOrders = orders.filter((o) => payFilter === "all" || (payFilter === "paid" ? o.paid : !o.paid));

  async function savePaymentUrl() {
    if (readOnly || !adminEmail || !adminCode) return;
    const v = payUrlInput.trim();
    if (v && !/^https:\/\//.test(v)) { alert("Le lien doit commencer par https://"); return; }
    setSavingPayUrl(true);
    const r = await adminSetTshirt(adminEmail, adminCode, { paymentUrl: v || null });
    if (!r.ok) alert("Erreur : le lien n'a pas été enregistré. " + (r.reason || ""));
    if (onRefresh) await onRefresh();
    setSavingPayUrl(false);
  }

  async function togglePaid(orderId: string, paid: boolean) {
    if (readOnly || !adminEmail || !adminCode) return;
    const o = orders.find((x) => x.id === orderId);
    // ✅ En validant le paiement, on propose d'envoyer le mail de confirmation
    const notify = paid && confirm(`Paiement validé pour ${o ? `${o.prenom} ${o.nom}`.trim() : "cette commande"}.\n\nEnvoyer le mail « paiement de ton t-shirt confirmé » ?\n\nOK = envoyer · Annuler = ne pas envoyer`);
    setBusyOrder(orderId);
    const r = await adminTshirtPaid(adminEmail, adminCode, orderId, paid, notify);
    if (!r.ok) alert("Erreur : " + (r.reason || "inconnue"));
    else if (notify && !r.mailEnvoye) alert("Paiement enregistré, mais le mail n'a pas pu être envoyé (adresse introuvable).");
    if (onRefresh) await onRefresh();
    setBusyOrder(null);
  }

  async function relancer(orderIds?: string[]) {
    if (readOnly || !adminEmail || !adminCode) return;
    const n = orderIds ? orderIds.length : unpaidOrders.length;
    if (n === 0) return;
    if (!confirm(`Envoyer un email de rappel de paiement à ${n === 1 && orderIds ? "cette personne" : `${n} personne${n > 1 ? "s" : ""} qui n'ont pas encore payé`} ?`)) return;
    setRelancing(true);
    const r = await adminTshirtRelance(adminEmail, adminCode, orderIds);
    setRelancing(false);
    if (r.ok) alert(`✅ ${r.sent ?? 0} rappel${(r.sent ?? 0) > 1 ? "s" : ""} envoyé${(r.sent ?? 0) > 1 ? "s" : ""}.`);
    else alert("Erreur : " + (r.reason || "inconnue"));
    if (onRefresh) await onRefresh();
  }

  // ✏️ Modifier une commande (même payée) / répondre à une demande de changement
  const demandesEnAttente = orders.filter((o) => o.demande?.statut === "en_attente");
  const [edition, setEdition] = useState<{ id: string; taille: string; sexe: "H" | "F" | ""; couleur: string; nomFloque: string; reponse: string } | null>(null);
  const [savingEdition, setSavingEdition] = useState(false);
  function ouvrirEdition(o: TshirtOrder) {
    setEdition({
      id: o.id,
      taille: o.taille,
      sexe: o.sexe ?? "",
      couleur: o.couleur ?? "",
      nomFloque: o.nomFloque ?? "",
      reponse: o.demande?.statut === "en_attente" ? "C'est fait, ta commande a été modifiée." : "",
    });
  }
  async function enregistrerEdition(statut?: "acceptee" | "refusee") {
    if (readOnly || !adminEmail || !adminCode || !edition) return;
    const o = orders.find((x) => x.id === edition.id);
    setSavingEdition(true);
    const r = await adminTshirtModifier(adminEmail, adminCode, edition.id, statut === "refusee"
      ? { statut, reponse: edition.reponse }
      : {
          taille: edition.taille,
          ...(edition.sexe ? { sexe: edition.sexe } : {}),
          couleur: edition.couleur,
          nomFloque: edition.nomFloque,
          ...(o?.demande?.statut === "en_attente" ? { statut: "acceptee" as const, reponse: edition.reponse } : {}),
        });
    setSavingEdition(false);
    if (!r.ok) { alert("Erreur : " + (r.reason || "inconnue")); return; }
    setEdition(null);
    if (onRefresh) await onRefresh();
  }

  // ➕ Ajouter une commande pour un adhérent (liste de prénoms, comme pour les tournois)
  const COMMANDE_VIDE = { nom: "", taille: "", sexe: "" as "H" | "F" | "", couleur: "", nomFloque: "", paid: false };
  const [ajout, setAjout] = useState<typeof COMMANDE_VIDE | null>(null);
  const [savingAjout, setSavingAjout] = useState(false);
  const idsAvecCommande = new Set(orders.map((o) => o.membreId));
  const membresSansCommande = (db.membres || []).filter((m) => m.nom?.trim() && !idsAvecCommande.has(m.id));
  const membreAjout = ajout ? membresSansCommande.find((m) => m.nom.trim() === ajout.nom.trim()) : undefined;
  const sexeAjout = membreAjout?.sexe || ajout?.sexe || ""; // la fiche adhérent fait foi
  const taillesAjout = getTshirtSizesFor(db, sexeAjout || undefined);
  const tailleAjout = ajout && taillesAjout.includes(ajout.taille) ? ajout.taille : "";
  const ajoutPret = !!membreAjout && !!sexeAjout && !!tailleAjout && (couleurs.length === 0 || !!ajout?.couleur);
  async function enregistrerAjout() {
    if (readOnly || !adminEmail || !adminCode || !ajout || !membreAjout || !ajoutPret) return;
    setSavingAjout(true);
    const r = await adminTshirtAjouter(adminEmail, adminCode, {
      membreId: membreAjout.id, taille: tailleAjout, sexe: sexeAjout || undefined,
      couleur: ajout.couleur, nomFloque: ajout.nomFloque.trim(), paid: ajout.paid,
    });
    setSavingAjout(false);
    if (!r.ok) { alert("Erreur : " + (r.reason || "inconnue")); return; }
    setAjout(null);
    if (onRefresh) await onRefresh();
  }

  async function handleDelete(orderId: string) {
    if (!adminEmail || !adminCode) return;
    if (!confirm("Supprimer cette commande t-shirt ?")) return;
    const r = await adminDeleteTshirtOrder(adminEmail, adminCode, orderId);
    if (r.ok && onRefresh) await onRefresh();
    else if (!r.ok) alert("Erreur : " + (r.reason || "Inconnue"));
  }

  // 🏷️ Libellé court du sexe pour l'affichage/les exports (pas d'emoji dans les PDF cf. jsPDF)
  function sexeLabel(s: string | undefined): string {
    if (s === "H") return "Homme";
    if (s === "F") return "Femme";
    return "";
  }

  // 📄 PDF pour le fabricant : Sexe, Taille, Couleur, Floquage, Nom, trié par sexe puis taille
  async function exportFabricantPdf() {
    await telechargerCommandeTshirts(db);
  }

  return (
    <div className="glass p-4 md:p-6">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div className="flex flex-nowrap-keep items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 flex items-center justify-center shrink-0">
            <Shirt className="w-5 h-5 text-white" />
          </div>
          <div>
            <h3 className="font-display text-xl tracking-wider text-slate-800">Commande T-shirts</h3>
            <p className="text-xs text-slate-500">{orders.length} commande{orders.length > 1 ? "s" : ""} reçue{orders.length > 1 ? "s" : ""}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {orders.length > 0 && (
            <button onClick={exportFabricantPdf} className="text-xs bg-slate-100 hover:bg-slate-200 text-slate-700 px-3 py-1.5 rounded-lg flex flex-nowrap-keep items-center gap-1">
              <Download className="w-3.5 h-3.5" /> PDF
            </button>
          )}
          {!readOnly && (
            <button
              onClick={toggleOpen}
              disabled={saving}
              className={`text-xs font-semibold px-3 py-1.5 rounded-lg transition ${
                open
                  ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200"
                  : "bg-slate-200 text-slate-600 hover:bg-slate-300"
              }`}
            >
              {open ? (limiteDepassee ? "⛔ Date limite passée" : "✓ Commandes ouvertes") : "✗ Commandes fermées"}
            </button>
          )}
        </div>
      </div>

      {!open && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 mb-4">
          <p className="text-xs text-slate-600">
            ℹ️ La section commande t-shirt est <strong>masquée</strong> pour les adhérents. Cliquez sur le bouton ci-dessus pour l&apos;ouvrir.
          </p>
        </div>
      )}

      {/* 📅 Date limite des commandes (facultative) */}
      <div className={`mb-4 rounded-xl p-3 border ${limiteDepassee && open ? "bg-red-50 border-red-300" : "bg-sky-50 border-sky-200"}`}>
        <label className="text-xs uppercase tracking-widest text-sky-800 font-semibold mb-2 block">📅 Date limite des commandes (facultatif)</label>
        <div className="flex gap-2 items-center flex-wrap">
          <input
            type="date" aria-label="Date limite des commandes"
            value={limiteInput}
            onChange={(e) => setLimiteInput(e.target.value)}
            disabled={readOnly}
            className="flex-1 min-w-[10rem] text-sm border border-sky-300 rounded-lg px-3 py-1.5 bg-white"
          />
          {!readOnly && (
            <button onClick={() => saveLimite(limiteInput)} disabled={savingLimite || limiteInput === dateLimite} className="text-xs bg-sky-600 hover:bg-sky-700 text-white font-semibold px-3 py-1.5 rounded-lg disabled:opacity-50">
              {savingLimite ? "..." : "Enregistrer"}
            </button>
          )}
          {dateLimite && !readOnly && (
            <button onClick={() => { if (confirm("Retirer la date limite ?")) saveLimite(""); }} disabled={savingLimite} className="text-xs text-slate-500 hover:text-slate-700 px-2" title="Retirer la date limite">✕</button>
          )}
        </div>
        <p className="text-[12.5px] text-slate-600 mt-1.5">
          {!dateLimite
            ? "Sans date : les commandes restent ouvertes jusqu'à ce que tu les fermes."
            : limiteDepassee
              ? open
                ? `⛔ Date dépassée : depuis le ${limiteLongue(dateLimite)} au soir, les adhérents ne peuvent plus commander (la section leur est masquée). Change la date pour rouvrir.`
                : `Date passée (${limiteLongue(dateLimite)}).`
              : `Les adhérents peuvent commander jusqu'au ${limiteLongue(dateLimite)} inclus ; la date est affichée dans leur formulaire et dans le mail d'ouverture. Ensuite, c'est fermé tout seul.`}
        </p>
      </div>

      {/* 💰 Prix unitaire du t-shirt (optionnel) */}
      <div className="mb-4 bg-amber-50 border border-amber-200 rounded-xl p-3">
        <label className="text-xs uppercase tracking-widest text-amber-700 font-semibold mb-2 block">
          💰 Prix unitaire (€) — facultatif
        </label>
        <div className="flex gap-2 items-center">
          <input
            type="number"
            step="0.5"
            min="0"
            placeholder="ex: 15"
            value={priceInput}
            onChange={(e) => setPriceInput(e.target.value)}
            disabled={readOnly}
            className="flex-1 text-sm border border-amber-300 rounded-lg px-3 py-1.5 focus:outline-none focus:border-amber-500 bg-white"
          />
          {!readOnly && (
            <button
              onClick={savePrice}
              disabled={savingPrice}
              className="text-xs bg-amber-600 hover:bg-amber-700 text-white font-semibold px-3 py-1.5 rounded-lg disabled:opacity-50"
            >
              {savingPrice ? "..." : "Enregistrer"}
            </button>
          )}
          {price !== null && (
            <button
              onClick={() => { setPriceInput(""); savePrice(); }}
              disabled={savingPrice || readOnly}
              className="text-xs text-slate-500 hover:text-slate-700 px-2"
              title="Retirer le prix"
            >
              ✕
            </button>
          )}
        </div>
        <p className="text-[12.5px] text-slate-500 mt-1.5">
          Le prix s&apos;affiche dans la commande côté membre. Laisser vide pour ne pas afficher de prix.
          {totalRecette !== null && orders.length > 0 && (
            <> <strong className="text-amber-800">Recette estimée : {totalRecette.toFixed(2).replace(".", ",")} €</strong> ({orders.length} × {price}€)</>
          )}
        </p>
      </div>

      {/* 📏 Tailles disponibles — séparées homme / femme (coupes et dispo différentes) */}
      <div className="mb-4 bg-white border border-slate-200 rounded-xl p-3">
        <p className="text-xs uppercase tracking-widest text-slate-600 font-semibold mb-2">📏 Tailles disponibles</p>

        {/* Hommes */}
        <div className="mb-3">
          <p className="text-xs font-semibold text-blue-700 mb-1.5">👕 Hommes</p>
          <div className="flex flex-wrap gap-2">
            {TAILLES.map((t) => {
              const on = availableSizesH.includes(t);
              return (
                <button
                  key={`H-${t}`}
                  onClick={() => toggleSize("H", t)}
                  disabled={readOnly || savingSizesH}
                  className={`min-w-[3rem] text-sm font-bold px-3 py-1.5 rounded-lg border transition disabled:opacity-60 ${
                    on ? "bg-blue-500 border-blue-500 text-white" : "bg-white border-slate-300 text-slate-400 line-through"
                  }`}
                  title={on ? "Proposée aux hommes — cliquer pour la retirer" : "Non proposée aux hommes — cliquer pour l'ajouter"}
                >
                  {t}
                </button>
              );
            })}
          </div>
        </div>

        {/* Femmes */}
        <div>
          <p className="text-xs font-semibold text-pink-700 mb-1.5">👚 Femmes</p>
          <div className="flex flex-wrap gap-2">
            {TAILLES.map((t) => {
              const on = availableSizesF.includes(t);
              return (
                <button
                  key={`F-${t}`}
                  onClick={() => toggleSize("F", t)}
                  disabled={readOnly || savingSizesF}
                  className={`min-w-[3rem] text-sm font-bold px-3 py-1.5 rounded-lg border transition disabled:opacity-60 ${
                    on ? "bg-pink-500 border-pink-500 text-white" : "bg-white border-slate-300 text-slate-400 line-through"
                  }`}
                  title={on ? "Proposée aux femmes — cliquer pour la retirer" : "Non proposée aux femmes — cliquer pour l'ajouter"}
                >
                  {t}
                </button>
              );
            })}
          </div>
        </div>

        <p className="text-[12.5px] text-slate-500 mt-2">Chaque adhérent ne verra que les tailles correspondant à son sexe. S&apos;il n&apos;est pas renseigné, la commande lui demandera H ou F avant de choisir la taille.</p>
      </div>

      {/* 🎨 Couleurs proposées aux adhérents */}
      <div className="mb-4 bg-white border border-slate-200 rounded-xl p-3">
        <p className="text-xs uppercase tracking-widest text-slate-600 font-semibold mb-2">🎨 Couleurs disponibles</p>
        <div className="flex flex-wrap gap-2 mb-2">
          {couleurs.length === 0 && <span className="text-xs text-slate-400">Aucune : les adhérents ne choisissent pas de couleur.</span>}
          {couleurs.map((c) => (
            <span key={c} className="inline-flex items-center gap-1.5 text-sm font-semibold px-3 py-1 rounded-lg bg-emerald-500 text-white">
              {c}
              {!readOnly && (
                <button onClick={() => { if (confirm(`Retirer la couleur « ${c} » ? (les commandes déjà passées la gardent)`)) majCouleurs(couleurs.filter((x) => x !== c)); }} className="text-white/80 hover:text-white" title="Retirer">×</button>
              )}
            </span>
          ))}
        </div>
        {!readOnly && (
          <div className="flex gap-2">
            <input
              value={nouvelleCouleur}
              onChange={(e) => setNouvelleCouleur(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); ajouterCouleur(); } }}
              placeholder="Ex. Bleu marine, Blanc, Noir…"
              className="flex-1 min-w-0 text-sm border border-slate-300 rounded-lg px-3 py-1.5 bg-white"
              maxLength={40}
            />
            <button onClick={ajouterCouleur} disabled={!nouvelleCouleur.trim()} className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-3 py-1.5 rounded-lg disabled:opacity-50">Ajouter</button>
          </div>
        )}
        <p className="text-[12.5px] text-slate-500 mt-1.5">Si au moins une couleur est proposée, l&apos;adhérent doit en choisir une dans un menu déroulant au moment de commander.</p>

        {/* 📄 Catalogue PDF */}
        <div className="mt-3 pt-3 border-t border-slate-100">
          <p className="text-xs font-semibold text-slate-600 mb-1.5">📄 Catalogue (PDF)</p>
          {catalogue ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <a href={catalogue.url} target="_blank" rel="noopener" className="text-blue-700 hover:underline truncate max-w-[16rem]">{catalogue.name}</a>
              {!readOnly && (
                <>
                  <label className="text-xs bg-white border border-slate-300 hover:bg-slate-50 font-semibold px-3 py-1 rounded-lg cursor-pointer">
                    {envoiCatalogue ? "Envoi…" : "Remplacer"}
                    <input type="file" accept="application/pdf,.pdf" className="hidden" disabled={envoiCatalogue} onChange={(e) => { envoyerCatalogue(e.target.files?.[0]); e.target.value = ""; }} />
                  </label>
                  <button onClick={() => { if (confirm("Retirer le catalogue ? Les adhérents ne le verront plus.")) onPersist({ ...db, tshirtCatalogue: undefined }); }} className="text-xs text-red-600 hover:text-red-700 font-semibold">Retirer</button>
                </>
              )}
            </div>
          ) : !readOnly ? (
            <label className="inline-flex text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-3 py-1.5 rounded-lg cursor-pointer">
              {envoiCatalogue ? "Envoi…" : "Ajouter un catalogue PDF"}
              <input type="file" accept="application/pdf,.pdf" className="hidden" disabled={envoiCatalogue} onChange={(e) => { envoyerCatalogue(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
          ) : (
            <p className="text-xs text-slate-400">Aucun catalogue.</p>
          )}
          <p className="text-[12.5px] text-slate-500 mt-1.5">Les adhérents voient un bouton « Voir le catalogue » dans leur formulaire de commande.</p>
        </div>

        {/* 🖼️ Photos du catalogue (en plus du PDF) */}
        <div className="mt-3 pt-3 border-t border-slate-100">
          <p className="text-xs font-semibold text-slate-600 mb-1.5">🖼️ Photos du catalogue ({photos.length})</p>
          {photos.length > 0 && (
            <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2 mb-2">
              {photos.map((p) => (
                <div key={p.path} className="relative group border border-slate-200 rounded-lg overflow-hidden bg-slate-50 aspect-square">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={p.name} className="w-full h-full object-cover" loading="lazy" />
                  {!readOnly && (
                    <button
                      onClick={() => retirerPhoto(p.path)}
                      className="absolute top-1 right-1 bg-white/90 hover:bg-white text-red-600 border border-slate-200 rounded-full w-6 h-6 flex items-center justify-center text-xs font-bold shadow-sm"
                      title="Retirer cette photo"
                    >
                      ×
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
          {!readOnly ? (
            <label className="inline-flex text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-3 py-1.5 rounded-lg cursor-pointer">
              {envoiPhoto ? "Envoi…" : photos.length === 0 ? "Ajouter une ou plusieurs photos" : "Ajouter d'autres photos"}
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                disabled={envoiPhoto}
                onChange={(e) => { envoyerPhotos(e.target.files); e.target.value = ""; }}
              />
            </label>
          ) : (photos.length === 0 && <p className="text-xs text-slate-400">Aucune photo.</p>)}
          <p className="text-[12.5px] text-slate-500 mt-1.5">Les adhérents voient les photos directement dans leur formulaire de commande, en plus du catalogue PDF s&apos;il y en a un. Images jusqu&apos;à 10 Mo.</p>
        </div>
      </div>

      {/* Totaux par taille */}
      {orders.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-4">
          {shownSizes.map((t) => (
            <div key={t} className="flex-1 min-w-[3.5rem] bg-amber-50 border border-amber-200 rounded-xl p-2 text-center">
              <p className="text-[12px] uppercase tracking-widest text-amber-700 font-semibold">{t}</p>
              <p className="text-xl font-bold text-amber-900">{totals[t]}</p>
            </div>
          ))}
        </div>
      )}

      {/* 🏭 Bon de commande pour le fabricant */}
      {orders.length > 0 && (
        <div className="mb-4 bg-blue-50 border border-blue-200 rounded-xl p-3">
          <p className="text-xs uppercase tracking-widest text-blue-700 font-semibold mb-1">🏭 Bon de commande fabricant</p>
          <p className="text-[12.5px] text-slate-600 mb-2">PDF avec le récapitulatif par couleur et par taille, puis la taille, la couleur, le floquage et le nom de chaque t-shirt, à envoyer au fabricant.</p>
          <button onClick={exportFabricantPdf} className="text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 rounded-lg flex flex-nowrap-keep items-center gap-1">
            <Download className="w-3.5 h-3.5" /> Télécharger le PDF
          </button>
        </div>
      )}

      {/* 💳 Paiement en ligne + suivi des paiements */}
      <div className="mb-4 bg-white border border-slate-200 rounded-xl p-3">
        <p className="text-xs uppercase tracking-widest text-slate-600 font-semibold mb-2">💳 Paiement en ligne (facultatif)</p>
        <div className="flex gap-2 items-center">
          <input
            type="url"
            value={payUrlInput}
            onChange={(e) => setPayUrlInput(e.target.value)}
            disabled={readOnly}
            placeholder="Lien HelloAsso de la campagne t-shirts (https://www.helloasso.com/…)"
            className="flex-1 min-w-0 text-sm border border-slate-300 rounded-lg px-3 py-1.5 bg-white"
          />
          {!readOnly && (
            <button onClick={savePaymentUrl} disabled={savingPayUrl || payUrlInput.trim() === paymentUrl} className="text-xs bg-blue-600 hover:bg-blue-700 text-white font-semibold px-3 py-1.5 rounded-lg disabled:opacity-50">
              {savingPayUrl ? "..." : "Enregistrer"}
            </button>
          )}
        </div>
        <p className="text-[12.5px] text-slate-500 mt-1.5">
          {paymentUrl
            ? "✓ Les adhérents voient un bouton « Payer mon t-shirt en ligne » dans leur commande. Vide le champ et enregistre pour revenir au paiement au magasin."
            : "Sans lien : paiement au magasin. Avec un lien : les adhérents paient en ligne et n'ont plus qu'à venir chercher leur t-shirt."}
        </p>

        {orders.length > 0 && (
          <div className="mt-3 pt-3 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button onClick={() => setPayFilter("all")} className={`px-2.5 py-1 rounded-lg border ${payFilter === "all" ? "bg-slate-700 text-white border-slate-700" : "border-slate-300 text-slate-600"}`}>Tous ({orders.length})</button>
              <button onClick={() => setPayFilter("paid")} className={`px-2.5 py-1 rounded-lg border ${payFilter === "paid" ? "bg-emerald-500 text-white border-emerald-500" : "border-emerald-300 text-emerald-700"}`}>✓ Payés ({paidCount})</button>
              <button onClick={() => setPayFilter("unpaid")} className={`px-2.5 py-1 rounded-lg border ${payFilter === "unpaid" ? "bg-red-500 text-white border-red-500" : "border-red-300 text-red-700"}`}>✗ Non payés ({unpaidOrders.length})</button>
              {encaisse !== null && <span className="text-slate-600">· Encaissé : <strong>{encaisse.toFixed(2).replace(".", ",")} €</strong>{totalRecette !== null ? ` / ${totalRecette.toFixed(2).replace(".", ",")} €` : ""}</span>}
            </div>
            {!readOnly && unpaidOrders.length > 0 && (
              <button
                onClick={() => relancer()}
                disabled={relancing}
                className="mt-2 w-full text-xs font-semibold bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 rounded-lg py-1.5 disabled:opacity-50"
              >
                {relancing ? "Envoi des rappels…" : unpaidOrders.length > 1 ? `📨 Relancer les ${unpaidOrders.length} personnes qui n'ont pas payé` : "📨 Relancer la personne qui n'a pas payé"}
              </button>
            )}
            <p className="text-[12.5px] text-slate-500 mt-1.5">Coche « ✓ Payé » sur chaque commande quand tu vois le paiement dans HelloAsso (ou quand la personne paie au magasin).</p>
          </div>
        )}
      </div>

      {/* 🏬 Retrait au magasin + 📦 prévenir que les t-shirts sont arrivés */}
      <div className="mb-4 bg-emerald-50 border border-emerald-200 rounded-xl p-3">
        <p className="text-xs uppercase tracking-widest text-emerald-800 font-semibold mb-2">📦 Arrivée des t-shirts</p>
        <label className="text-[12.5px] text-slate-600 block mb-1">Magasin où les adhérents récupèrent leur t-shirt</label>
        <div className="flex gap-2 items-center">
          <input
            value={lieuInput}
            onChange={(e) => setLieuInput(e.target.value)}
            disabled={readOnly}
            maxLength={60}
            placeholder="Intersport"
            className="flex-1 min-w-0 text-sm border border-emerald-300 rounded-lg px-3 py-1.5 bg-white"
          />
          {!readOnly && (
            <button onClick={saveLieu} disabled={savingLieu || lieuInput.trim() === lieuRetrait || (!lieuInput.trim() && lieuRetrait === "Intersport")} className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-3 py-1.5 rounded-lg disabled:opacity-50">
              {savingLieu ? "..." : "Enregistrer"}
            </button>
          )}
        </div>
        {(() => {
          const aPrevenir = orders.filter((o) => o.paid && !o.arriveeNotifieeLe).length;
          const dejaPrevenus = orders.filter((o) => o.arriveeNotifieeLe).length;
          return (
            <>
              {!readOnly && (
                <button
                  onClick={() => prevenirArrivee()}
                  disabled={envoiArrivee || aPrevenir === 0}
                  className="mt-3 w-full text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg py-2 disabled:opacity-50"
                >
                  {envoiArrivee ? "Envoi des mails…" : aPrevenir > 1 ? `📦 Prévenir les ${aPrevenir} personnes qui ont payé que leur t-shirt est arrivé` : aPrevenir === 1 ? "📦 Prévenir la personne qui a payé que son t-shirt est arrivé" : "📦 Tous ceux qui ont payé ont été prévenus"}
                </button>
              )}
              <p className="text-[12.5px] text-slate-600 mt-1.5">
                Seules les commandes <strong>payées</strong> reçoivent le mail « ton t-shirt est arrivé chez {lieuRetrait} », avec leur bon de retrait. Personne n&apos;est prévenu deux fois{dejaPrevenus > 0 ? ` (${dejaPrevenus} déjà prévenu${dejaPrevenus > 1 ? "s" : ""})` : ""} : si quelqu&apos;un paie plus tard, le bouton ne prévient que lui.
              </p>
            </>
          );
        })()}
      </div>

      {/* 🙋 Demandes de changement en attente */}
      {demandesEnAttente.length > 0 && (
        <p className="mb-2 text-sm font-semibold text-amber-900 bg-amber-100 border border-amber-300 rounded-xl px-3 py-2">
          🙋 {demandesEnAttente.length === 1 ? "1 demande de changement à traiter" : `${demandesEnAttente.length} demandes de changement à traiter`} (en jaune ci-dessous)
        </p>
      )}

      {/* ➕ Ajouter une commande pour un adhérent */}
      {!readOnly && adminEmail && adminCode && (ajout ? (
        <div className="mb-3 bg-amber-50 border border-amber-300 rounded-xl p-3 space-y-3">
          <p className="text-xs uppercase tracking-widest text-amber-800 font-semibold">👕 Nouvelle commande pour un adhérent</p>
          <div>
            <ChampAdherent autoFocus noms={membresSansCommande.map((m) => m.nom)} placeholder="Tape ou choisis un prénom" value={ajout.nom} onChange={(nom) => setAjout({ ...ajout, nom })} />
            <p className="text-[12.5px] text-slate-600 mt-1">
              {membreAjout
                ? <>✓ {membreAjout.email}{membreAjout.ok ? "" : " · ⚠️ adhésion pas encore payée"}</>
                : ajout.nom.trim() ? "Choisis un adhérent dans la liste." : "Les adhérents qui ont déjà une commande ne sont pas proposés."}
            </p>
          </div>
          {membreAjout && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <label className="text-[12.5px] text-slate-600">Coupe
                  <select value={sexeAjout} disabled={!!membreAjout.sexe} onChange={(e) => setAjout({ ...ajout, sexe: e.target.value as "H" | "F" | "" })} className="mt-0.5 w-full text-sm border border-slate-300 rounded-lg px-2 py-1.5 bg-white disabled:bg-slate-100">
                    <option value="">Choisir</option>
                    <option value="H">Homme</option>
                    <option value="F">Femme</option>
                  </select>
                </label>
                <label className="text-[12.5px] text-slate-600">Taille
                  <select value={tailleAjout} onChange={(e) => setAjout({ ...ajout, taille: e.target.value })} className="mt-0.5 w-full text-sm border border-slate-300 rounded-lg px-2 py-1.5 bg-white">
                    <option value="">Choisir</option>
                    {taillesAjout.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </label>
                {couleurs.length > 0 && (
                  <label className="text-[12.5px] text-slate-600">Couleur
                    <select value={ajout.couleur} onChange={(e) => setAjout({ ...ajout, couleur: e.target.value })} className="mt-0.5 w-full text-sm border border-slate-300 rounded-lg px-2 py-1.5 bg-white">
                      <option value="">Choisir</option>
                      {couleurs.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                  </label>
                )}
                <label className="text-[12.5px] text-slate-600">Flocage (facultatif)
                  <input value={ajout.nomFloque} onChange={(e) => setAjout({ ...ajout, nomFloque: e.target.value })} maxLength={12} className="mt-0.5 w-full text-sm border border-slate-300 rounded-lg px-2 py-1.5 bg-white" />
                </label>
              </div>
              <label className="flex flex-nowrap-keep items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" checked={ajout.paid} onChange={(e) => setAjout({ ...ajout, paid: e.target.checked })} className="w-4 h-4" />
                Déjà payé{price !== null ? ` (${price} €)` : ""}
              </label>
            </>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={enregistrerAjout} disabled={!ajoutPret || savingAjout} className="text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white px-3 py-2 rounded-lg disabled:opacity-50">
              {savingAjout ? "Ajout…" : "Ajouter la commande"}
            </button>
            <button onClick={() => setAjout(null)} className="text-xs text-slate-600 border border-slate-300 bg-white px-3 py-2 rounded-lg">Annuler</button>
            <span className="text-[12.5px] text-slate-500">Aucun mail n&apos;est envoyé.</span>
          </div>
        </div>
      ) : (
        <button onClick={() => setAjout(COMMANDE_VIDE)} className="mb-3 w-full text-sm font-semibold bg-amber-500 hover:bg-amber-600 text-white rounded-xl py-2.5 flex flex-nowrap-keep items-center justify-center gap-1.5">
          <Plus className="w-4 h-4" /> Ajouter une commande pour un adhérent
        </button>
      ))}

      {/* Liste des commandes */}
      {orders.length === 0 ? (
        <p className="text-sm text-slate-400 italic text-center py-6">Aucune commande pour le moment.</p>
      ) : (
        <ul className="space-y-2">
          {shownOrders.map((o) => (
            <li key={o.id} data-ligne={o.id} className={`bg-white border rounded-xl p-3 flex items-center gap-3 flex-wrap ${o.demande?.statut === "en_attente" ? "border-amber-400 ring-2 ring-amber-200" : o.paid ? "border-emerald-200" : "border-slate-200"}`}>
              <div className="w-9 h-9 rounded-lg bg-amber-100 flex items-center justify-center shrink-0 font-mono text-sm font-bold text-amber-800">
                {o.taille}
              </div>
              {/* Téléphone : le nom garde toute la ligne, les boutons passent dessous (sinon il s'écrit lettre par lettre) */}
              <div className="grow basis-[calc(100%-3rem)] sm:basis-0 min-w-0">
                <p className="text-sm font-semibold text-slate-800">
                  {o.prenom} {o.nom}
                  {o.sexe === "H" && <span className="ml-2 text-[12.5px] font-semibold text-blue-700 bg-blue-50 px-1.5 py-0.5 rounded">👕 Homme</span>}
                  {o.sexe === "F" && <span className="ml-2 text-[12.5px] font-semibold text-pink-700 bg-pink-50 px-1.5 py-0.5 rounded">👚 Femme</span>}
                  {!o.sexe && <span className="ml-2 text-[12.5px] font-semibold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded" title="Sexe non renseigné">H/F ?</span>}
                  {o.couleur && <span className="ml-2 text-[12.5px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">🎨 {o.couleur}</span>}
                </p>
                <p className="text-xs text-slate-500">
                  {o.nomFloque ? <>Floqué : <strong>&quot;{o.nomFloque}&quot;</strong> · </> : null}
                  {new Date(o.createdAt).toLocaleDateString("fr-FR")}
                  {o.relances && o.relances.length > 0 && (
                    <> · relancé {o.relances.length}× (dernier le {new Date(o.relances[o.relances.length - 1]).toLocaleDateString("fr-FR")})</>
                  )}
                  {o.arriveeNotifieeLe && <> · <span className="text-emerald-700 font-semibold">📦 prévenu le {new Date(o.arriveeNotifieeLe).toLocaleDateString("fr-FR")}</span></>}
                </p>
              </div>
              {/* 💳 Payé / non payé (clic pour changer) */}
              <button
                onClick={() => togglePaid(o.id, !o.paid)}
                disabled={readOnly || busyOrder === o.id}
                className={`text-xs font-semibold px-2.5 py-1 rounded-lg border shrink-0 disabled:opacity-60 ${o.paid ? "bg-emerald-500 border-emerald-500 text-white" : "bg-red-50 border-red-300 text-red-700"}`}
                title={o.paid ? `Payé${o.paidVia === "helloasso" ? " sur HelloAsso (automatique)" : ""}${o.paidAt ? " le " + new Date(o.paidAt).toLocaleDateString("fr-FR") : ""} — cliquer pour annuler` : "Non payé — cliquer quand le paiement est reçu"}
              >
                {busyOrder === o.id ? "…" : o.paid ? "✓ Payé" : "✗ Non payé"}
              </button>
              {!readOnly && !o.paid && (
                <button
                  onClick={() => relancer([o.id])}
                  disabled={relancing}
                  className="text-xs text-blue-700 border border-blue-200 hover:bg-blue-50 px-2 py-1 rounded-lg shrink-0 disabled:opacity-50"
                  title="Envoyer un rappel de paiement à cette personne"
                >
                  📨 Relancer
                </button>
              )}
              {!readOnly && (
                <button
                  onClick={() => (edition?.id === o.id ? setEdition(null) : ouvrirEdition(o))}
                  className="text-xs text-slate-700 border border-slate-300 hover:bg-slate-50 px-2 py-1 rounded-lg shrink-0"
                  title="Changer la taille, la couleur ou le flocage"
                >
                  ✏️ Modifier
                </button>
              )}
              {!readOnly && (
                <button
                  onClick={() => handleDelete(o.id)}
                  className="text-red-400 hover:text-red-600 p-1.5 rounded shrink-0"
                  title="Supprimer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
              {/* 🙋 Demande de l'adhérent */}
              {o.demande && (o.demande.statut === "en_attente" || edition?.id === o.id) && (
                <div className={`basis-full text-xs rounded-lg px-3 py-2 ${o.demande.statut === "en_attente" ? "bg-amber-50 border border-amber-300 text-amber-900" : "bg-slate-50 border border-slate-200 text-slate-600"}`}>
                  <strong>🙋 Demande du {new Date(o.demande.le).toLocaleDateString("fr-FR")} :</strong> « {o.demande.texte} »
                  {o.demande.statut === "en_attente" && !readOnly && edition?.id !== o.id && (
                    <button onClick={() => ouvrirEdition(o)} className="ml-2 font-semibold underline">Répondre</button>
                  )}
                  {o.demande.statut !== "en_attente" && <> · {o.demande.statut === "acceptee" ? "acceptée" : "refusée"}{o.demande.reponse ? ` : « ${o.demande.reponse} »` : ""}</>}
                </div>
              )}
              {/* ✏️ Formulaire de modification (le bureau peut modifier même une commande payée) */}
              {edition?.id === o.id && !readOnly && (
                <div className="basis-full bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <label className="text-[12.5px] text-slate-600">Taille
                      <select value={edition.taille} onChange={(e) => setEdition({ ...edition, taille: e.target.value })} className="mt-0.5 w-full text-sm border border-slate-300 rounded-lg px-2 py-1 bg-white">
                        {TAILLES.map((t) => <option key={t} value={t}>{t}</option>)}
                      </select>
                    </label>
                    <label className="text-[12.5px] text-slate-600">Coupe
                      <select value={edition.sexe} onChange={(e) => setEdition({ ...edition, sexe: e.target.value as "H" | "F" | "" })} className="mt-0.5 w-full text-sm border border-slate-300 rounded-lg px-2 py-1 bg-white">
                        {!edition.sexe && <option value="">?</option>}
                        <option value="H">Homme</option>
                        <option value="F">Femme</option>
                      </select>
                    </label>
                    <label className="text-[12.5px] text-slate-600">Couleur
                      {couleurs.length > 0 ? (
                        <select value={edition.couleur} onChange={(e) => setEdition({ ...edition, couleur: e.target.value })} className="mt-0.5 w-full text-sm border border-slate-300 rounded-lg px-2 py-1 bg-white">
                          <option value="">Aucune</option>
                          {(edition.couleur && !couleurs.includes(edition.couleur) ? [...couleurs, edition.couleur] : couleurs).map((c) => <option key={c} value={c}>{c}</option>)}
                        </select>
                      ) : (
                        <input value={edition.couleur} onChange={(e) => setEdition({ ...edition, couleur: e.target.value })} maxLength={40} className="mt-0.5 w-full text-sm border border-slate-300 rounded-lg px-2 py-1 bg-white" />
                      )}
                    </label>
                    <label className="text-[12.5px] text-slate-600">Flocage
                      <input value={edition.nomFloque} onChange={(e) => setEdition({ ...edition, nomFloque: e.target.value })} maxLength={12} className="mt-0.5 w-full text-sm border border-slate-300 rounded-lg px-2 py-1 bg-white" />
                    </label>
                  </div>
                  {o.demande?.statut === "en_attente" && (
                    <label className="block text-[12.5px] text-slate-600">Réponse affichée à l&apos;adhérent dans son espace
                      <textarea value={edition.reponse} onChange={(e) => setEdition({ ...edition, reponse: e.target.value })} maxLength={500} rows={2} className="mt-0.5 w-full text-sm border border-slate-300 rounded-lg px-2 py-1 bg-white" />
                    </label>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button onClick={() => enregistrerEdition()} disabled={savingEdition} className="text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 rounded-lg disabled:opacity-50">
                      {savingEdition ? "..." : o.demande?.statut === "en_attente" ? "✓ Enregistrer et accepter la demande" : "Enregistrer"}
                    </button>
                    {o.demande?.statut === "en_attente" && (
                      <button
                        onClick={() => {
                          const reponse = edition.reponse && edition.reponse !== "C'est fait, ta commande a été modifiée." ? edition.reponse : "Désolé, la commande est déjà passée chez le fournisseur, on ne peut plus la changer.";
                          setEdition({ ...edition, reponse });
                          if (confirm(`Refuser la demande avec cette réponse ?\n\n« ${reponse} »\n\n(La commande ne change pas.)`)) {
                            setSavingEdition(true);
                            adminTshirtModifier(adminEmail!, adminCode!, o.id, { statut: "refusee", reponse }).then(async (r) => {
                              setSavingEdition(false);
                              if (!r.ok) { alert("Erreur : " + (r.reason || "inconnue")); return; }
                              setEdition(null);
                              if (onRefresh) await onRefresh();
                            });
                          }
                        }}
                        disabled={savingEdition}
                        className="text-xs font-semibold border border-red-300 text-red-700 hover:bg-red-50 px-3 py-1.5 rounded-lg disabled:opacity-50"
                      >
                        Refuser (commande déjà passée)
                      </button>
                    )}
                    <button onClick={() => setEdition(null)} className="text-xs text-slate-600 border border-slate-300 px-3 py-1.5 rounded-lg">Annuler</button>
                  </div>
                  <p className="text-[12.5px] text-slate-500">Aucun mail n&apos;est envoyé : l&apos;adhérent voit la réponse dans son espace, et le changement est noté dans le journal.</p>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

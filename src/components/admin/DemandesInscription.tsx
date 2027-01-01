"use client";

import { useState } from "react";
import { Bell, Check, Trash2, UserPlus, X } from "lucide-react";
import { DB, DemandeInscription, getEffectivePrix, remiseSaison, Membre } from "@/lib/types";
import { adminFactureFile, adminInscriptionDecision, adminPrevenirReouverture } from "@/lib/db";

type Acces = { db: DB; onRefresh: () => Promise<void>; adminEmail?: string; adminCode?: string; readOnly?: boolean };
const jourFr = (s?: string) => (s ? new Date(s).toLocaleDateString("fr-FR") : "?");

/** 🚪 Demandes d'inscription des personnes que le club ne connaît pas encore : accepter ou refuser (une carte par adresse mail) */
export function DemandesInscription({ db, onRefresh, adminEmail, adminCode, readOnly }: Acces) {
  const [refus, setRefus] = useState<string | null>(null); // adresse de la demande en train d'être refusée
  const [message, setMessage] = useState("");
  const [prevenir, setPrevenir] = useState(true);
  const [enCours, setEnCours] = useState(false);
  const demandes = db.demandesInscription ?? [];
  if (demandes.length === 0) return null;
  const groupes = [...new Set(demandes.map((x) => x.email.toLowerCase()))].map((email) => demandes.filter((x) => x.email.toLowerCase() === email));
  const prix = getEffectivePrix(db);

  async function repondre(g: DemandeInscription[], accepter: boolean) {
    if (!adminEmail || !adminCode) { alert("Reconnecte-toi à l'admin pour répondre à cette demande."); return; }
    const noms = g.map((x) => x.nom).join(" et ");
    const payee = g.some((x) => x.paiement);
    if (accepter && !confirm(`Accepter ${noms} ?\n\n${payee ? "C'est déjà payé : l'adhésion sera validée tout de suite." : `Un mail part à ${g[0].email} avec ${g[0].paymentMethod === "virement" ? "le RIB du club" : "le lien pour payer"}.`}`)) return;
    setEnCours(true);
    const r = await adminInscriptionDecision(adminEmail, adminCode, g.map((x) => x.id), accepter, { notify: prevenir, message: message.trim() });
    setEnCours(false);
    if (!r.ok) { alert(r.reason || "Erreur, réessaie."); return; }
    setRefus(null);
    setMessage("");
    await onRefresh();
    if (r.dejaInscrit) alert(`${noms} était déjà dans la liste des adhérents : la demande est retirée.`);
    else if (!r.mailEnvoye && (accepter || prevenir)) alert("C'est enregistré, mais le mail n'a pas pu partir. Préviens la personne toi-même.");
  }
  async function voirJustificatif(x: DemandeInscription) {
    if (!x.justificatif || !adminEmail || !adminCode) return;
    const r = await adminFactureFile(adminEmail, adminCode, "url", x.justificatif.path, "justificatifs");
    if (r.ok && r.url) window.open(r.url, "_blank");
    else alert("Impossible d'ouvrir le justificatif : " + (r.reason || "erreur"));
  }

  return (
    <section className="mb-4 rounded-xl border-2 border-[#C62828] bg-red-50/60 p-3" aria-labelledby="titre-demandes">
      <h3 id="titre-demandes" className="font-bold text-red-900 flex flex-nowrap-keep items-center gap-2"><UserPlus className="w-5 h-5" aria-hidden="true" /> {demandes.length} demande{demandes.length > 1 ? "s" : ""} d&apos;inscription</h3>
      <p className="text-sm text-slate-600 mb-3">Le club ne connaît pas encore {demandes.length > 1 ? "ces personnes" : "cette personne"}. Rien n&apos;est à payer tant que tu n&apos;as pas répondu.</p>
      <ul className="space-y-3">
        {groupes.map((g) => {
          const email = g[0].email;
          const paiement = g.find((x) => x.paiement)?.paiement;
          return (
            <li key={email} data-ligne={g.map((x) => x.id).join(" ")} className="bg-white rounded-xl border border-trait p-3">
              {g.map((x) => (
                <div key={x.id} className="mb-1.5">
                  <p className="font-bold text-encre">
                    {x.nom}
                    {x.dejaVenu && <span className="block w-fit text-xs font-semibold text-emerald-800 bg-emerald-100 rounded px-1.5 py-0.5">Déjà venu, saison {x.dejaVenu}</span>}
                  </p>
                  <p className="text-sm text-slate-600">
                    {x.type === "Etudiant" ? `Étudiant, ${prix.Etudiant} €` : remiseSaison(db, x as unknown as Membre)?.statut === "demandee" ? "Adulte, demande le tarif réduit" : `Adulte, ${prix.Adulte} €`}
                    {x.type === "Etudiant" && (x.justificatif
                      ? <button onClick={() => voirJustificatif(x)} className="ml-2 underline underline-offset-4 text-fort">Voir le justificatif</button>
                      : <span className="ml-2 text-red-700">justificatif manquant</span>)}
                  </p>
                </div>
              ))}
              <p className="text-sm text-slate-600 break-words"><a href={`mailto:${email}`} className="underline underline-offset-4">{email}</a>, <a href={`tel:${g[0].tel}`} className="underline underline-offset-4 whitespace-nowrap">{g[0].tel}</a></p>
              <p className="text-sm text-slate-500">Demandé le {jourFr(g[0].demandeLe)}, paiement {g[0].paymentMethod === "virement" ? "par virement" : "en ligne"}</p>
              {paiement && <p className="mt-2 text-sm font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">Déjà payé le {jourFr(paiement.le)}{paiement.montant ? ` (${paiement.montant} €)` : ""}. Si tu refuses, rembourse dans HelloAsso.</p>}
              {!readOnly && (refus === email ? (
                <div className="mt-3 border-t border-clair pt-3">
                  <label className="block text-sm font-semibold text-slate-700" htmlFor={`refus-${g[0].id}`}>Un mot pour expliquer (facultatif)</label>
                  <textarea id={`refus-${g[0].id}`} className="input w-full mt-1 min-h-[70px]" maxLength={1000} placeholder="Ex : le club est complet cette saison." value={message} onChange={(e) => setMessage(e.target.value)} disabled={!prevenir} />
                  <label className="mt-2 flex flex-nowrap-keep items-center gap-2 text-sm text-slate-700"><input type="checkbox" className="w-5 h-5" checked={prevenir} onChange={(e) => setPrevenir(e.target.checked)} /> Prévenir par mail</label>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button disabled={enCours} onClick={() => repondre(g, false)} className="btn-danger !text-sm disabled:opacity-50">{enCours ? "Envoi…" : "Confirmer le refus"}</button>
                    <button disabled={enCours} onClick={() => setRefus(null)} className="btn-ghost !text-sm">Annuler</button>
                  </div>
                </div>
              ) : (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button disabled={enCours} onClick={() => repondre(g, true)} className="min-h-[44px] rounded-xl bg-[#157A55] hover:bg-[#0F6144] text-white font-bold flex flex-nowrap-keep items-center justify-center gap-2 disabled:opacity-50"><Check className="w-4 h-4" aria-hidden="true" /> Accepter</button>
                  <button disabled={enCours} onClick={() => { setRefus(email); setMessage(""); setPrevenir(true); }} className="min-h-[44px] rounded-xl bg-white border-2 border-[#C62828] text-[#C62828] hover:bg-red-50 font-bold flex flex-nowrap-keep items-center justify-center gap-2 disabled:opacity-50"><X className="w-4 h-4" aria-hidden="true" /> Refuser</button>
                </div>
              ))}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** 🚪 Réglages : qui peut s'inscrire sans attendre, et qui veut être prévenu de la réouverture */
export function AccesInscriptions({ db, onPersist, onRefresh, adminEmail, adminCode, readOnly, peutInviter }: Acces & { onPersist: (db: DB) => Promise<void>; peutInviter: boolean }) {
  const [prenom, setPrenom] = useState("");
  const [nom, setNom] = useState("");
  const [enCours, setEnCours] = useState(false);
  const verif = db.validationInscriptions !== false;
  const invites = db.invitesInscription ?? [];
  const attente = db.attenteReouverture ?? [];

  async function ajouter(e: React.FormEvent) {
    e.preventDefault();
    const complet = `${prenom.trim()} ${nom.trim()}`.trim();
    if (!prenom.trim() || !nom.trim()) return;
    await onPersist({ ...db, invitesInscription: [...invites, { id: crypto.randomUUID(), nom: complet, ajouteLe: new Date().toISOString() }] });
    setPrenom("");
    setNom("");
  }

  return (
    <div className="mt-6 pt-5 border-t border-slate-200 space-y-5">
      <div>
        <h4 className="font-bold text-encre">Qui peut s&apos;inscrire ?</h4>
        <label className="mt-2 grid grid-cols-[auto_1fr] gap-3 cursor-pointer">
          <input type="checkbox" className="mt-1 w-5 h-5 shrink-0" checked={verif} disabled={readOnly} onChange={(e) => onPersist({ ...db, validationInscriptions: e.target.checked })} />
          <span className="text-sm text-slate-700"><b>Vérifier les nouveaux avant qu&apos;ils paient</b><br />
            {verif ? "Un adhérent qui renouvelle paie directement. Une personne inconnue envoie une demande : tu l'acceptes ou tu la refuses." : "Désactivé : tout le monde peut s'inscrire et payer directement."}</span>
        </label>
      </div>

      {verif && (
        <div>
          <h4 className="font-bold text-encre">Personnes attendues</h4>
          <p className="text-sm text-slate-600">Note ici ceux que tu connais déjà : ils s&apos;inscrivent et paient sans attendre ta réponse. Il faut écrire le prénom et le nom comme eux (accents et majuscules sans importance).</p>
          {!readOnly && peutInviter && (
            <form onSubmit={ajouter} className="mt-2 grid grid-cols-2 sm:grid-cols-[1fr_1fr_auto] gap-2">
              <input className="input" aria-label="Prénom" placeholder="Prénom" value={prenom} onChange={(e) => setPrenom(e.target.value)} required />
              <input className="input" aria-label="Nom" placeholder="Nom" value={nom} onChange={(e) => setNom(e.target.value)} required />
              <button className="btn-primary col-span-2 sm:col-span-1">Ajouter</button>
            </form>
          )}
          {invites.length > 0 && (
            <ul className="mt-2 divide-y divide-clair bg-white rounded-xl border border-trait">
              {invites.map((x) => (
                <li key={x.id} className="px-3 py-1.5 flex items-center justify-between gap-2 text-sm text-slate-800">
                  {x.nom}
                  {!readOnly && peutInviter && <button onClick={() => onPersist({ ...db, invitesInscription: invites.filter((y) => y.id !== x.id) })} className="p-2 text-slate-500 hover:text-red-700" aria-label={`Retirer ${x.nom}`}><Trash2 className="w-4 h-4" /></button>}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {attente.length > 0 && (
        <div data-ligne="reouverture" className="rounded-xl border border-trait bg-white p-3">
          <h4 className="font-bold text-encre"><Bell className="inline w-4 h-4 mr-1 -mt-0.5 text-fort" aria-hidden="true" /> {attente.length} personne{attente.length > 1 ? "s attendent" : " attend"} la réouverture</h4>
          <ul className="mt-1 text-sm text-slate-700">
            {attente.map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-2">
                <span className="break-all">{x.email}</span>
                {!readOnly && adminEmail && adminCode && <button className="p-2 text-slate-500 hover:text-red-700" aria-label={`Retirer ${x.email}`} onClick={async () => {
                  if (!confirm(`Retirer ${x.email} de la liste ?`)) return;
                  const r = await adminPrevenirReouverture(adminEmail, adminCode, "retirer", x.id);
                  if (!r.ok) alert(r.reason || "Erreur, réessaie.");
                  await onRefresh();
                }}><Trash2 className="w-4 h-4" /></button>}
              </li>
            ))}
          </ul>
          {!readOnly && (db.insc_open
            ? <button disabled={enCours} className="btn-primary mt-2 w-full disabled:opacity-50" onClick={async () => { setEnCours(true); await prevenirLaListe({ db, onRefresh, adminEmail, adminCode }); setEnCours(false); }}>{enCours ? "Envoi…" : "Leur envoyer le mail de réouverture"}</button>
            : <p className="mt-2 text-sm text-slate-500">Quand tu ouvriras les inscriptions, le site te proposera de les prévenir.</p>)}
        </div>
      )}
    </div>
  );
}

/** 📬 Mail « les inscriptions sont rouvertes » à ceux qui l'ont demandé (toujours après confirmation) */
export async function prevenirLaListe({ db, onRefresh, adminEmail, adminCode }: Acces) {
  const n = db.attenteReouverture?.length ?? 0;
  if (n === 0 || !adminEmail || !adminCode) return;
  if (!confirm(`Envoyer un mail ${n > 1 ? `aux ${n} personnes qui ont` : "à la personne qui a"} demandé à être prévenue${n > 1 ? "s" : ""} de la réouverture ?`)) return;
  let envoyes = 0;
  for (let reste = n, tour = 0; reste > 0 && tour < 20; tour++) {
    const r = await adminPrevenirReouverture(adminEmail, adminCode, "envoyer");
    if (!r.ok) { alert(r.reason || "Erreur, réessaie."); break; }
    envoyes += r.envoyes ?? 0;
    reste = r.reste ?? 0;
    if (!r.envoyes) break; // plus rien ne part : inutile d'insister
  }
  await onRefresh();
  alert(`${envoyes} mail${envoyes > 1 ? "s" : ""} envoyé${envoyes > 1 ? "s" : ""}${envoyes < n ? `, ${n - envoyes} pas encore : réessaie plus tard, dans « Qui peut s'inscrire »` : ""}.`);
}

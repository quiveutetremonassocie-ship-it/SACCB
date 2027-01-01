"use client";

import { useState } from "react";
import { Pencil, Trash2, Users, Plus } from "lucide-react";
import { DB, binomeCourt, confirmerBinome, joueursCourts, nomJoueurSaisi, nomsCourtsUniques, resultatSaisi } from "@/lib/types";
import ChampAdherent from "../ChampAdherent";

export default function InscriptionsAdmin({
  db,
  onPersist,
  onEditBin,
  readOnly,
}: {
  db: DB;
  onPersist: (db: DB) => Promise<void>;
  onEditBin: (b: { id: string; joueurs: string }) => void;
  readOnly?: boolean;
}) {
  const [addingFor, setAddingFor] = useState<string | null>(null);
  const [p1, setP1] = useState("");
  const [p2, setP2] = useState("");
  const nomsMembres = (db.membres ?? []).map((m) => m.nom);
  const courts = nomsCourtsUniques(nomsMembres);

  async function del(id: string) {
    const i = db.inscrits_tournoi.find((x) => x.id === id);
    if (!i || !confirm(`Retirer ${i.joueurs} de ce tournoi ?\n\nLes deux joueurs ne sont pas prévenus par mail.`)) return;
    const next = { ...db, inscrits_tournoi: db.inscrits_tournoi.filter((i) => i.id !== id) };
    await onPersist(next);
  }

  async function setResultat(id: string, saisie: string) {
    const resultat = resultatSaisi(saisie);
    if (resultat === undefined || resultat === (db.inscrits_tournoi.find((i) => i.id === id)?.resultat || null)) return;
    const next = {
      ...db,
      inscrits_tournoi: db.inscrits_tournoi.map((i) =>
        i.id === id ? { ...i, resultat } : i
      ),
    };
    await onPersist(next);
  }

  async function addBinome(tournoiId: string) {
    if (!p1.trim() || !p2.trim()) {
      alert("Les deux noms sont requis.");
      return;
    }
    const j1 = nomJoueurSaisi(p1, nomsMembres) ?? "", j2 = nomJoueurSaisi(p2, nomsMembres) ?? "";
    if (!confirmerBinome(db.inscrits_tournoi, tournoiId, [j1, j2])) return;
    const newInscrit = {
      id: Date.now().toString(),
      tournoiId,
      joueurs: `${j1} / ${j2}`,
    };
    const next = {
      ...db,
      inscrits_tournoi: [...db.inscrits_tournoi, newInscrit],
    };
    await onPersist(next);
    setP1("");
    setP2("");
    setAddingFor(null);
  }

  return (
    <div className="glass p-4 md:p-6">
      <div className="flex flex-nowrap-keep items-center gap-3 mb-5">
        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-purple-500 to-pink-500 flex items-center justify-center shrink-0">
          <Users className="w-5 h-5 text-white" />
        </div>
        <h3 className="font-display text-2xl tracking-wider text-slate-800">Inscriptions tournois</h3>
      </div>
      {(db.config_tournois || []).map((t) => {
        const inscrits = db.inscrits_tournoi.filter((i) => i.tournoiId === t.id);
        const attente = (db.attenteTournois ?? []).filter((e) => e.tournoiId === t.id);
        const cherchent = (db.cherchePartenaire ?? []).filter((c) => c.tournoiId === t.id);
        return (
          <div key={t.id} data-ligne={t.id} className="mb-5">
            <div className="flex items-center justify-between mb-2">
              <p className="bg-blue-100 text-blue-700 px-3 py-2 rounded-xl font-semibold flex-1 mr-2">
                {t.name}
                <span className="ml-2 font-normal text-blue-500 text-xs">({inscrits.length} binôme{inscrits.length > 1 ? "s" : ""})</span>
              </p>
              {!readOnly && (
                <button
                  onClick={() => {
                    setAddingFor(addingFor === t.id ? null : t.id);
                    setP1("");
                    setP2("");
                  }}
                  className="btn-primary !px-3 !py-1.5 !text-xs shrink-0"
                  title="Ajouter un binôme"
                >
                  <Plus className="w-3.5 h-3.5" /> Ajouter
                </button>
              )}
            </div>

            {/* Formulaire d'ajout manuel */}
            {addingFor === t.id && (
              <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 mb-2 space-y-2">
                <p className="text-xs text-blue-600 font-semibold uppercase tracking-widest">Ajouter un binôme manuellement</p>
                <div className="grid grid-cols-2 gap-2 items-start">
                  <ChampAdherent noms={nomsMembres} placeholder="Joueur 1" value={p1} onChange={setP1} />
                  <ChampAdherent noms={nomsMembres} placeholder="Joueur 2" value={p2} onChange={setP2} />
                </div>
                <p className="text-[12.5px] text-slate-500">Tape le prénom ou le nom, puis choisis dans la liste.</p>
                <div className="flex gap-2">
                  <button onClick={() => addBinome(t.id)} className="btn-primary !px-3 !py-1.5 !text-xs flex-1">
                    <Plus className="w-3 h-3" /> Enregistrer
                  </button>
                  <button onClick={() => setAddingFor(null)} className="btn-ghost !px-3 !py-1.5 !text-xs">
                    Annuler
                  </button>
                </div>
              </div>
            )}

            {inscrits.length === 0 ? (
              <p className="text-slate-400 text-sm px-1">Aucun binôme inscrit.</p>
            ) : (
              <div className="space-y-1">
                {inscrits.map((i) => (
                  <div
                    key={i.id} data-ligne={i.id}
                    className="bg-slate-50 rounded-xl px-3 py-2"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-slate-700 text-sm font-medium">{binomeCourt(i.joueurs, courts)}</span>
                      {!readOnly && (
                        <div className="flex gap-1">
                          <button title="Modifier ce binôme"
                            onClick={() => onEditBin({ id: i.id, joueurs: i.joueurs })}
                            className="btn-primary !px-2 !py-1 !text-xs"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button title="Supprimer ce binôme" onClick={() => del(i.id)} className="btn-danger !px-2 !py-1 !text-xs">
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-xs text-slate-400 shrink-0">Résultat :</span>
                      <input
                        className="input !text-xs !py-0.5 !px-2 flex-1"
                        placeholder='ex: 3/25 (3ème sur 25)'
                        defaultValue={i.resultat || ""}
                        onBlur={(e) => setResultat(i.id, e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                      />
                    </div>
                  </div>
                ))}
              </div>
            )}
            {/* ⏳ Liste d'attente et 🤝 partenaires : remplies par les adhérents, à jour toutes seules */}
            {attente.length > 0 && (
              <div className="mt-2 px-1 text-sm text-slate-700">
                <p className="font-semibold">Liste d&apos;attente</p>
                <ol className="list-decimal pl-5">
                  {attente.map((e) => (
                    <li key={e.id} data-ligne={e.id}>{binomeCourt(e.joueurs, courts)}{e.jusqua && <span className="text-emerald-700"> : prévenus, place gardée jusqu&apos;au {new Date(e.jusqua).toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "numeric" })}</span>}</li>
                  ))}
                </ol>
                <p className="text-xs text-slate-500 mt-1">Si tu retires un binôme inscrit, le premier de cette liste reçoit un mail tout seul.</p>
              </div>
            )}
            {cherchent.length > 0 && (
              <div className="mt-2 px-1 text-sm text-slate-700">
                <p className="font-semibold">Cherchent un partenaire</p>
                <ul>{cherchent.map((c) => <li key={c.id}>{courts.get(c.nom.trim()) ?? joueursCourts(c.nom)} ({c.contact}){c.mot ? ` : ${c.mot}` : ""}</li>)}</ul>
              </div>
            )}
          </div>
        );
      })}
      {(!db.config_tournois || db.config_tournois.length === 0) && (
        <p className="text-slate-400 text-sm">Aucun tournoi configuré.</p>
      )}
    </div>
  );
}

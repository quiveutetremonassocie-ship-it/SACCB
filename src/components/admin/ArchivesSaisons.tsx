"use client";
// 🗂️ Archives des saisons précédentes. Le même composant sert :
// - dans chaque onglet de l'admin (T-shirts, Tournois, Comptabilité…) avec seulement la partie qui le concerne ;
// - dans l'onglet « Archives », avec tout, saison par saison.
// Lecture seule : rien n'est modifié ici (les documents se téléchargent).
import { Archive, ChevronDown } from "lucide-react";
import type { DB, SeasonArchive } from "@/lib/types";
import { joueursCourts, lireResultat } from "@/lib/types";
import { archivesTriees, dateISO } from "@/lib/archivesSaison";
import { dbDeSaison, ouvrirQuestionsAg, ouvrirBilanFinancier, telechargerCommandeTshirts, telechargerTableurAdherents } from "@/lib/pdfAdmin";
import { adminFactureFile } from "@/lib/db";
import { BoutonTelecharger, type BoutonDocument } from "./DocumentsPdf";
import { premierDuMois } from "@/lib/premierDuMois";

export type PartieArchive = "adherents" | "depenses" | "tournois" | "interclubs" | "tshirts" | "ag" | "comptesRendus" | "agenda";
export const TOUTES_PARTIES: PartieArchive[] = ["adherents", "depenses", "tournois", "interclubs", "tshirts", "ag", "comptesRendus", "agenda"];

/** Droit de l'admin nécessaire pour voir chaque partie (même règle que les onglets) */
const DROIT: Record<PartieArchive, string> = {
  adherents: "membres", depenses: "comptabilite", tournois: "tournois", interclubs: "tournois",
  tshirts: "engagement", ag: "engagement", comptesRendus: "engagement", agenda: "actualites",
};

const TITRE: Record<PartieArchive, string> = {
  adherents: "Adhérents", depenses: "Dépenses", tournois: "Tournois du club", interclubs: "Tournois inter-clubs",
  tshirts: "Commandes de t-shirts", ag: "Sondages et questions de l'AG", comptesRendus: "Comptes-rendus", agenda: "Agenda",
};

/** Mots du résumé « Gardé : … » sous chaque saison */
const RESUME: Record<PartieArchive, string> = {
  adherents: "adhérents", depenses: "dépenses", tournois: "tournois", interclubs: "inter-clubs",
  tshirts: "t-shirts", ag: "sondages et AG", comptesRendus: "comptes-rendus", agenda: "agenda",
};

/** Unité comptée dans le résumé d'un onglet (« 5 commandes ») */
const UNITE: Record<PartieArchive, [string, string]> = {
  adherents: ["adhérent", "adhérents"], depenses: ["dépense", "dépenses"], tournois: ["tournoi", "tournois"], interclubs: ["inter-clubs", "inter-clubs"],
  tshirts: ["commande", "commandes"], ag: ["sondage ou question", "sondages et questions"], comptesRendus: ["compte-rendu", "comptes-rendus"], agenda: ["événement", "événements"],
};

const pl = (n: number, un: string, plusieurs: string) => `${n} ${n > 1 ? plusieurs : un}`;
const euros = (n: number) => `${n.toLocaleString("fr-FR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} €`;
const dateFr = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(iso.length === 10 ? iso + "T12:00:00" : iso);
  return isNaN(d.getTime()) ? iso : premierDuMois(d.toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }));
};

/** Nombre d'éléments gardés pour une partie (0 = rien à montrer) */
export function nbArchive(a: SeasonArchive, p: PartieArchive): number {
  switch (p) {
    case "adherents": return (a.adherents ?? []).length;
    case "depenses": return (a.factures ?? []).length + (a.recettes ?? []).length;
    case "tournois": return (a.config_tournois ?? []).length;
    case "interclubs": return (a.interclubs ?? []).length;
    case "tshirts": return (a.tshirtOrders ?? []).length;
    case "ag": return (a.agItems ?? []).length + (a.polls ?? []).length;
    case "comptesRendus": return (a.reunionReports ?? []).length;
    case "agenda": return (a.agendaEvents ?? []).length;
  }
}

function Boutons({ liste }: { liste: BoutonDocument[] }) {
  if (liste.length === 0) return null;
  return <div className="flex flex-wrap gap-2 mt-3">{liste.map((b, i) => <BoutonTelecharger key={i} b={b} />)}</div>;
}

type Acces = { adminEmail?: string; adminCode?: string; peutVoir: (section: string) => boolean };

/** Ouvre un justificatif de dépense (stockage privé, lien valable 10 minutes) */
async function ouvrirJustificatif(acces: Acces, path: string) {
  if (!acces.adminEmail || !acces.adminCode) return;
  const fenetre = window.open("", "_blank"); // ouverte tout de suite (sinon bloquée sur iPhone)
  const r = await adminFactureFile(acces.adminEmail, acces.adminCode, "url", path);
  if (r.ok && r.url) { if (fenetre) fenetre.location.href = r.url; else window.open(r.url, "_blank"); }
  else { fenetre?.close(); alert("Impossible d'ouvrir le fichier : " + (r.reason || "erreur")); }
}

function Partie({ db, a, p, onEmargement, acces }: { db: DB; a: SeasonArchive; p: PartieArchive; onEmargement?: (d: DB) => void; acces: Acces }) {
  const d = () => dbDeSaison(db, a);
  const ligne = "flex flex-wrap justify-between gap-x-4 gap-y-0.5 py-1.5 border-b border-[#E3EBF1] last:border-0 text-sm";

  if (p === "adherents") {
    const l = a.adherents ?? [];
    const payes = l.filter((x) => x.ok);
    const total = payes.reduce((s, x) => s + (x.montant ?? 0), 0);
    return (
      <>
        <p className="text-sm text-slate-700">
          {pl(payes.length, "adhérent à jour", "adhérents à jour")} sur {l.length}{total > 0 ? ` — ${euros(total)} de cotisations` : ""}
          {a.prix ? ` (tarifs : adulte ${euros(a.prix.Adulte)}, étudiant ${euros(a.prix.Etudiant)})` : ""}
        </p>
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-semibold text-[#007DB0]">Voir la liste</summary>
          <ul className="mt-1">
            {[...l].sort((x, y) => x.nom.localeCompare(y.nom, "fr")).map((x, i) => (
              <li key={i} className={ligne}>
                <span>{x.nom} <span className="text-slate-500">({x.type === "Etudiant" ? "étudiant" : "adulte"})</span></span>
                <span className={x.ok ? "text-[#157A55] font-semibold" : "text-slate-500"}>{x.ok ? `payé${typeof x.montant === "number" ? ` ${euros(x.montant)}` : ""}` : "non payé"}</span>
              </li>
            ))}
          </ul>
        </details>
        <Boutons liste={[
          ...(onEmargement && l.length ? [{ libelle: "Feuille d'émargement", action: () => onEmargement(d()) }] : []),
          ...(l.length ? [{ libelle: "Liste (PDF)", action: () => telechargerTableurAdherents(d().membres, `${a.y1}-${a.y2}`) }] : []),
          ...(acces.peutVoir("saison") ? [{ libelle: "Rapport d'AG (PDF)", action: async () => {
            const { telechargerRapportAg } = await import("@/lib/rapportAg");
            await telechargerRapportAg(d(), { tournois: true, palmares: true, finances: true, detailDepenses: false });
          } }] : []),
        ]} />
      </>
    );
  }

  if (p === "depenses") {
    const f = [...(a.factures ?? [])].sort((x, y) => (x.date || "").localeCompare(y.date || ""));
    const total = f.reduce((s, x) => s + (x.montant || 0), 0);
    return (
      <>
        <p className="text-sm text-slate-700">{pl(f.length, "dépense", "dépenses")} — total {euros(total)}</p>
        {(a.recettes ?? []).length > 0 && (
          <p className="text-sm text-slate-700">
            {pl((a.recettes ?? []).length, "autre recette", "autres recettes")} — total {euros((a.recettes ?? []).reduce((s, r) => s + (r.montant || 0), 0))}
            {" "}({(a.recettes ?? []).map((r) => `${r.desc} : ${euros(r.montant)}`).join(" ; ")})
          </p>
        )}
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-semibold text-[#007DB0]">Voir le détail</summary>
          <ul className="mt-1">
            {f.map((x) => (
              <li key={x.id} className={ligne}>
                <span>
                  {dateFr(x.date)} · {x.desc}
                  {(x.files ?? []).length > 0 && acces.adminEmail && (
                    <span className="block">
                      {(x.files ?? []).map((fi) => (
                        <button key={fi.path} type="button" onClick={() => ouvrirJustificatif(acces, fi.path)} className="mr-3 text-xs font-semibold text-[#007DB0] underline">
                          {fi.name || "Justificatif"}
                        </button>
                      ))}
                    </span>
                  )}
                </span>
                <span className="font-semibold tabular-nums">{euros(x.montant || 0)}</span>
              </li>
            ))}
          </ul>
        </details>
        <Boutons liste={a.adherents ? [{ libelle: "Bilan financier", action: () => ouvrirBilanFinancier(d()) }] : []} />
      </>
    );
  }

  if (p === "tournois") {
    const t = a.config_tournois ?? [];
    return (
      <ul>
        {t.map((x) => {
          const ins = (a.inscrits_tournoi ?? []).filter((i) => i.tournoiId === x.id);
          const podium = ins.filter((i) => (lireResultat(i.resultat)?.rank ?? 9) <= 3).sort((u, v) => parseInt(u.resultat!) - parseInt(v.resultat!));
          return (
            <li key={x.id} className={ligne}>
              <span><b>{x.name}</b> <span className="text-slate-500">· {/^\d{4}-\d{2}-\d{2}$/.test(x.date) ? dateFr(dateISO(x.date) ?? undefined) : x.date}</span></span>
              <span className="text-slate-600">
                {pl(ins.length, "binôme", "binômes")}
                {podium.length > 0 && <> · 🏅 {podium.map((i) => `${parseInt(i.resultat!)}e ${joueursCourts(i.joueurs)}`).join(", ")}</>}
              </span>
              {ins.length > 0 && (
                <details className="w-full">
                  <summary className="cursor-pointer text-xs font-semibold text-[#007DB0]">Voir les binômes et leur placement</summary>
                  <ul className="mt-1 pl-3">
                    {[...ins].sort((u, v) => (parseInt(u.resultat ?? "") || 999) - (parseInt(v.resultat ?? "") || 999)).map((i) => (
                      <li key={i.id} className="flex justify-between gap-3 py-0.5 text-sm">
                        <span>{joueursCourts(i.joueurs)}</span>
                        <span className="text-slate-600 tabular-nums">{i.resultat ? `${parseInt(i.resultat)}e sur ${i.resultat.split("/")[1] ?? "?"}` : "pas de résultat"}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          );
        })}
      </ul>
    );
  }

  if (p === "interclubs") {
    return (
      <ul>
        {(a.interclubs ?? []).map((t) => {
          const boutons: BoutonDocument[] = t.live ? [
            { libelle: "Classement", action: async () => { await (await import("@/lib/interclubPdf")).exporterResultatsPdf(t); } },
            { libelle: "Scores", action: async () => { await (await import("@/lib/interclubPdf")).exporterScoresPdf(t); } },
          ] : [];
          return (
            <li key={t.id} className="py-2 border-b border-[#E3EBF1] last:border-0">
              <p className="text-sm"><b>{t.name}</b> <span className="text-slate-500">· {dateFr(t.date)}{t.interne ? " · entre adhérents" : ` · ${pl((t.clubs ?? []).length, "club", "clubs")}`}</span></p>
              {!t.live && <p className="text-xs text-slate-500 mt-0.5">Pas de résultats enregistrés sur le site pour ce tournoi.</p>}
              <Boutons liste={boutons} />
            </li>
          );
        })}
      </ul>
    );
  }

  if (p === "tshirts") {
    const o = a.tshirtOrders ?? [];
    const payees = o.filter((x) => x.paid).length;
    return (
      <>
        <p className="text-sm text-slate-700">{pl(o.length, "commande", "commandes")} · {payees} payée{payees > 1 ? "s" : ""}</p>
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-semibold text-[#007DB0]">Voir les commandes</summary>
          <ul className="mt-1">
            {[...o].sort((x, y) => `${x.nom} ${x.prenom}`.localeCompare(`${y.nom} ${y.prenom}`, "fr")).map((x) => (
              <li key={x.id} className={ligne}>
                <span>{x.prenom} {x.nom}{x.nomFloque ? <span className="text-slate-500"> · floqué « {x.nomFloque} »</span> : null}</span>
                <span className="text-slate-600">{x.sexe === "F" ? "Femme" : x.sexe === "H" ? "Homme" : ""} {x.taille}{x.couleur ? ` · ${x.couleur}` : ""} · {x.paid ? <span className="text-[#157A55] font-semibold">payé</span> : "non payé"}</span>
              </li>
            ))}
          </ul>
        </details>
        <Boutons liste={o.length ? [{ libelle: "Récapitulatif (PDF)", action: () => telechargerCommandeTshirts(d()) }] : []} />
      </>
    );
  }

  if (p === "ag") {
    const q = a.agItems ?? [];
    const s = a.polls ?? [];
    return (
      <>
        <p className="text-sm text-slate-700">
          {pl(q.filter((x) => x.type === "question").length, "question", "questions")} pour l&apos;AG, {pl(q.filter((x) => x.type !== "question").length, "idée", "idées")}, {pl(s.length, "sondage", "sondages")}
        </p>
        {s.length > 0 && (
          <details className="mt-2">
            <summary className="cursor-pointer text-sm font-semibold text-[#007DB0]">Voir les résultats des sondages</summary>
            <ul className="mt-1 space-y-2">
              {s.map((x) => (
                <li key={x.id} className="text-sm">
                  <p className="font-semibold">{x.question}</p>
                  <p className="text-slate-600">{x.options.map((o, i) => `${o} : ${x.votes.filter((v) => v.optionIdx === i).length}`).join(" · ")}</p>
                </li>
              ))}
            </ul>
          </details>
        )}
        <Boutons liste={q.length ? [{ libelle: "Questions et idées (PDF)", action: () => ouvrirQuestionsAg(d()) }] : []} />
      </>
    );
  }

  if (p === "comptesRendus") {
    const r = a.reunionReports ?? [];
    return (
      <ul>
        {r.map((x) => (
          <li key={x.id} className={ligne}>
            <span><b>{x.title}</b> <span className="text-slate-500">· {dateFr(x.date)}</span></span>
            {typeof x.pdfUrl === "string" && /^https:\/\//.test(x.pdfUrl)
              ? <a href={x.pdfUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#007DB0] underline">PDF</a>
              : <span className="text-slate-500">texte seulement</span>}
          </li>
        ))}
      </ul>
    );
  }

  // agenda
  return (
    <ul>
      {[...(a.agendaEvents ?? [])].sort((x, y) => x.date.localeCompare(y.date)).map((x) => (
        <li key={x.id} className={ligne}>
          <span><b>{x.titre}</b>{x.lieu ? <span className="text-slate-500"> · {x.lieu}</span> : null}</span>
          <span className="text-slate-600">{dateFr(x.date)}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Liste des saisons archivées (la plus récente en premier), chacune dépliable.
 * `parties` : ce qu'on montre (une seule dans un onglet, toutes dans l'onglet Archives).
 */
export default function ArchivesSaisons({
  db, parties = TOUTES_PARTIES, peutVoir, titre, intro, onEmargement, ouverte, adminEmail, adminCode,
}: {
  db: DB;
  adminEmail?: string;
  adminCode?: string;
  parties?: PartieArchive[];
  peutVoir: (section: string) => boolean;
  titre?: string;
  intro?: string;
  onEmargement?: (d: DB) => void;
  ouverte?: boolean; // première saison dépliée
}) {
  const visibles = parties.filter((p) => peutVoir(DROIT[p]));
  const saisons = archivesTriees(db).filter((a) => visibles.some((p) => nbArchive(a, p) > 0));
  const seule = visibles.length === 1;

  if (saisons.length === 0) {
    // Dans un onglet : rien à montrer tant qu'aucune saison n'a été archivée pour cette partie
    return seule ? null : <p className="text-slate-600">Aucune saison archivée pour le moment. Tout sera rangé ici au prochain changement de saison.</p>;
  }

  return (
    <section className="bg-white rounded-xl border border-[#D3DEE6] overflow-hidden" aria-label={titre ?? "Archives"}>
      {titre && (
        <div className="px-5 py-3 border-b border-[#D3DEE6] bg-[#F2F6F9]">
          <h3 className="font-display text-2xl text-[#0F1B26] leading-none flex items-center gap-2">
            <Archive className="w-5 h-5 text-[#007DB0]" aria-hidden="true" /> {titre}
          </h3>
          {intro && <p className="text-sm text-slate-600 mt-1">{intro}</p>}
        </div>
      )}
      <div className="divide-y divide-[#E3EBF1]">
        {saisons.map((a, i) => {
          const presentes = visibles.filter((p) => nbArchive(a, p) > 0);
          const resume = seule
            ? pl(nbArchive(a, visibles[0]), ...UNITE[visibles[0]])
            : presentes.map((p) => RESUME[p]).join(", ");
          return (
            <details key={`${a.y1}-${a.y2}`} open={ouverte && i === 0} className="group">
              <summary className="list-none cursor-pointer px-5 py-4 flex items-center justify-between gap-3 hover:bg-[#F8FAFC]">
                <span>
                  <span className="block font-bold text-[#0F1B26]">Saison {a.y1}-{a.y2}</span>
                  <span className="block text-xs text-slate-500 mt-0.5">{seule ? resume : `Gardé : ${resume}`}{a.archiveeLe ? ` · archivée le ${dateFr(a.archiveeLe)}` : ""}</span>
                </span>
                <ChevronDown className="w-5 h-5 text-slate-500 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <div className="px-5 pb-5 space-y-5">
                {presentes.map((p) => (
                  <div key={p}>
                    {!seule && <h4 className="font-bold text-[#0F1B26] mb-1">{TITRE[p]}</h4>}
                    <Partie db={db} a={a} p={p} onEmargement={onEmargement} acces={{ adminEmail, adminCode, peutVoir }} />
                  </div>
                ))}
                {!seule && !a.adherents && (
                  <p className="text-xs font-semibold text-amber-700">
                    Saison archivée avant la conservation complète : la liste des adhérents, les t-shirts et les inter-clubs de cette saison n&apos;ont pas été gardés.
                  </p>
                )}
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}

/** 👋 Anciens adhérents retirés (non payés après la date limite), par saison — pour l'onglet Archives */
export function AnciensAdherents({ db }: { db: DB }) {
  const l = db.formerMembers ?? [];
  if (l.length === 0) return null;
  const saisons = [...new Set(l.map((m) => m.saison))].sort().reverse();
  return (
    <section className="bg-white rounded-xl border border-[#D3DEE6] overflow-hidden" aria-label="Adhérents non renouvelés">
      <div className="px-5 py-3 border-b border-[#D3DEE6] bg-[#F2F6F9]">
        <h3 className="font-display text-2xl text-[#0F1B26] leading-none">Adhérents non renouvelés</h3>
        <p className="text-sm text-slate-600 mt-1">Retirés automatiquement à la date limite parce qu&apos;ils n&apos;avaient pas payé. Leur nom et leur adresse sont gardés ici.</p>
      </div>
      <div className="divide-y divide-[#E3EBF1]">
        {saisons.map((s) => {
          const ms = l.filter((m) => m.saison === s);
          return (
            <details key={s} className="group">
              <summary className="list-none cursor-pointer px-5 py-4 flex items-center justify-between gap-3 hover:bg-[#F8FAFC]">
                <span className="font-bold text-[#0F1B26]">Saison {s} <span className="font-normal text-slate-500 text-sm">· {ms.length}</span></span>
                <ChevronDown className="w-5 h-5 text-slate-500 transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <ul className="px-5 pb-4">
                {ms.map((m, i) => (
                  <li key={i} className="flex flex-wrap justify-between gap-x-4 py-1.5 border-b border-[#E3EBF1] last:border-0 text-sm">
                    <span>{m.nom} <span className="text-slate-500">({m.type === "Etudiant" ? "étudiant" : "adulte"})</span></span>
                    <span className="text-slate-500">{m.email}{m.tel ? ` · ${m.tel}` : ""} · retiré le {dateFr(m.removedAt)}</span>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
      </div>
    </section>
  );
}

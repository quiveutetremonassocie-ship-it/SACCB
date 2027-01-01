"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { adminConvocationAG, adminVoirAG, type AssembleeAdmin, type LigneAG, type PageAG } from "@/lib/db";
import { nomsCourtsUniques, type AGItem } from "@/lib/types";
import { heureFr, jourComplet } from "@/lib/assemblee";
import { pdfConvocation, pdfPresenceAG } from "@/lib/pdfDocuments";

const ORDRE_HABITUEL = ["Bilan de la saison (rapport moral et d'activité)", "Comptes de la saison (rapport financier)", "Cotisations de la saison prochaine", "Élection du bureau", "Questions des adhérents"].join("\n");
type Formulaire = { id?: string; genre: "ordinaire" | "extraordinaire"; date: string; heure: string; lieu: string; ordre: string; mot: string; maxPouvoirs: string; quorum: string; tous: boolean };
const pl = (n: number, mot: string) => `${n}\u00a0${mot}${n > 1 ? "s" : ""}`;
const maj = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const dateCourte = (iso: string) => new Date(iso).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" });
const lien = "min-h-[44px] text-left font-semibold text-fort underline underline-offset-4 disabled:opacity-60";

/** Les réponses, comptées : un pouvoir ne compte que si la personne qui l'a reçu vient toujours */
export function compterAG(lignes: LigneAG[]) {
  const de = (c: string) => lignes.filter((x) => x.choix === c);
  const pouvoirs = de("pouvoir").filter((x) => !x.perdu), perdus = de("pouvoir").filter((x) => x.perdu);
  return { viennent: de("viens"), pouvoirs, perdus, absents: de("absent"), attendus: de("") };
}

/** 🏛️ Assemblée générale : préparer la convocation, l'envoyer, suivre les réponses, imprimer la feuille de présence */
export default function ConvocationAGAdmin({ adminEmail, adminCode, readOnly, questions, president }: {
  adminEmail?: string; adminCode?: string; readOnly?: boolean; questions: AGItem[]; president?: string;
}) {
  const [page, setPage] = useState<PageAG | null>(null);
  const [form, setForm] = useState<Formulaire | null>(null);
  const [occupe, setOccupe] = useState(""); // ce qui est en train de se faire, écrit à l'écran
  const [info, setInfo] = useState<{ ok: boolean; texte: string } | null>(null);
  const titreForm = useRef<HTMLHeadingElement>(null);
  const ouvert = !!form;
  useEffect(() => { if (ouvert) titreForm.current?.focus(); }, [ouvert]);

  const recevoir = useCallback((r: PageAG & { ok: boolean; reason?: string }) => {
    if (r.ok) setPage(r); else setInfo({ ok: false, texte: r.reason || "Pas de connexion. Réessaie dans un instant." });
    return r.ok;
  }, []);
  useEffect(() => { if (adminEmail && adminCode) adminVoirAG(adminEmail, adminCode).then(recevoir); }, [adminEmail, adminCode, recevoir]);

  async function faire(quoi: string, op: Parameters<typeof adminConvocationAG>[2], plus: Parameters<typeof adminConvocationAG>[3], texte: string) {
    if (!adminEmail || !adminCode) return false;
    setOccupe(quoi); setInfo(null);
    const ok = recevoir(await adminConvocationAG(adminEmail, adminCode, op, plus));
    setOccupe("");
    if (ok) setInfo({ ok: true, texte });
    return ok;
  }
  async function pdfDe(ag: AssembleeAdmin): Promise<string> {
    const octets = new Uint8Array((await pdfConvocation({ ...ag, president }, { retour: true })) as ArrayBuffer);
    let s = "";
    for (let i = 0; i < octets.length; i += 8192) s += String.fromCharCode(...Array.from(octets.subarray(i, i + 8192)));
    return btoa(s);
  }
  /** Les mails partent par petits paquets : on suit l'envoi à l'écran, et une coupure se reprend sans doublon */
  async function envoyer(ag: AssembleeAdmin, op: "envoyer" | "relancer", reessayer = false) {
    if (!adminEmail || !adminCode) return;
    setInfo(null); setOccupe("Préparation de l'envoi…");
    const pdf = await pdfDe(ag);
    let avant = Infinity;
    for (let tour = 0; tour < 100; tour++) {
      const r = await adminConvocationAG(adminEmail, adminCode, op, { id: ag.id, pdf, debut: tour === 0, reessayer: reessayer && tour === 0 });
      if (!recevoir(r)) { setOccupe(""); return; }
      const suivi = r.assemblees.find((x) => x.id === ag.id)?.envoi, lot = op === "relancer" ? suivi?.rappel : suivi, reste = r.reste ?? 0;
      if (reste === 0 || reste >= avant) {
        setOccupe("");
        setInfo(lot?.rates.length ? { ok: false, texte: `C'est envoyé, sauf pour : ${lot.rates.join(", ")}.` } : { ok: true, texte: op === "relancer" ? "Le rappel est envoyé." : "La convocation est envoyée. Les réponses arrivent ici." });
        return;
      }
      avant = reste;
      setOccupe(`Envoi en cours : ${pl(lot?.partis ?? 0, "mail")} ${(lot?.partis ?? 0) > 1 ? "partis" : "parti"}, encore ${reste}. Laisse cette page ouverte.`);
    }
    setOccupe("");
  }

  const commencer = (ag?: AssembleeAdmin) => {
    setInfo(null);
    setForm(ag
      ? { id: ag.id, genre: ag.genre, date: ag.date, heure: ag.heure, lieu: ag.lieu, ordre: ag.ordre.join("\n"), mot: ag.mot, maxPouvoirs: String(ag.maxPouvoirs), quorum: String(ag.quorum || ""), tous: ag.tous }
      : { genre: "ordinaire", date: "", heure: "19:00", lieu: page?.lieuHabituel ?? "", ordre: ORDRE_HABITUEL, mot: "", maxPouvoirs: "2", quorum: "", tous: false });
  };
  async function enregistrer() {
    if (!form) return;
    const { id, ordre, maxPouvoirs, quorum, ...reste } = form;
    const envoyee = page?.assemblees.find((x) => x.id === id)?.envoi;
    if (await faire("Enregistrement…", "enregistrer", { id, ag: { ...reste, ordre: ordre.split("\n"), maxPouvoirs: Number(maxPouvoirs) || 0, quorum: Number(quorum) || 0 } },
      envoyee ? "C'est enregistré. Si la convocation a changé, envoie la version corrigée." : "C'est enregistré. Rien n'est parti : vérifie, fais un essai, puis envoie.")) setForm(null);
  }
  const changer = (x: Partial<Formulaire>) => setForm((f) => f && { ...f, ...x });
  const aAjouter = questions.filter((q) => q.type === "question" && !q.resolved && !form?.ordre.includes(q.text.replace(/\s+/g, " ").trim().slice(0, 60)));

  const liste = page?.assemblees ?? [];
  const aVenir = liste.filter((x) => !x.passee).sort((a, b) => (a.date < b.date ? -1 : 1));
  const passees = liste.filter((x) => x.passee && x.envoi && !x.annulee).sort((a, b) => (a.date < b.date ? 1 : -1));
  const bloque = !!occupe || readOnly;
  const jours = form?.date ? Math.round((Date.parse(`${form.date}T12:00:00Z`) - Date.parse(`${new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" })}T12:00:00Z`)) / 86_400_000) : null;

  return (
    <section className="rounded-2xl bg-clair p-4 mb-6 text-encre" aria-labelledby="titre-ag">
      <h4 id="titre-ag" className="font-bold text-lg leading-tight">Assemblée générale</h4>
      <p className="text-sm text-slate-600">{page ? "La convocation part par mail avec son PDF. Chacun répond dans son espace adhérent : il vient, ou il donne son pouvoir." : info ? "" : "Chargement…"}</p>
      <p role="status" className={occupe ? "mt-3 rounded-xl bg-white font-semibold px-4 py-3" : "sr-only"}>{occupe}</p>
      <p role="alert" className={info ? `mt-3 rounded-xl font-semibold px-4 py-3 ${info.ok ? "bg-white" : "bg-[#FFE0A6] text-[#3A2400]"}` : "sr-only"}>{info?.texte}</p>

      {page && !form && aVenir.map((ag) => (
        <Fiche key={ag.id} ag={ag} bloque={bloque} readOnly={readOnly} president={president}
          onModifier={() => commencer(ag)}
          onEssai={async () => { setOccupe("Envoi de l'essai…"); await faire("Envoi de l'essai…", "essai", { id: ag.id, pdf: await pdfDe(ag) }, `L'essai est parti sur ${adminEmail}. Personne d'autre ne l'a reçu.`); }}
          onEnvoyer={(reessayer) => envoyer(ag, "envoyer", reessayer)}
          onRappel={(reessayer) => envoyer(ag, "relancer", reessayer)}
          onAnnuler={() => faire("Un instant…", "annuler", { id: ag.id }, ag.envoi ? "L'assemblée est annulée : les adhérents le voient dans leur espace. Préviens-les aussi avec « Envoyer un mail »." : "Le brouillon est effacé.")}
          onRemettre={() => faire("Un instant…", "remettre", { id: ag.id }, "L'assemblée est remise en place.")} />
      ))}

      {page && !form && !readOnly && !aVenir.some((x) => !x.annulee) && <button type="button" className="btn-primary mt-3" disabled={bloque} onClick={() => commencer()}>Préparer une assemblée générale</button>}

      {form && (
        <form className="mt-3 rounded-2xl bg-white p-4 space-y-4" onSubmit={(e) => { e.preventDefault(); void enregistrer(); }}>
          <h5 ref={titreForm} tabIndex={-1} className="font-bold text-lg outline-none">{form.id ? "Modifier l'assemblée" : "Nouvelle assemblée"}</h5>
          <div className="grid sm:grid-cols-3 gap-3">
            <label className="font-semibold">Le jour<input type="date" className="input w-full mt-1 font-normal" required value={form.date} onChange={(e) => changer({ date: e.target.value })} /></label>
            <label className="font-semibold">L&apos;heure<input type="time" className="input w-full mt-1 font-normal" required value={form.heure} onChange={(e) => changer({ heure: e.target.value.slice(0, 5) })} /></label>
            <label className="font-semibold">Assemblée
              <select className="input w-full mt-1 font-normal" value={form.genre} onChange={(e) => changer({ genre: e.target.value as Formulaire["genre"] })}>
                <option value="ordinaire">ordinaire</option><option value="extraordinaire">extraordinaire</option>
              </select>
            </label>
          </div>
          {jours !== null && jours >= 0 && jours < 15 && <p className="rounded-xl bg-[#FFE0A6] text-[#3A2400] px-4 py-3">C&apos;est dans {pl(jours, "jour")}. Beaucoup de statuts demandent de prévenir 15 jours avant : vérifie les vôtres.</p>}
          <label className="block font-semibold">Le lieu<input className="input w-full mt-1 font-normal" required maxLength={200} value={form.lieu} onChange={(e) => changer({ lieu: e.target.value })} /></label>
          <div>
            <label className="block font-semibold">L&apos;ordre du jour, un point par ligne
              <textarea className="input w-full mt-1 font-normal" required rows={9} value={form.ordre} onChange={(e) => changer({ ordre: e.target.value })} />
            </label>
            {aAjouter.length > 0 && <button type="button" className={lien} onClick={() => changer({ ordre: [form.ordre.trimEnd(), ...aAjouter.map((q) => `Question : ${q.text.replace(/\s+/g, " ").trim()}`.slice(0, 300))].join("\n") })}>Ajouter {aAjouter.length > 1 ? `les ${aAjouter.length} questions reçues` : "la question reçue"} (sans les noms)</button>}
          </div>
          <label className="block font-semibold">Un mot du bureau <span className="font-normal text-slate-600">(facultatif)</span>
            <textarea className="input w-full mt-1 font-normal" rows={3} maxLength={1500} value={form.mot} onChange={(e) => changer({ mot: e.target.value })} placeholder="Un verre de l'amitié sera servi après l'assemblée." />
          </label>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="font-semibold">Pouvoirs par personne, au plus
              <select className="input w-full mt-1 font-normal" value={form.maxPouvoirs} onChange={(e) => changer({ maxPouvoirs: e.target.value })}>
                <option value="0">pas de maximum</option>{[1, 2, 3, 4, 5, 10].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label className="font-semibold">Présents et pouvoirs qu&apos;il faut
              <input type="number" inputMode="numeric" min={0} max={500} className="input w-full mt-1 font-normal" value={form.quorum} placeholder="pas de minimum" onChange={(e) => changer({ quorum: e.target.value })} />
            </label>
          </div>
          <p className="text-sm text-slate-600 !mt-2">Ces deux nombres sont dans les statuts de l&apos;association. S&apos;ils n&apos;en parlent pas, mets « pas de maximum » et laisse la deuxième case vide.</p>
          {(form.tous || (page?.nonPayes ?? 0) > 0) && (
            <label className="flex flex-nowrap-keep items-start gap-3 min-h-[44px]">
              <input type="checkbox" className="mt-1 w-5 h-5 shrink-0" checked={form.tous} onChange={(e) => changer({ tous: e.target.checked })} />
              <span><b>Convoquer aussi ceux qui n&apos;ont pas encore payé</b> ({page?.nonPayes}). À cocher si l&apos;assemblée a lieu à la rentrée, avant que tout le monde ait réglé.</span>
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="btn-primary" disabled={bloque}>Enregistrer</button>
            <button type="button" className={`${lien} px-4`} onClick={() => setForm(null)}>Annuler</button>
          </div>
          <p className="text-sm text-slate-600">Enregistrer n&apos;envoie rien.</p>
        </form>
      )}

      {!form && passees.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer min-h-[44px] flex items-center font-semibold text-fort underline underline-offset-4">Assemblées passées ({passees.length})</summary>
          <ul className="space-y-2">
            {passees.map((ag) => {
              const c = compterAG(ag.lignes);
              return (
                <li key={ag.id} className="rounded-2xl bg-white px-4 py-3">
                  <p className="font-bold">{maj(jourComplet(ag.date))}{ag.genre === "extraordinaire" ? " (extraordinaire)" : ""}</p>
                  <p>{pl(c.viennent.length, "personne")} {c.viennent.length > 1 ? "avaient" : "avait"} dit venir, {pl(c.pouvoirs.length, "pouvoir")}.</p>
                  <button type="button" className={lien} onClick={() => pdfPresenceAG(ag)}>Feuille de présence (PDF)</button>
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </section>
  );
}

/** Une assemblée à venir : où elle en est, les réponses, et ce qu'on peut faire */
function Fiche({ ag, bloque, readOnly, president, onModifier, onEssai, onEnvoyer, onRappel, onAnnuler, onRemettre }: {
  ag: AssembleeAdmin; bloque?: boolean; readOnly?: boolean; president?: string;
  onModifier: () => void; onEssai: () => void; onEnvoyer: (reessayer?: boolean) => void; onRappel: (reessayer?: boolean) => void; onAnnuler: () => void; onRemettre: () => void;
}) {
  const e = ag.envoi, c = compterAG(ag.lignes), total = c.viennent.length + c.pouvoirs.length;
  const courts = nomsCourtsUniques(ag.lignes.flatMap((x) => [x.nom, ...(x.a ? [x.a] : [])]));
  const court = (n: string) => (courts.get(n.trim()) ?? n).replace(/ /g, "\u00a0");
  const quand = `${jourComplet(ag.date)} à ${heureFr(ag.heure)}`;
  const combien = pl(ag.mails, "mail");
  const groupes: [string, LigneAG[], (x: LigneAG) => string][] = [
    ["viennent", c.viennent, (x) => court(x.nom)], ["donnent leur pouvoir", c.pouvoirs, (x) => `${court(x.nom)} à ${court(x.a || "")}`],
    ["ne viennent pas", c.absents, (x) => court(x.nom)], ["sans réponse", c.attendus, (x) => court(x.nom)],
  ];
  return (
    <article className="mt-3 rounded-2xl bg-white p-4">
      <h5 className={`font-bold text-lg leading-snug ${ag.annulee ? "line-through opacity-70" : ""}`}>{maj(quand)}</h5>
      <p>{ag.lieu}{ag.genre === "extraordinaire" ? ". Assemblée extraordinaire" : ""}</p>
      <p className="font-semibold mt-1">{ag.annulee ? "Annulée" : !e ? "Pas encore envoyée" : `Convocation${e.corrigee ? " corrigée" : ""} envoyée le ${dateCourte(e.le)} (${pl(e.partis, "mail")})`}</p>

      {ag.annulee ? !readOnly && <button type="button" className={lien} disabled={bloque} onClick={onRemettre}>Remettre cette assemblée</button> : (
        <>
          {e && (
            <>
              <ul className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-2">
                {groupes.map(([nom, l]) => <li key={nom} className="rounded-xl bg-clair px-3 py-2"><b className="block text-2xl leading-tight">{l.length}</b><span className="text-sm">{nom}</span></li>)}
              </ul>
              <p className="mt-2">{ag.quorum > 0
                ? total >= ag.quorum ? <><b>Il y a assez de monde</b> : {total} en comptant les pouvoirs, il en faut {ag.quorum}.</> : <><b>Il manque {pl(ag.quorum - total, "personne")}</b> : {total} pour l&apos;instant en comptant les pouvoirs, il en faut {ag.quorum}.</>
                : <>{total} voix en comptant les pouvoirs.</>}</p>
              {c.perdus.length > 0 && <p className="mt-2 rounded-xl bg-[#FFE0A6] text-[#3A2400] px-4 py-3">{c.perdus.length > 1 ? "Ces pouvoirs ne comptent plus" : "Ce pouvoir ne compte plus"} : {c.perdus.map((x) => `${court(x.nom)} l'avait donné à ${court(x.a || "")}, qui ${x.perdu}`).join(" ; ")}.</p>}
              <details>
                <summary className="cursor-pointer min-h-[44px] flex items-center font-semibold text-fort underline underline-offset-4">Voir les noms</summary>
                <dl className="space-y-2">
                  {groupes.filter(([, l]) => l.length > 0).map(([nom, l, ecrire]) => <div key={nom}><dt className="font-semibold">{maj(nom)} ({l.length})</dt><dd>{l.map(ecrire).join(", ")}</dd></div>)}
                </dl>
              </details>
              {e.rates.length > 0 && <Rates noms={e.rates} bloque={bloque} readOnly={readOnly} onReessayer={() => onEnvoyer(true)} />}
              {!!e.rappel?.rates.length && <Rates noms={e.rappel.rates} bloque={bloque} readOnly={readOnly} onReessayer={() => onRappel(true)} />}
            </>
          )}
          {!readOnly && e?.modifiee && (
            <div className="mt-2 rounded-xl bg-[#FFE0A6] text-[#3A2400] px-4 py-3">
              <p className="font-semibold">Tu as changé l&apos;assemblée depuis l&apos;envoi.</p>
              <p>Les adhérents ont encore l&apos;ancienne convocation dans leur boîte mail. Les réponses sont gardées.</p>
              <button type="button" className="btn bg-[#3A2400] text-white mt-2" disabled={bloque} onClick={() => { if (confirm(`Envoyer la convocation corrigée ?\n\n${combien} vont partir, avec la date du ${quand}.`)) onEnvoyer(); }}>Envoyer la convocation corrigée</button>
            </div>
          )}
          {!readOnly && !!e && !e.modifiee && e.reste > 0 && <button type="button" className="btn-primary mt-2" disabled={bloque} onClick={() => onEnvoyer()}>Envoyer à {e.reste > 1 ? `ceux qui ne l'ont pas reçue (${e.reste})` : "la personne qui ne l'a pas reçue"}</button>}

          <div className="flex flex-wrap gap-x-5 mt-1">
            <button type="button" className={lien} onClick={() => pdfConvocation({ ...ag, president })}>Voir la convocation (PDF)</button>
            {e && <button type="button" className={lien} onClick={() => pdfPresenceAG(ag)}>Feuille de présence (PDF)</button>}
            {!readOnly && <button type="button" className={lien} disabled={bloque} onClick={onModifier}>Modifier</button>}
            {!readOnly && <button type="button" className={lien} disabled={bloque} onClick={onEssai}>M&apos;envoyer un essai</button>}
            {!readOnly && e && ag.aRelancer > 0 && (
              <button type="button" className={lien} disabled={bloque} onClick={() => { if (confirm(`Envoyer un rappel à ceux qui n'ont pas répondu ?\n\n${pl(ag.aRelancer, "mail")} ${ag.aRelancer > 1 ? "vont" : "va"} partir.`)) onRappel(); }}>Relancer ceux qui n&apos;ont pas répondu ({ag.aRelancer})</button>
            )}
            {!readOnly && <button type="button" className={lien} disabled={bloque} onClick={() => { if (confirm(e ? "Annuler cette assemblée ?\n\nLes adhérents verront « annulée » dans leur espace. Aucun mail ne part tout seul." : "Effacer ce brouillon ?\n\nPersonne n'a reçu la convocation.")) onAnnuler(); }}>{e ? "Annuler l'assemblée" : "Effacer"}</button>}
          </div>
          {e?.rappel && <p className="text-sm text-slate-600">Dernier rappel : le {dateCourte(e.rappel.le)} ({pl(e.rappel.partis, "mail")}).</p>}
          {!readOnly && !e && (
            <button type="button" className="btn-primary mt-2" disabled={bloque || ag.mails === 0} onClick={() => { if (confirm(`Envoyer la convocation ?\n\nAssemblée du ${quand}.\n${combien} vont partir, à ${ag.tous ? "tous les adhérents" : "tous les adhérents à jour"}, même ceux qui ne reçoivent pas les nouvelles du club.`)) onEnvoyer(); }}>
              Envoyer la convocation ({combien})
            </button>
          )}
        </>
      )}
    </article>
  );
}

function Rates({ noms, bloque, readOnly, onReessayer }: { noms: string[]; bloque?: boolean; readOnly?: boolean; onReessayer: () => void }) {
  return (
    <div className="mt-2 rounded-xl bg-[#FFE0A6] text-[#3A2400] px-4 py-3">
      <p>Le mail n&apos;est peut-être pas arrivé pour : <b>{noms.join(", ")}</b>. Vérifie l&apos;adresse dans leur fiche.</p>
      {!readOnly && <button type="button" className="min-h-[44px] font-semibold underline underline-offset-4" disabled={bloque} onClick={onReessayer}>Réessayer pour {noms.length > 1 ? "ces personnes" : "cette personne"}</button>}
    </div>
  );
}

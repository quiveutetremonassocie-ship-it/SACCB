"use client";

import { useEffect, useState } from "react";

/** La question de l'Aide que ce guide remplace, tant que le bureau n'a pas réécrit la réponse lui-même */
export const QUESTION_TELEPHONE = "faq-seed-10";
export const texteDorigine = (reponse: string) => reponse.startsWith("Le site SACCB peut s'installer comme une vraie application");

type Invite = Event & { prompt: () => Promise<unknown> };
const estIphone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
/** Sur un téléphone, et pas déjà ouvert depuis l'icône */
export function useTelephoneSansIcone() {
  const [oui, setOui] = useState(false);
  useEffect(() => {
    const icone = window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
    setOui(!icone && (estIphone() || /Android/.test(navigator.userAgent)));
  }, []);
  return oui;
}

const Texte = ({ x, y, children, gras, pale, centre, taille = 13, clair }: { x: number; y: number; children: string; gras?: boolean; pale?: boolean; centre?: boolean; taille?: number; clair?: boolean }) => (
  <text x={x} y={y} fontSize={taille} fontWeight={gras ? 700 : 500} textAnchor={centre ? "middle" : "start"} className={clair ? "fill-white" : pale ? "fill-slate-600" : "fill-encre"}>{children}</text>
);
/** Ce qu'il faut toucher : entouré de rouge */
const Ici = ({ x, y, l, h, r }: { x: number; y: number; l: number; h: number; r: number }) => <rect x={x} y={y} width={l} height={h} rx={r} className="fill-none stroke-acc" strokeWidth={4} />;
const Ligne = ({ x, y, l }: { x: number; y: number; l: number }) => <rect x={x} y={y} width={l} height={8} rx={4} className="fill-slate-200" />;
const Partager = ({ x, y }: { x: number; y: number }) => (
  <g transform={`translate(${x} ${y})`} className="fill-none stroke-encre" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M4 7H2v11h12V7h-2M8 12V1M4.5 4.5 8 1l3.5 3.5" /></g>
);
/** Un bout de téléphone : le haut ou le bas de l'écran */
function Ecran({ bas, legende, children }: { bas?: boolean; legende: string; children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 260 170" role="img" aria-label={legende} className="w-full h-auto block" style={{ maxWidth: 340 }}>
      <rect x="8" y={bas ? -40 : 6} width="244" height="204" rx="30" className="fill-white stroke-encre" strokeWidth="5" />
      {children}
    </svg>
  );
}

const IPHONE = [
  { texte: <>Ouvre <b>saccb.fr</b> dans <b>Safari</b>. Touche <b>≡</b> (ou <b>•••</b>) en bas, puis <b>« Partager »</b>.</>, image: (
    <Ecran bas legende="En bas de Safari : le bouton Menu, puis Partager">
      <Ligne x={30} y={14} l={120} /><Ligne x={30} y={32} l={80} />
      <rect x="112" y="48" width="122" height="40" rx="14" className="fill-clair" /><Partager x={126} y={58} /><Texte x={152} y={73} gras>Partager</Texte><Ici x={112} y={48} l={122} h={40} r={14} />
      <rect x="28" y="108" width="162" height="38" rx="19" className="fill-slate-200" /><Texte x={109} y={132} centre>saccb.fr</Texte>
      <circle cx="217" cy="127" r="19" className="fill-slate-200" /><path d="M209 121h16M209 127h16M209 133h11" className="stroke-encre" strokeWidth="2.4" strokeLinecap="round" /><Ici x={196} y={106} l={42} h={42} r={21} />
    </Ecran>) },
  { texte: <>Descends dans la liste et touche <b>« Sur l&apos;écran d&apos;accueil »</b>.</>, image: (
    <Ecran bas legende="Dans la liste : Sur l'écran d'accueil">
      <rect x="28" y="10" width="204" height="132" rx="16" className="fill-clair" />
      <Ligne x={46} y={28} l={96} /><path d="M40 52h180M40 100h180" className="stroke-slate-300" strokeWidth="1" />
      <Texte x={44} y={81} gras>Sur l&apos;écran d&apos;accueil</Texte><g className="fill-none stroke-encre" strokeWidth="1.8" strokeLinecap="round"><rect x="202" y="67" width="18" height="18" rx="5" /><path d="M211 72v8M207 76h8" /></g>
      <Ici x={30} y={54} l={200} h={44} r={12} /><Ligne x={46} y={117} l={70} />
    </Ecran>) },
  { texte: <>Laisse <b>« Ouvrir comme app web »</b> allumé, puis touche <b>« Ajouter »</b>.</>, image: (
    <Ecran legende="Le bouton Ajouter, et l'interrupteur Ouvrir comme app web allumé">
      <Ligne x={32} y={36} l={52} /><rect x="156" y="24" width="76" height="32" rx="16" className="fill-fort" /><Texte x={194} y={45} gras centre clair>Ajouter</Texte><Ici x={153} y={21} l={82} h={38} r={19} />
      <rect x="28" y="70" width="204" height="44" rx="14" className="fill-clair" /><image href="/logo.png" x="36" y="76" width="32" height="32" /><Texte x={80} y={97} gras>SACCB</Texte>
      <rect x="28" y="122" width="204" height="38" rx="14" className="fill-clair" /><Texte x={40} y={146} taille={12}>Ouvrir comme app web</Texte><rect x="188" y="131" width="34" height="20" rx="10" className="fill-emerald-600" /><circle cx="212" cy="141" r="8" className="fill-white" />
    </Ecran>) },
];
const ANDROID = [
  { texte: <>Ouvre <b>saccb.fr</b> dans <b>Chrome</b>. Touche <b>⋮</b> en haut à droite.</>, image: (
    <Ecran legende="En haut de Chrome : le bouton avec trois points">
      <rect x="28" y="28" width="166" height="38" rx="19" className="fill-slate-200" /><Texte x={48} y={52}>saccb.fr</Texte>
      <g className="fill-encre"><circle cx="217" cy="39" r="2.8" /><circle cx="217" cy="47" r="2.8" /><circle cx="217" cy="55" r="2.8" /></g><Ici x={196} y={26} l={42} h={42} r={21} />
      <Ligne x={30} y={90} l={140} /><Ligne x={30} y={110} l={180} /><Ligne x={30} y={130} l={100} />
    </Ecran>) },
  { texte: <>Touche <b>« Installer et créer un raccourci »</b> (ou <b>« Ajouter à l&apos;écran d&apos;accueil »</b>).</>, image: (
    <Ecran legende="Dans le menu : Installer et créer un raccourci">
      <rect x="28" y="24" width="206" height="136" rx="14" className="fill-clair" /><Ligne x={44} y={42} l={90} /><Ligne x={44} y={64} l={120} />
      <Texte x={42} y={109} gras taille={12}>Installer et créer un raccourci</Texte><Ici x={30} y={84} l={202} h={42} r={12} /><Ligne x={44} y={139} l={70} />
    </Ecran>) },
  { texte: <>Touche <b>« Installer »</b>.</>, image: (
    <Ecran bas legende="Le bouton Installer">
      <Ligne x={30} y={12} l={130} />
      <rect x="28" y="34" width="204" height="110" rx="18" className="fill-clair" /><image href="/logo.png" x="42" y="48" width="36" height="36" /><Texte x={90} y={64} gras>SACCB</Texte><Texte x={90} y={80} pale taille={11}>saccb.fr</Texte>
      <rect x="132" y="98" width="88" height="34" rx="17" className="fill-fort" /><Texte x={176} y={120} gras centre clair>Installer</Texte><Ici x={129} y={95} l={94} h={40} r={20} />
    </Ecran>) },
];

/** 📱 Mettre SACCB sur son téléphone : trois étapes en images, pour iPhone ou Android (choisi tout seul) */
export default function GuideTelephone() {
  const [android, setAndroid] = useState(false);
  const [invite, setInvite] = useState<Invite | null>(null); // Chrome sur Android sait parfois l'installer en un seul bouton
  useEffect(() => {
    setAndroid(/Android/.test(navigator.userAgent));
    const garder = (e: Event) => { e.preventDefault(); setInvite(e as Invite); }, fini = () => setInvite(null);
    window.addEventListener("beforeinstallprompt", garder);
    window.addEventListener("appinstalled", fini);
    return () => { window.removeEventListener("beforeinstallprompt", garder); window.removeEventListener("appinstalled", fini); };
  }, []);
  return (
    <div>
      <div className="inline-flex rounded-full bg-clair p-1" role="group" aria-label="Ton téléphone">
        {([["iPhone", false], ["Android", true]] as const).map(([nom, a]) => (
          <button key={nom} type="button" aria-pressed={android === a} onClick={() => setAndroid(a)} className={`min-h-[44px] px-6 rounded-full text-lg font-semibold ${android === a ? "bg-encre text-white" : "text-encre"}`}>{nom}</button>
        ))}
      </div>
      {android && invite && <p className="mt-5"><button type="button" className="btn-primary" onClick={() => { invite.prompt(); setInvite(null); }}>Installer SACCB maintenant</button></p>}
      <ol className="mt-5 grid gap-6 md:grid-cols-3">
        {(android ? ANDROID : IPHONE).map((e, i) => (
          <li key={i} className="flex flex-col gap-3">
            <p className="text-lg leading-snug flex gap-3 md:min-h-[104px]"><span aria-hidden="true" className="shrink-0 w-8 h-8 rounded-full bg-fort text-white font-bold flex items-center justify-center">{i + 1}</span><span>{e.texte}</span></p>
            {e.image}
          </li>
        ))}
      </ol>
      <div className="mt-6 flex items-center gap-4 rounded-3xl bg-clair p-4">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.png" alt="" width={56} height={56} className="shrink-0 bg-white" style={{ width: 56, height: 56, borderRadius: 13 }} />
        <p className="text-lg leading-snug"><b>C&apos;est fait !</b> Ouvre SACCB avec l&apos;icône. La première fois, il faut te reconnecter à ton espace : c&apos;est normal.</p>
      </div>
      {!android && <p className="mt-4">Tu ne vois pas « Sur l&apos;écran d&apos;accueil » ? Tout en bas de la liste, touche « Modifier les actions » pour l&apos;ajouter.</p>}
    </div>
  );
}

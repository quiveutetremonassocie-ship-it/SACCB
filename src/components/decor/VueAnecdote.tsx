import { DESSINS as D } from "./dessins";
import type { DessinAnecdote } from "@/lib/anecdotes";

/** Un morceau du paysage du site, vu de près : même dessin, autre cadrage (et des noms à part pour les dégradés du phare) */
const cadrer = (svg: string, cadre: string, bord = "xMid") => svg.replace(/class="[a-z0-9 ]+" viewBox="[^"]*"/, `class="cadre" viewBox="${cadre}" preserveAspectRatio="${bord}YMax meet"`).replace(/qs-(feu|eclat)/g, "qs-anec-$1");
const mer = `<div class="mer">${D.eau}</div>`, sol = `<div class="sol"></div>`;
// 🏡 Le manoir de Vitanval et 📮 la boîte aux lettres belge, dessinés pour les anecdotes
const MANOIR = `<svg class="manoir" viewBox="0 0 260 190"><path d="M184 12H204V52H184Z" fill="#b5654a"/><path d="M181 8H207V16H181Z" fill="#8f4a34"/><path d="M30 84H230V182H30Z" fill="#f6ecd4"/><path d="M34 86V180M58 86V180M82 86V180M106 86V180M130 86V180M154 86V180M178 86V180M202 86V180M226 86V180M34 180L58 132M106 132L82 180M154 180L178 132M226 132L202 180M58 128L34 88M202 128L226 88M30 130H230M30 180H230M30 86H230" fill="none" stroke="#6a4630" stroke-width="5"/><path d="M12 90L48 32H212L248 90Z" fill="#8a4a35"/><path d="M12 90L48 32H56L22 90Z" fill="#a35c44"/><path d="M100 90L130 44 160 90Z" fill="#f6ecd4"/><path d="M130 58V90M112 78H148" stroke="#6a4630" stroke-width="5"/><path d="M92 94L130 36 168 94" fill="none" stroke="#6f3a29" stroke-width="8" stroke-linejoin="round"/><path d="M61 98H79V120H61ZM181 98H199V120H181ZM61 142H79V166H61ZM181 142H199V166H181Z" fill="#7f93a8" stroke="#6a4630" stroke-width="3"/><path d="M116 182V152Q116 138 130 138T144 152V182Z" fill="#4a3324" stroke="#6a4630" stroke-width="4"/><g class="s-n"><path d="M61 98H79V120H61ZM181 98H199V120H181ZM61 142H79V166H61ZM181 142H199V166H181Z" fill="#ffd978" stroke="#6a4630" stroke-width="3"/></g><g class="s-h"><path d="M10 92L48 30H98L88 48Q76 42 66 50 54 44 44 58 32 56 28 72 18 76 10 92ZM250 92L212 30H140L152 50Q164 42 176 50 190 44 202 56 218 56 224 72 240 76 250 92ZM179 4H209V12Q194 18 179 12Z" fill="#fff"/></g></svg>`;
const BOITE = `<svg class="boite" viewBox="0 0 100 170"><path d="M24 48Q50 8 76 48Z" fill="#c8202f"/><circle cx="50" cy="18" r="7" fill="#9c1723"/><path d="M14 44H86V56H14Z" fill="#9c1723"/><path d="M22 56H78V146H22Z" fill="#c8202f"/><path d="M68 56H78V146H68Z" fill="#9c1723"/><path d="M32 70H66V78H32Z" fill="#3a0a10"/><path d="M33 90H65V116H33Z" fill="#fff"/><path d="M38 97H60M38 103H60M38 109H52" stroke="#9c1723" stroke-width="2.4"/><path d="M14 144H86V160H14Z" fill="#9c1723"/><g class="s-h"><path d="M22 48Q50 4 78 48 68 42 60 46 50 40 42 46 32 42 22 48Z" fill="#fff"/></g></svg>`;
const VUES: Record<DessinAnecdote, string> = {
  eglise: mer + cadrer(D.ville, "40 12 200 262"),
  pain: mer + cadrer(D.falaise, "120 16 170 158"),
  phare: mer + cadrer(D.falaise, "0 -22 214 206", "xMin"),
  estacade: mer + D.estacade,
  plage: mer + D.plage,
  bateau: mer + D.bat1,
  manoir: sol + MANOIR,
  boite: sol + BOITE,
  blason: D.blason,
};

export function VueAnecdote({ dessin }: { dessin: DessinAnecdote }) {
  // (dessins fixes du site, aucun texte venant des adhérents)
  return <div className="vue" aria-hidden="true"><div className="qs-decor" dangerouslySetInnerHTML={{ __html: D.etoiles + VUES[dessin] }} /></div>;
}

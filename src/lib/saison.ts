// 🍂 Le décor du site suit les saisons, tout seul, d'après la date du jour à Paris.
export type Saison = "printemps" | "ete" | "automne" | "hiver";
export const SAISONS: Saison[] = ["printemps", "ete", "automne", "hiver"];

/** Saison d'un jour : 20 mars, 21 juin, 22 septembre, 21 décembre */
export function saisonDuMoisJour(mois: number, jour: number): Saison {
  const k = mois * 100 + jour;
  return k >= 320 && k < 621 ? "printemps" : k >= 621 && k < 922 ? "ete" : k >= 922 && k < 1221 ? "automne" : "hiver";
}

/** 🎉 Jours de fête : [nom, premier jour, dernier jour] en mois × 100 + jour. Le logo change d'accessoire (src/app/logos.css), les couleurs restent celles de la saison. */
export const FETES: [string, number, number][] = [
  ["nouvelan", 101, 102], ["noel", 103, 105], ["rois", 106, 106], ["chandeleur", 202, 202], ["amour", 214, 214], ["avril", 401, 401], ["muguet", 501, 501],
  ["musique", 621, 621], ["badminton", 705, 705], ["tricolore", 713, 714], ["rentree", 901, 907], ["halloween", 1025, 1031], ["noel", 1201, 1230], ["nouvelan", 1231, 1231],
];
/** Pour regarder une fête (?saison=halloween) : la saison qui va avec */
export const SAISON_DE_LA_FETE: Record<string, Saison> = {
  nouvelan: "hiver", noel: "hiver", rois: "hiver", chandeleur: "hiver", amour: "hiver", mardigras: "hiver", avril: "printemps", paques: "printemps", muguet: "printemps",
  musique: "ete", badminton: "ete", tricolore: "ete", rentree: "ete", halloween: "automne",
};

/** Haut de l'écran du téléphone (barre de l'heure) : même couleur que le ciel */
export const CIEL: Record<Saison, string> = { printemps: "#9fd8f4", ete: "#42b2ee", automne: "#e58a56", hiver: "#0d1f45" };

/**
 * Script placé tout en haut de la page : il pose la saison AVANT l'affichage (aucun changement de couleur visible).
 * Pour regarder une autre saison : ajouter ?saison=ete à l'adresse (gardé jusqu'à la fermeture de l'onglet, ?saison=auto pour revenir).
 * Marche aussi avec une fête : ?saison=noel, halloween, paques… Le script prépare aussi la page de chargement (une fois par visite).
 */
export const SCRIPT_SAISON = `(function(){
var H=document.documentElement,C=${JSON.stringify(CIEL)},F=${JSON.stringify(FETES)},S=${JSON.stringify(SAISON_DE_LA_FETE)};
function a(o,k){return Object.prototype.hasOwnProperty.call(o,k)}
function jour(){var m,j,n;
try{var p=new Date().toLocaleDateString('en-US',{timeZone:'Europe/Paris'}).split('/');m=+p[0];j=+p[1];n=+p[2]}catch(e){}
if(!m||!j||!n){var d=new Date();m=d.getMonth()+1;j=d.getDate();n=d.getFullYear()}
return {n:n,k:m*100+j}}
function saison(k){return k>=320&&k<621?'printemps':k>=621&&k<922?'ete':k>=922&&k<1221?'automne':'hiver'}
function fete(t){var k=t.k,i,y=t.n,g=y%19,b=y/100|0,c=y%100,h=(19*g+b-(b/4|0)-((b-((b+8)/25|0)+1)/3|0)+15)%30,l=(32+2*(b%4)+2*(c/4|0)-h-c%4)%7,m=h+l-7*((g+11*h+22*l)/451|0)+114;
var P=Date.UTC(y,(m/31|0)-1,m%31+1),e=Math.round((Date.UTC(y,(k/100|0)-1,k%100)-P)/864e5);
if(e>=-1&&e<=1)return 'paques';if(e===-47)return 'mardigras';
for(i=0;i<F.length;i++)if(k>=F[i][1]&&k<=F[i][2])return F[i][0];return ''}
function choisie(){try{var v=(location.search.match(/[?&]saison=([a-z]+)/)||[])[1];
if(v)sessionStorage.setItem('saccb_saison',v);
v=sessionStorage.getItem('saccb_saison');return v&&(a(S,v)||a(C,v))?v:''}catch(e){return ''}}
function poser(){var v=choisie(),t=jour(),f=v?(a(S,v)?v:''):fete(t),s=v?(S[f]||v):saison(t.k),m;
if(f)H.setAttribute('data-fete',f);else H.removeAttribute('data-fete');
if(H.getAttribute('data-saison')!==s)H.setAttribute('data-saison',s);
m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute('content',C[s])}
poser();try{if(!sessionStorage.getItem('saccb_splash_done'))H.setAttribute('data-splash','1')}catch(e){}
document.addEventListener('DOMContentLoaded',poser);
document.addEventListener('visibilitychange',function(){if(!document.hidden)poser()})})();`;

/** Fin de la page de chargement (script posé juste après elle, au début de la page) */
export const SCRIPT_CHARGEMENT = `(function(){var H=document.documentElement;if(!H.getAttribute('data-splash'))return;
setTimeout(function(){H.setAttribute('data-splash','fin');try{sessionStorage.setItem('saccb_splash_done','1')}catch(e){}
setTimeout(function(){H.removeAttribute('data-splash')},500)},2000)})();`;

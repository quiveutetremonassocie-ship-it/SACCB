// 🍂 Le décor du site suit les saisons, tout seul, d'après la date du jour à Paris.
export type Saison = "printemps" | "ete" | "automne" | "hiver";
export const SAISONS: Saison[] = ["printemps", "ete", "automne", "hiver"];

/** Saison d'un jour : 20 mars, 21 juin, 22 septembre, 21 décembre */
export function saisonDuMoisJour(mois: number, jour: number): Saison {
  const k = mois * 100 + jour;
  return k >= 320 && k < 621 ? "printemps" : k >= 621 && k < 922 ? "ete" : k >= 922 && k < 1221 ? "automne" : "hiver";
}

/** 🎅 Bonnet de Noël sur le logo : du 1er décembre au 6 janvier */
export function estNoel(mois: number, jour: number): boolean {
  const k = mois * 100 + jour;
  return k >= 1201 || k <= 106;
}

/** Haut de l'écran du téléphone (barre de l'heure) : même couleur que le ciel */
export const CIEL: Record<Saison, string> = { printemps: "#9fd8f4", ete: "#42b2ee", automne: "#e58a56", hiver: "#0d1f45" };

/**
 * Script placé tout en haut de la page : il pose la saison AVANT l'affichage (aucun changement de couleur visible).
 * Pour regarder une autre saison : ajouter ?saison=ete à l'adresse (gardé jusqu'à la fermeture de l'onglet, ?saison=auto pour revenir).
 * ?saison=noel montre l'hiver avec le bonnet de Noël. Le script prépare aussi la page de chargement (une fois par visite).
 */
export const SCRIPT_SAISON = `(function(){
var H=document.documentElement,C=${JSON.stringify(CIEL)};
function duJour(){var m,j;
try{var p=new Date().toLocaleDateString('en-US',{timeZone:'Europe/Paris'}).split('/');m=+p[0];j=+p[1]}catch(e){}
if(!m||!j){var d=new Date();m=d.getMonth()+1;j=d.getDate()}
var k=m*100+j;return k}
function saison(k){return k>=320&&k<621?'printemps':k>=621&&k<922?'ete':k>=922&&k<1221?'automne':'hiver'}
function choisie(){try{var a=(location.search.match(/[?&]saison=([a-z]+)/)||[])[1];
if(a)sessionStorage.setItem('saccb_saison',a);
a=sessionStorage.getItem('saccb_saison');return a&&(a==='noel'||Object.prototype.hasOwnProperty.call(C,a))?a:''}catch(e){return ''}}
function poser(){var a=choisie(),k=duJour(),n=a?a==='noel':k>=1201||k<=106,s=a==='noel'?'hiver':a||saison(k);
if(n)H.setAttribute('data-fete','noel');else H.removeAttribute('data-fete');
if(H.getAttribute('data-saison')!==s)H.setAttribute('data-saison',s);
var t=document.querySelector('meta[name="theme-color"]');if(t)t.setAttribute('content',C[s])}
poser();try{if(!sessionStorage.getItem('saccb_splash_done'))H.setAttribute('data-splash','1')}catch(e){}
document.addEventListener('DOMContentLoaded',poser);
document.addEventListener('visibilitychange',function(){if(!document.hidden)poser()})})();`;

/** Fin de la page de chargement (script posé juste après elle, au début de la page) */
export const SCRIPT_CHARGEMENT = `(function(){var H=document.documentElement;if(!H.getAttribute('data-splash'))return;
setTimeout(function(){H.setAttribute('data-splash','fin');try{sessionStorage.setItem('saccb_splash_done','1')}catch(e){}
setTimeout(function(){H.removeAttribute('data-splash')},500)},2000)})();`;

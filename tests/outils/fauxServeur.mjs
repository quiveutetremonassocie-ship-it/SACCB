import { createHash, createHmac } from "node:crypto";
// 🧪 Fait tourner le vrai code du serveur (supabase/functions/public-api/index.ts) dans Node,
// avec une FAUSSE base de données en mémoire et AUCUNE connexion vers l'extérieur :
// - les lectures/écritures de la base sont servies par `base` ci-dessous (jamais la vraie base) ;
// - tout autre appel réseau (Brevo, Resend, HelloAsso, Google…) est intercepté et noté, jamais envoyé.
import { compiler } from "./compiler.mjs";

const URL_FAUSSE_BASE = "http://fausse-base.test";

export const ENV = {
  SUPABASE_URL: URL_FAUSSE_BASE,
  SUPABASE_SERVICE_ROLE_KEY: "fausse-cle",
  BREVO_API_KEY: "fausse-cle-brevo", // présente pour que le serveur PRÉPARE les mails : ils sont interceptés
  RESEND_API_KEY: "fausse-cle-resend",
  CRON_SECRET: "secret-taches-test",
  HELLOASSO_WEBHOOK_SECRET: "secret-helloasso-test",
  BREVO_INBOUND_SECRET: "secret-inbound-test",
  REFUS_MS: "0", // (la durée fixe d'un refus a son propre test)
  ATTENTE_CODE_OUBLIE_MS: "0",
  PBKDF2_ITERATIONS: "5000", // (chiffrement des mots de passe : 300 000 tours en vrai, moins ici pour aller vite)
};

export const etat = {
  base: null, // contenu de la fausse base (objet JSON)
  ecritures: 0,
  ecrituresMembres: 0, // écritures qui ont changé la liste des adhérents
  appelsExterieurs: [], // { url, corps } : tout ce qui aurait quitté le serveur
  mailsReussis: false, // true : le faux Brevo et le faux Resend répondent « envoyé » (le mail reste intercepté, rien ne sort)
  panneEcriture: [], // une fonction par écriture à faire échouer (elle peut simuler quelqu'un qui enregistre au même moment)
  panneBase: false, // true : la base ne répond plus aux lectures
  fichiers: {}, // faux stockage : { bucket: { chemin: Uint8Array } }
  panneStockage: false, // true : aucun fichier ne peut être enregistré
  externe: null, // (url, init) => Response | null : réponse imposée à un appel extérieur précis (ex. fausse Wikipédia) ; rien ne sort
};

/** Mails que le serveur a essayé d'envoyer (interceptés) */
export const mailsIntercepte = () =>
  etat.appelsExterieurs.filter((a) => a.corps && /brevo\.com|resend\.com/.test(a.url)).map((a) => a.corps);

const reponseJson = (v, status = 200) => new Response(JSON.stringify(v), { status, headers: { "Content-Type": "application/json" } });

async function fauxFetch(entree, init = {}) {
  const url = new URL(typeof entree === "string" ? entree : entree.url ?? String(entree));
  const methode = (init.method || entree.method || "GET").toUpperCase();
  const corps = init.body ?? null;

  if (url.origin !== URL_FAUSSE_BASE) {
    // 🚫 Rien ne sort : on note l'appel et on répond « service indisponible »
    let lu = corps;
    try { lu = JSON.parse(String(corps)); } catch { /* texte brut */ }
    etat.appelsExterieurs.push({ url: url.href, corps: lu });
    const imposee = etat.externe ? await etat.externe(url.href, init) : null;
    if (imposee) return imposee;
    if (etat.mailsReussis && /^api\.(brevo|resend)\.com$/.test(url.hostname)) return reponseJson({ messageId: "test" }, 201);
    return reponseJson({ message: "intercepté par les tests" }, 503);
  }

  // Fausse API de la base (format PostgREST utilisé par supabase-js)
  if (url.pathname === "/rest/v1/saccb_db") {
    const q = url.searchParams;
    if (methode === "GET") {
      // (un nombre : seulement les n prochaines lectures échouent)
      if (etat.panneBase === true || (etat.panneBase > 0 && etat.panneBase--)) return reponseJson({ message: "base en panne (test)" }, 500);
      if ((q.get("select") || "").startsWith("rev:")) return reponseJson({ rev: String(etat.base._rev ?? ""), ...(q.get("select").includes("interclubs:data->interclubs") ? { interclubs: structuredClone(etat.base.interclubs ?? null) } : {}) });
      return reponseJson({ data: structuredClone(etat.base) });
    }
    if (methode === "PATCH") {
      if (etat.panneEcriture.length) { etat.panneEcriture.shift()(); return reponseJson({ message: "écriture en panne (test)" }, 500); }
      const attendu = q.get("data->>_rev");
      const rev = etat.base._rev;
      const ok = attendu === null || (attendu === "is.null" ? rev == null : attendu === "eq." + String(rev));
      if (!ok) return reponseJson([]);
      const avant = JSON.stringify(etat.base.membres);
      etat.base = JSON.parse(String(corps)).data;
      etat.ecritures++;
      if (JSON.stringify(etat.base.membres) !== avant) etat.ecrituresMembres++;
      return reponseJson([{ id: 1 }]);
    }
  }
  // Faux stockage de fichiers : etat.fichiers = { bucket: { "dossier/nom.jpg": Uint8Array } }
  const liste = url.pathname.match(/^\/storage\/v1\/object\/list\/([^/]+)$/);
  if (liste && methode === "POST") {
    const prefixe = String(JSON.parse(String(corps || "{}")).prefix || "");
    const contenu = etat.fichiers[liste[1]] || {};
    const vus = new Map();
    for (const [chemin, octets] of Object.entries(contenu)) {
      if (prefixe && !chemin.startsWith(prefixe + "/")) continue;
      const reste = prefixe ? chemin.slice(prefixe.length + 1) : chemin;
      const [nom, ...sous] = reste.split("/");
      vus.set(nom, sous.length
        ? { name: nom, id: null }
        : { name: nom, id: "f-" + nom, created_at: "2026-11-01T00:00:00Z", metadata: { size: octets.length, mimetype: "image/jpeg" } });
    }
    return reponseJson([...vus.values()]);
  }
  // Lien temporaire (createSignedUrl)
  const signe = url.pathname.match(/^\/storage\/v1\/object\/sign\/([^/]+)\/(.+)$/);
  if (signe && methode === "POST") {
    const chemin = decodeURIComponent(signe[2]);
    return etat.fichiers[signe[1]]?.[chemin] ? reponseJson({ signedURL: "/object/sign/" + signe[1] + "/" + chemin + "?token=t" }) : reponseJson({ error: "introuvable" }, 400);
  }
  // Suppression (remove) : DELETE /object/<bucket> { prefixes: [...] }
  const supp = url.pathname.match(/^\/storage\/v1\/object\/([^/]+)$/);
  if (supp && methode === "DELETE") {
    const { prefixes = [] } = JSON.parse(String(corps || "{}"));
    for (const p of prefixes) if (etat.fichiers[supp[1]]) delete etat.fichiers[supp[1]][p];
    return reponseJson(prefixes.map((name) => ({ name })));
  }
  // Envoi (upload) : POST /object/<bucket>/<chemin>
  const envoi = url.pathname.match(/^\/storage\/v1\/object\/([^/]+)\/(.+)$/);
  if (envoi && (methode === "POST" || methode === "PUT")) {
    const chemin = decodeURIComponent(envoi[2]);
    if (etat.panneStockage) return reponseJson({ message: "stockage en panne (test)" }, 500);
    etat.fichiers[envoi[1]] = etat.fichiers[envoi[1]] || {};
    if (etat.fichiers[envoi[1]][chemin] && methode === "POST" && new Headers(init.headers || {}).get("x-upsert") !== "true") return reponseJson({ error: "Duplicate", message: "The resource already exists" }, 400);
    const octets = corps instanceof Uint8Array ? corps : corps instanceof ArrayBuffer ? new Uint8Array(corps) : corps && typeof corps.arrayBuffer === "function" ? new Uint8Array(await corps.arrayBuffer()) : new TextEncoder().encode(String(corps ?? ""));
    etat.fichiers[envoi[1]][chemin] = octets;
    return reponseJson({ Key: envoi[1] + "/" + chemin });
  }
  const lecture = url.pathname.match(/^\/storage\/v1\/object\/(?:authenticated\/)?([^/]+)\/(.+)$/);
  if (lecture && methode === "GET") {
    const octets = etat.fichiers[lecture[1]]?.[decodeURIComponent(lecture[2])];
    return octets ? new Response(octets, { status: 200, headers: { "Content-Type": "application/octet-stream" } }) : reponseJson({ error: "introuvable" }, 404);
  }
  // Autres tables / appels : vide
  return reponseJson([]);
}

let gestionnaire = null;
let n = 0;

// Travail continué après la réponse (mails, alertes) : `appeler` attend qu'il soit fini, pour ne pas déborder sur le test suivant
const enCours = new Set();
globalThis.EdgeRuntime = { waitUntil: (p) => { enCours.add(p); p.finally(() => enCours.delete(p)); } };
const finDuTravail = async () => { while (enCours.size) await Promise.allSettled([...enCours]); };

/** Charge le serveur une seule fois */
export async function demarrer() {
  if (gestionnaire) return;
  globalThis.fetch = fauxFetch;
  Date.now = () => maintenantReel() + decalageHorloge;
  globalThis.Deno = {
    env: { get: (k) => ENV[k] },
    serve: (f) => { gestionnaire = f; },
  };
  // Le serveur est en plusieurs fichiers : chacun est compilé, et les liens entre eux suivent
  const liens = (s) => s.replace(/from "\.\/(\w+)\.ts"/g, 'from "./$1.mjs"');
  for (const nom of ["bonPdfDonnees", "bonPdf", "assemblees", "decorMail", "faqOrigine", "retourArriere"]) compiler(`supabase/functions/public-api/${nom}.ts`, `${nom}.mjs`, liens);
  const url = compiler("supabase/functions/public-api/index.ts", "serveur.mjs", (s) =>
    liens(s).replace(/import \{ createClient \} from "https:\/\/esm\.sh\/@supabase\/supabase-js@[\d.]+";/, `import { createClient } from "@supabase/supabase-js";`)
      + "\nexport { merge3, erreurScoreLive, lireClassementBwf, lireCalendrierBwf, actualiserClassementBwf, jetonDesabonnement, derniereAlerte, texteDepuisHtml, problemesAnnonces, dernierProbleme, signalerProbleme, rappelsAEnvoyer, memeNom, designe };\n");
  const mod = await import(url);
  if (!gestionnaire) throw new Error("Le serveur n'a pas démarré");
  mod.problemesAnnonces.set("mail", Infinity); // le faux Brevo refuse tout : l'alerte « un mail n'est pas parti » a son propre test
  return mod;
}

// ⏱️ Le serveur garde la page publique 5 s en mémoire (et la ressert tant que le numéro de version de la base ne bouge pas).
// Un test qui change la base à la main (sans passer par le serveur) doit voir la nouvelle version tout de suite :
// on fait comme la vraie base (nouveau numéro de version) et on avance l'horloge du serveur au-delà des 5 s.
// Sans ça, un test pouvait recevoir la page d'un test précédent selon la vitesse de la machine.
const maintenantReel = Date.now.bind(Date);
let decalageHorloge = 0;
/** Fait passer le temps pour le serveur (les compteurs « 5 essais par heure » repartent de zéro) */
export const avancerHorloge = (ms) => { decalageHorloge += ms; };
let derniereEmpreinte = null;
let revManuelle = 0;
function baseChangeeALaMain() {
  const empreinte = JSON.stringify(etat.base);
  if (empreinte === derniereEmpreinte) return;
  if (derniereEmpreinte !== null) {
    const avant = JSON.parse(derniereEmpreinte);
    if (avant?._rev === etat.base?._rev) etat.base._rev = 10_000_000 + ++revManuelle; // un nombre, comme la vraie base
    decalageHorloge += 6_000;
  }
  derniereEmpreinte = JSON.stringify(etat.base);
}

/** Envoie une requête au serveur comme le ferait le site ; chaque appel a sa propre adresse IP sauf si `ip` est donnée */
/** 🎫 Jeton de session d'une fiche de la fausse base, signé comme le vrai serveur (la session d'un adhérent déjà connecté) */
export function jetonDe(email, membreId) {
  const m = (etat.base?.membres || []).find((x) => String(x.id) === String(membreId) && String(x.email || "").toLowerCase() === String(email).toLowerCase());
  if (!m) return undefined;
  const v = createHash("sha256").update("code:" + String(m.code || "")).digest("hex").slice(0, 16);
  const corps = Buffer.from(JSON.stringify({ i: String(m.id), e: String(m.email || "").toLowerCase(), v, x: Date.now() + 61 * 86400_000 })).toString("base64url");
  return corps + "." + createHmac("sha256", "session-adherent:" + ENV.SUPABASE_SERVICE_ROLE_KEY).update(corps).digest("base64url");
}
// Les actions que le site envoie toujours avec le jeton de l'appareil : les tests l'ajoutent tout seuls (sauf `sansJeton: true`)
const AVEC_JETON = new Set(["check_session", "fetch_public", "accepter_conditions", "sondage_repondre", "tournoi_partenaire", "tournoi_attente", "tournoi_retrait", "changer_profil"]);

export async function appeler(corps, ip, entetes = {}) {
  if (AVEC_JETON.has(corps?.action) && corps.email && corps.membreId && !("jeton" in corps) && corps.sansJeton !== true) {
    const jeton = jetonDe(corps.email, corps.membreId);
    if (jeton) corps = { ...corps, jeton };
  }
  if (corps?.action === "fetch_public" && !corps.email && etat.base) baseChangeeALaMain();
  const req = new Request("http://serveur.test/", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip || `10.0.${Math.floor(++n / 250)}.${n % 250}`, ...entetes },
    body: JSON.stringify(corps),
  });
  const res = await gestionnaire(req);
  const texte = await res.text();
  await finDuTravail();
  if (corps?.action === "fetch_public" && !corps.email && etat.base) derniereEmpreinte = JSON.stringify(etat.base);
  let json = null;
  try { json = JSON.parse(texte); } catch { /* pas du JSON */ }
  return { status: res.status, texte, json, entetes: res.headers };
}

/** Requête brute sur une adresse précise (ex. lien de désinscription appelé par Gmail : POST …?desabonner=JETON) */
export async function appelerAdresse(chemin, methode = "GET", corps = null) {
  const req = new Request("http://serveur.test/" + chemin, {
    method: methode,
    headers: { "x-forwarded-for": `10.9.${Math.floor(++n / 250)}.${n % 250}`, ...(corps ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    body: corps,
  });
  const res = await gestionnaire(req);
  await finDuTravail();
  return { status: res.status, texte: await res.text(), location: res.headers.get("location"), type: res.headers.get("content-type") };
}

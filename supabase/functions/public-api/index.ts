import { createClient } from "https://esm.sh/@supabase/supabase-js@2.121.0";
import { Buffer } from "node:buffer"; // conversion base64 native (rapide) pour la sauvegarde des fichiers
import { dessinerBonPdf } from "./bonPdf.ts";
import { assembleesDe, contenuAG, destinatairesAG, envoisDe, lireFormulaire, mailConvocation, rangerAssemblees, repondreAG, vueAssemblees, vueBureau } from "./assemblees.ts";
import type { AG, EnvoiAG } from "./assemblees.ts";
import { habillerMail } from "./decorMail.ts";
import { FAQ_ORIGINE, questionsAide } from "./faqOrigine.ts";
import { ancienDelta, annulerDelta, cheminsRetires, cleElement, differences, estMatch, fusionJournal, isIdList, isPlainObject, sameValue, stableStringify } from "./retourArriere.ts";
import type { Delta } from "./retourArriere.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// 🌍 Sites autorisés à lire les réponses du serveur depuis un NAVIGATEUR (CORS) : saccb.fr seulement
// (+ l'ordinateur de développement). Un autre site ne peut plus lire les réponses.
// Rappel : ça ne bloque pas les appels sans navigateur (tâches GitHub, sauvegarde de nuit, HelloAsso, Brevo,
// agendas des téléphones) : la vraie protection reste côté serveur (codes, jetons, secrets, limites).
const ORIGINES_AUTORISEES = new Set(["https://saccb.fr", "https://www.saccb.fr"]);
export function origineAutorisee(origine: string | null): string {
  if (origine && (ORIGINES_AUTORISEES.has(origine) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origine))) return origine;
  return "https://saccb.fr";
}
function avecOrigine(req: Request, res: Response): Response {
  try {
    res.headers.set("Access-Control-Allow-Origin", origineAutorisee(req.headers.get("origin")));
    res.headers.append("Vary", "Origin");
  } catch { /* en-têtes figés (redirection) : rien à faire */ }
  return res;
}

// Rate limiting général (par IP, reset au redéploiement)
const rateLimitMap = new Map<string, { count: number; reset: number }>();
const RATE_LIMIT = 120; // max 120 requêtes (jour de tournoi : tous les téléphones du gymnase partagent la même IP)
const RATE_WINDOW = 60_000; // par minute

function isRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(ip);
  if (!entry || now > entry.reset) {
    rateLimitMap.set(ip, { count: 1, reset: now + RATE_WINDOW });
    return false;
  }
  entry.count++;
  return entry.count > RATE_LIMIT;
}

// Rate limiting spécifique formulaire de contact (max 3 par heure par IP)
const contactLimitMap = new Map<string, { count: number; reset: number }>();

const CONTACTS_PAR_JOUR = 50; // un club reçoit quelques messages par semaine
function isContactRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = contactLimitMap.get(ip);
  if (!entry || now > entry.reset) {
    contactLimitMap.set(ip, { count: 1, reset: now + 3_600_000 }); // 1 heure
    return false;
  }
  entry.count++;
  return entry.count > 3; // max 3 messages par heure
}

// Rate limiting spécifique forgot_code (max 5 par heure par IP) - empêche l'énumération d'emails
const forgotLimitMap = new Map<string, { count: number; reset: number }>();

function isForgotRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = forgotLimitMap.get(ip);
  if (!entry || now > entry.reset) {
    forgotLimitMap.set(ip, { count: 1, reset: now + 3_600_000 }); // 1 heure
    return false;
  }
  entry.count++;
  return entry.count > 5;
}

// « Code oublié » : max 3 mails par heure pour une même adresse
const forgotEmailMap = new Map<string, { count: number; reset: number }>();
function isForgotEmailLimited(email: string, max = 3): boolean {
  const now = Date.now();
  const entry = forgotEmailMap.get(email);
  if (!entry || now > entry.reset) { forgotEmailMap.set(email, { count: 1, reset: now + 3_600_000 }); return false; }
  entry.count++;
  return entry.count > max;
}
// 🔐 Code de connexion admin : 10 mails par heure au plus. Avec 5 essais par code, un mot de passe volé ne permet pas de tomber sur le bon.
const tropDeCodesMail = (email: string) => isForgotEmailLimited(`code:${email}`, 10);

// Rate limiting login (max 10 tentatives par 15 min par IP) - protection brute force
const loginLimitMap = new Map<string, { count: number; reset: number }>();

function isLoginRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = loginLimitMap.get(ip);
  if (!entry || now > entry.reset) {
    loginLimitMap.set(ip, { count: 1, reset: now + 900_000 }); // 15 min
    return false;
  }
  entry.count++;
  return entry.count > 10;
}

// 🔒 Verrouillage par compte (email) : 5 échecs en 15 min → bloqué 30 min
// (complémentaire au rate-limit par IP : protège même si l'attaquant change d'IP)
const accountLockMap = new Map<string, { fails: number; lockUntil: number; firstFail: number }>();

function isAccountLocked(email: string): { locked: boolean; minutesLeft?: number } {
  const e = accountLockMap.get(email);
  if (!e) return { locked: false };
  const now = Date.now();
  if (e.lockUntil > now) {
    return { locked: true, minutesLeft: Math.ceil((e.lockUntil - now) / 60_000) };
  }
  return { locked: false };
}

// 🗄️ Le serveur tourne en plusieurs exemplaires, qui redémarrent souvent : gardés seulement en mémoire, les essais ratés
// repartiraient de zéro à chaque exemplaire. Ils sont donc aussi rangés dans le stockage privé, et relus toutes les 15 s.
const COFFRE_ECHECS = "securite/echecs.json";
type EssaisRates = { fails: number; lockUntil: number; firstFail: number };
let echecsLusA = 0;
const echecsRanges = new Set<string>(); // comptes présents dans le fichier
const essaisRecents = (e: EssaisRates) => e.lockUntil > Date.now() || Date.now() - e.firstFail < 900_000;
async function chargerEchecs(): Promise<void> {
  if (Math.abs(Date.now() - echecsLusA) < 15_000) return;
  echecsLusA = Date.now();
  const ranges = (await lireCoffre<Record<string, EssaisRates>>(clientCoffre(), COFFRE_ECHECS)) ?? {};
  echecsRanges.clear();
  for (const [email, e] of Object.entries(ranges)) {
    echecsRanges.add(email);
    if (!essaisRecents(e)) continue;
    const ici = accountLockMap.get(email);
    if (!ici || !essaisRecents(ici) || e.fails > ici.fails || e.lockUntil > ici.lockUntil) accountLockMap.set(email, { ...e });
  }
}
let rangementEchecs: Promise<unknown> = Promise.resolve(); // un rangement à la fois
function rangerEchecs(email: string): void {
  rangementEchecs = rangementEchecs.then(async () => {
    const sb = clientCoffre();
    const ranges = (await lireCoffre<Record<string, EssaisRates>>(sb, COFFRE_ECHECS)) ?? {};
    const ici = accountLockMap.get(email), la = ranges[email];
    if (!ici) delete ranges[email];
    else ranges[email] = la && essaisRecents(la) && (la.fails > ici.fails || la.lockUntil > ici.lockUntil) ? la : ici;
    await ecrireCoffre(sb, COFFRE_ECHECS, Object.fromEntries(Object.entries(ranges).filter(([, e]) => essaisRecents(e)).slice(-500)));
    if (ici) echecsRanges.add(email); else echecsRanges.delete(email);
  }).catch((e) => console.error("[essais ratés]", e));
  enTacheDeFond(rangementEchecs);
}

const SANS_COMPTEUR = "cle-de-session";
/** Compteur d'essais du compte ; une clé de session (signée, impossible à deviner) n'en a pas besoin et n'est pas bloquée par un inconnu */
const compteurDe = (email: string, code: unknown) => estCleSession(code) ? SANS_COMPTEUR : email.toLowerCase().trim();
const comptesBloques = new Set<string>(); // comptes qui viennent d'être bloqués (🔔 annoncé au propriétaire si c'est un admin)
function recordLoginFailure(email: string): void {
  if (email === SANS_COMPTEUR) return;
  const now = Date.now();
  const e = accountLockMap.get(email);
  if (!e || now - e.firstFail > 900_000) {
    // reset la fenêtre toutes les 15 min
    accountLockMap.set(email, { fails: 1, lockUntil: 0, firstFail: now });
    rangerEchecs(email);
    return;
  }
  e.fails++;
  if (e.fails >= 5) {
    e.lockUntil = now + 1_800_000; // bloqué 30 min
    comptesBloques.add(email);
  }
  rangerEchecs(email);
}

function clearLoginFailures(email: string): void {
  accountLockMap.delete(email);
  if (echecsRanges.has(email)) rangerEchecs(email);
}

// 🔒 Accès admin directs (chargement / enregistrement / actions admin) : mêmes protections que la connexion
const adminEchecsIp = new Map<string, { n: number; reset: number }>();
function adminBloque(email: string, ip: string): Response | null {
  const lock = isAccountLocked(email);
  if (lock.locked) return json({ ok: false, reason: `Compte temporairement bloqué après plusieurs tentatives. Réessayez dans ${lock.minutesLeft} min.` }, 429);
  const e = adminEchecsIp.get(ip);
  if (e && e.reset > Date.now() && e.n >= 20) return json({ ok: false, reason: "Trop de tentatives. Réessayez dans 15 minutes." }, 429);
  return null;
}
function adminEchec(email: string, ip: string): void {
  if (email) recordLoginFailure(email);
  const now = Date.now();
  const e = adminEchecsIp.get(ip);
  if (!e || e.reset < now) adminEchecsIp.set(ip, { n: 1, reset: now + 900_000 });
  else e.n++;
}

// 🔑 2FA admin par email : stocké en DB (les Edge Functions sont stateless,
// une map en mémoire ne survit pas entre 2 invocations)
type TwoFAEntry = { email: string; codeHash: string; expires: number; essais?: number };
// 🛡️ APPAREILS VÉRIFIÉS : une fois le code du mail donné, l'appareil reçoit une preuve (valable 14 jours) qu'il joint à
// CHAQUE demande admin. Sans elle, le bon mot de passe ne suffit pas, même en parlant directement au serveur
// (avant le 2026-12-23, le code n'était demandé que par l'écran de connexion).
// La base ne garde que l'empreinte de la preuve : la lire ne permet pas de se faire passer pour l'appareil.
type TfaTrust = { email: string; empreinte?: string; token?: string; expires: number }; // (token : preuves d'avant le 2026-12-23)
const APPAREILS_MAX = 8; // par admin : ordinateur, téléphone, appli sur l'écran d'accueil…
function getTrustList(d: Record<string, unknown>): TfaTrust[] {
  const now = Date.now();
  return ((d.tfaTrusted || []) as TfaTrust[]).filter((t) => t && t.expires > now);
}
/** Preuve encore valable, au moins pour `reste` millisecondes ? */
async function appareilVerifie(d: Record<string, unknown>, email: string, token: string, reste = 0): Promise<boolean> {
  if (!token || token.length > 200) return false;
  const empreinte = await sha256Hex(token);
  return getTrustList(d).some((t) => t.email === email && t.expires > Date.now() + reste
    && (t.empreinte ? constantTimeEqual(t.empreinte, empreinte) : !!t.token && constantTimeEqual(t.token, token)));
}
/** 🔒 Compteur d'essais ratés à regarder : celui du compte, ou celui de l'appareil s'il a déjà donné le code du mail à cet admin.
 *  Sans ça, un inconnu qui tape 5 faux mots de passe avec l'adresse d'un admin lui fermerait l'administration, autant de fois qu'il veut. */
async function cleVerrou(d: Record<string, unknown> | undefined, email: string, body: Record<string, unknown>, codeVerifie: string): Promise<string> {
  const e = email.toLowerCase().trim(), preuve = String(body.trustToken || "").trim();
  if (estCleSession(codeVerifie)) return SANS_COMPTEUR; // (le code vérifié, pas « body.code » : on ne glisse pas une clé à côté d'un essai)
  return d && preuve && await appareilVerifie(d, e, preuve) ? `appareil:${(await sha256Hex(preuve)).slice(0, 24)}` : e;
}
/** Double vérification coupée, ou appareil qui a déjà donné le code du mail */
async function appareilReconnu(d: Record<string, unknown>, email: string, body: Record<string, unknown>): Promise<boolean> {
  return d.require2FA !== true || await appareilVerifie(d, email.toLowerCase().trim(), String(body.trustToken || "").trim());
}
/** Réponse de refus si le mot de passe est bon mais que l'appareil n'a jamais donné le code du mail (sinon null) */
async function refusAppareil(d: Record<string, unknown>, email: string, body: Record<string, unknown>, ip: string): Promise<Response | null> {
  if (await appareilReconnu(d, email, body)) return null;
  noterBlocage(ip, String(body.action || "admin"), "Double vérification : appareil non vérifié");
  return json({ ok: false, requires2FA: true, reason: "Cet appareil n'est pas vérifié. Déconnecte-toi, puis reconnecte-toi à l'administration : tu recevras un code par mail." }, 401);
}
async function issueTrustToken(d: Record<string, unknown>, email: string): Promise<string> {
  const token = crypto.randomUUID() + crypto.randomUUID();
  const autres = getTrustList(d).filter((t) => t.email !== email);
  const siens = getTrustList(d).filter((t) => t.email === email).sort((a, b) => a.expires - b.expires).slice(-(APPAREILS_MAX - 1));
  // 15 jours, mais la connexion redemande un code à partir du 14e : une session ouverte ne se coupe jamais en plein travail
  d.tfaTrusted = [...autres, ...siens, { email, empreinte: await sha256Hex(token), expires: Date.now() + 15 * 24 * 60 * 60 * 1000 }];
  return token;
}
/** Mot de passe changé : tous les appareils de ce compte devront redonner un code, sauf celui qui vient de le changer */
async function oublierAppareils(d: Record<string, unknown>, email: string, garder = ""): Promise<void> {
  const empreinte = garder ? await sha256Hex(garder) : "";
  d.tfaTrusted = getTrustList(d).filter((t) => t.email !== email.toLowerCase().trim() || (!!garder && (t.empreinte === empreinte || t.token === garder)));
}
// 📱 TÉLÉPHONE DE CONFIANCE du propriétaire (un seul) : reconnu par une preuve gardée dans le téléphone, la base n'en a que l'empreinte.
// Il n'ouvre AUCUN accès (mot de passe et code par mail restent demandés) : il évite seulement le mail à chaque connexion, un par mois suffit.
// Le choisir ou en changer demande un code reçu par mail ; l'enlever n'en demande pas, ça ne fait que remettre les alertes.
type TelConfiance = { id: string; empreinte: string; nom: string; depuis: string; mailLe: string; connexions: number };
const MOIS_CONFIANCE_MS = 30 * 86_400_000;
const telConfianceDe = (d: Record<string, unknown>): TelConfiance | null => isPlainObject(d.telConfiance) && d.telConfiance.empreinte ? d.telConfiance as TelConfiance : null;
const nomAppareil = (ua: string) => /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "téléphone Android" : "appareil";
/** La base sans ce qui sert à reconnaître les appareils et le PC de sauvegarde (jamais dans l'admin ni dans une sauvegarde) */
function sansAppareils(d: Record<string, unknown>): Record<string, unknown> {
  const { alertesConnexion: _alertes, telConfiance: _tel, twoFAPending: _codes, tfaTrusted: _appareils, clePC: _cle, ...reste } = d;
  return reste;
}
/** 6 chiffres tirés par le générateur sûr du système (Math.random se devine) */
function code6Chiffres(): string {
  const n = new Uint32Array(1);
  do crypto.getRandomValues(n); while (n[0] >= 4_294_800_000); // (pas de chiffre plus fréquent qu'un autre)
  return String(100000 + (n[0] % 900000));
}

// 🔑 CLÉ DU PC DE SAUVEGARDE : le script de nuit ne peut pas lire un code reçu par mail. Il utilise cette clé à la place du
// mot de passe. Elle ne sert QU'À télécharger la sauvegarde. Créée dans le Journal par le propriétaire, montrée une seule fois.
type ClePC = { empreinte?: string; creeLe?: string; utiliseeLe?: string; fermee?: boolean };
const PREFIXE_CLE_PC = "sauv_";
// Tant que la clé n'a jamais servi, l'ancienne méthode du PC (mot de passe seul) reste acceptée pour ne pas rater de sauvegarde.
// Elle se ferme toute seule à la première sauvegarde faite avec la clé, et de toute façon à cette date.
const FIN_SAUVEGARDE_SANS_CLE = Date.parse("2027-01-10T00:00:00Z");
const clePCDe = (d: Record<string, unknown>): ClePC => (isPlainObject(d.clePC) ? d.clePC as ClePC : {});
async function clePCValide(d: Record<string, unknown>, cle: string): Promise<boolean> {
  const { empreinte } = clePCDe(d);
  return !!empreinte && cle.startsWith(PREFIXE_CLE_PC) && cle.length < 200 && constantTimeEqual(empreinte, await sha256Hex(cle));
}
const ancienneSauvegardeAcceptee = (d: Record<string, unknown>) => !clePCDe(d).utiliseeLe && !clePCDe(d).fermee && Date.now() < FIN_SAUVEGARDE_SANS_CLE;

// 🔒 Longueur des nouveaux mots de passe (les anciens, plus courts, continuent de marcher)
const CODE_MIN = 8, CODE_MIN_ADMIN = 10;
function codeTropCourt(d: Record<string, unknown>, email: string, code: string): string {
  const min = estAdminSite(d, email) ? CODE_MIN_ADMIN : CODE_MIN;
  return code.length < min ? `Le mot de passe doit contenir au moins ${min} caractères${min === CODE_MIN_ADMIN ? " (compte administrateur)" : ""}.` : "";
}

/** Ce qui part vers Google Sheets : jamais les mots de passe (même chiffrés), les accès admin ni le journal */
function pourSheets(d: Record<string, unknown>): Record<string, unknown> {
  const { adminJournal: _j, securiteBlocages: _b, adminCredentials: _a, adminLoginLog: _l, ...reste } = sansAppareils(d);
  const propres = (v: unknown) => Array.isArray(v) ? v.map((x) => isPlainObject(x) ? (({ code: _c, resetTokenHash: _h, resetTokenExpires: _e, ...r }) => r)(x) : x) : v;
  return { ...reste, ...(reste.membres ? { membres: propres(reste.membres) } : {}), ...(reste.demandesInscription ? { demandesInscription: propres(reste.demandesInscription) } : {}) };
}
const SUPER_ADMINS = ["gabin.binay@gmail.com", "hernancm68@hotmail.com"];
function get2FAList(currentData: Record<string, unknown>): TwoFAEntry[] {
  const list = (currentData.twoFAPending || []) as TwoFAEntry[];
  // Purge automatique des entrées expirées
  const now = Date.now();
  return list.filter((e) => e && e.expires > now);
}
function set2FAEntry(currentData: Record<string, unknown>, email: string, codeHash: string): void {
  const list = get2FAList(currentData).filter((e) => e.email !== email);
  list.push({ email, codeHash, expires: Date.now() + 10 * 60_000 });
  currentData.twoFAPending = list;
}
function find2FAEntry(currentData: Record<string, unknown>, email: string): TwoFAEntry | undefined {
  return get2FAList(currentData).find((e) => e.email === email);
}
function delete2FAEntry(currentData: Record<string, unknown>, email: string): void {
  currentData.twoFAPending = get2FAList(currentData).filter((e) => e.email !== email);
}

// Inscriptions (adhésion, tournoi) : compteur par connexion sur 12 h, contre les robots.
// Assez large pour une famille de 5 ou plusieurs personnes sur le wifi du gymnase (avant : 3, tous mélangés).
const registrationLimitMap = new Map<string, { count: number; reset: number }>();

function isRegistrationRateLimited(cle: string, max: number): boolean {
  const now = Date.now();
  const entry = registrationLimitMap.get(cle);
  if (!entry || now > entry.reset) {
    registrationLimitMap.set(cle, { count: 1, reset: now + 12 * 3_600_000 }); // 12 heures
    return false;
  }
  entry.count++;
  return entry.count > max;
}

// 🏆 Jour de tournoi : tout le gymnase est sur le même wifi (une seule adresse) et chaque téléphone s'actualise toutes les 5 s,
// soit 120 demandes en 10 min par téléphone. Ces actions ont donc leur propre limite (100 téléphones) et ne comptent pas dans la
// limite générale. Ce qui reste limité de près : les mauvais codes d'un club et les mauvais mots de passe (100 en 10 min). Un vieux
// lien ne compte pas : un écran géant oublié sur l'ancien lien bloquerait tout le gymnase (et un lien de 24 lettres ne se devine pas).
const ACTIONS_TOURNOI = new Set(["interclub_live", "interclub_get", "interclub_save", "interclub_score", "membre_interne", "membre_interne_score"]);
const compteur = (max: number) => {
  const vus = new Map<string, { count: number; reset: number }>();
  const lire = (ip: string) => { const e = vus.get(ip); return e && Date.now() <= e.reset ? e : undefined; };
  return {
    depasse: (ip: string) => (lire(ip)?.count ?? 0) >= max,
    ajouter: (ip: string) => { const e = lire(ip); if (e) e.count++; else vus.set(ip, { count: 1, reset: Date.now() + 10 * 60_000 }); },
  };
};
const demandesTournoi = compteur(12_000), echecsTournoi = compteur(100);
/** true = trop de demandes depuis cette adresse, ou trop de mauvais codes pour ce club (`cible`) */
function isInterclubRateLimited(ip: string, cible: string): boolean {
  if (echecsTournoi.depasse(`${ip}|${cible}`) || demandesTournoi.depasse(ip)) return true;
  demandesTournoi.ajouter(ip);
  return false;
}
/** Dernier jour d'inscription compris, à l'heure de Paris (été comme hiver) */
const avantLimite = (jour: unknown) => !/^\d{4}-\d{2}-\d{2}$/.test(String(jour ?? "")) || aujourdhuiParis() <= String(jour);

// 🏁 Jour J inter-clubs : vérification d'un score selon le format (1 set / 2 sets gagnants, points cassants ou non)
function erreurScoreLive(sa: number[], sb: number[], f: { sets?: number; points?: number; cassant?: boolean }): string | null {
  const n = Number(f.points) || 21, cassant = f.cassant === true, sets = f.sets === 1 ? 1 : 3;
  const setOk = (x: number, y: number) => {
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0) return false;
    const hi = Math.max(x, y), lo = Math.min(x, y);
    if (cassant) return hi === n && lo < n;
    const plafond = n + 9;
    return (hi === n && lo <= n - 2) || (hi > n && hi < plafond && hi - lo === 2) || (hi === plafond && lo === plafond - 1);
  };
  if (sa.length !== sb.length || sa.length === 0) return "Score incomplet.";
  for (let i = 0; i < sa.length; i++) if (!setOk(sa[i], sb[i])) return "Set " + (i + 1) + " : score impossible.";
  if (sets === 1) return sa.length === 1 ? null : "Ce match se joue en 1 seul set.";
  if (sa.length < 2 || sa.length > 3) return "Ce match se joue en 2 sets gagnants.";
  const ga = sa.filter((v, i) => v > sb[i]).length, gb = sa.length - ga;
  if (sa.length === 2 && ga !== 2 && gb !== 2) return "À 1 set partout, il faut jouer le 3ᵉ set.";
  if (sa.length === 3 && !((ga === 2 && sa[2] > sb[2]) || (gb === 2 && sb[2] > sa[2]))) return "Le 3ᵉ set n'est joué qu'à 1 set partout.";
  return null;
}

// 🏁 Vue « en direct » d'un tournoi inter-clubs : phases + noms des équipes (sans jetons ni codes)
// 🕵️ Journal des actions admin : visible uniquement par le propriétaire du site
const JOURNAL_PROPRIETAIRE = "gabin.binay@gmail.com";
const JOURNAL_MAX = 1000;

const JOURNAL_JOURS = 183; // une modification peut être annulée pendant 6 mois, puis sa copie d'avant est effacée
const limiteRetour = () => new Date(Date.now() - JOURNAL_JOURS * 86_400_000).toISOString();

// Listes suivies : clé dans la base → libellé + façon de nommer un élément (alerte : une suppression prévient le propriétaire par mail)
const extrait = (v: unknown) => { const t = String(v || "").replace(/\s+/g, " ").trim(); return t.length > 60 ? t.slice(0, 57) + "…" : t; };
const COLLECTIONS_JOURNAL: { cle: string; libelle: string; nom: (x: Record<string, unknown>) => string; alerte?: boolean }[] = [
  { cle: "membres", libelle: "Adhérent", nom: (x) => String(x.nom || x.email || x.id), alerte: true },
  { cle: "factures", libelle: "Facture", nom: (x) => `${x.desc || "?"} (${x.montant ?? "?"} €)`, alerte: true },
  { cle: "recettes", libelle: "Recette", nom: (x) => `${x.desc || "?"} (${x.montant ?? "?"} €)`, alerte: true },
  { cle: "config_tournois", libelle: "Tournoi", nom: (x) => String(x.name || x.id), alerte: true },
  { cle: "inscrits_tournoi", libelle: "Inscription tournoi", nom: (x) => String(x.joueurs || x.id), alerte: true },
  { cle: "actualites", libelle: "Actualité", nom: (x) => String(x.title || x.id), alerte: true },
  { cle: "interclubs", libelle: "Tournoi inter-clubs", nom: (x) => String(x.name || x.id), alerte: true },
  { cle: "tshirtOrders", libelle: "Commande t-shirt", nom: (x) => `${x.prenom || ""} ${x.nom || ""}`.trim() || String(x.id), alerte: true },
  { cle: "polls", libelle: "Sondage", nom: (x) => String(x.question || x.id), alerte: true },
  { cle: "officialDocs", libelle: "Document officiel", nom: (x) => String(x.title || x.name || x.id), alerte: true },
  { cle: "faqItems", libelle: "Question FAQ", nom: (x) => String(x.question || x.id), alerte: true },
  { cle: "reunionReports", libelle: "Compte-rendu", nom: (x) => String(x.title || x.id), alerte: true },
  { cle: "archives", libelle: "Saison archivée", nom: (x) => `${x.y1}-${x.y2}` },
  { cle: "bureauMembers", libelle: "Membre du bureau", nom: (x) => `${x.prenom || ""} ${x.nom || ""}`.trim() || String(x.id) },
  { cle: "agendaEvents", libelle: "Événement de l'agenda", nom: (x) => String(x.titre || x.id) },
  { cle: "contactMessages", libelle: "Message reçu", nom: (x) => `${x.name || x.email || "?"} (« ${extrait(x.message)} »)` },
  { cle: "questionsBureau", libelle: "Question au bureau", nom: (x) => `${x.auteurNom || "?"} (« ${extrait(x.texte)} »)` },
  { cle: "agItems", libelle: "Question ou idée pour l'AG", nom: (x) => `« ${extrait(x.text)} »` },
  { cle: "faqPending", libelle: "Question d'adhérent (FAQ)", nom: (x) => `${x.membreNom || "?"} (« ${extrait(x.question)} »)` },
  { cle: "demandesInscription", libelle: "Demande d'inscription", nom: (x) => String(x.nom || x.id) },
  { cle: "invitesInscription", libelle: "Personne notée d'avance", nom: (x) => String(x.nom || x.id) },
  { cle: "attenteReouverture", libelle: "Adresse à prévenir de la réouverture", nom: (x) => String(x.email || x.id) },
  { cle: "attenteTournois", libelle: "Liste d'attente d'un tournoi", nom: (x) => String(x.joueurs || x.nom || x.id) },
  { cle: "cherchePartenaire", libelle: "Recherche de partenaire", nom: (x) => String(x.nom || x.id) },
  { cle: "emailDrafts", libelle: "Brouillon de mail", nom: (x) => `« ${extrait(x.subject) || "sans titre"} »` },
  { cle: "emailHistory", libelle: "Mail dans l'historique", nom: (x) => `« ${extrait(x.subject)} »` },
  { cle: "assemblees", libelle: "Assemblée générale", nom: (x) => `du ${dateFr(new Date(`${x.date}T12:00:00Z`))}` },
  { cle: "adminNotes", libelle: "Note du bloc-notes", nom: (x) => `« ${extrait(x.content)} »` },
];
// Champs trop bavards ou techniques : ignorés dans le détail des modifications
const CHAMPS_IGNORES = new Set(["securiteBlocages", "_rev", "at", "updatedAt", "live", "liveAvantReset", "historique", "virementRemindersSent", "paymentRemindersSent", "resetTokenHash", "resetTokenExpires", "codeJustReset", "votes"]);
const NOMS_CHAMPS: Record<string, string> = {
  ok: "statut payé", montantPaye: "montant payé", code: "mot de passe", nom: "nom", email: "email", tel: "téléphone",
  type: "tarif", sexe: "fille/garçon", enAttente: "mise en attente", photoConsent: "droit à l'image", newsOptIn: "newsletter", conditionsAcceptees: "acceptation des CGU / CGV",
  justificatif: "justificatif", paymentMethod: "mode de paiement", clubs: "clubs", programme: "programme", closed: "fermé", archived: "archivé",
  files: "fichiers", images: "photos", desc: "nom", montant: "montant", date: "date", title: "titre", description: "texte", private: "réservé aux adhérents", masquee: "masquée",
  resolved: "traitée", traitee: "traitée", reponse: "réponse", quota: "places", aTirer: "liste du tirage au sort", dateLimit: "date limite", order: "ordre", answer: "réponse", content: "texte",
};

/** Résumé lisible de ce qu'un enregistrement admin a changé */
function resumeChangements(avant: Record<string, unknown>, apres: Record<string, unknown>): string[] {
  const out: string[] = [];
  const same = sameValue;
  const court = (v: unknown) => (typeof v === "string" || typeof v === "number") && String(v).length > 0 && String(v).length <= 40;
  for (const { cle, libelle, nom, alerte } of COLLECTIONS_JOURNAL) {
    const A = Array.isArray(avant[cle]) ? (avant[cle] as Record<string, unknown>[]) : [];
    const B = Array.isArray(apres[cle]) ? (apres[cle] as Record<string, unknown>[]) : [];
    const mapA = new Map(A.map((x) => [cleElement(x), x]));
    const mapB = new Map(B.map((x) => [cleElement(x), x]));
    // (« Vider l'historique des mails » : une ligne, pas deux cents)
    const lister = (titre: string, l: Record<string, unknown>[]) => {
      if (alerte || l.length <= 5) for (const x of l) out.push(`${titre} : ${nom(x)}`);
      else out.push(`${titre} : ${l.length} éléments`);
    };
    lister(`➕ ${libelle} ajouté(e)`, [...mapB].filter(([id]) => !mapA.has(id)).map(([, x]) => x));
    lister(`🗑 ${libelle} supprimé(e)`, [...mapA].filter(([id]) => !mapB.has(id)).map(([, x]) => x));
    const communs = [...mapA.keys()].filter((k) => mapB.has(k));
    if (!same(communs, [...mapB.keys()].filter((k) => mapA.has(k)))) out.push(`↕️ ${libelle} : ordre changé`);
    for (const [id, b] of mapB) {
      const a = mapA.get(id);
      if (!a || same(a, b)) continue;
      if (cle === "interclubs") out.push(...lignesJourJ(a, b), ...lignesBinomes(a, b));
      // (les binômes d'un tournoi ont leur propre ligne, avec les noms)
      const vu = (x: Record<string, unknown>, k: string) => cle === "interclubs" && k === "clubs" && Array.isArray(x[k]) ? (x[k] as Record<string, unknown>[]).map(({ binomes: _b, updatedAt: _u, ...c }) => c) : x[k];
      const champs = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !CHAMPS_IGNORES.has(k) && !k.startsWith("_") && !same(vu(a, k), vu(b, k)));
      if (champs.length === 0) continue;
      const detail = champs.slice(0, 6).map((k) => {
        const n = NOMS_CHAMPS[k] || k;
        const v = b[k];
        if (k === "code") return "mot de passe changé";
        if (typeof v === "boolean") return `${n} : ${v ? "oui" : "non"}`;
        if (court(v)) return court(a[k]) ? `${n} : ${a[k]} → ${v}` : `${n} → ${v}`;
        return court(a[k]) && (v === undefined || v === null || v === "") ? `${n} retiré, avant : ${a[k]}` : n;
      }).join(", ");
      out.push(`✏️ ${libelle} modifié(e) : ${nom(b)} (${detail}${champs.length > 6 ? "…" : ""})`);
    }
  }
  // Réglages simples de l'association
  const REGLAGES = REGLAGES_JOURNAL;
  for (const [k, n] of Object.entries(REGLAGES)) {
    if (same(avant[k], apres[k])) continue;
    const v = apres[k];
    out.push(`⚙️ ${n}${typeof v === "boolean" ? ` : ${v ? "oui" : "non"}` : (typeof v === "string" || typeof v === "number") && String(v).length <= 60 ? `${court(avant[k]) ? ` : ${avant[k]}` : ""} → ${v || "vide"}` : v === undefined || v === null ? " : retiré" : " : modifié"}`);
  }
  // Droits d'administration
  const emailsAdmin = (x: unknown) => parseAdminEmails((x as unknown[]) || []).map((e) => e.email).sort();
  if (!same(emailsAdmin(avant.adminEmails), emailsAdmin(apres.adminEmails))) out.push(`🔐 Liste des admins modifiée : ${emailsAdmin(apres.adminEmails).join(", ") || "aucun"}`);
  const credAdmin = (x: unknown) => ((x as { email?: string }[]) || []).map((c) => String(c.email || "")).sort();
  if (!same(credAdmin(avant.adminCredentials), credAdmin(apres.adminCredentials))) out.push(`🔐 Comptes admin modifiés : ${credAdmin(apres.adminCredentials).join(", ") || "aucun"}`);
  return out;
}

const REGLAGES_JOURNAL: Record<string, string> = {
  y1: "saison", insc_open: "inscriptions ouvertes", insc_close_date: "date limite des inscriptions", quota: "quota d'adhérents", tshirtOpen: "commandes t-shirt ouvertes",
  contactBloques: "expéditeurs bloqués du formulaire de contact", contactEmails: "adresses qui reçoivent les messages du site",
  tshirtPrice: "prix du t-shirt", tshirtDateLimite: "date limite des t-shirts", tshirtLieuRetrait: "lieu de retrait des t-shirts", tshirtPaymentUrl: "lien de paiement des t-shirts",
  tshirtSizes: "tailles des t-shirts", tshirtSizesH: "tailles hommes des t-shirts", tshirtSizesF: "tailles femmes des t-shirts", tshirtColors: "couleurs des t-shirts",
  tshirtCatalogue: "catalogue des t-shirts", tshirtPhotos: "photos des t-shirts",
  maintenanceMode: "mode maintenance", presentationMode: "mode présentation", presentationModeRemoved: "bouton du mode présentation retiré", whatsappLink: "lien WhatsApp", astreinteTel: "numéro d'astreinte", astreinteNote: "précision du numéro d'astreinte", smashUrl: "lien Smash",
  pollsOpen: "sondages ouverts", agOpen: "questions AG ouvertes", reportsOpen: "comptes-rendus visibles", engagementOpen: "rubrique sondages et AG ouverte", officialDocsOpen: "documents officiels visibles", faqOpen: "FAQ visible",
  require2FA: "double authentification", clubConfig: "paramètres du club (tarifs, horaires…)", sectionsVisible: "rubriques visibles sur le site",
  clubRules: "règlement intérieur", clubRulesPdfUrl: "PDF du règlement intérieur", ribPdfUrl: "RIB du club", presidentName: "nom du président", emailSignature: "signature des mails",
  agendaMasques: "tournois retirés de l'agenda", validationInscriptions: "accord du bureau pour les nouveaux",
  reportPrecedent: "report de trésorerie", formerMembers: "anciens adhérents", seasonRemindersDisabled: "rappels de saison coupés", backupEmailConfig: "sauvegarde par mail",
  checklistRentree: "liste de début de saison", sondageSemaine: "sondage de la semaine", mailsFetes: "mails de Noël et de bonne année",
  classementBwf: "classement mondial", analyticsDaily: "statistiques de visites",
};
// Changent toujours avec un réglage qui a déjà sa ligne : pas de deuxième ligne
const CLES_JUMELLES = ["y2", "ribPdfPath", "ribPdfName", "clubRulesPdfPath", "clubRulesPdfName"];
// 🔒 Sécurité, connexions et suivi automatique : jamais dans un retour en arrière (annuler une facture ne doit pas rouvrir un accès)
const HORS_RETOUR = new Set(["_rev", "adminJournal", "adminLoginLog", "securiteBlocages", "verrouAdmin", "tfaTrusted", "twoFAPending", "clePC", "telConfiance", "alertesConnexion",
  "rappels", "taches", "mailsBloques", "mailsFetesPartis", "votesSemaine", "presencesSemaine", "reponsesAG", "envoisAG", "lastBackupExport", "sauvegardePC", "sauvegardeSecours", "actualitesReservees", "whatsappEnabled"]);
const SAUVEGARDES_TOURNOI = new Map<string, { at: number; fini: boolean }>(); // 💾 dernière sauvegarde par mail de chaque tournoi

/** 🏁 Jour J d'un tournoi : scores saisis par un admin, et changements de phases ou de poules */
function lignesJourJ(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  if (sameValue(a.live, b.live)) return [];
  const nom = String(b.name || b.id);
  if (!isPlainObject(a.live)) return [`🏁 Jour J commencé : ${nom}`];
  if (!isPlainObject(b.live)) return [`🏁 Jour J remis à zéro : ${nom}`];
  const equipes = new Map(((b.clubs || []) as Record<string, unknown>[]).flatMap((c) => (c.binomes || []) as Record<string, unknown>[]).map((x) => [String(x.id), `${x.joueur1 || "?"} / ${x.joueur2 || "?"}`]));
  const matchs = new Map<string, Record<string, unknown>>();
  const sansScores = (live: unknown, noter: (m: Record<string, unknown>) => void): unknown => estMatch(live) ? (noter(live as Record<string, unknown>), String((live as { id: string }).id))
    : Array.isArray(live) ? live.map((x) => sansScores(x, noter)) : isPlainObject(live) ? Object.fromEntries(Object.entries(live).map(([k, v]) => [k, sansScores(v, noter)])) : live;
  const avant = sansScores(a.live, (m) => matchs.set(String(m.id), m));
  const scores: string[] = [];
  const apres = sansScores(b.live, (m) => {
    const x = matchs.get(String(m.id));
    if (!x || sameValue(x, m)) return;
    const score = (y: Record<string, unknown>) => { const sa = (y.sa || []) as number[], sb = (y.sb || []) as number[]; return sa.map((n, i) => `${n}-${sb[i] ?? "?"}`).join(" ") || "pas de score"; };
    scores.push(`🎯 ${nom}, ${equipes.get(String(m.a)) || "?"} contre ${equipes.get(String(m.b)) || "?"} : ${score(x) === score(m) ? `${score(m)} (${m.etat === "valide" ? "validé" : "modifié"})` : `${score(x)} → ${score(m)}`}`);
  });
  return [...(sameValue(avant, apres) ? [] : [`🏁 Jour J modifié (phases, poules) : ${nom}`]), ...(scores.length > 5 ? [`🎯 ${nom} : ${scores.length} scores changés`] : scores)];
}

/** 👥 Binômes d'un tournoi ajoutés, retirés ou tirés au sort par un admin, avec les noms */
function lignesBinomes(a: Record<string, unknown>, b: Record<string, unknown>): string[] {
  const avant = binomesInterne(a), apres = binomesInterne(b), titre = String(b.name || b.id);
  const sans = (l: Record<string, unknown>[], autres: Record<string, unknown>[]) => { const ids = new Set(autres.map((x) => String(x.id))); return l.filter((x) => !ids.has(String(x.id))); };
  const ligne = (quoi: string, l: Record<string, unknown>[]) => (l.length ? [`${quoi}, ${titre} : ${l.map((x) => `${x.joueur1 || "?"} / ${x.joueur2 || "?"}`).join(", ")}`] : []);
  const plus = sans(apres, avant), moins = sans(avant, apres);
  return [
    ...ligne("🎲 Tirage au sort", plus.filter((x) => x.tire === true)), ...ligne("👥 Binômes ajoutés", plus.filter((x) => x.tire !== true)),
    ...ligne("🎲 Tirage au sort défait", moins.filter((x) => x.tire === true)), ...ligne("👥 Binômes retirés", moins.filter((x) => x.tire !== true)),
  ];
}

/** Journal envoyé à l'écran : sans les copies d'avant, qui restent sur le serveur */
const journalAffiche = (journal: unknown) => ((Array.isArray(journal) ? journal : []) as Record<string, unknown>[]).map(({ annulation, trace, fichiers: _f, ...e }) =>
  ((annulation || trace) && !e.annulee && String(e.at) > limiteRetour() ? { ...e, annulable: true } : e));

/** Ajoute une entrée au journal (en tête ; 1000 au moins, et les 6 derniers mois jusqu'à 5000) */
function noterJournal(journal: unknown, email: string, ip: string, actions: string[], plus: Record<string, unknown> = {}): unknown[] {
  const j = (Array.isArray(journal) ? journal : []) as Record<string, unknown>[];
  if (actions.length === 0) return j;
  // L'heure sert aussi de numéro : jamais deux fois la même
  let at = new Date(Date.now()).toISOString();
  while (j.slice(0, 20).some((e) => e.at === at)) at = new Date(Date.parse(at) + 1).toISOString();
  const limite = limiteRetour();
  return [{ at, email, ip, actions: actions.slice(0, 50), ...plus }, ...j]
    .filter((e, i) => i < JOURNAL_MAX || (i < JOURNAL_MAX * 5 && String(e.at) > limite))
    .map((e: Record<string, unknown>) => {
      if (String(e.at) > limite || !(e.annulation || e.trace || e.fichiers)) return e;
      const { annulation: _a, trace: _t, fichiers: _f, ...reste } = e; // plus de 6 mois : la ligne reste, on ne peut plus l'annuler
      return reste;
    });
}

// 💾 Une sauvegarde AVANT chaque modification d'un admin : ce qu'elle change (avant → après), dans le stockage privé du serveur.
// Le Journal n'en garde que le chemin, la base reste légère. Effacées au bout de 6 mois (purgerRetours).
// Une action d'admin qui change la base est ici, ou dans la liste du test « tout est au Journal » avec sa raison.
const ACTIONS_ANNULABLES = new Set([
  "admin_save", "admin_import_backup", "admin_journal_annuler", "admin_faq_answer", "admin_faq_reject", "admin_prevenir_reouverture", "admin_mails_fetes", "admin_inscription_decision",
  "admin_sondage_semaine", "admin_convocation_ag", "admin_remise_decision", "admin_mark_message_responded", "admin_archive_message", "admin_question_repondre",
  "admin_tshirt_ajouter", "admin_tshirt_modifier", "admin_tshirt_paid", "admin_delete_tshirt_order", "admin_set_tshirt",
  "admin_official_doc_save", "admin_official_doc_delete", "admin_official_doc_reorder", "admin_draft_save", "admin_draft_delete", "delete_email_log", "clear_email_history",
]);
// deno-lint-ignore no-explicit-any
async function garderRetour(sb: any, avant: Record<string, unknown>, apres: Record<string, unknown>, action: string, qui: string, ip: string): Promise<void> {
  const utile = (d: Record<string, unknown>) => Object.fromEntries(Object.entries(d).filter(([k]) => !HORS_RETOUR.has(k)));
  // (tant que la FAQ n'a jamais été touchée, ses questions d'origine ne sont pas dans la base)
  const complet = avant.faqItems === undefined && apres.faqItems !== undefined ? { ...avant, faqItems: questionsAide(avant) } : avant;
  const delta = differences(utile(complet), utile(apres)) as { o: Record<string, Delta> } | undefined;
  if (!delta) return;
  const tete = (d: Record<string, unknown>) => (Array.isArray(d.adminJournal) ? d.adminJournal[0] : undefined) as Record<string, unknown> | undefined;
  if (!tete(apres) || tete(apres)!.at === tete(avant)?.at) { // l'action n'a pas écrit sa propre ligne
    const lignes = resumeChangements(complet, apres);
    apres.adminJournal = noterJournal(apres.adminJournal, qui, ip, lignes.length ? lignes : [`✏️ Modification : ${Object.keys(delta.o).map((k) => COLLECTIONS_JOURNAL.find((c) => c.cle === k)?.libelle || REGLAGES_JOURNAL[k] || k).join(", ")}`]);
  }
  const entree = tete(apres)!;
  const texte = JSON.stringify(utile(apres));
  const fichiers = cheminsRetires(delta).filter((p) => !fichierUtilise(texte, p));
  if (fichiers.length) entree.fichiers = fichiers; // « Libérer de l'espace » n'y touche pas tant qu'on peut revenir en arrière
  const at = String(entree.at);
  const chemin = `journal/${at.slice(0, 10)}/${at.slice(11, 23).replace(/\D/g, "")}-${crypto.randomUUID().slice(0, 8)}.json`;
  if (await ecrireCoffre(sb, chemin, { at, email: qui, action, delta })) entree.trace = chemin;
  else if (JSON.stringify(delta).length < 300_000) entree.annulation = { delta }; // stockage en panne : gardé dans la base
}

/** 🗑 Un fichier retiré par un admin n'est effacé qu'au bout de 6 mois : annuler la suppression d'une facture rend aussi son justificatif */
// deno-lint-ignore no-explicit-any
const mettreALaCorbeille = (sb: any, bucket: string, chemins: string[]): Promise<boolean[]> =>
  Promise.all(chemins.map((path) => ecrireCoffre(sb, `corbeille/${new Date(Date.now()).toISOString().slice(0, 10)}/${crypto.randomUUID()}.json`, { bucket, path })));

/** Une fois par jour : efface les copies « avant modification » de plus de 6 mois, et les fichiers mis à la corbeille depuis 6 mois */
// deno-lint-ignore no-explicit-any
async function purgerRetours(sb: any, d: Record<string, unknown>): Promise<number> {
  const limite = limiteRetour().slice(0, 10);
  const { adminJournal: _j, ...sansJournal } = d;
  const texte = JSON.stringify(sansJournal);
  let effaces = 0;
  for (const racine of ["journal", "corbeille"]) {
    const { data } = await sb.storage.from(COFFRE).list(racine, { limit: 1000 });
    for (const { name } of (data || []) as { name: string }[]) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(name) || name >= limite) continue;
      const finis: string[] = [];
      for (const f of await listerFichiers(sb, COFFRE, `${racine}/${name}`)) {
        const x = racine === "corbeille" ? await lireCoffre<{ bucket: string; path: string }>(sb, f.path) : null;
        // (revenu sur le site entre-temps : on le garde)
        if (x && BUCKETS_SAUVEGARDE.includes(x.bucket) && x.path && !fichierUtilise(texte, x.path) && (await sb.storage.from(x.bucket).remove([x.path])).error) continue;
        finis.push(f.path);
      }
      if (finis.length && !(await sb.storage.from(COFFRE).remove(finis)).error) effaces += finis.length;
    }
  }
  return effaces;
}

// 🕘 Historique d'un match (qui a saisi, corrigé, confirmé, contesté… et quand), 30 entrées max
function noteHisto(match: Record<string, unknown>, par: string, action: string) {
  const h = Array.isArray(match.historique) ? (match.historique as unknown[]) : [];
  h.push({ at: new Date().toISOString(), par, action, sa: match.sa, sb: match.sb });
  match.historique = h.slice(-30);
}

// 🏠 Tournoi interne (entre adhérents) : inscriptions ouvertes ?
function interneOuvert(t: Record<string, unknown>): boolean {
  return t.closed !== true && !t.live && avantLimite(t.dateLimit);
}

/** Binômes d'un tournoi interne (tous rangés dans l'unique « club » SACCB) */
function binomesInterne(t: Record<string, unknown>): Record<string, unknown>[] {
  return ((t.clubs || []) as Record<string, unknown>[]).flatMap((c) => (c.binomes || []) as Record<string, unknown>[]);
}

/** 🎲 Adhérents qui attendent le tirage au sort des binômes (toujours au club, pas déjà dans un binôme) */
function auTirage(t: Record<string, unknown>, membres: Record<string, unknown>[]): string[] {
  const pris = new Set(binomesInterne(t).flatMap((b) => ((b.membres || []) as unknown[]).map(String)));
  const la = new Set(membres.filter((m) => m.enAttente !== true).map((m) => String(m.id)));
  return ((t.aTirer || []) as Record<string, unknown>[]).map((x) => String(x.id)).filter((id) => la.has(id) && !pris.has(id));
}

/** Vue d'un tournoi interne pour un adhérent : infos, son binôme, et le direct (ses équipes en « mine ») */
function vueInterne(t: Record<string, unknown>, membreId: string, membres: Record<string, unknown>[]) {
  const tirage = t.live ? [] : auTirage(t, membres);
  const binomes = binomesInterne(t);
  const mien = binomes.find((b) => Array.isArray(b.membres) && (b.membres as unknown[]).map(String).includes(membreId));
  const quota = ((t.clubs || []) as Record<string, unknown>[]).reduce((s, c) => s + (Number(c.quota) || 0), 0);
  let live: unknown = undefined;
  const l = t.live as Record<string, unknown> | undefined;
  if (l && Array.isArray(l.phases)) {
    const equipes: Record<string, unknown> = {};
    const noms: Record<string, string> = {};
    for (const b of binomes) {
      const mine = Array.isArray(b.membres) && (b.membres as unknown[]).map(String).includes(membreId);
      equipes[String(b.id)] = { joueur1: b.joueur1, joueur2: b.joueur2, niveau: b.niveau || "", club: "SACCB", mine };
      noms[String(b.id)] = `${b.joueur1} / ${b.joueur2}`;
    }
    // « saisi par » : pour un tournoi interne, c'est un binôme (son id) et non un club
    live = { phases: phasesPubliques(l.phases), termine: l.termine === true, equipes, clubs: noms };
  }
  return {
    id: t.id, name: t.name, date: t.date, type: t.type || "", niveaux: t.niveaux || [], dateLimit: t.dateLimit || "",
    deroulement: t.deroulement || "", salleNom: t.salleNom || "", salleAdresse: t.salleAdresse || "",
    programme: Array.isArray(t.programme) ? t.programme : [],
    ouvert: interneOuvert(t), quota, nbBinomes: binomes.length,
    // Liste des binômes inscrits (noms seulement), visible des adhérents connectés
    inscrits: binomes.map((b) => ({ joueur1: b.joueur1, joueur2: b.joueur2, niveau: b.niveau || "" })),
    monBinome: mien ? { id: mien.id, joueur1: mien.joueur1, joueur2: mien.joueur2, niveau: mien.niveau || "" } : null,
    auTirage: tirage.includes(membreId), nbTirage: tirage.length,
    live,
  };
}

function liveVue(tournoi: Record<string, unknown>, clubId?: string) {
  const live = tournoi.live as Record<string, unknown> | undefined;
  if (!live || !Array.isArray(live.phases)) return undefined;
  const equipes: Record<string, unknown> = {};
  for (const c of (tournoi.clubs || []) as Record<string, unknown>[]) {
    for (const b of (c.binomes || []) as Record<string, unknown>[]) {
      equipes[String(b.id)] = { joueur1: b.joueur1, joueur2: b.joueur2, niveau: b.niveau || "", club: c.nom, mine: clubId ? c.id === clubId : false };
    }
  }
  const clubs: Record<string, string> = {};
  for (const c of (tournoi.clubs || []) as Record<string, unknown>[]) clubs[String(c.id)] = String(c.nom || "");
  return { phases: phasesPubliques(live.phases), termine: live.termine === true, equipes, clubs };
}
/** Les poules et les scores sans l'historique de chaque match (réservé à la table de marque) : bien plus léger, relu toutes les 5 s */
function phasesPubliques(phases: unknown[]) {
  return (phases as Record<string, unknown>[]).map((ph) => ({ ...ph, poules: ((ph.poules || []) as Record<string, unknown>[]).map((p) => ({
    ...p, matchs: ((p.matchs || []) as Record<string, unknown>[]).map(({ historique: _h, ...m }) => m),
  })) }));
}

// 📸 Les personnes identifiées sur les photos restent réservées à l'admin
function actuSansPersonnes(a: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(a.images)) return a;
  return { ...a, images: (a.images as Record<string, unknown>[]).map(({ people: _p, original: _o, zonesFlou: _z, floutes: _f, ...img }) => img) };
}

function sanitize(str: string): string {
  return str
    .replace(/[<>]/g, "") // pas de balises HTML
    .trim()
    .slice(0, 200); // limite la longueur
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

function isValidPhone(tel: string): boolean {
  const cleaned = tel.replace(/[\s.\-()]/g, "");
  return /^\+?\d{8,15}$/.test(cleaned);
}

// 🔒 Hash des codes : SHA-256 + salt aléatoire
// Format stocké : "h$<salt32>$<hash64>"
// Migration douce : si le code stocké n'est pas hashé, on le compare en clair (pour rétrocompat)
async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// 🔒 Format actuel : "p2$<itérations>$<salt32>$<hash64>" — PBKDF2-SHA256, lent volontairement
// pour qu'un code volé ne puisse pas être retrouvé par essais rapides. Les anciens formats
// ("h$…" SHA-256 simple, ou en clair) restent acceptés et sont convertis à la connexion.
const PBKDF2_ITERATIONS = Number(Deno.env.get("PBKDF2_ITERATIONS") || 300_000); // (tests : moins, pour aller vite)
async function pbkdf2Hex(plain: string, salt: string, iterations: number): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(plain), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations }, key, 256);
  return Array.from(new Uint8Array(bits)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hashCode(plain: string): Promise<string> {
  if (estCleSession(plain)) throw new Error("clé de session reçue à la place d'un mot de passe"); // (jamais enregistrée comme mot de passe)
  const salt = crypto.randomUUID().replace(/-/g, "");
  const hash = await pbkdf2Hex(plain, salt, PBKDF2_ITERATIONS);
  return `p2$${PBKDF2_ITERATIONS}$${salt}$${hash}`;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// true si le code stocké n'est pas au format le plus robuste (à re-chiffrer à la connexion)
// (« auPlusFort » : comptes admin. Un adhérent garde son chiffrement jusqu'à son prochain mot de passe : le refaire déconnecterait ses autres appareils)
function needsRehash(stored: string | undefined | null, auPlusFort = false): boolean {
  return !(typeof stored === "string" && stored.startsWith(auPlusFort ? `p2$${PBKDF2_ITERATIONS}$` : "p2$"));
}

// 🗝️ CLÉ DE SESSION : ce que le navigateur garde à la place du mot de passe (qui, lui, n'est écrit nulle part sur l'appareil).
// Donnée à la connexion : « s1.<fin>.<empreintes>.<signature> ». Elle remplace le mot de passe pour les actions d'ADHÉRENT seulement :
// aucune action admin ne l'accepte (cleRefusee), elle ne permet pas de changer le mot de passe, et elle ne vaut plus rien dès que
// celui-ci change (empreinte de ce que la base garde). Signée par le serveur : impossible à fabriquer.
const FORME_CLE_SESSION = /^s1\.([0-9a-z]{5,8})\.((?:[\w-]{12}){1,8})\.([\w-]{32})$/;
const estCleSession = (code: unknown): code is string => typeof code === "string" && FORME_CLE_SESSION.test(code);
async function empreintePourCle(stocke: string): Promise<string> {
  return base64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("cle:" + stocke)))).slice(0, 12);
}
async function creerCleSession(stockes: string[]): Promise<string | undefined> {
  const empreintes = [...new Set(await Promise.all(stockes.map(empreintePourCle)))].slice(0, 8);
  if (empreintes.length === 0) return undefined;
  const corps = `s1.${Math.ceil((Date.now() + DUREE_JETON_SESSION_MS) / 60_000).toString(36)}.${empreintes.join("")}`;
  return `${corps}.${(await signatureSession("cle:" + corps)).slice(0, 32)}`;
}
async function cleSessionValable(stocke: string, cle: string): Promise<boolean> {
  const [, fin, empreintes, signature] = cle.match(FORME_CLE_SESSION) ?? [];
  if (!fin || parseInt(fin, 36) * 60_000 < Date.now()) return false;
  if (!constantTimeEqual(signature, (await signatureSession("cle:" + cle.slice(0, cle.lastIndexOf(".")))).slice(0, 32))) return false;
  const attendue = await empreintePourCle(stocke);
  return (empreintes.match(/.{12}/g) ?? []).some((e) => constantTimeEqual(e, attendue));
}
/** Clé pour cet email : tout ce que ce mot de passe ouvre (sa fiche, celles de la famille avec le même mot de passe, son compte admin) */
async function cleDeSession(d: Record<string, unknown>, email: string, motDePasse: string): Promise<string | undefined> {
  if (estCleSession(motDePasse)) return undefined; // une clé n'en fabrique pas une autre
  const e = email.toLowerCase().trim(), stockes: string[] = [];
  for (const x of [...listeDe(d, "membres"), ...listeDe(d, "adminCredentials")]) {
    if (String(x.email || "").toLowerCase() === e && isHashedCode(String(x.code || "")) && await verifyCode(String(x.code), motDePasse)) stockes.push(String(x.code));
  }
  return creerCleSession(stockes);
}
/** 🔒 Une clé de session n'ouvre jamais l'administration : il faut le mot de passe lui-même */
const cleRefusee = (code: unknown): Response | null => estCleSession(code)
  ? json({ ok: false, reason: "Reconnecte-toi à l'administration avec ton mot de passe." }, 401) : null;

async function verifyCode(stored: string | undefined | null, input: string): Promise<boolean> {
  if (!stored || !input) return false;
  if (estCleSession(input)) return cleSessionValable(stored, input);
  if (stored.startsWith("p2$")) {
    const parts = stored.split("$");
    if (parts.length !== 4) return false;
    const [, iter, salt, hash] = parts;
    const n = Number(iter);
    if (!Number.isInteger(n) || n < 1000 || n > 1_000_000) return false;
    return constantTimeEqual(await pbkdf2Hex(input, salt, n), hash);
  }
  if (stored.startsWith("h$")) {
    const parts = stored.split("$");
    if (parts.length !== 3) return false;
    const [, salt, hash] = parts;
    const computed = await sha256Hex(salt + input);
    // Comparaison constante en temps (réduit le risque de timing attacks)
    if (computed.length !== hash.length) return false;
    let diff = 0;
    for (let i = 0; i < computed.length; i++) {
      diff |= computed.charCodeAt(i) ^ hash.charCodeAt(i);
    }
    return diff === 0;
  }
  // Ancien format en clair (pour rétrocompat — sera migré au prochain login)
  return stored === input;
}

// 🔒 Codes trop faciles à deviner (refusés pour tout nouveau code)
const CODES_INTERDITS = new Set(["0000","1111","1234","12345","123456","4321","2580","1212","0123","azerty","qwerty","password","motdepasse","saccb","badminton","badminton76"]);
function codeTropFacile(code: string, email = ""): boolean {
  const c = code.toLowerCase();
  if (CODES_INTERDITS.has(c) || /^(.)\1+$/.test(c)) return true;
  const suites = "0123456789abcdefghijklmnopqrstuvwxyz";
  if (suites.includes(c) || suites.split("").reverse().join("").includes(c)) return true;
  const local = email.toLowerCase().split("@")[0];
  return !!local && c === local;
}
const MSG_CODE_FACILE = "Ce code est trop facile à deviner (ex. 1234, 0000, azerty…). Choisis-en un autre.";

function isHashedCode(stored: string | undefined | null): boolean {
  return typeof stored === "string" && (stored.startsWith("h$") || stored.startsWith("p2$"));
}

// Sleep helper — utilisé pour throttler les appels API email (Brevo 10/sec, Resend 2/sec)
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
const EMAIL_THROTTLE_MS = 600; // ~1.6 req/sec, safe sous la limite free tier de 2/sec

// Extrait le prénom du nom complet (premier mot, capitalisé)
function extractFirstName(fullName: string): string {
  const cleaned = (fullName || "").trim();
  if (!cleaned) return "";
  const first = cleaned.split(/\s+/)[0] || "";
  // Capitaliser proprement (Marie au lieu de MARIE ou marie)
  return first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
}

// Échappe le HTML pour éviter les injections quand on insère un nom utilisateur
function escapeHtml(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Parse une date dans plusieurs formats : ISO YYYY-MM-DD, DD/MM/YYYY, ou texte libre français ("31 mai 2026")
// Retourne null si non parsable.
function parseFlexibleDate(input: string): Date | null {
  if (!input) return null;
  const s = input.trim();
  // Format ISO YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  }
  // Format DD/MM/YYYY
  if (/^\d{1,2}\/\d{1,2}\/\d{4}/.test(s)) {
    const [dd, mm, yyyy] = s.split("/");
    const d = new Date(`${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`);
    return isNaN(d.getTime()) ? null : d;
  }
  // Texte libre français : "31 mai 2026", "1er juin 2026", "12 janvier 2027 (8h30)"
  const monthMap: Record<string, number> = {
    janvier: 1, fevrier: 2, février: 2, mars: 3, avril: 4, mai: 5, juin: 6,
    juillet: 7, aout: 8, août: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12, décembre: 12,
  };
  const m = s.toLowerCase().match(/(\d{1,2})(?:er|e|ème)?\s+([a-zéû]+)\s+(\d{4})/i);
  if (m) {
    const day = parseInt(m[1]);
    const month = monthMap[m[2]];
    const year = parseInt(m[3]);
    if (month) {
      const d = new Date(year, month - 1, day);
      return isNaN(d.getTime()) ? null : d;
    }
  }
  // Dernier recours : essayer le parser natif
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}


// ============================================================
// Helpers d'envoi d'email avec fallback Brevo → Resend.
// Brevo est le provider principal (300 mails/jour gratuits).
// Resend est utilisé en secours si Brevo échoue (quota, panne, etc.)
// Accepte un payload "style Resend" et convertit selon le provider.
// Retourne la Response fetch du provider qui a réussi.
// ============================================================

type EmailPayload = {
  from: string;
  to: string | string[];
  bcc?: string[];
  reply_to?: string | string[];
  subject: string;
  html?: string;
  text?: string;
  headers?: Record<string, string>;
  attachments?: Array<{ filename: string; content: string }>;
  // 🔑 Lien ou code pour se connecter : Resend d'abord, Brevo en secours. Brevo remplace chaque lien par le sien (…brevo.net, pour
  // compter les clics) sans qu'on puisse l'en empêcher : le mail a l'air d'un faux, et Gmail le rangeait dans « Promotions » (essai du 2026-12-22).
  resendDabord?: boolean;
  sansDecor?: boolean; // ce mail a déjà son propre décor (Noël, bonne année)
  programme?: string; // heure de départ (ISO, UTC) : le service de mail garde le mail et l'envoie à cette heure-là
};

// Conditions de fallback : on retente sur Resend dès que Brevo nous lâche pour
// une raison où Resend pourrait sauver l'envoi.
//   • 5xx / network errors → panne serveur Brevo
//   • 402 → quota / paiement requis
//   • 429 → rate limit dépassé
//   • 400 / 401 / 403 → problème de configuration côté Brevo (sender non vérifié,
//     clé invalide, sender désactivé). Resend, configuré indépendamment, a
//     toutes les chances d'accepter le mail.
// On ne fallback PAS sur 404 / 422 (vraies erreurs de payload — Resend planterait
// pareil) ni sur 200/204 (déjà OK).
function shouldFallback(status: number): boolean {
  if (status === 400 || status === 401 || status === 402 || status === 403 || status === 429) {
    return true;
  }
  return status >= 500 && status < 600;
}

async function callBrevo(brevoKey: string, payload: EmailPayload): Promise<Response> {
  const fromStr = String(payload.from || "");
  const fromMatch = fromStr.match(/^(.+?)\s*<(.+)>$/);
  const sender = fromMatch
    ? { name: fromMatch[1].trim(), email: fromMatch[2].trim() }
    : { email: fromStr };

  const toArr = Array.isArray(payload.to) ? payload.to : [payload.to];
  const body: Record<string, unknown> = {
    sender,
    to: toArr.filter(Boolean).map((e) => ({ email: e })),
    subject: payload.subject,
  };
  if (payload.html) body.htmlContent = payload.html;
  if (payload.text) body.textContent = payload.text;
  if (payload.bcc && payload.bcc.length) body.bcc = payload.bcc.map((e) => ({ email: e }));
  if (payload.reply_to) {
    const r = Array.isArray(payload.reply_to) ? payload.reply_to[0] : payload.reply_to;
    if (r) body.replyTo = { email: r };
  }
  if (payload.headers && Object.keys(payload.headers).length) body.headers = payload.headers;
  if (payload.attachments && payload.attachments.length) {
    body.attachment = payload.attachments.map((a) => ({ name: a.filename, content: a.content }));
  }
  if (payload.programme) body.scheduledAt = payload.programme;

  return fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      "api-key": brevoKey,
      "Content-Type": "application/json",
      "accept": "application/json",
    },
    body: JSON.stringify(body),
  });
}

async function callResend(resendKey: string, payload: EmailPayload): Promise<Response> {
  const body: Record<string, unknown> = {
    from: payload.from,
    to: Array.isArray(payload.to) ? payload.to : [payload.to],
    subject: payload.subject,
  };
  if (payload.html) body.html = payload.html;
  if (payload.text) body.text = payload.text;
  if (payload.bcc && payload.bcc.length) body.bcc = payload.bcc;
  if (payload.reply_to) body.reply_to = payload.reply_to;
  if (payload.headers && Object.keys(payload.headers).length) body.headers = payload.headers;
  if (payload.attachments && payload.attachments.length) {
    body.attachments = payload.attachments;
  }
  if (payload.programme) body.scheduled_at = payload.programme;

  return fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${resendKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

// 📎 Charge les PDFs marqués 'attachToWelcome' depuis Supabase Storage et les
// retourne au format Brevo (name + content base64). Utilisé par les mails de
// confirmation de paiement et de bienvenue. Best-effort : si un PDF échoue à
// se télécharger, on l'ignore silencieusement.
async function loadWelcomeAttachments(
  d: Record<string, unknown>,
): Promise<{ filename: string; content: string }[]> {
  const reports = (d.reunionReports || []) as Array<Record<string, unknown>>;
  const docsToAttach = reports.filter((r) => r.attachToWelcome === true && r.pdfUrl);
  if (docsToAttach.length === 0) return [];

  const attachments: { filename: string; content: string }[] = [];
  for (const doc of docsToAttach) {
    try {
      const url = String(doc.pdfUrl || "");
      if (!url) continue;
      // Cap : on ne télécharge pas les PDF > 5 Mo pour ne pas exploser le mail
      const headRes = await fetch(url, { method: "HEAD" });
      const sizeHeader = headRes.headers.get("content-length");
      if (sizeHeader && parseInt(sizeHeader) > 5 * 1024 * 1024) {
        console.warn(`[loadWelcomeAttachments] Skipping ${doc.pdfName || url} : > 5 Mo`);
        continue;
      }
      const res = await fetch(url);
      if (!res.ok) continue;
      const buf = await res.arrayBuffer();
      const bytes = new Uint8Array(buf);
      // Encodage base64 par chunks (les ArrayBuffer larges plantent btoa direct)
      let binary = "";
      const chunkSize = 8192;
      for (let i = 0; i < bytes.length; i += chunkSize) {
        const chunk = bytes.subarray(i, i + chunkSize);
        binary += String.fromCharCode.apply(null, Array.from(chunk));
      }
      const content = btoa(binary);
      const rawName = String(doc.pdfName || doc.title || "document.pdf");
      const safeName = rawName.replace(/[^a-zA-Z0-9._-]/g, "_");
      attachments.push({
        filename: safeName.toLowerCase().endsWith(".pdf") ? safeName : `${safeName}.pdf`,
        content,
      });
    } catch (err) {
      console.warn("[loadWelcomeAttachments] failed for one PDF:", err);
    }
  }
  return attachments;
}

// 🎫 JETON DE SESSION ADHÉRENT
// Donné à la connexion (verify_membre, change_code) et gardé par le téléphone avec la session.
// Signé par le serveur (HMAC) : impossible à deviner ou à fabriquer, contrairement à l'ancien couple
// email + identifiant de fiche (l'identifiant = l'heure d'inscription). Il ne marche plus si le mot de
// passe de l'adhérent change (empreinte du code dedans). Même durée que la session du site (60 jours).
// (Jusqu'au 28/12/2026, l'ancien couple était encore accepté : supprimé, un autre adhérent pouvait s'en servir.)
const DUREE_JETON_SESSION_MS = 61 * 24 * 60 * 60 * 1000;
function base64Url(octets: Uint8Array): string {
  let bin = "";
  for (const b of octets) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function signatureSession(texte: string): Promise<string> {
  const secret = Deno.env.get("SESSION_SECRET") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode("session-adherent:" + secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return base64Url(new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(texte))));
}
async function empreinteCodeSession(m: Record<string, unknown>): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("code:" + String(m.code || ""))));
  return Array.from(h.slice(0, 8)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function creerJetonSession(m: Record<string, unknown>): Promise<string> {
  const corps = base64Url(new TextEncoder().encode(JSON.stringify({
    i: String(m.id || ""), e: String(m.email || "").toLowerCase(), v: await empreinteCodeSession(m), x: Date.now() + DUREE_JETON_SESSION_MS,
  })));
  return corps + "." + (await signatureSession(corps));
}
async function lireJetonSession(jeton: unknown, membres: Record<string, unknown>[]): Promise<Record<string, unknown> | null> {
  if (typeof jeton !== "string" || jeton.length > 800) return null;
  const [corps, sig, reste] = jeton.split(".");
  if (!corps || !sig || reste !== undefined) return null;
  if (!constantTimeEqual(sig, await signatureSession(corps))) return null;
  let p: { i?: unknown; e?: unknown; v?: unknown; x?: unknown };
  try {
    const bin = atob(corps.replace(/-/g, "+").replace(/_/g, "/"));
    p = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
  } catch { return null; }
  if (typeof p?.x !== "number" || p.x < Date.now() || typeof p.i !== "string" || !p.i) return null;
  const m = membres.find((x) => String(x.id || "") === p.i && String(x.email || "").toLowerCase() === p.e);
  if (!m || (await empreinteCodeSession(m)) !== p.v) return null;
  return m;
}
/** Adhérent reconnu par sa session : jeton signé, ou (appareil qui n'a pas encore de jeton) clé de session de cette fiche.
 *  🔒 L'adresse et l'identifiant de fiche ne prouvent rien : d'autres adhérents peuvent les connaître (liste d'un tournoi interne). */
async function membreDeSession(membres: Record<string, unknown>[], body: Record<string, unknown>): Promise<{ membre: Record<string, unknown>; nouveauJeton?: string } | null> {
  const email = String(body.email || "").toLowerCase().trim();
  if (body.jeton) {
    const m = await lireJetonSession(body.jeton, membres);
    return m && (!email || String(m.email || "").toLowerCase() === email) ? { membre: m } : null;
  }
  const id = String(body.membreId || "");
  if (!email || !id || !estCleSession(body.code)) return null;
  const m = membres.find((x) => String(x.email || "").toLowerCase() === email && String(x.id || "") === id);
  if (!m || !(await verifyCode(String(m.code || ""), body.code))) return null;
  return { membre: m, nouveauJeton: await creerJetonSession(m) };
}

// 🔕 DÉSINSCRIPTION DES NOUVELLES DU CLUB (lien dans les mails + bouton « Se désabonner » de Gmail / Yahoo)
// Jeton = signature (HMAC) de l'adresse : l'adresse n'apparaît jamais dans le lien, et personne ne
// peut fabriquer le lien d'un autre. Le serveur retrouve l'adhérent en recalculant les jetons.
async function jetonDesabonnement(email: string): Promise<string> {
  const cle = new TextEncoder().encode("desabonnement:" + (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || ""));
  const k = await crypto.subtle.importKey("raw", cle, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(String(email || "").toLowerCase().trim())));
  let bin = "";
  for (const b of sig) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "").slice(0, 32);
}
/** Lien appelé directement par Gmail / Yahoo (désinscription en un clic, RFC 8058) */
async function lienDesabonnementApi(email: string): Promise<string> {
  return `${Deno.env.get("SUPABASE_URL")}/functions/v1/public-api?desabonner=${await jetonDesabonnement(email)}`;
}
/** Lien affiché dans le mail : page de saccb.fr avec un bouton de confirmation */
async function lienDesabonnementSite(email: string): Promise<string> {
  return `https://saccb.fr/desabonnement/?t=${await jetonDesabonnement(email)}`;
}
/** Désinscrit l'adhérent (toutes ses fiches avec cette adresse). Les mails importants (paiement, inscription…) continuent. */
async function appliquerDesabonnement(jeton: string, ip: string): Promise<{ ok: boolean; trouve: boolean }> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(jeton)) return { ok: false, trouve: false };
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const acces = createDbAccess(sb);
  const { data } = await acces.loadDB();
  if (!data) return { ok: false, trouve: false };
  const d = data.data as Record<string, unknown>;
  const membres = (d.membres || []) as Record<string, unknown>[];
  const concernes: Record<string, unknown>[] = [];
  for (const m of membres) {
    if (m.email && (await jetonDesabonnement(String(m.email))) === jeton) concernes.push(m);
  }
  if (concernes.length === 0) return { ok: true, trouve: false };
  const aChanger = concernes.filter((m) => m.newsOptIn !== false);
  if (aChanger.length > 0) {
    for (const m of aChanger) m.newsOptIn = false;
    d.adminJournal = noterJournal(d.adminJournal, String(concernes[0].email || "").toLowerCase(), ip, [`🔕 ${String(concernes[0].nom || "Un adhérent")} s'est désabonné des nouvelles du club (lien du mail)`]);
    const { error } = await acces.saveDB(d);
    if (error) return { ok: false, trouve: true };
    alerterProprietaire(d, "adherents", "🔕 Désabonnement", `${String(concernes[0].nom || "Un adhérent")} ne veut plus recevoir les nouvelles du club (lien du mail).`, `news-${concernes[0].id}`, versAdmin("admin-membres", concernes[0].id));
  }
  return { ok: true, trouve: true };
}

// 🔔 ALERTES SUR LE TÉLÉPHONE DES ADMINS (notification + chiffre rouge sur le logo de l'appli)
// Norme « Web Push » : le téléphone donne une adresse d'envoi (abonnement) ; le serveur y envoie un
// message chiffré (RFC 8291) et signé (VAPID, RFC 8292). Les clés et les abonnements sont rangés dans
// un stockage privé à part (« serveur »), HORS de la base : ils ne partent jamais dans l'admin, les
// sauvegardes, les mails de sauvegarde ni Google Sheets.
const COFFRE = "serveur";
const COFFRE_CLES = "alertes/cles-vapid.json";
const COFFRE_ABONNEMENTS = "alertes/abonnements.json";
const COFFRE_PROBLEMES = "alertes/problemes.json"; // quand chaque problème a été annoncé (pas deux fois de suite)
type AbonnementAlerte = { email: string; endpoint: string; p256dh: string; auth: string; appareil?: string; le: string; coupees?: string[] };
// Le propriétaire reçoit tout et peut couper une famille, appareil par appareil (coupees). Les autres admins ne reçoivent
// que ce qu'il faut traiter dans leurs rubriques (questions, messages, changements de t-shirt, demandes d'inscription).
const FAMILLES_ALERTES = ["problemes", "adherents", "tournois", "tshirts", "messages"];

const b64u = (o: Uint8Array): string => {
  let s = "";
  for (const b of o) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const deB64u = (s: string): Uint8Array =>
  Uint8Array.from(atob(String(s).replace(/-/g, "+").replace(/_/g, "/") + "===".slice((String(s).length + 3) % 4)), (c) => c.charCodeAt(0));
const concatOctets = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let i = 0;
  for (const p of parts) { out.set(p, i); i += p.length; }
  return out;
};
// deno-lint-ignore no-explicit-any
const clientCoffre = (): any => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

// deno-lint-ignore no-explicit-any
async function lireCoffre<T>(sb: any, chemin: string): Promise<T | null> {
  try {
    const { data, error } = await sb.storage.from(COFFRE).download(chemin);
    if (error || !data) return null;
    return JSON.parse(await data.text()) as T;
  } catch { return null; }
}
// deno-lint-ignore no-explicit-any
async function ecrireCoffre(sb: any, chemin: string, valeur: unknown): Promise<boolean> {
  const octets = new TextEncoder().encode(JSON.stringify(valeur));
  const envoyer = () => sb.storage.from(COFFRE).upload(chemin, octets, { upsert: true, contentType: "application/json" });
  let { error } = await envoyer();
  if (error) {
    // Premier usage : on crée le stockage privé (jamais public)
    try { await sb.storage.createBucket(COFFRE, { public: false }); } catch { /* existe déjà */ }
    ({ error } = await envoyer());
  }
  return !error;
}

/** Clés VAPID du club (créées une seule fois, gardées dans le stockage privé) */
let clesVapidCache: { publique: string; privee: CryptoKey } | null = null;
// deno-lint-ignore no-explicit-any
async function clesVapid(sb: any): Promise<{ publique: string; privee: CryptoKey } | null> {
  if (clesVapidCache) return clesVapidCache;
  let c = await lireCoffre<{ publique: string; jwk: JsonWebKey }>(sb, COFFRE_CLES);
  if (!c?.publique || !c?.jwk) {
    const paire = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
    const nouvelle = {
      publique: b64u(new Uint8Array(await crypto.subtle.exportKey("raw", paire.publicKey))),
      jwk: await crypto.subtle.exportKey("jwk", paire.privateKey),
    };
    if (!(await ecrireCoffre(sb, COFFRE_CLES, nouvelle))) return null;
    // Si deux demandes ont créé une clé en même temps, on garde celle qui est enregistrée
    c = (await lireCoffre<{ publique: string; jwk: JsonWebKey }>(sb, COFFRE_CLES)) ?? nouvelle;
  }
  const privee = await crypto.subtle.importKey("jwk", c.jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  clesVapidCache = { publique: c.publique, privee };
  return clesVapidCache;
}

/** Signature VAPID (prouve au service de notifications que le message vient bien de saccb.fr) */
async function enteteVapid(endpoint: string, cles: { publique: string; privee: CryptoKey }): Promise<string> {
  const enc = (o: unknown) => b64u(new TextEncoder().encode(JSON.stringify(o)));
  const corps = `${enc({ typ: "JWT", alg: "ES256" })}.${enc({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: "mailto:contact@saccb.fr" })}`;
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, cles.privee, new TextEncoder().encode(corps)));
  return `vapid t=${corps}.${b64u(sig)}, k=${cles.publique}`;
}

async function hkdfOctets(sel: Uint8Array, ikm: Uint8Array, info: Uint8Array, longueur: number): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: sel, info }, k, longueur * 8));
}

/** Chiffre le message pour CE téléphone (RFC 8291, aes128gcm) : seul lui peut le lire */
async function chiffrerAlerte(p256dh: string, auth: string, message: Uint8Array): Promise<Uint8Array> {
  const t = new TextEncoder();
  const uaPublique = deB64u(p256dh);
  const secretAuth = deB64u(auth);
  const eph = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]) as CryptoKeyPair;
  const asPublique = new Uint8Array(await crypto.subtle.exportKey("raw", eph.publicKey));
  const cleUa = await crypto.subtle.importKey("raw", uaPublique, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const partage = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: cleUa }, eph.privateKey, 256));
  const ikm = await hkdfOctets(secretAuth, partage, concatOctets(t.encode("WebPush: info\0"), uaPublique, asPublique), 32);
  const sel = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdfOctets(sel, ikm, t.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdfOctets(sel, ikm, t.encode("Content-Encoding: nonce\0"), 12);
  const cle = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const chiffre = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, cle, concatOctets(message, new Uint8Array([2]))));
  const entete = new Uint8Array(16 + 4 + 1 + 65);
  entete.set(sel, 0);
  new DataView(entete.buffer).setUint32(16, 4096);
  entete[20] = 65;
  entete.set(asPublique, 21);
  return concatOctets(entete, chiffre);
}

/** Adresses d'envoi acceptées : uniquement les vrais services de notifications (Apple, Google, Mozilla, Microsoft) */
function adresseAlerteAutorisee(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    if (u.protocol !== "https:" || u.port) return false;
    const h = u.hostname.toLowerCase();
    return h === "fcm.googleapis.com" || h === "android.googleapis.com" || h === "web.push.apple.com" || h.endsWith(".push.apple.com")
      || h === "updates.push.services.mozilla.com" || h.endsWith(".push.services.mozilla.com") || h.endsWith(".notify.windows.com");
  } catch { return false; }
}

/** ❓ Question au bureau sans réponse ni ✓ « traitée » (même règle que questionsBureauATraiter côté site) */
function questionBureauATraiter(q: Record<string, unknown>): boolean {
  return !String(q.reponse || "").trim() && q.traitee !== true;
}
/** ❓ Ce qu'un adhérent voit des questions au bureau : les siennes (même sans réponse) + celles « pour tous »
 *  auxquelles le bureau a répondu. Jamais le nom ni l'identifiant de l'auteur d'une autre question. */
function vueQuestionsAdherent(d: Record<string, unknown>, membreId: string) {
  return ((Array.isArray(d.questionsBureau) ? d.questionsBureau : []) as Record<string, unknown>[])
    .filter((q) => (membreId && String(q.membreId) === membreId) || (q.publique === true && String(q.reponse || "").trim()))
    .map((q) => ({
      id: String(q.id), texte: String(q.texte || ""), publique: q.publique === true, createdAt: String(q.createdAt || ""),
      reponse: String(q.reponse || "").trim() || undefined, reponseDate: String(q.reponse || "").trim() ? String(q.reponseDate || "") || undefined : undefined,
      traitee: q.traitee === true, mienne: !!membreId && String(q.membreId) === membreId,
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 100);
}

/** Nombre de choses à traiter pour CET admin (même calcul que les pastilles rouges de l'admin) */
function pastillesAdminServeur(d: Record<string, unknown>, email: string): number {
  const s = droitsAdmin(d, email).sections;
  const voit = (x: string) => s === undefined || s.includes(x);
  let n = 0;
  if (voit("engagement")) {
    n += ((d.agItems || []) as Record<string, unknown>[]).filter((i) => i.resolved !== true).length;
    n += ((Array.isArray(d.questionsBureau) ? d.questionsBureau : []) as Record<string, unknown>[]).filter(questionBureauATraiter).length;
    n += ((d.tshirtOrders || []) as Record<string, unknown>[]).filter((o) => (o.demande as Record<string, unknown> | undefined)?.statut === "en_attente").length;
  }
  if (voit("emailing")) n += ((d.contactMessages || []) as Record<string, unknown>[]).filter((m) => !m.archived && !m.respondedBy).length;
  if (voit("membres")) n += demandesInscription(d).length;
  return n;
}

/** Est-ce toujours un admin du site ? (liste des admins ou identifiants admin) */
function estAdminSite(d: Record<string, unknown>, email: string): boolean {
  const e = email.toLowerCase();
  return parseAdminEmails((d.adminEmails as unknown[]) || []).some((x) => x.email === e)
    || ((d.adminCredentials || []) as { email?: string }[]).some((c) => String(c.email || "").toLowerCase() === e);
}

async function envoyerAlerte(ab: AbonnementAlerte, cles: { publique: string; privee: CryptoKey }, message: { titre: string; corps: string; badge?: number; url: string; tag?: string; urgent?: boolean }): Promise<number> {
  const corps = await chiffrerAlerte(ab.p256dh, ab.auth, new TextEncoder().encode(JSON.stringify(message)));
  const res = await fetch(ab.endpoint, {
    method: "POST",
    headers: {
      Authorization: await enteteVapid(ab.endpoint, cles),
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: "86400",
      Urgency: "high",
    },
    body: corps,
  });
  return res.status;
}

/**
 * 🎯 L'endroit de l'admin où mène une notification : la page, et la ligne concernée (fiche, message, commande…).
 * Tout est après le # : ni l'hébergeur ni le serveur ne le voient passer. Lu par src/lib/destinationAdmin.ts.
 */
type EcranAdmin = "admin-membres" | "admin-tshirts" | "admin-messages" | "admin-faq" | "admin-emailing" | "admin-inscriptions" | "admin-interclubs"
  | "admin-engagement-questions" | "admin-engagement-ag" | "admin-saison" | "admin-saison-securite" | "admin-journal";
function versAdmin(page: EcranAdmin, id: unknown = ""): string {
  return `/admin/#aller=${page}${id ? `&id=${encodeURIComponent(String(id))}` : ""}`;
}

/** Travail continué après la réponse : la personne n'attend pas, et le serveur n'est pas coupé en cours de route */
function enTacheDeFond(tache: Promise<unknown>) {
  (globalThis as unknown as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime?.waitUntil?.(tache);
}

let derniereAlerte: Promise<number> = Promise.resolve(0); // (pour les tests : attendre la fin de l'envoi en tâche de fond)
/**
 * Envoie une alerte aux appareils des admins choisis (pourQui), sauf ceux où cette famille est coupée.
 * Les abonnements expirés (téléphone changé, alertes coupées) sont retirés tout seuls. Renvoie le nombre d'appareils prévenus.
 */
function diffuserAlerte(d: Record<string, unknown> | null, famille: string, pourQui: (email: string) => boolean, titre: string, corps: string, tag: string, vers: string, urgent = false): Promise<number> {
  const tache = (async () => {
    let envoyes = 0;
    try {
      const sb = clientCoffre();
      const abonnements = ((await lireCoffre<AbonnementAlerte[]>(sb, COFFRE_ABONNEMENTS)) ?? [])
        .filter((ab) => pourQui(ab.email) && (urgent || !ab.coupees?.includes(famille))); // 🚨 urgent : même si la famille est coupée
      if (abonnements.length === 0) return 0;
      const cles = await clesVapid(sb);
      if (!cles) return 0;
      const expires: string[] = [];
      for (const ab of abonnements) {
        try {
          const statut = await envoyerAlerte(ab, cles, { titre, corps: corps.slice(0, 180), badge: d ? pastillesAdminServeur(d, ab.email) : undefined, url: vers, tag, ...(urgent ? { urgent } : {}) });
          if (statut === 404 || statut === 410) expires.push(ab.endpoint);
          else if (statut >= 200 && statut < 300) envoyes++;
        } catch { /* réseau : tant pis pour cette alerte, la pastille reste dans l'admin */ }
      }
      if (expires.length) {
        const actuels = (await lireCoffre<AbonnementAlerte[]>(sb, COFFRE_ABONNEMENTS)) ?? [];
        await ecrireCoffre(sb, COFFRE_ABONNEMENTS, actuels.filter((x) => !expires.includes(x.endpoint)));
      }
    } catch (e) { console.error("[alertes] envoi", e); }
    return envoyes;
  })();
  enTacheDeFond(tache);
  derniereAlerte = tache;
  return tache;
}

/** Quelque chose à traiter : prévient les admins qui voient la rubrique concernée */
function alerterAdmins(d: Record<string, unknown>, section: string, titre: string, corps: string, tag: string, vers: string): Promise<number> {
  return diffuserAlerte(d, section === "membres" ? "adherents" : tag === "tshirt" ? "tshirts" : "messages", (email) => {
    if (!estAdminSite(d, email)) return false; // n'est plus admin
    if (verrouAdminActif(d) && email !== JOURNAL_PROPRIETAIRE) return false; // 🚨 verrou d'urgence
    const s = droitsAdmin(d, email).sections;
    return s === undefined || s.includes(section);
  }, titre, corps, tag, vers);
}

/** Ce qui se passe sur le site (inscription, paiement, commande…) : prévient le propriétaire seul, sauf si c'est lui qui l'a fait (par) */
function alerterProprietaire(d: Record<string, unknown> | null, famille: string, titre: string, corps: string, tag: string, vers: string, par = "", urgent = false): Promise<number> {
  if (par.toLowerCase() === JOURNAL_PROPRIETAIRE) return Promise.resolve(0);
  return diffuserAlerte(d, famille, (email) => email === JOURNAL_PROPRIETAIRE, titre, corps, tag, vers, urgent);
}

// ⚠️ PROBLÈMES DU SITE (mail pas parti, erreur, sauvegarde manquante…) : notés au journal et annoncés au propriétaire,
// sur ses appareils, sinon par mail. Le même problème (cle) n'est pas répété avant quelques heures.
const problemesAnnonces = new Map<string, number>(); // évite de relire le stockage à chaque requête
let dernierProbleme: Promise<boolean> = Promise.resolve(false); // (pour les tests)
function signalerProbleme(cle: string, titre: string, corps: string, options: { heures?: number; sansMail?: boolean; vers?: string } = {}): Promise<boolean> {
  const delai = (options.heures ?? 6) * 3_600_000;
  const recent = (quand: number | undefined) => quand !== undefined && Date.now() - quand < delai;
  if (recent(problemesAnnonces.get(cle))) return Promise.resolve(false);
  problemesAnnonces.set(cle, Date.now());
  const tache = (async () => {
    try {
      const sb = clientCoffre();
      const annonces = (await lireCoffre<Record<string, number>>(sb, COFFRE_PROBLEMES)) ?? {};
      if (recent(annonces[cle])) return false;
      const gardes = Object.entries(annonces).filter(([, quand]) => Date.now() - quand < 30 * 86_400_000);
      await ecrireCoffre(sb, COFFRE_PROBLEMES, { ...Object.fromEntries(gardes), [cle]: Date.now() });
      const acces = createDbAccess(sb);
      const d = ((await acces.loadDB()).data?.data ?? null) as Record<string, unknown> | null;
      const prevenus = await alerterProprietaire(d, "problemes", titre, corps, `probleme-${cle}`, options.vers ?? versAdmin("admin-journal", "liste"));
      if (prevenus === 0 && !options.sansMail) await mailProbleme(titre, corps);
      if (d) {
        d.adminJournal = noterJournal(d.adminJournal, "automatique", "", [`${titre} : ${corps}`]);
        await acces.saveDB(d);
      }
      return true;
    } catch (e) { console.error("[problème]", cle, e); return false; }
  })();
  enTacheDeFond(tache);
  dernierProbleme = tache;
  return tache;
}

/** Problèmes signalés par les contrôles automatiques de GitHub (action signaler_probleme) */
const PROBLEMES_EXTERIEURS = new Map([
  ["site", ["🔴 saccb.fr ne répond pas", "Le contrôle automatique n'arrive pas à ouvrir le site."]],
  ["mise-en-ligne", ["⚠️ Mise en ligne ratée", "La dernière modification du site n'est pas passée. L'ancienne version reste en ligne."]],
  ["mise-en-ligne-serveur", ["⚠️ Mise en ligne ratée (serveur)", "La dernière modification du serveur n'est pas passée. L'ancienne version continue de marcher."]],
  ["rappels", ["⚠️ Tâche automatique ratée", "Les rappels et le contrôle de la sauvegarde n'ont pas pu se faire. Nouvel essai dans 2 heures."]],
  ["nettoyage", ["⚠️ Tâche automatique ratée", "Le rangement de nuit (tournois passés, date limite) n'a pas pu se faire. Nouvel essai demain."]],
  ["classement", ["⚠️ Classement mondial pas à jour", "La mise à jour du jour a échoué. L'ancien classement reste affiché."]],
]);

/** Aucun appareil prévenu : le problème part par mail au propriétaire */
async function mailProbleme(titre: string, corps: string): Promise<void> {
  const brevoKey = Deno.env.get("BREVO_API_KEY");
  if (!brevoKey) return;
  await sendBrevo(brevoKey, {
    from: "SACCB <contact@saccb.fr>",
    to: [JOURNAL_PROPRIETAIRE],
    subject: `${titre} (saccb.fr)`,
    html: `<div style="font-family: Arial, sans-serif; max-width: 560px; color: #1f2937; line-height: 1.6; font-size: 15px;">
      <p><strong>${escapeHtml(titre)}</strong></p>
      <p>${escapeHtml(corps)}</p>
      <p style="font-size: 13px; color: #64748b;">Tu reçois ce mail parce qu'aucun de tes appareils n'a pu être prévenu. Pour recevoir une notification à la place : <a href="https://saccb.fr/admin/">administration</a>, « Alertes sur ton téléphone ».</p>
    </div>`,
  });
}

// 📅 AGENDA DU CLUB DANS LE TÉLÉPHONE DES ADHÉRENTS (abonnement : les dates se mettent à jour toutes seules)
// L'agenda est réservé aux adhérents : chaque adhérent a SON lien, signé (HMAC de son adresse, jamais l'adresse
// elle-même). Le serveur retrouve l'adhérent en recalculant les jetons ; adhérent supprimé = agenda vide.
async function jetonAgenda(email: string): Promise<string> {
  const cle = new TextEncoder().encode("agenda:" + (Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || ""));
  const k = await crypto.subtle.importKey("raw", cle, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(String(email || "").toLowerCase().trim())));
  return b64u(sig).slice(0, 32);
}
async function lienAgendaAbonnement(email: string): Promise<string> {
  return `${Deno.env.get("SUPABASE_URL")}/functions/v1/public-api?agenda=${await jetonAgenda(email)}`;
}

const MOIS_AGENDA: Record<string, string> = {
  janvier: "01", fevrier: "02", février: "02", mars: "03", avril: "04", mai: "05", juin: "06",
  juillet: "07", aout: "08", août: "08", septembre: "09", octobre: "10", novembre: "11", decembre: "12", décembre: "12",
};
/** Même lecture des dates que l'agenda du site (src/lib/agenda.ts → dateISO) */
function dateAgendaISO(s: unknown): string {
  const t = String(s || "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  const slash = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (slash) return `${slash[3]}-${slash[2].padStart(2, "0")}-${slash[1].padStart(2, "0")}`;
  const fr = t.match(/(\d{1,2})(?:er)?\s+([a-zéûî]+)\s+(\d{4})/i);
  if (fr) { const m = MOIS_AGENDA[fr[2].toLowerCase()]; if (m) return `${fr[3]}-${m}-${fr[1].padStart(2, "0")}`; }
  return "";
}
/** 🧪 Tournoi de démonstration : jamais montré aux adhérents (même règle que src/lib/agenda.ts) */
const estDemo = (t: Record<string, unknown>) => /^\s*d[ée]mo\b/i.test(String(t.name || ""));
/** 🏛️ Une assemblée générale entre toute seule dans l'agenda dès que sa convocation part, et en sort si elle est annulée */
const evenementsAG = (d: Record<string, unknown>): EvenementCalendrier[] => assembleesDe(d).filter((ag) => envoisDe(d)[ag.id] && !ag.annulee)
  .map((ag) => ({ id: ag.id, titre: `Assemblée générale${ag.genre === "extraordinaire" ? " extraordinaire" : ""}`, date: ag.date, heureDebut: ag.heure, lieu: ag.lieu, description: ag.ordre.map((x, i) => `${i + 1}. ${x}`).join("\n") }));
type EvenementCalendrier = { id: string; titre: string; date: string; heureDebut?: string; heureFin?: string; lieu?: string; description?: string };
/** Les mêmes événements que l'agenda de l'espace adhérent (tournois, inter-clubs / internes publiés, vie du club) */
function evenementsCalendrier(d: Record<string, unknown>): EvenementCalendrier[] {
  const out: EvenementCalendrier[] = [];
  for (const t of (d.config_tournois || []) as Record<string, unknown>[]) {
    const date = dateAgendaISO(t.date);
    if (date) out.push({ id: "t-" + t.id, titre: String(t.name || "Tournoi"), date, description: t.description ? String(t.description) : undefined });
  }
  for (const t of (d.interclubs || []) as Record<string, unknown>[]) {
    if (estDemo(t) || (t.interne === true && t.visible !== true)) continue; // démonstration, ou tournoi interne encore en préparation
    const date = dateAgendaISO(t.date);
    if (!date) continue;
    const lieu = [t.salleNom, t.salleAdresse].filter(Boolean).map(String).join(", ");
    out.push({ id: "ic-" + t.id, titre: String(t.name || (t.interne ? "Tournoi interne" : "Tournoi inter-clubs")), date, lieu: lieu || undefined });
  }
  for (const e of (d.agendaEvents || []) as Record<string, unknown>[]) {
    if (!e.date) continue;
    out.push({
      id: String(e.id), titre: String(e.titre || "Événement"), date: String(e.date).slice(0, 10),
      heureDebut: /^\d{2}:\d{2}$/.test(String(e.heureDebut || "")) ? String(e.heureDebut) : undefined,
      heureFin: /^\d{2}:\d{2}$/.test(String(e.heureFin || "")) ? String(e.heureFin) : undefined,
      lieu: e.lieu ? String(e.lieu) : undefined, description: e.description ? String(e.description) : undefined,
    });
  }
  out.push(...evenementsAG(d));
  const masques = new Set(((d.agendaMasques || []) as unknown[]).map(String));
  return out.filter((e) => !masques.has(e.id)).sort((a, b) => (a.date + (a.heureDebut || "")).localeCompare(b.date + (b.heureDebut || "")));
}

const echapIcs = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
/** Lignes de 75 octets au plus (norme iCalendar), coupées sans casser un caractère accentué */
function plierIcs(ligne: string): string {
  const enc = new TextEncoder();
  const morceaux: string[] = [];
  let courant = "";
  let octets = 0;
  for (const c of ligne) {
    const n = enc.encode(c).length;
    const max = morceaux.length === 0 ? 75 : 74;
    if (octets + n > max) { morceaux.push(courant); courant = ""; octets = 0; }
    courant += c;
    octets += n;
  }
  morceaux.push(courant);
  return morceaux.join("\r\n ");
}
const sansEmojiDebut = (s: string) => s.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, "");

/** Fichier d'agenda complet (format iCalendar) */
function calendrierClub(evenements: EvenementCalendrier[]): string {
  const compacte = (x: string) => x.replace(/-/g, "");
  const jourSuivant = (x: string) => { const j = new Date(x + "T12:00:00Z"); j.setUTCDate(j.getUTCDate() + 1); return j.toISOString().slice(0, 10); };
  const maintenant = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const lignes = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SACCB//Agenda du club//FR", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:SACCB", "X-WR-CALDESC:Tournois et vie du club — saccb.fr", "X-WR-TIMEZONE:Europe/Paris",
    "REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H",
    "BEGIN:VTIMEZONE", "TZID:Europe/Paris",
    "BEGIN:DAYLIGHT", "TZOFFSETFROM:+0100", "TZOFFSETTO:+0200", "TZNAME:CEST", "DTSTART:19700329T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "END:DAYLIGHT",
    "BEGIN:STANDARD", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0100", "TZNAME:CET", "DTSTART:19701025T030000", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "END:STANDARD",
    "END:VTIMEZONE",
  ];
  // Les 6 derniers mois et tout ce qui est à venir
  const depuis = new Date(Date.now() - 183 * 86_400_000).toISOString().slice(0, 10);
  for (const e of evenements.filter((x) => x.date >= depuis)) {
    lignes.push("BEGIN:VEVENT", `UID:${e.id}@saccb.fr`, `DTSTAMP:${maintenant}`);
    if (!e.heureDebut) {
      lignes.push(`DTSTART;VALUE=DATE:${compacte(e.date)}`, `DTEND;VALUE=DATE:${compacte(jourSuivant(e.date))}`);
    } else {
      const fin = e.heureFin || `${String(Math.min(23, Number(e.heureDebut.slice(0, 2)) + 2)).padStart(2, "0")}:${e.heureDebut.slice(3, 5)}`;
      lignes.push(`DTSTART;TZID=Europe/Paris:${compacte(e.date)}T${e.heureDebut.replace(":", "")}00`, `DTEND;TZID=Europe/Paris:${compacte(fin <= e.heureDebut ? jourSuivant(e.date) : e.date)}T${fin.replace(":", "")}00`); // (fin après minuit : le lendemain)
    }
    lignes.push(`SUMMARY:${echapIcs(sansEmojiDebut(e.titre))}`);
    if (e.lieu) lignes.push(`LOCATION:${echapIcs(e.lieu)}`);
    lignes.push(`DESCRIPTION:${echapIcs((e.description ? e.description + "\n\n" : "") + "https://saccb.fr")}`, "URL:https://saccb.fr/", "END:VEVENT");
  }
  lignes.push("END:VCALENDAR");
  return lignes.map(plierIcs).join("\r\n") + "\r\n";
}

/** Agenda d'un adhérent d'après son jeton (vide si inconnu ou si la rubrique Agenda est masquée par le bureau) */
async function agendaPourJeton(jeton: string): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(jeton)) return null;
  const { data } = await createDbAccess(clientCoffre()).loadDB();
  if (!data) return null;
  const d = data.data as Record<string, unknown>;
  const emails = new Set(((d.membres || []) as Record<string, unknown>[]).map((m) => String(m.email || "").toLowerCase().trim()).filter(Boolean));
  let trouve = false;
  for (const e of emails) { if ((await jetonAgenda(e)) === jeton) { trouve = true; break; } }
  const masquee = (d.sectionsVisible as Record<string, unknown> | undefined)?.agenda === false;
  return calendrierClub(trouve && !masquee ? evenementsCalendrier(d) : []);
}

// ─── 📬 MAILS PROPRES (contre le dossier spam) ───
// Fait sur TOUS les mails juste avant l'envoi (voir sendBrevo), donc aussi sur ceux qu'on ajoutera plus tard :
// le paysage de la saison en haut (decorMail.ts), vraie page HTML, version texte, couleur unie sous les dégradés.
const ENTITES_HTML: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "·", laquo: "«", raquo: "»", hellip: "…", ndash: "–", mdash: "—", rarr: "→", euro: "€" };
const decoderEntites = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (tout, e: string) => {
  if (e[0] !== "#") return ENTITES_HTML[e.toLowerCase()] ?? tout;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : tout;
});

/** Version texte d'un mail d'après sa version mise en page (un mail sans version texte est mal vu par les filtres) */
function texteDepuisHtml(html: string): string {
  const texte = html
    .replace(/<!--[\s\S]*?-->|<(style|script|head)\b[\s\S]*?<\/\1>/gi, "")
    // Message tapé par quelqu'un (white-space: pre-wrap) : ses retours à la ligne comptent
    .replace(/<(div|p)\b[^>]*white-space:\s*pre[^>]*>[\s\S]*?<\/\1>/gi, (t) => t.replace(/\r?\n/g, "<br>"))
    .replace(/\s+/g, " ")
    .replace(/<img\b[^>]*>/gi, (t) => (t.includes("logo.png") ? "" : t.match(/\balt="([^"]*)"/i)?.[1] ?? ""))
    .replace(/<a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_t, url: string, contenu: string) => {
      const libelle = contenu.replace(/<[^>]+>/g, "").replace(/\s*→\s*$/, "").trim();
      return /^mailto:/i.test(url) || url.replace(/^https?:\/\//, "").replace(/\/$/, "") === libelle || url === libelle ? libelle : `${libelle} : ${url}`;
    })
    .replace(/<li\b[^>]*>/gi, "- ")
    .replace(/<\/t[dh]>/gi, " ")
    .replace(/<br\s*\/?>|<\/(div|li|tr)>/gi, "\n")
    .replace(/<\/(p|h[1-6]|ul|ol|table)>|<(p|h[1-6]|ul|ol|table|hr)\b[^>]*>/gi, "\n\n")
    .replace(/<[^>]+>/g, "");
  return decoderEntites(texte).split("\n").map((l) => l.replace(/[ \t\u00a0]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function mailPropre(p: EmailPayload): EmailPayload {
  if (!p.html) return p;
  // Outlook n'affiche pas les dégradés : sans couleur unie dessous, le titre blanc devient invisible (et passe pour du texte caché)
  const decore = p.sansDecor || /<html[\s>]/i.test(p.html) ? p.html : habillerMail(p.html, aujourdhuiParis());
  let html = decore.replace(/background:\s*(linear-gradient\([^,()]+,\s*(#[0-9a-f]{3,8})\b[^()]*\))/gi, "background-color: $2; background-image: $1");
  if (!/<html[\s>]/i.test(html)) {
    html = `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(p.subject)}</title>
</head>
<body style="margin: 0; padding: 8px;">
${html.trim()}
</body>
</html>`;
  }
  return { ...p, html, text: p.text?.trim() ? p.text : texteDepuisHtml(p.html) };
}

// 🔕 Ligne à mettre en bas de chaque mail groupé (« nouvelles du club »). sendBrevo y met le lien personnel du destinataire
// et ajoute le bouton « Se désabonner » de Gmail / Yahoo.
function piedNouvelles(ton: "tu" | "vous"): { html: string; texte: string } {
  const debut = `${ton === "tu" ? "Tu reçois ce message parce que tu es" : "Vous recevez ce message parce que vous êtes"} adhérent du SACCB. Pour ne plus recevoir les nouvelles du club : `;
  return {
    html: `<p style="font-size: 12px; color: #6b7280; margin: 20px 0 0;">${debut}<a href="{{lien_desabonnement}}" style="color: #6b7280;">se désabonner</a>.</p>`,
    texte: `\n\n—\n${debut}{{lien_desabonnement}}`,
  };
}

async function sendBrevo(brevoKey: string, payload: EmailPayload): Promise<Response> {
  // 📨 Si une adresse de réception inbound est configurée (INBOUND_REPLY_ADDRESS),
  // on l'injecte comme Reply-To par défaut. Ainsi quand un destinataire répond,
  // le mail va sur l'adresse inbound (parsée par Brevo) et apparaît dans l'admin
  // « Messages reçus ». Si l'appelant a déjà défini reply_to, on respecte son choix.
  const inboundReply = Deno.env.get("INBOUND_REPLY_ADDRESS");
  if (inboundReply && !payload.reply_to) {
    payload = { ...payload, reply_to: inboundReply };
  }
  // 🔕 Bouton « Se désabonner » de Gmail / Yahoo : chaque destinataire reçoit SON lien https signé
  // (une simple adresse mail est considérée comme invalide : pas de bouton → clics sur « Spam »).
  const dest = (Array.isArray(payload.to) ? payload.to : [payload.to]).filter(Boolean).map(String);
  const seul = dest.length === 1 && !(payload.bcc && payload.bcc.length);
  // ⚠️ Brevo ajoute de lui-même un bouton « Se désabonner » à CHAQUE mail, même un code ou un paiement, et d'après sa doc
  // un clic sur le sien bloque TOUS les mails de contact@saccb.fr pour la personne. On met donc toujours le nôtre :
  // un clic coupe seulement les nouvelles du club.
  const nouvelles = ((payload.html || "") + (payload.text || "")).includes("{{lien_desabonnement}}"); // mail groupé
  const bouton: Record<string, string> = seul
    ? { "List-Unsubscribe": `<${await lienDesabonnementApi(dest[0])}>, <mailto:contact@saccb.fr?subject=unsubscribe>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
    : { "List-Unsubscribe": "<mailto:contact@saccb.fr?subject=unsubscribe>" };
  // Lien de désinscription visible dans le texte du mail ({{lien_desabonnement}})
  if (nouvelles) {
    const lien = seul ? await lienDesabonnementSite(dest[0]) : "https://saccb.fr/?member=1";
    payload = { ...payload, html: payload.html?.split("{{lien_desabonnement}}").join(lien), text: payload.text?.split("{{lien_desabonnement}}").join(lien) };
  }
  payload = mailPropre(payload);
  const resendKey = Deno.env.get("RESEND_API_KEY") || "";
  const services = [
    { nom: "Brevo", cle: brevoKey, envoyer: () => callBrevo(brevoKey, { ...payload, headers: { ...payload.headers, ...bouton } }) },
    // (Resend n'ajoute pas de bouton tout seul : les mails personnels partent sans)
    { nom: "Resend", cle: resendKey, envoyer: () => callResend(resendKey, { ...payload, headers: nouvelles ? { ...payload.headers, ...bouton } : payload.headers }) },
  ];
  if (payload.resendDabord) services.reverse();
  // Le deuxième service prend le relais si le premier refuse ou ne répond pas
  let echec: Response | null = null;
  for (const s of services) {
    if (!s.cle) continue;
    try {
      const res = await s.envoyer();
      if (res.ok || !(shouldFallback(res.status) || payload.programme)) return res; // (envoi programmé refusé : l'autre service essaie toujours)
      console.warn(`[email] ${s.nom} ${res.status}`);
      echec = res;
    } catch (err) {
      console.warn(`[email] ${s.nom} injoignable :`, err);
    }
  }
  // (les codes à usage unique qui sont dans certains objets ne sont jamais recopiés)
  signalerProbleme("mail", "⚠️ Un mail n'est pas parti", `Brevo et Resend l'ont refusé tous les deux : « ${String(payload.subject || "").replace(/\d{4,}/g, "…").slice(0, 90)} ».`, { sansMail: true });
  return echec ?? new Response(JSON.stringify({ error: "Aucun service de mail disponible" }), { status: 502, headers: { "Content-Type": "application/json" } });
}

// 📝 Helper de logging d'email dans emailHistory.
// Centralise tout : appelé après chaque envoi (sendBrevo) pour qu'aucun mail
// n'échappe à l'historique. Gère un append + trim à 200 entrées + écriture DB.
type EntreeHistorique = {
  type: string;
  subject: string;
  body?: string;
  recipients: string[];
  sentBy?: string;
  targetMode?: string;
  status?: "sent" | "partial" | "failed";
  sentCount?: number;
  attachmentNames?: string[];
  journal?: { qui: string; ip: string }; // envoyé par un admin : noté aussi au Journal, dans la même écriture
};
async function logEmailToHistory(
  // deno-lint-ignore no-explicit-any
  supabaseAdmin: any,
  entry: EntreeHistorique,
): Promise<void> {
  try {
    // Canal indépendant : l'historique ne perturbe pas la requête en cours
    const db = createDbAccess(supabaseAdmin);
    const { data } = await db.loadDB();
    if (!data) return;
    const d = data.data as Record<string, unknown>;
    ajouterHistorique(d, entry);
    if (entry.journal) {
      const n = entry.sentCount ?? entry.recipients.length;
      d.adminJournal = noterJournal(d.adminJournal, entry.journal.qui, entry.journal.ip, [`✉️ Mail envoyé : ${entry.subject}${entry.recipients.length === 1 ? ` (à ${entry.recipients[0]})` : ` (${n} personne${n > 1 ? "s" : ""})`}`]);
    }
    await db.saveDB(d);
  } catch (e) {
    console.warn("[logEmailToHistory] échec :", e);
  }
}
function ajouterHistorique(d: Record<string, unknown>, entry: EntreeHistorique) {
  const history = (d.emailHistory || []) as Record<string, unknown>[];
  history.push({
    id: Date.now().toString() + "-" + Math.random().toString(36).slice(2, 7),
    date: new Date().toISOString(),
    type: entry.type,
    subject: entry.subject.slice(0, 200),
    body: (entry.body || "").slice(0, 2000),
    recipientCount: entry.recipients.length,
    recipientsPreview: entry.recipients.slice(0, 3),
    targetMode: entry.targetMode || entry.type,
    sentBy: entry.sentBy || "system",
    status: entry.status || "sent",
    sentCount: entry.sentCount ?? entry.recipients.length,
    totalCount: entry.recipients.length,
    attachmentNames: entry.attachmentNames,
  });
  // Conserver les 200 dernières entrées (anti-explosion DB)
  d.emailHistory = history.slice(-200);
}

// Helper async pour find par credentials (membres)
async function findMembreByCredentials(
  membres: Record<string, unknown>[],
  email: string,
  code: string,
  membreId = "" // 👥 compte à plusieurs : la personne choisie d'abord (son code est vérifié comme les autres)
): Promise<Record<string, unknown> | undefined> {
  const lowerEmail = email.toLowerCase();
  const choisie = membreId ? membres.filter((m) => String(m.id) === membreId) : [];
  for (const m of [...choisie, ...membres.filter((x) => !choisie.includes(x))]) {
    if (String(m.email || "").toLowerCase() !== lowerEmail) continue;
    if (await verifyCode(String(m.code || ""), code)) return m;
  }
  return undefined;
}

// Helper async pour find par credentials (admin credentials)
async function findAdminCredByCredentials(
  creds: { email: string; code: string; readOnly?: boolean; permissions?: string[] }[],
  email: string,
  code: string,
  verrou = compteurDe(email, code) // (voir cleVerrou)
): Promise<{ email: string; code: string; readOnly?: boolean; permissions?: string[] } | undefined> {
  const lowerEmail = email.toLowerCase();
  if (isAccountLocked(verrou).locked) return undefined; // 🔒 trop de codes faux : même le bon est refusé
  for (const c of creds) {
    if (String(c.email || "").toLowerCase() !== lowerEmail) continue;
    if (await verifyCode(c.code, code)) return c;
  }
  return undefined;
}

// Migration douce : si le code stocké est en clair, on le hash et on update la DB
async function migrateCodeIfNeeded(
  supabaseAdmin: ReturnType<typeof createClient>,
  d: Record<string, unknown>,
  target: { type: "membre"; id: string; plainCode: string } | { type: "adminCred"; email: string; plainCode: string }
): Promise<string | undefined> { // renvoie le nouveau code chiffré s'il a été enregistré
  try {
    // Canal indépendant + copie fraîche : on ne réécrit QUE le code, rien d'autre
    void d;
    const db = createDbAccess(supabaseAdmin);
    const { data } = await db.loadDB();
    if (!data) return undefined;
    const fresh = data.data as Record<string, unknown>;
    if (estCleSession(target.plainCode)) return undefined;
    const hashed = await hashCode(target.plainCode);
    if (target.type === "membre") {
      const m = ((fresh.membres || []) as Record<string, unknown>[]).find((x) => x.id === target.id);
      if (m && needsRehash(String(m.code || ""))) {
        m.code = hashed;
        const { error } = await db.saveDB(fresh);
        return error ? undefined : hashed;
      }
    } else {
      const c = ((fresh.adminCredentials || []) as { email: string; code: string }[]).find((x) => String(x.email || "").toLowerCase() === target.email.toLowerCase());
      if (c && needsRehash(c.code, true)) {
        c.code = hashed;
        const { error } = await db.saveDB(fresh);
        return error ? undefined : hashed;
      }
    }
  } catch (e) {
    console.warn("[migrateCodeIfNeeded] Failed:", e);
  }
  return undefined;
}

// Helper : normalise adminEmails (ancien format string[] ou nouveau format {email,readOnly,permissions}[])
function parseAdminEmails(arr: unknown[]): { email: string; readOnly: boolean; permissions?: string[] }[] {
  return arr.map((e) =>
    typeof e === "string"
      ? { email: e.toLowerCase(), readOnly: false, permissions: undefined }
      : {
          email: String((e as { email: string }).email || "").toLowerCase(),
          readOnly: (e as { readOnly?: boolean }).readOnly === true,
          permissions: (e as { permissions?: string[] }).permissions,
        }
  );
}

const refus = new WeakSet<Response>(); // réponses « ok: false » (durée fixe quand un mot de passe est donné)
function json(data: unknown, status = 200) {
  const res = new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
  if ((data as { ok?: unknown } | null)?.ok === false) refus.add(res);
  return res;
}

// Helper : vérifie que email+code correspond à un admin valide (admin credentials OU membre admin)
// Retourne null si OK, sinon une Response d'erreur à retourner immédiatement
// 📁 Fichiers du site (photos des actualités, factures, PDF) : inclus dans la sauvegarde complète
// 💾 Copies de la base gardées sur le serveur juste avant un changement de saison ou une réinitialisation.
// Dossier PRIVÉ, inclus dans la sauvegarde complète → la sauvegarde de nuit les ramène sur le PC du propriétaire.
const BUCKET_COPIES = "sauvegardes";
const BUCKETS_SAUVEGARDE = ["actualities", "factures", "reports", "justificatifs", BUCKET_COPIES];

/** 👋 Fiche gardée d'un adhérent retiré (non payé à la date limite) : tout sauf son code et ses infos techniques */
function ancienAdherent(m: Record<string, unknown>, removedAt: string, saison: string): Record<string, unknown> {
  const garde: Record<string, unknown> = { nom: String(m.nom || ""), email: String(m.email || ""), type: String(m.type || "Adulte"), removedAt, saison };
  for (const k of ["tel", "sexe", "newsOptIn", "photoConsent", "paymentMethod", "justificatif", "conditionsAcceptees"]) if (m[k] !== undefined && m[k] !== null && m[k] !== "") garde[k] = m[k];
  return garde;
}
const SAUVEGARDE_FICHIERS_MAX = 120_000_000; // au-delà, les fichiers suivants sont listés mais pas copiés
// deno-lint-ignore no-explicit-any
async function listerFichiers(supabaseAdmin: any, bucket: string, prefixe = ""): Promise<{ path: string; taille: number; type: string; cree: string }[]> {
  const out: { path: string; taille: number; type: string; cree: string }[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await supabaseAdmin.storage.from(bucket).list(prefixe, { limit: 1000, offset });
    if (error || !Array.isArray(data)) break;
    for (const x of data as { name: string; id?: string | null; created_at?: string; metadata?: { size?: number; mimetype?: string } }[]) {
      const p = prefixe ? `${prefixe}/${x.name}` : x.name;
      if (x.id) out.push({ path: p, taille: Number(x.metadata?.size) || 0, type: String(x.metadata?.mimetype || "application/octet-stream"), cree: String(x.created_at || "") });
      else if (x.name !== ".emptyFolderPlaceholder") out.push(...(await listerFichiers(supabaseAdmin, bucket, p)));
    }
    if (data.length < 1000) break;
  }
  return out.filter((f) => !f.path.endsWith(".emptyFolderPlaceholder"));
}
// 🧹 Un fichier est « utilisé » si son chemin (brut ou encodé) ou son nom apparaît quelque part dans la base
function fichierUtilise(texteBase: string, path: string): boolean {
  const nom = path.split("/").pop() || path;
  const variantes = [path, encodeURI(path), path.split("/").map(encodeURIComponent).join("/"), nom, encodeURIComponent(nom)];
  return variantes.some((v) => v && texteBase.includes(v));
}
async function analyseEspace(supabaseAdmin: unknown, d: Record<string, unknown>) {
  const texte = JSON.stringify(d);
  const limite = Date.now() - 24 * 3600_000; // fichiers récents ignorés (actualité en cours de rédaction…)
  const orphelins: { bucket: string; path: string; taille: number; cree: string }[] = [];
  const photos: { path: string; taille: number; type: string }[] = [];
  for (const bucket of BUCKETS_SAUVEGARDE) {
    if (bucket === BUCKET_COPIES) continue; // les copies de sauvegarde ne sont jamais des fichiers « inutiles »
    for (const f of await listerFichiers(supabaseAdmin, bucket)) {
      const utilise = fichierUtilise(texte, f.path);
      const recent = !f.cree || new Date(f.cree).getTime() > limite;
      if (!utilise && !recent) orphelins.push({ bucket, path: f.path, taille: f.taille, cree: f.cree });
      if (bucket === "actualities" && /^image\/(jpeg|png|webp)$/.test(f.type) && f.taille > 400_000) photos.push({ path: f.path, taille: f.taille, type: f.type });
    }
  }
  return { orphelins, photos };
}

// ⚡ Conversion native : l'ancienne version (caractère par caractère) consommait trop de temps de calcul
// et le serveur coupait la sauvegarde au bout d'environ 26 Mo.
function octetsEnBase64(o: Uint8Array): string {
  return Buffer.from(o.buffer, o.byteOffset, o.byteLength).toString("base64");
}

// 🚨 Verrou d'urgence : tant qu'il est actif, seul le propriétaire garde l'accès à l'administration.
// Posé / retiré uniquement par l'action admin_verrou_admin (jamais par admin_save).
const MSG_VERROU = "L'administration est verrouillée par le propriétaire du site (verrou d'urgence). Contactez-le.";
function verrouAdminActif(d: Record<string, unknown>): boolean {
  return (d.verrouAdmin as { actif?: boolean } | undefined)?.actif === true;
}
/** Réponse de refus si le verrou est actif et que la personne n'est pas le propriétaire (sinon null) */
function refusVerrou(d: Record<string, unknown>, email: string, ip: string, action: string): Response | null {
  if (!verrouAdminActif(d) || email === JOURNAL_PROPRIETAIRE) return null;
  noterBlocage(ip, action || "admin", "Verrou d'urgence : accès admin refusé");
  return json({ ok: false, verrouAdmin: true, reason: MSG_VERROU }, 403);
}

// 🔗 Liens contenus dans un message du formulaire de contact : http(s)://…, www.… ou un nom de domaine à
// terminaison très utilisée par le spam (sans « http »). 5 maximum, sans ponctuation finale.
const MOTIF_LIEN = /(?:https?:\/\/|www\.)[^\s<>"')\]]+|\b[a-z0-9][a-z0-9-]*\.(?:online|xyz|top|click|site|live|icu|link|buzz|cfd|sbs|store|fun)\b[^\s<>"')\]]*/gi;
function extraireLiens(texte: string): string[] {
  const trouves = texte.match(MOTIF_LIEN) || [];
  return [...new Set(trouves.map((l) => l.replace(/[.,;:!?]+$/, "")))].slice(0, 5);
}
/** Désactive les liens pour un mail : hxxps://exemple[.]com (rien de cliquable, même dans Gmail) */
function neutraliserLiens(texte: string): string {
  return texte.replace(MOTIF_LIEN, (l) => l.replace(/^http/i, "hxxp").replace(/\./g, "[.]"));
}

// 🚫 Expéditeurs bloqués du formulaire de contact (db.contactBloques : « nom@domaine.fr » ou « @domaine.fr »)
// Un domaine de messagerie très répandu (gmail…) ne peut jamais être bloqué en entier.
const DOMAINES_PUBLICS = new Set([
  "gmail.com", "googlemail.com", "hotmail.com", "hotmail.fr", "outlook.com", "outlook.fr", "live.com", "live.fr", "msn.com",
  "yahoo.com", "yahoo.fr", "orange.fr", "wanadoo.fr", "free.fr", "sfr.fr", "neuf.fr", "laposte.net", "bbox.fr", "numericable.fr",
  "icloud.com", "me.com", "proton.me", "protonmail.com", "gmx.com", "gmx.fr", "aol.com",
]);
function expediteurBloque(d: Record<string, unknown>, email: string): "adresse" | "domaine" | null {
  const liste = (Array.isArray(d.contactBloques) ? d.contactBloques : []).map((x) => String(x).toLowerCase().trim());
  const e = email.toLowerCase().trim();
  if (liste.includes(e)) return "adresse";
  const dom = e.split("@")[1] || "";
  if (dom && !DOMAINES_PUBLICS.has(dom) && liste.includes("@" + dom)) return "domaine";
  return null;
}
/** Liste enregistrée : format vérifié, doublons retirés, domaines très répandus refusés, 200 maximum */
function nettoyerContactBloques(brut: unknown): string[] {
  const ok = (Array.isArray(brut) ? brut : [])
    .map((x) => String(x).toLowerCase().trim())
    .filter((x) => /^(@[a-z0-9.-]+\.[a-z]{2,}|[^\s@]+@[a-z0-9.-]+\.[a-z]{2,})$/.test(x))
    .filter((x) => !(x.startsWith("@") && DOMAINES_PUBLICS.has(x.slice(1))));
  return [...new Set(ok)].slice(0, 200);
}

// 💾 Sauvegarde de la base par mail (bouton, envoi mensuel, secours quand le PC n'a pas sauvegardé).
// Pièce jointe .txt (les services de mail refusent les .json) : « Restaurer » de l'admin la lit telle quelle.
// Les photos et les PDF n'y sont pas (trop lourds pour un mail).
function envoyerSauvegardeMail(brevoKey: string, d: Record<string, unknown>, to: string, m: { fichier: string; sujet: string; titre: string; intro: string; note: string }): Promise<Response> {
  const n = (x: unknown) => (Array.isArray(x) ? x.length : 0);
  const membres = n(d.membres), tournois = n(d.config_tournois);
  const copie = sansAppareils(d);
  return sendBrevo(brevoKey, {
    from: "SACCB <contact@saccb.fr>",
    to: [to],
    subject: m.sujet,
    html: `
      <div style="font-family: Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 30px 20px;">
        <div style="background: #1e3a5f; border-radius: 12px; padding: 20px 24px; text-align: center; margin-bottom: 24px;">
          <h1 style="margin: 0; color: white; font-size: 20px;">${m.titre}</h1>
        </div>
        <p style="color: #334155; font-size: 14px; line-height: 1.6;">${m.intro}</p>
        <div style="background: #f1f5f9; border-radius: 8px; padding: 16px; margin: 16px 0;">
          <p style="margin: 0; font-size: 13px; color: #475569;"><strong>${membres}</strong> adhérent${membres > 1 ? "s" : ""} | <strong>${tournois}</strong> tournoi${tournois > 1 ? "s" : ""}</p>
        </div>
        <p style="color: #64748b; font-size: 12px; line-height: 1.6;">${m.note}</p>
      </div>`,
    attachments: [{ filename: `${m.fichier}_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.txt`, content: octetsEnBase64(new TextEncoder().encode(JSON.stringify(copie))) }],
  });
}
const NOTE_RESTAURER = "Pour remettre cette sauvegarde : administration, « Sauvegarde &amp; export », bouton « Restaurer », puis choisis le fichier joint. Les photos et les PDF n'y sont pas : trop lourds pour un mail, ils sont toujours sur le serveur du site.";

// 🚫 Adresses qui ne reçoivent plus AUCUN mail : Brevo les bloque (adresse morte, désabonnement, « spam ») sans prévenir personne.
// Relevées chaque jour, seulement pour les adhérents actuels ; affichées dans l'admin, jamais publiques.
const RAISONS_BLOCAGE: Record<string, string> = {
  hardBounce: "adresse qui n'existe pas ou plus", adminBlocked: "bloquée dans Brevo",
  unsubscribedViaEmail: "a cliqué sur « Se désabonner »", unsubscribedViaMA: "désabonné", unsubscribedViaApi: "désabonné",
  contactFlaggedAsSpam: "a cliqué sur « Spam »",
};
type AdresseBloquee = { email: string; raison: string; le?: string };
async function lireAdressesBloquees(cleBrevo: string): Promise<AdresseBloquee[] | null> {
  const liste: AdresseBloquee[] = [];
  try {
    for (let debut = 0; debut < 1000; debut += 100) {
      const rep = await fetch(`https://api.brevo.com/v3/smtp/blockedContacts?limit=100&offset=${debut}`, { headers: { "api-key": cleBrevo, accept: "application/json" } });
      if (!rep.ok) return null;
      const page = ((await rep.json()).contacts || []) as { email?: string; reason?: { code?: string }; blockedAt?: string }[];
      for (const c of page) if (c.email) liste.push({ email: c.email.toLowerCase(), raison: RAISONS_BLOCAGE[String(c.reason?.code || "")] || String(c.reason?.code || "raison inconnue"), le: c.blockedAt });
      if (page.length < 100) break;
    }
    return liste;
  } catch { return null; }
}

const FICHIERS_MAX = 1_000_000_000; // place offerte par Supabase pour les fichiers
const JOURS_POUR_PAYER = 15; // après l'accord du bureau, avant que le nettoyage retire un non-payé
const GARDE_MOIS = 12; // demandes d'inscription et adresses « me prévenir » : effacées après un an
/** Contrôles faits une fois par jour par la tâche automatique (modifie d, n'enregistre pas) */
async function controlesDuJour(d: Record<string, unknown>): Promise<Record<string, unknown>> {
  const bilan: Record<string, unknown> = {};
  const membres = (d.membres || []) as Record<string, unknown>[];

  const cleBrevo = Deno.env.get("BREVO_API_KEY");
  const bloquees = cleBrevo ? await lireAdressesBloquees(cleBrevo) : null;
  if (bloquees) { // (Brevo muet : on garde la liste d'hier)
    const connues = new Set(((d.mailsBloques as { liste?: AdresseBloquee[] } | undefined)?.liste || []).map((x) => x.email));
    const nos = new Set(membres.map((m) => String(m.email || "").toLowerCase()));
    const liste = bloquees.filter((x) => nos.has(x.email));
    for (const x of liste.filter((y) => !connues.has(y.email))) {
      const noms = membres.filter((m) => String(m.email || "").toLowerCase() === x.email).map((m) => String(m.nom || "")).join(", ");
      alerterProprietaire(d, "problemes", "📭 Un adhérent ne reçoit plus les mails", `${noms} (${x.email}) : ${x.raison}.`, `bloque-${x.email}`, versAdmin("admin-membres", membres.find((m) => String(m.email || "").toLowerCase() === x.email)?.id));
    }
    d.mailsBloques = { le: new Date().toISOString(), liste };
    bilan.adresses_bloquees = liste.length;
  }

  let octets = 0;
  const sb = clientCoffre();
  for (const bucket of BUCKETS_SAUVEGARDE) octets += (await listerFichiers(sb, bucket)).reduce((s, f) => s + f.taille, 0);
  bilan.place = `${Math.round((octets / FICHIERS_MAX) * 100)} %`;
  if (octets > FICHIERS_MAX * 0.8) signalerProbleme("place", "📦 Le site est presque plein", `Les photos et les PDF prennent ${bilan.place} de la place gratuite. Fais de la place dans le Journal, « Place sur le serveur ».`, { heures: 24 * 7, vers: versAdmin("admin-journal", "place") });

  try { bilan.copies_effacees = await purgerRetours(sb, d); } catch (e) { console.error("[journal] ménage impossible", e); }

  const limite = new Date(Date.now() - GARDE_MOIS * 30.4 * 86_400_000).toISOString();
  for (const [cle, date] of [["demandesInscription", "demandeLe"], ["attenteReouverture", "le"]]) {
    if (Array.isArray(d[cle])) d[cle] = (d[cle] as Record<string, unknown>[]).filter((x) => String(x[date] || "") >= limite);
  }
  return bilan;
}

// 🌙 Le PC du propriétaire sauvegarde tout le site chaque nuit. S'il est éteint ou en panne, personne ne le saurait :
// passé ce délai sans sauvegarde, le serveur envoie la base par mail au propriétaire (une fois par jour) et une notification
// URGENTE, répétée toutes les 4 heures en journée, jusqu'à ce que le PC reprenne.
const SAUVEGARDE_PC_HEURES = 26;
const RAPPEL_URGENT_HEURES = 4;
async function surveillerSauvegardePC(d: Record<string, unknown>, enregistrer: () => Promise<{ error: unknown }>, heure: number): Promise<string> {
  const derniere = String(d.sauvegardePC || d.lastBackupExport || "");
  const age = Date.now() - Date.parse(derniere);
  if (!derniere || Number.isNaN(age)) return "aucune sauvegarde connue";
  const secours = isPlainObject(d.sauvegardeSecours) ? d.sauvegardeSecours as { mailLe?: string; mails?: number; alerteLe?: string; alerteA?: string } : null;
  if (age <= SAUVEGARDE_PC_HEURES * 3_600_000) {
    if (!secours) return "à jour";
    delete d.sauvegardeSecours;
    if (secours.alerteLe || secours.mailLe) alerterProprietaire(d, "problemes", "✅ La sauvegarde de ton PC refonctionne", "Elle a repris toute seule. Les mails de secours s'arrêtent.", "sauvegarde", versAdmin("admin-journal", "sauvegarde"));
    await enregistrer();
    return "le PC a repris";
  }

  const depuis = new Date(derniere).toLocaleString("fr-FR", { timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });
  const etat = { ...(secours ?? {}) };
  let fait = "secours déjà envoyé aujourd'hui";
  const brevoKey = Deno.env.get("BREVO_API_KEY");
  if (brevoKey && (!etat.mailLe || Date.now() - Date.parse(etat.mailLe) > 23 * 3_600_000)) {
    const res = await envoyerSauvegardeMail(brevoKey, d, JOURNAL_PROPRIETAIRE, {
      fichier: "saccb_secours", sujet: `💾 Sauvegarde de secours du site, ${dateFr(new Date())}`, titre: "Sauvegarde de secours",
      intro: `Ton PC n'a pas sauvegardé le site depuis <strong>${depuis}</strong>. Voici la sauvegarde du jour, faite par le serveur : tu ne perds rien.<br/><br/>À vérifier : le PC est allumé, connecté à Internet, et la tâche de nuit est toujours active. Tu recevras un mail comme celui-ci chaque jour jusqu'à ce qu'il reprenne.`,
      note: NOTE_RESTAURER,
    });
    if (res.ok) { etat.mailLe = new Date(Date.now()).toISOString(); etat.mails = (etat.mails ?? 0) + 1; fait = "secours envoyé"; }
    else fait = "secours impossible (mail refusé)";
  }
  // 🚨 Notification urgente, répétée tant que rien ne change, mais pas la nuit
  if ((!etat.alerteA || Date.now() - Date.parse(etat.alerteA) >= RAPPEL_URGENT_HEURES * 3_600_000) && heure >= 7 && heure < 22) {
    etat.alerteA = new Date(Date.now()).toISOString();
    etat.alerteLe = aujourdhuiParis(new Date(Date.now()));
    alerterProprietaire(d, "problemes", "🚨 URGENT : ton PC ne sauvegarde plus", `Rien depuis ${depuis}. Il est peut-être éteint : rallume-le.${etat.mailLe ? " La copie du jour est dans tes mails." : " Le mail de secours n'est pas parti non plus."}`, "sauvegarde", versAdmin("admin-journal", "sauvegarde"), "", true);
  } else if (fait === "secours déjà envoyé aujourd'hui") return fait; // rien de nouveau : rien à écrire
  d.sauvegardeSecours = etat;
  await enregistrer();
  return fait;
}

// 👀 La tâche de GitHub a souvent du retard, ou saute un passage : les visites du site servent aussi de réveil.
// Au plus une vérification par demi-heure, en tâche de fond (la personne n'attend pas et ne voit rien).
let derniereVeille = 0;
function veillerSauvegardePC() {
  if (Date.now() - derniereVeille < 30 * 60_000) return;
  derniereVeille = Date.now();
  enTacheDeFond((async () => {
    try {
      const acces = createDbAccess(clientCoffre());
      const d = (await acces.loadDB()).data?.data as Record<string, unknown> | undefined;
      if (d) await surveillerSauvegardePC(d, () => acces.saveDB(d), heureParis());
    } catch (e) { console.error("[sauvegarde du PC] veille", e); }
  })());
}

// 🔔 Alerte au propriétaire à chaque connexion admin réussie sur SON compte (envoyée à lui seul).
// Pas d'enregistrement dans l'historique des mails (visible par les autres admins) : ses heures de connexion restent privées.
// Best-effort : une panne d'envoi ne doit jamais empêcher la connexion.
async function alerteConnexionProprietaire(ip: string, userAgent: string, tel?: TelConfiance): Promise<boolean> {
  const brevoKey = Deno.env.get("BREVO_API_KEY");
  if (!brevoKey) return false;
  const quand = new Date().toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "full", timeStyle: "short" });
  const heure = new Date().toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });
  const appareil = String(userAgent || "inconnu").slice(0, 140);
  const adresse = ipMasquee(ip);
  const conduite = "Si ce n'est pas toi :\n1. Ouvre l'administration → Journal → clique sur « Verrouiller l'administration maintenant » (tu gardes l'accès, les autres sont coupés).\n2. Change ton code admin.\n3. Change le mot de passe de ta boîte mail.";
  // (📱 téléphone de confiance : le mail du mois, avec le nombre de connexions)
  const phrase = tel
    ? `Le mail du mois : ton ${tel.nom} de confiance s'est connecté ${tel.connexions} fois à ton compte administrateur SACCB depuis le ${dateFr(new Date(tel.mailLe))}. Voici la dernière connexion.`
    : "Quelqu'un vient de se connecter à ton compte administrateur SACCB.";
  try {
    const envoi = await sendBrevo(brevoKey, {
      from: "SACCB <contact@saccb.fr>",
      to: [JOURNAL_PROPRIETAIRE],
      subject: tel ? `📱 Ton ${tel.nom} de confiance : le mail du mois` : `🔔 Connexion à ton compte admin SACCB (${heure})`,
      text: `${phrase}\n\nQuand : ${quand}\nAdresse (partielle) : ${adresse}\nAppareil : ${appareil}\n\nSi c'est toi, tu n'as rien à faire.\n\n${conduite}\nhttps://saccb.fr/admin/`,
      html: `<div style="font-family: Arial, sans-serif; max-width: 560px; color: #1f2937; line-height: 1.6; font-size: 15px;">
        <p><strong>${tel ? "📱" : "🔔"} ${escapeHtml(phrase)}</strong></p>
        <table style="border-collapse: collapse; font-size: 14px;">
          <tr><td style="padding: 4px 12px 4px 0; color: #64748b;">Quand</td><td>${escapeHtml(quand)}</td></tr>
          <tr><td style="padding: 4px 12px 4px 0; color: #64748b;">Adresse (partielle)</td><td>${escapeHtml(adresse)}</td></tr>
          <tr><td style="padding: 4px 12px 4px 0; color: #64748b;">Appareil</td><td>${escapeHtml(appareil)}</td></tr>
        </table>
        <p>Si c'est toi, tu n'as rien à faire.</p>
        <div style="background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 12px 14px; font-size: 14px;">
          <p style="margin: 0 0 6px;"><strong>Si ce n'est pas toi :</strong></p>
          <ol style="margin: 0; padding-left: 20px;">
            <li>Ouvre l'administration → Journal → clique sur « Verrouiller l'administration maintenant » (tu gardes l'accès, les autres sont coupés).</li>
            <li>Change ton code admin.</li>
            <li>Change le mot de passe de ta boîte mail.</li>
          </ol>
        </div>
        <p style="font-size: 13px;"><a href="https://saccb.fr/admin/">https://saccb.fr/admin/</a></p>
      </div>`,
    });
    return envoi.ok;
  } catch (e) { console.error("[alerte connexion propriétaire]", e); return false; }
}
// 🔕 Il se reconnecte dans les 5 minutes, du même appareil et au même endroit : pas de nouveau mail (demande de Gabin, 28/12/2026).
// Tout autre appareil ou autre adresse prévient tout de suite, et le journal garde toutes les connexions.
const SILENCE_CONNEXION_MS = 5 * 60_000;
async function prevenirConnexionProprietaire(d: Record<string, unknown>, ip: string, userAgent: string, preuve: string): Promise<void> {
  const tel = telConfianceDe(d);
  if (tel && preuve && preuve.length < 200 && constantTimeEqual(tel.empreinte, await sha256Hex(preuve))) {
    const vu = { ...tel, connexions: tel.connexions + 1 };
    const unMois = Date.now() - Date.parse(tel.mailLe) >= MOIS_CONFIANCE_MS;
    d.telConfiance = unMois && await alerteConnexionProprietaire(ip, userAgent, vu) ? { ...vu, connexions: 0, mailLe: new Date(Date.now()).toISOString() } : vu;
    return;
  }
  const recentes = (Array.isArray(d.alertesConnexion) ? d.alertesConnexion : []).filter(isPlainObject)
    .filter((x) => { const age = Date.now() - Date.parse(String(x.at)); return age >= 0 && age < SILENCE_CONNEXION_MS; });
  const empreinte = await sha256Hex((ip.includes(":") ? ip.split(":").slice(0, 4).join(":") : ip) + "|" + userAgent);
  if (recentes.some((x) => x.empreinte === empreinte)) return;
  if (await alerteConnexionProprietaire(ip, userAgent)) d.alertesConnexion = [...recentes, { empreinte, at: new Date().toISOString() }]; // (mail pas parti : la prochaine connexion réessaie)
}

async function checkAdminAuth(
  body: Record<string, unknown>,
  d: Record<string, unknown>,
  { sansAppareil = false } = {} // (ancienne sauvegarde du PC seulement, voir CLÉ DU PC)
): Promise<Response | null> {
  const email = String(body.adminEmail || body.email || "").toLowerCase().trim();
  const code = String(body.adminCode || body.code || "").trim();
  if (!email || !code) return json({ ok: false, reason: "Authentification admin requise." }, 401);
  const refusCle = cleRefusee(code);
  if (refusCle) return refusCle;
  const ip = String(body.__ip || "unknown");
  const verrouEssais = await cleVerrou(d, email, body, code);
  const bloque = adminBloque(verrouEssais, ip);
  if (bloque) return bloque;

  const membres = (d.membres || []) as Record<string, unknown>[];
  const adminEmailEntries = parseAdminEmails((d.adminEmails as unknown[]) || []);
  const adminEmails = adminEmailEntries.map((e) => e.email);
  const adminCredentials = (d.adminCredentials || []) as { email: string; code: string }[];

  const validAdminCred = await findAdminCredByCredentials(adminCredentials, email, code, verrouEssais);
  const validMembre = await findMembreByCredentials(membres, email, code);

  if (!validAdminCred && !validMembre) {
    adminEchec(verrouEssais, ip);
    return json({ ok: false, reason: "Identifiants invalides." }, 401);
  }
  if (!adminEmails.includes(email) && !validAdminCred) {
    return json({ ok: false, reason: "Accès non autorisé." }, 403);
  }
  // 🚨 Verrou d'urgence (après la vérification du code : on ne révèle rien à un inconnu)
  const verrou = refusVerrou(d, email, ip, String(body.action || ""));
  if (verrou) return verrou;
  // 🔐 Le mot de passe ne suffit pas : il faut aussi un appareil vérifié
  const appareil = sansAppareil ? null : await refusAppareil(d, email, body, ip);
  if (appareil) return appareil;
  // 🔒 Admin « lecture seule » : vérifié ICI, côté serveur (pas seulement par les écrans de l'admin)
  const entree = adminEmailEntries.find((e) => e.email === email);
  const lectureSeule = (validAdminCred as { readOnly?: boolean } | undefined)?.readOnly === true || entree?.readOnly === true;
  if (lectureSeule && !ACTIONS_ADMIN_LECTURE.has(String(body.action || ""))) {
    return json({ ok: false, reason: "Compte admin en lecture seule : modification impossible." }, 403);
  }
  // 🔒 Admin limité à certaines rubriques : même règle que l'écran, mais tenue par le serveur
  const permises = droitsAdmin(d, email).sections;
  const demandees = SECTIONS_DE_L_ACTION[String(body.action || "")];
  if (permises !== undefined && demandees && !demandees.some((x) => permises.includes(x))) {
    return json({ ok: false, reason: "Ton compte admin n'a pas accès à cette partie." }, 403);
  }
  return null;
}

// Rubrique(s) qui donnent droit à chaque action admin (une seule suffit). Liste vide : admins à accès complet seulement.
// Les actions absentes d'ici font leur propre contrôle, ou ne concernent que l'admin lui-même (tests/droits-admin.test.mjs le vérifie).
const SECTIONS_DE_L_ACTION: Record<string, string[]> = {
  admin_reset_code: ["membres"], admin_remise_decision: ["membres"], send_confirmation: ["membres"], send_welcome: ["membres"],
  admin_send_payment_reminder: ["membres"], admin_send_virement_reminder: ["membres"],
  admin_unlock_account: ["saison", "membres"], admin_list_locked_accounts: ["saison", "membres"],
  notify_new_season: ["saison"], admin_classement_bwf_maj: ["saison"],
  notify_membres: ["tournois"], admin_interne_notifier: ["tournois"], admin_interclub_sauvegarde_mail: ["tournois"],
  admin_mark_message_responded: ["emailing"], admin_archive_message: ["emailing"], admin_send_email: ["emailing"],
  admin_drafts_list: ["emailing"], admin_draft_save: ["emailing"], admin_draft_delete: ["emailing"],
  delete_email_log: ["emailing"], clear_email_history: ["emailing"],
  notify_new_poll: ["engagement"], notify_engagement_open: ["engagement"], send_report_to_members: ["engagement"],
  admin_ag_voir: ["engagement"], admin_convocation_ag: ["engagement"],
  admin_faq_answer: ["engagement"], admin_faq_reject: ["engagement"], admin_faq_pending_list: ["engagement"],
  admin_official_doc_save: ["engagement"], admin_official_doc_delete: ["engagement"], admin_official_doc_reorder: ["engagement"],
  admin_tshirt_ajouter: ["engagement"], admin_tshirt_modifier: ["engagement"], admin_tshirt_paid: ["engagement"], admin_tshirt_relance: ["engagement"],
  admin_tshirt_arrivee: ["engagement"], admin_delete_tshirt_order: ["engagement"], admin_set_tshirt: ["engagement"],
  send_backup_email: [], admin_restaurer_fichier: [], sync_sheets: [], // toute la base, ou n'importe quel fichier du site
};

// Actions admin qui ne modifient rien et n'envoient aucun mail (autorisées aux admins en lecture seule)
const ACTIONS_ADMIN_LECTURE = new Set([
  "admin_fetch", "admin_faq_pending_list", "admin_list_locked_accounts", "admin_drafts_list",
  "admin_espace", "admin_espace_analyse", "admin_ag_voir",
  "admin_alertes_cle", "admin_alertes_abonner", "admin_alertes_desabonner", "admin_alertes_etat", "admin_alertes_choix", // 🔔 ses propres appareils
]);

/** 🔒 Sections autorisées d'un admin (undefined = toutes) et lecture seule — même règle que l'écran admin */
function droitsAdmin(d: Record<string, unknown>, email: string): { lectureSeule: boolean; sections?: string[] } {
  const e = email.toLowerCase().trim();
  const entree = parseAdminEmails((d.adminEmails as unknown[]) || []).find((x) => x.email === e);
  const cred = ((d.adminCredentials || []) as { email: string; readOnly?: boolean; permissions?: string[] }[])
    .find((c) => String(c.email || "").toLowerCase() === e);
  return {
    lectureSeule: cred?.readOnly === true || entree?.readOnly === true,
    sections: cred?.permissions ?? entree?.permissions ?? undefined,
  };
}
/** Refus si cet admin n'a pas accès à la rubrique (null : accès permis) */
function sectionInterdite(d: Record<string, unknown>, email: string, section: string): Response | null {
  const s = droitsAdmin(d, email).sections;
  return s === undefined || s.includes(section) ? null : json({ ok: false, reason: "Ton compte admin n'a pas accès à cette partie." }, 403);
}
// 🔒 Tenu par le serveur seul : un admin ne peut ni l'effacer ni l'inventer, et une vieille sauvegarde ne le remplace pas
const CLES_DU_SERVEUR = ["verrouAdmin", "securiteBlocages", "mailsBloques", "rappels", "taches", "mailsFetes", "mailsFetesPartis", "sondageSemaine", "votesSemaine", "presencesSemaine", "envoisAG", "alertesConnexion", "telConfiance", "lastBackupExport", "sauvegardePC", "sauvegardeSecours", "tfaTrusted", "twoFAPending", "clePC"];
const LISTES_DU_SERVEUR = ["demandesInscription", "attenteReouverture", "cherchePartenaire", "attenteTournois", "assemblees", "reponsesAG"]; // (restauration : les deux listes sont réunies, personne n'est perdu)
const VERSION_ACTUELLE_GAGNE = new Set(["assemblees", "reponsesAG"]); // (une vieille sauvegarde ne remet pas l'ancienne date d'une assemblée, ni une réponse changée depuis)
// Données sensibles et section d'admin requise pour les modifier
// (une seule des rubriques suffit). Une clé absente d'ici et de CLES_POUR_TOUS n'est modifiable qu'avec un accès complet.
const SECTION_DE_LA_CLE: Record<string, string[]> = {
  membres: ["membres"], formerMembers: ["membres"], invitesInscription: ["membres"],
  factures: ["comptabilite"], recettes: ["comptabilite"], reportPrecedent: ["comptabilite"],
  adminEmails: ["saison"], adminCredentials: ["saison"], clubConfig: ["saison"], y1: ["saison"], y2: ["saison"],
  quota: ["saison"], insc_open: ["saison"], insc_close_date: ["saison"], maintenanceMode: ["saison"], sectionsVisible: ["saison"],
  backupEmailConfig: ["saison"], contactEmails: ["saison"], validationInscriptions: ["saison"], require2FA: ["saison"],
  whatsappLink: ["saison"], astreinteTel: ["saison"], astreinteNote: ["saison"], presidentName: ["saison"], emailSignature: ["saison"], smashUrl: ["saison"], seasonRemindersDisabled: ["saison"],
  ribPdfUrl: ["saison"], ribPdfPath: ["saison"], ribPdfName: ["saison"], classementBwf: ["saison"], presentationMode: ["saison"], presentationModeRemoved: ["saison"],
  config_tournois: ["tournois", "saison"], inscrits_tournoi: ["inscriptions", "tournois", "saison"], interclubs: ["tournois"],
  archives: ["saison", "tournois", "engagement"],
  actualites: ["actualites"], agendaEvents: ["actualites"], agendaMasques: ["actualites"],
  polls: ["engagement"], pollsOpen: ["engagement"], agItems: ["engagement"], agOpen: ["engagement"], reportsOpen: ["engagement"], engagementOpen: ["engagement"],
  reunionReports: ["engagement"], questionsBureau: ["engagement"], officialDocs: ["engagement"], officialDocsOpen: ["engagement"],
  faqItems: ["engagement"], faqOpen: ["engagement"], faqPending: ["engagement"],
  tshirtOpen: ["engagement"], tshirtDateLimite: ["engagement"], tshirtLieuRetrait: ["engagement"], tshirtPrice: ["engagement"], tshirtPaymentUrl: ["engagement"],
  tshirtSizes: ["engagement"], tshirtSizesH: ["engagement"], tshirtSizesF: ["engagement"], tshirtColors: ["engagement"], tshirtCatalogue: ["engagement"],
  tshirtPhotos: ["engagement"], tshirtOrders: ["engagement"],
  clubRules: ["rules"], clubRulesPdfUrl: ["rules"], clubRulesPdfPath: ["rules"], clubRulesPdfName: ["rules"],
  bureauMembers: ["bureau"],
  contactBloques: ["emailing"], contactMessages: ["emailing"], emailHistory: ["emailing"], emailDrafts: ["emailing"],
};
const CLES_POUR_TOUS = new Set(["adminNotes", "checklistRentree", "_rev"]); // notes et liste de rentrée du tableau de bord

// ─── 🔒 Écritures concurrentes : fusion à 3 voies ───
// Toute la base tient dans un seul JSON. Si deux requêtes le modifient en même temps,
// la seconde ne doit pas écraser la première. merge3(base, mine, theirs) combine :
//  - base   = la base telle qu'on l'a lue
//  - mine   = notre version modifiée
//  - theirs = la version actuelle (modifiée entre-temps par quelqu'un d'autre)
// Clé non modifiée par nous → on garde la leur ; modifiée seulement par nous → la nôtre ;
// modifiée des deux côtés → objets fusionnés récursivement, listes d'éléments à `id`
// fusionnées élément par élément (ajouts/suppressions des deux côtés conservés),
// sinon notre version l'emporte.
function mergeIdLists(base: Record<string, unknown>[], mine: Record<string, unknown>[], theirs: Record<string, unknown>[]): Record<string, unknown>[] {
  const key = cleElement;
  const b = new Map(base.map((x) => [key(x), x]));
  const m = new Map(mine.map((x) => [key(x), x]));
  const out: Record<string, unknown>[] = [];
  for (const t of theirs) {
    const k = key(t);
    if (b.has(k) && !m.has(k)) continue; // supprimé de notre côté
    const mi = m.get(k);
    if (mi && b.has(k) && !sameValue(mi, b.get(k))) out.push(merge3(b.get(k), mi, t) as Record<string, unknown>);
    else out.push(t);
  }
  const outKeys = new Set(out.map(key));
  const theirKeys = new Set(theirs.map(key));
  for (const mi of mine) {
    const k = key(mi);
    if (!b.has(k) && !theirKeys.has(k) && !outKeys.has(k)) out.push(mi); // ajouté de notre côté
  }
  return out;
}
function merge3(base: unknown, mine: unknown, theirs: unknown): unknown {
  if (sameValue(mine, base)) return theirs;
  if (sameValue(theirs, base) || sameValue(theirs, mine)) return mine;
  // 🏸 Un match est un tout (score + état + qui l'a saisi) : mélanger deux versions donnerait un score validé que personne n'a vu
  if (estMatch(base) && estMatch(mine) && estMatch(theirs)) return mine;
  if (isPlainObject(base) && isPlainObject(mine) && isPlainObject(theirs)) {
    const out: Record<string, unknown> = {};
    for (const k of new Set([...Object.keys(base), ...Object.keys(mine), ...Object.keys(theirs)])) {
      const v = merge3(base[k], mine[k], theirs[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  if (isIdList(base) && isIdList(mine) && isIdList(theirs)) return mergeIdLists(base, mine, theirs);
  return mine;
}

// 👫 Un adhérent est-il concerné par un tournoi ? Femmes → sexe F, Hommes → sexe H,
// Mixte / Libre / non précisé → tout le monde. Sexe non renseigné → exclu des tournois
// réservés (le bureau le complète dans l'admin).
function tournoiConcerne(t: Record<string, unknown>, m: { sexe?: unknown }): boolean {
  if (t.type === "Femmes") return m.sexe === "F";
  if (t.type === "Hommes") return m.sexe === "H";
  return true;
}

// ⏰ RAPPELS AUTOMATIQUES : cotisation 10 jours et 1 jour avant la date limite (demande de Gabin, 01/01/2027 ; avant : 30, 15, 5 et 1) ;
// tournoi 5 jours avant seulement (un seul mail par tournoi). Les mêmes jours que la cotisation, le bureau reçoit la liste de ceux qui
// n'ont pas payé (type « bureau », une notification) : un virement reçu mais pas coché « Payé » ferait retirer la personne.
// GitHub lance la tâche quand il peut (souvent des heures en retard, parfois un jour sauté) : elle passe donc toutes les
// 2 heures, et la base retient le dernier jour traité (jour) et les rappels encore à envoyer (file).
// → un jour sauté est rattrapé, un jour n'est jamais compté deux fois, et personne ne reçoit de mail la nuit.
type Rappel = { type: "saison" | "tournoi" | "bureau"; id?: string; limite: string };
const RAPPELS_SAISON = [10, 1];
const RAPPEL_TOURNOI = 5;
const RAPPELS_HEURES = { debut: 9, fin: 20 }; // heure de Paris
const joursEntre = (de: string, a: string) => Math.round((Date.parse(a) - Date.parse(de)) / 86_400_000);
const limiteTournoi = (t: Record<string, unknown>) => dateAgendaISO(t.dateLimit || t.date);
/** Inscriptions encore possibles pour ce tournoi (le jour de la date limite est compris) */
const tournoiOuvert = (t: Record<string, unknown>) => t.closed !== true && (!limiteTournoi(t) || aujourdhuiParis() <= limiteTournoi(t));

// ─── 🤝 « Je cherche un partenaire » et ⏳ liste d'attente des tournois complets ───
// cherchePartenaire : { id, tournoiId, membreId, nom, contact, mot?, le }
// attenteTournois   : { id, tournoiId, membreId, joueurs: "A / B", le, jusqua? } dans l'ordre d'arrivée.
//   jusqua : une place s'est libérée, elle est gardée pour ce binôme jusqu'à cette heure (il a reçu un mail).
const ATTENTE_HEURES = 48;
const joueursDe = (x: Record<string, unknown>) => String(x.joueurs || "").split(" / ");
const memeJoueur = (a: Record<string, unknown>, b: Record<string, unknown>) => joueursDe(a).some((x) => joueursDe(b).some((y) => memeNom(x, y)));
const inscritsAu = (d: Record<string, unknown>, tournoiId: unknown) => listeDe(d, "inscrits_tournoi").filter((i) => i.tournoiId === tournoiId);
const placesLibres = (d: Record<string, unknown>, t: Record<string, unknown>) => (Number(t.quota) > 0 ? Number(t.quota) - inscritsAu(d, t.id).length : Infinity);
/** Binômes qui attendent encore une place, dans l'ordre (sans ceux qui ont laissé passer leur délai ou qui ne sont plus adhérents) */
function fileAttente(d: Record<string, unknown>, tournoiId: unknown): Record<string, unknown>[] {
  const aJour = new Set(listeDe(d, "membres").filter((m) => m.ok === true).map((m) => String(m.id)));
  return listeDe(d, "attenteTournois").filter((e) => e.tournoiId === tournoiId && aJour.has(String(e.membreId)) && (!e.jusqua || Date.parse(String(e.jusqua)) > Date.now()));
}
/** Heure pile, 48 h plus tard, sans dépasser le soir de la date limite */
function finReservation(t: Record<string, unknown>): string {
  const heure = 3_600_000, pile = (ms: number) => Math.ceil(ms / heure) * heure;
  const limite = limiteTournoi(t);
  const fin = Math.min(pile(Date.now() + ATTENTE_HEURES * heure), limite ? Date.parse(`${limite}T21:00:00Z`) : Infinity);
  return new Date(Math.max(fin, pile(Date.now() + heure))).toISOString();
}
/** « jeudi 24 décembre à 18 h » */
function quandFr(iso: unknown): string {
  const q = new Date(String(iso));
  const h = Number(q.toLocaleString("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", hour12: false })) % 24;
  return `${dateLongueFr(aujourdhuiParis(q))} à ${h} h`;
}
/**
 * Met les deux listes à jour (à appeler avant chaque enregistrement qui touche aux binômes) : retire les personnes
 * maintenant inscrites et les délais dépassés, puis garde chaque place libre pour le binôme suivant.
 * Renvoie les binômes à prévenir (prevenirAttente, une fois la base enregistrée).
 */
function avancerAttente(d: Record<string, unknown>): { t: Record<string, unknown>; e: Record<string, unknown> }[] {
  const aPrevenir: { t: Record<string, unknown>; e: Record<string, unknown> }[] = [];
  const dejaInscrit = (x: Record<string, unknown>) => inscritsAu(d, x.tournoiId).some((i) => memeJoueur(i, x));
  if (Array.isArray(d.cherchePartenaire)) d.cherchePartenaire = listeDe(d, "cherchePartenaire").filter((c) => !dejaInscrit({ tournoiId: c.tournoiId, joueurs: c.nom }));
  if (!Array.isArray(d.attenteTournois)) return aPrevenir;
  d.attenteTournois = listeDe(d, "attenteTournois")
    .filter((e) => !dejaInscrit(e) && !(e.jusqua && Date.parse(String(e.jusqua)) <= Date.now()))
    .map((e) => ({ ...e }));
  for (const t of listeDe(d, "config_tournois")) {
    if (!tournoiOuvert(t)) continue;
    const libres = placesLibres(d, t);
    fileAttente(d, t.id).forEach((e, rang) => {
      if (rang >= libres) delete e.jusqua; // plus de place pour lui (remise par le bureau) : il attend de nouveau
      else if (!e.jusqua) { e.jusqua = finReservation(t); aPrevenir.push({ t, e }); }
    });
  }
  return aPrevenir;
}
/** ⏳ « Une place s'est libérée » : un mail au binôme (à la personne qui l'a mis sur la liste) et une alerte au propriétaire */
async function prevenirAttente(d: Record<string, unknown>, sb: unknown, aPrevenir: { t: Record<string, unknown>; e: Record<string, unknown> }[]): Promise<void> {
  const envois: Promise<unknown>[] = [];
  for (const { t, e } of aPrevenir) {
    const m = listeDe(d, "membres").find((x) => String(x.id) === String(e.membreId));
    const jour = dateAgendaISO(t.date);
    alerterProprietaire(d, "tournois", `⏳ Une place libre : ${t.name}`, `${e.joueurs} : prévenus par mail, place gardée jusqu'au ${quandFr(e.jusqua)}.`, `attente-${e.id}`, versAdmin("admin-inscriptions", e.id));
    if (!m?.email) continue;
    envois.push(envoyerMailInscription(sb, "place_liberee", [String(m.email)], {
      subject: `🏸 Une place s'est libérée : ${t.name}`,
      html: cadreMail(`<p style="margin: 0 0 14px;">${escapeHtml(bonjourMail(m.nom))}</p>
      <p style="margin: 0 0 14px;">Une place s'est libérée pour <strong>${escapeHtml(String(t.name))}</strong>${jour ? ` (${dateLongueFr(jour)})` : ""}. Votre binôme était sur la liste d'attente : elle est pour vous.</p>
      <p style="margin: 0 0 14px;"><strong>${escapeHtml(String(e.joueurs))}</strong></p>
      <p style="margin: 0;">Elle vous est gardée jusqu'au <strong>${quandFr(e.jusqua)}</strong>. Ouvrez la page des tournois avec votre espace adhérent, puis touchez « Prendre la place ».</p>
      ${boutonMail("https://saccb.fr/tournois/", "Voir ma place")}
      <p style="margin: 0; font-size: 13px; color: #64748b;">Vous ne pouvez plus venir ? Touchez « Laisser la place » : le binôme suivant sera prévenu. Sans réponse, c'est fait tout seul après cette date.</p>`),
    }));
  }
  await mailsPartis(...envois);
}
/** Les deux listes, pour un adhérent à jour : ni identifiant, ni adresse mail */
function listesPartenaires(d: Record<string, unknown>, moi?: Record<string, unknown>) {
  const mien = (x: Record<string, unknown>) => !!moi && String(x.membreId) === String(moi.id);
  const ids = new Set(listeDe(d, "config_tournois").map((t) => t.id));
  const aJour = new Set(listeDe(d, "membres").filter((m) => m.ok === true).map((m) => String(m.id)));
  return {
    cherchePartenaire: listeDe(d, "cherchePartenaire").filter((c) => ids.has(c.tournoiId) && aJour.has(String(c.membreId)))
      .map((c) => ({ id: c.id, tournoiId: c.tournoiId, nom: c.nom, contact: c.contact, mot: c.mot, moi: mien(c) })),
    attenteTournois: [...ids].flatMap((id) => fileAttente(d, id))
      .map((e) => ({ id: e.id, tournoiId: e.tournoiId, joueurs: e.joueurs, jusqua: e.jusqua, moi: mien(e) || (!!moi && joueursDe(e).some((n) => memeNom(n, moi.nom))) })),
  };
}
function rappelsDuJour(d: Record<string, unknown>, jour: string): Rappel[] {
  const out: Rappel[] = [];
  const saison = dateAgendaISO(d.insc_close_date);
  if (saison && RAPPELS_SAISON.includes(joursEntre(jour, saison))) {
    out.push({ type: "bureau", limite: saison }); // (même rappels coupés : les non-payés seront retirés quand même)
    if (d.seasonRemindersDisabled !== true) out.push({ type: "saison", limite: saison });
  }
  for (const t of (d.config_tournois || []) as Record<string, unknown>[]) {
    const limite = limiteTournoi(t);
    if (limite && joursEntre(jour, limite) === RAPPEL_TOURNOI) out.push({ type: "tournoi", id: String(t.id), limite });
  }
  return out;
}
/** Gardé après la date limite : payé, mis de côté par le bureau, ou accepté depuis peu (il a JOURS_POUR_PAYER jours pour payer) */
const gardeApresLimite = (m: Record<string, unknown>, quand = Date.now()) =>
  m.ok === true || m.enAttente === true || String(m.accepteLe || "") > new Date(quand - JOURS_POUR_PAYER * 86_400_000).toISOString();
/** ⏳ Ce que le bureau doit savoir avant la date limite : qui sera retiré, et qui paie d'habitude par virement (à cocher « Payé » à la main) */
function alerteNonPayes(d: Record<string, unknown>, limite: string, reste: number): [string, string] | null {
  const auRetrait = Date.parse(`${limite}T12:00:00Z`) + 86_400_000;
  const l = listeDe(d, "membres").filter((m) => !gardeApresLimite(m, auRetrait) && String(m.renewalSkippedFor || "") !== `${d.y1}-${d.y2}`);
  if (l.length === 0) return null;
  const s = l.length > 1 ? "s" : "", virements = l.filter((m) => m.paymentMethod === "virement").length;
  const noms = l.slice(0, 6).map((m) => String(m.nom || "")).join(", ") + (l.length > 6 ? `… (+${l.length - 6})` : "");
  return [
    `⏳ ${l.length} adhérent${s} pas encore payé${s}`,
    `Date limite ${reste <= 0 ? "ce soir" : reste === 1 ? "demain soir" : `dans ${reste} jours`}, puis ${s ? "ils seront retirés" : "il sera retiré"} : ${noms}. ${virements ? `${virements} ${virements > 1 ? "paient" : "paie"} d'habitude par virement : regarde la banque` : "Un virement reçu ? Regarde la banque"} et coche « Payé ».`,
  ];
}
// ─── 🎄 Mails de fête (Noël, bonne année…) : écrits d'avance, envoyés tout seuls le bon jour ───
// ALLUMÉS d'office (demande du bureau le 2026-12-23) ; chacun s'éteint dans Admin → Envoyer un mail. Réglages : d.mailsFetes = { noel: { actif, mot } }.
// Pour arriver dans la boîte principale de Gmail et pas dans « Promotions » (20 essais le 2026-12-23), il faut les trois :
// un objet tout simple (ni « Joyeux Noël », ni emoji, ni prénom), aucun lien « se désabonner » (on propose de répondre au mail), et l'envoi par Resend.
// Le bandeau de couleur ne gêne pas. Ne rien changer ici sans refaire un essai.
// 🕛 Ils arrivent à MINUIT PILE (demande du bureau). GitHub passe à n'importe quelle heure : dès 2 jours avant, le premier passage confie
// les mails au service d'envoi avec l'heure de départ. S'il n'a pas pu, ils partent le jour même entre 9 h et 20 h.
const FETES_AVANCE = 2; // jours
const minuitParis = (date: string) => new Date(`${date}T00:00:00+01:00`).toISOString(); // (25 décembre et 1er janvier : toujours l'heure d'hiver)
const quandFete = (f: MailFete, date: string) => `${f.nuit} ${date.slice(0, 4)}, à 00 h`;
type MailFete = { id: string; nom: string; date: (annee: number) => string; nuit: string; emoji: string; objet: string; bandeau: string; couleur: string; titre: string; texte: string[]; fin: string };
// (Seulement ces deux-là : choix du bureau le 2026-12-23, pour ne pas fatiguer les adhérents.)
const MAILS_FETES: MailFete[] = [
  {
    id: "noel", nom: "Joyeux Noël", date: (a) => `${a}-12-25`, nuit: "dans la nuit du 24 au 25 décembre", emoji: "🎄", objet: "Un petit mot de votre bureau pour les fêtes", bandeau: "🎄 🎅 🎁", couleur: "#a3202b", titre: "Joyeux Noël !",
    texte: [
      "Tout le bureau du SACCB vous souhaite un très joyeux Noël, à vous et à ceux que vous aimez. 🎁",
    ], fin: "À très vite à la salle 🎅",
  },
  {
    id: "nouvelan", nom: "Bonne année", date: (a) => `${a}-01-01`, nuit: "dans la nuit du 31 décembre au 1er janvier", emoji: "🎆", objet: "Un petit mot de votre bureau pour la nouvelle année", bandeau: "🎆 🥂 🎉", couleur: "#1b2f6b", titre: "Bonne année {annee} !",
    texte: [
      "Tout le bureau du SACCB vous souhaite une très belle année {annee}. 🥂",
      "La santé d'abord, de bons moments avec vos proches, et de beaux échanges sur le terrain.",
    ], fin: "À très vite à la salle 🏸",
  },
];
function mailFete(f: MailFete, prenoms: string[], annee: number, mot = ""): { subject: string; html: string; text: string; sansDecor: true } {
  const an = (s: string) => s.replaceAll("{annee}", String(annee));
  const noms = [...new Set(prenoms.filter(Boolean))].slice(0, 4);
  const qui = noms.length > 1 ? `${noms.slice(0, -1).join(", ")} et ${noms.at(-1)}` : noms[0] || "";
  const bonjour = qui ? `Bonjour ${qui},` : "Bonjour,";
  const lignes = [...f.texte.map(an), ...mot.split(/\n{2,}/).map((x) => x.trim()).filter(Boolean)];
  const stop = "Si vous préférez ne plus recevoir nos petits mots, répondez simplement à ce mail.";
  // (le volant est une image : sur certains ordinateurs, l'emoji ressemble à une loupe)
  const volant = (s: string, t = 22) => s.replaceAll("🏸", `<img src="https://saccb.fr/mail/badminton.png" alt="🏸" width="${t}" height="${t}" style="vertical-align: -5px; border: 0;">`);
  return {
    subject: an(f.objet), sansDecor: true,
    html: `<div style="font-family: Arial, sans-serif; max-width: 560px; color: #1f2937; line-height: 1.6; font-size: 16px;">
      <div style="background-color: ${f.couleur}; border-radius: 16px; padding: 22px 20px; text-align: center; margin: 0 0 22px;">
        <p style="margin: 0; font-size: 34px; line-height: 1.3;">${volant(f.bandeau, 36)}</p>
        <h1 style="margin: 6px 0 0; font-size: 28px; line-height: 1.2; color: #ffffff;">${an(f.titre)}</h1>
      </div>
      <p>${escapeHtml(bonjour)}</p>
      ${lignes.map((l) => `<p>${volant(escapeHtml(l).replace(/\n/g, "<br>"))}</p>`).join("\n      ")}
      <p>${volant(f.fin)}<br>Le bureau du SACCB</p>
      <p style="font-size: 13px; color: #6b7280;">${stop}</p>
    </div>`,
    text: `${bonjour}\n\n${lignes.join("\n\n")}\n\n${f.fin}\nLe bureau du SACCB\n\n${stop}`,
  };
}
const reglageFete = (d: Record<string, unknown>, id: string): { actif: boolean; mot: string } => {
  const r = isPlainObject(d.mailsFetes) ? (d.mailsFetes as Record<string, { actif?: boolean; mot?: string }>)[id] : undefined;
  return { actif: r?.actif !== false, mot: String(r?.mot || "") };
};
/**
 * Tous les adhérents à jour, même sans les « nouvelles du club » : ce sont des vœux, pas des nouvelles (demande du bureau, 2026-12-30).
 * Un seul mail par adresse, même si deux personnes de la famille la partagent (« Bonjour Léa et Tom »). Rangés par adresse.
 */
function destinatairesFete(d: Record<string, unknown>): { email: string; prenoms: string[]; sansNews: boolean }[] {
  const par = new Map<string, { prenoms: string[]; sansNews: boolean }>();
  for (const m of listeDe(d, "membres")) {
    const email = String(m.email || "").toLowerCase().trim();
    if (!email || m.ok !== true) continue;
    const deja = par.get(email);
    par.set(email, { prenoms: [...(deja?.prenoms || []), extractFirstName(String(m.nom || ""))], sansNews: deja?.sansNews !== false && m.newsOptIn === false });
  }
  return [...par].map(([email, x]) => ({ email, ...x })).sort((a, b) => (a.email < b.email ? -1 : 1));
}
/** Où en est l'envoi. « tous » : liste avec tout le monde. Sans lui, la liste a été commencée avant le 2026-12-30, sans ceux qui ont
 *  coupé les nouvelles : ils sont rattrapés, et les autres, déjà servis jusqu'à l'adresse « avant », ne reçoivent rien en double. */
type EnvoiFete = { date?: string; jusqua?: string; fini?: boolean; tous?: boolean; avant?: string };
/** Mails allumés à programmer (avance), ou dont c'est le jour (ou la veille, si la tâche n'a pas tourné), et pas encore partis à tout le monde */
function fetesAEnvoyer(d: Record<string, unknown>, jour: string): { fete: MailFete; date: string; avance: boolean }[] {
  const partis = (isPlainObject(d.mailsFetesPartis) ? d.mailsFetesPartis : {}) as Record<string, EnvoiFete>;
  const an = Number(jour.slice(0, 4)); // (an + 1 : le 1er janvier se prépare en décembre)
  return MAILS_FETES.flatMap((fete) => [fete.date(an), fete.date(an + 1)].flatMap((date) => {
    const retard = joursEntre(date, jour);
    if (!reglageFete(d, fete.id).actif || retard < -FETES_AVANCE || retard > 1 || (partis[fete.id]?.date === date && partis[fete.id]?.fini && partis[fete.id]?.tous)) return [];
    return [{ fete, date, avance: retard < 0 }];
  }));
}
/** Rappels dus : ceux d'aujourd'hui, ceux des jours où la tâche n'a pas tourné (3 au plus) et ceux pas encore partis */
function rappelsAEnvoyer(d: Record<string, unknown>, jour: string): { jour: string; file: Rappel[] } {
  const r = (isPlainObject(d.rappels) ? d.rappels : {}) as { jour?: string; file?: Rappel[] };
  const plus = (n: number) => new Date(Date.parse(jour) + n * 86_400_000).toISOString().slice(0, 10);
  const dernier = r.jour || plus(-1);
  const file = [...(r.file || [])];
  for (const j of [plus(-3), plus(-2), plus(-1), jour].filter((x) => x > dernier)) {
    for (const x of rappelsDuJour(d, j)) if (!file.some((y) => y.type === x.type && y.id === x.id)) file.push(x);
  }
  return { jour: jour > dernier ? jour : dernier, file };
}
/** « Marie », « Marie S. » et « SECRÈTE Marie » désignent Marie Secrète ; « Marie Martin » non */
function designe(joueur: string, nom: string): boolean {
  const mots = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z]+/).filter(Boolean);
  const n = mots(nom), j = mots(joueur);
  return j.length > 0 && j.every((m) => n.some((x) => x.startsWith(m)));
}

// 🗃️ Tournois passés : rangés tout seuls dans l'archive de la saison, avec leurs binômes et leurs résultats,
// 3 jours après leur date. Rien n'est supprimé. Restent en place : date illisible, et tournoi que le bureau
// a remis lui-même dans la saison (archiveAuto === false). Renvoie les noms des tournois rangés.
const JOURS_AVANT_ARCHIVE = 3;
function archiverTournoisPasses(d: Record<string, unknown>, aujourdhui = aujourdhuiParis()): string[] {
  type Ligne = Record<string, unknown>;
  if (d.y1 == null || d.y2 == null) return [];
  const limite = new Date(Date.parse(`${aujourdhui}T12:00:00Z`) - JOURS_AVANT_ARCHIVE * 86400000).toISOString().slice(0, 10);
  const tournois = (Array.isArray(d.config_tournois) ? d.config_tournois : []) as Ligne[];
  const inscrits = (Array.isArray(d.inscrits_tournoi) ? d.inscrits_tournoi : []) as Ligne[];
  const aRanger = tournois.filter((t) => {
    const jour = dateAgendaISO(t.date);
    return t.id != null && t.archiveAuto !== false && jour !== "" && jour <= limite;
  });
  if (aRanger.length === 0) return [];
  const ids = new Set(aRanger.map((t) => String(t.id)));
  const binomes = inscrits.filter((i) => ids.has(String(i.tournoiId)));
  const idsBinomes = new Set(binomes.map((i) => String(i.id)));

  const archives = [...((Array.isArray(d.archives) ? d.archives : []) as Ligne[])];
  const n = archives.findIndex((a) => String(a.y1) === String(d.y1) && String(a.y2) === String(d.y2));
  const archive: Ligne = n >= 0 ? archives[n] : {
    y1: d.y1, y2: d.y2,
    membresCount: ((d.membres || []) as Ligne[]).filter((m) => m.ok === true).length,
  };
  // Déjà dans l'archive (tournoi corrigé après coup) : la version la plus récente remplace l'ancienne, sans doublon
  const complete: Ligne = {
    ...archive,
    config_tournois: [...((archive.config_tournois || []) as Ligne[]).filter((t) => !ids.has(String(t.id))), ...aRanger],
    inscrits_tournoi: [...((archive.inscrits_tournoi || []) as Ligne[]).filter((i) => !idsBinomes.has(String(i.id))), ...binomes],
  };
  if (n >= 0) archives[n] = complete; else archives.push(complete);
  d.archives = archives;
  d.config_tournois = tournois.filter((t) => !ids.has(String(t.id)));
  d.inscrits_tournoi = inscrits.filter((i) => !ids.has(String(i.tournoiId)));
  return aRanger.map((t) => String(t.name || t.id));
}

// 👕 Identifiant HelloAsso (formSlug) de la campagne t-shirts, tiré du lien enregistré dans l'admin
// ex. https://www.helloasso.com/associations/xxx/boutiques/commande-t-shirt-saccb → "commande-t-shirt-saccb"
// ─── 💶 Tarif adulte remisé : demandé par l'adhérent, accepté ou refusé par le bureau (à redemander chaque saison) ───
const URL_HELLOASSO_ETUDIANT = "https://www.helloasso.com/associations/sainte-adresse-club-de-competition-du-badminton-s-a-c-c-b/evenements/tarif-etudiant";
const saisonCle = (d: Record<string, unknown>) => `${d.y1}-${d.y2}`;
function lienRemise(d: Record<string, unknown>): string {
  const u = (((d.clubConfig || {}) as Record<string, unknown>).helloassoUrls || {}) as Record<string, unknown>;
  return String(u.remise || u.etudiant || URL_HELLOASSO_ETUDIANT);
}
function prixRemise(d: Record<string, unknown>): number {
  const c = (d.clubConfig || {}) as Record<string, unknown>;
  return typeof c.prixRemise === "number" ? c.prixRemise : typeof c.prixEtudiant === "number" ? c.prixEtudiant : 30;
}
/** 💶 Montant de l'adhésion : montant noté, sinon tarif remisé accepté, sinon tarif du type */
function prixAdhesion(d: Record<string, unknown>, m: Record<string, unknown>): number {
  if (typeof m.montantPaye === "number" && m.montantPaye >= 0) return m.montantPaye;
  if (remiseSaison(d, m)?.statut === "acceptee") return prixRemise(d);
  const c = (d.clubConfig || {}) as Record<string, unknown>;
  if (m.type === "Etudiant") return typeof c.prixEtudiant === "number" ? c.prixEtudiant : 30;
  return typeof c.prixAdulte === "number" ? c.prixAdulte : 50;
}
// 📜 Acceptation des CGU, des CGV et de la politique de confidentialité : date notée par le serveur (preuve).
// Obligatoire à l'inscription ET à chaque renouvellement. Le texte exact à cette date se retrouve dans l'historique GitHub.
const MSG_CONDITIONS = "Vous devez accepter les CGU, les CGV, le règlement intérieur et la politique de confidentialité. Si la case n'apparaît pas, actualisez la page.";
function noterConditions(d: Record<string, unknown>, m: Record<string, unknown>, origine: "inscription" | "renouvellement" | "espace") {
  // Le règlement n'est cité que s'il est publié (même règle que la case à cocher) ; on garde l'adresse du PDF accepté
  const pdf = typeof d.clubRulesPdfUrl === "string" ? d.clubRulesPdfUrl : "";
  const reglement = !!pdf || !!String(d.clubRules || "").trim();
  m.conditionsAcceptees = {
    saison: saisonCle(d), le: new Date().toISOString(), origine,
    textes: `CGU, CGV, ${reglement ? "règlement intérieur, " : ""}politique de confidentialité`,
    ...(pdf ? { reglement: pdf } : {}),
  };
}
const conditionsDeLaSaison = (d: Record<string, unknown>, m: Record<string, unknown>) =>
  (m.conditionsAcceptees as { saison?: string } | undefined)?.saison === saisonCle(d);
/** Renouvellement confirmé pour la saison : informations vérifiées ET conditions acceptées */
function renouvellementConfirme(d: Record<string, unknown>, m: Record<string, unknown>): boolean {
  return (m.infosConfirmees as { saison?: string } | undefined)?.saison === saisonCle(d) && conditionsDeLaSaison(d, m);
}
/** Remise de la saison en cours (une remise d'une saison passée ne compte plus) */
function remiseSaison(d: Record<string, unknown>, m: Record<string, unknown>): Record<string, unknown> | null {
  const r = m.remise as Record<string, unknown> | undefined;
  return r && r.saison === saisonCle(d) ? r : null;
}
function demanderRemise(d: Record<string, unknown>, m: Record<string, unknown>, origine: "inscription" | "renouvellement") {
  m.type = "Adulte";
  m.remise = { statut: "demandee", saison: saisonCle(d), origine, demandeLe: new Date().toISOString() };
}
async function notifierDemandeRemise(d: Record<string, unknown>, m: Record<string, unknown>) {
  alerterAdmins(d, "membres", "💶 Demande de tarif réduit", `${m.nom} : accepte ou refuse dans l'admin.`, `remise-${m.id}`, versAdmin("admin-membres", m.id));
  const brevoKey = Deno.env.get("BREVO_API_KEY");
  if (!brevoKey) return;
  const to = mailsDuBureau(d);
  const nom = String(m.nom || "");
  try {
    await sendBrevo(brevoKey, {
      from: "SACCB <contact@saccb.fr>",
      to,
      subject: `💶 Demande de tarif adulte remisé : ${nom}`,
      text: `${nom} (${m.email}) demande le tarif adulte remisé pour la saison ${d.y1}–${d.y2}.\n\nAccepte ou refuse la demande dans l'admin → Adhérents : https://saccb.fr/?admin=1\n\n--\nSACCB · Notification automatique`,
      html: `<div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: #d97706; padding: 18px 24px; border-radius: 12px 12px 0 0;"><h1 style="color: white; margin: 0; font-size: 19px;">💶 Demande de tarif adulte remisé</h1></div>
        <div style="background: #fffbeb; padding: 22px 24px; border-radius: 0 0 12px 12px; border: 1px solid #fde68a;">
          <p style="margin: 0 0 8px;"><strong>${escapeHtml(nom)}</strong> (${escapeHtml(String(m.email || ""))}) demande le tarif adulte remisé pour la saison ${d.y1}–${d.y2}.</p>
          <p style="margin: 0 0 16px; color: #92400e;">Rien n'est payé tant que le bureau n'a pas répondu.</p>
          <a href="https://saccb.fr/?admin=1" style="display: inline-block; background: #1e3a5f; color: white; padding: 10px 18px; border-radius: 8px; text-decoration: none; font-weight: 600;">Répondre dans l'admin</a>
        </div></div>`,
    });
  } catch (e) { console.error("[remise] notif admin", e); }
}

// 🚪 QUI PEUT S'INSCRIRE (réglage validationInscriptions, actif tant que le bureau ne le coupe pas) :
//  - un adhérent déjà dans la liste, ou une personne notée d'avance par le bureau (prénom + nom) → paie tout de suite ;
//  - toute autre personne → sa demande attend HORS de la liste des adhérents (aucune place prise, aucun accès) :
//    acceptée, elle reçoit le lien de paiement par mail ; refusée, ses informations sont effacées.
const DEMANDES_MAX = 100; // un robot ne peut pas remplir la base
const listeDe = (d: Record<string, unknown>, cle: string) => (Array.isArray(d[cle]) ? d[cle] : []) as Record<string, unknown>[];
const demandesInscription = (d: Record<string, unknown>) => listeDe(d, "demandesInscription");
/** Même personne, quels que soient l'ordre, les accents, les majuscules, les espaces et les tirets */
function memeNom(a: unknown, b: unknown): boolean {
  const lettres = (s: unknown) => [...String(s || "").toLowerCase().normalize("NFD").replace(/œ/g, "oe").replace(/æ/g, "ae").replace(/[^a-z]/g, "")].sort().join("");
  return lettres(a) !== "" && lettres(a) === lettres(b);
}
/** Personne notée d'avance : l'invitation a servi, on la retire */
function retirerInvitation(d: Record<string, unknown>, nom: unknown) {
  if (Array.isArray(d.invitesInscription)) d.invitesInscription = listeDe(d, "invitesInscription").filter((i) => !memeNom(i.nom, nom));
}
/** 💳 Page HelloAsso selon les personnes à payer ensemble (même choix que le formulaire d'inscription) */
function lienCotisation(d: Record<string, unknown>, personnes: Record<string, unknown>[]): string {
  const u = (((d.clubConfig || {}) as Record<string, unknown>).helloassoUrls || {}) as Record<string, unknown>;
  const page = (cle: string, nom: string) => String(u[cle] || URL_HELLOASSO_ETUDIANT.replace("tarif-etudiant", nom));
  const etudiants = personnes.filter((p) => p.type === "Etudiant").length;
  return etudiants === 0 ? page("adulte", "tarif-adulte-1") : etudiants === personnes.length ? page("etudiant", "tarif-etudiant") : page("mixte", "tarif-adulte");
}
/** 📎 RIB du club à joindre à un mail (liste vide s'il n'y en a pas) */
async function pieceJointeRib(d: Record<string, unknown>): Promise<{ filename: string; content: string }[]> {
  if (!d.ribPdfUrl) return [];
  try {
    const res = await fetch(String(d.ribPdfUrl));
    if (!res.ok) return [];
    const nom = String(d.ribPdfName || "RIB-SACCB.pdf").replace(/[^a-zA-Z0-9._-]/g, "_");
    return [{ filename: nom.toLowerCase().endsWith(".pdf") ? nom : `${nom}.pdf`, content: octetsEnBase64(new Uint8Array(await res.arrayBuffer())) }];
  } catch (e) { console.warn("[RIB] pièce jointe", e); return []; }
}

// 📝 MAILS D'INSCRIPTION (vouvoiement) : tous dans le même cadre
const BUREAU_PAR_DEFAUT = ["gabin.binay@gmail.com", "hernancm68@hotmail.com"];
const mailsDuBureau = (d: Record<string, unknown>) => { const l = (d.contactEmails || []) as string[]; return l.length > 0 ? l : BUREAU_PAR_DEFAUT; };
const bonjourMail = (nom: unknown) => { const p = extractFirstName(String(nom || "")); return p ? `Bonjour ${p},` : "Bonjour,"; };
const boutonMail = (lien: string, texte: string) =>
  `<p style="margin: 20px 0;"><a href="${escapeHtml(lien)}" style="display: inline-block; background: #1e3a5f; color: white; padding: 13px 24px; border-radius: 8px; text-decoration: none; font-weight: 700; font-size: 15px;">${texte}</a></p>`;
function cadreMail(contenu: string): string {
  return `<div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
    <div style="background: #1e3a5f; padding: 18px 24px; border-radius: 12px 12px 0 0; display: flex; align-items: center;">
      <img src="https://saccb.fr/logo.png" alt="SACCB" width="44" height="44" style="background: white; border-radius: 10px; padding: 4px; display: block; margin-right: 14px;" />
      <div><h1 style="color: white; margin: 0; font-size: 20px;">SACCB</h1><p style="color: rgba(255,255,255,0.7); margin: 2px 0 0; font-size: 12px;">Sainte-Adresse Club Compétition Badminton</p></div>
    </div>
    <div style="background: #ffffff; padding: 24px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0; color: #475569; line-height: 1.6;">
      ${contenu}
    </div>
  </div>`;
}
const AVIS_DON_HELLOASSO = `<div style="background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 14px; margin: 12px 0;">
        <p style="margin: 0 0 6px; color: #92400e; font-size: 13px;"><strong>⚠️ Attention au don pré-coché par HelloAsso</strong></p>
        <p style="margin: 0; color: #92400e; font-size: 13px; line-height: 1.5;">À la fin du paiement, HelloAsso propose une « contribution au fonctionnement » qui leur revient (et pas au SACCB). Elle est cochée par défaut. Pensez à la mettre à <strong>0&nbsp;€</strong> si vous voulez juste régler votre cotisation.</p>
      </div>`;
/** 📬 Attend que ces mails soient partis (5 s au plus) : ce qui se passe APRÈS la réponse du serveur n'est pas garanti */
async function mailsPartis(...envois: Promise<unknown>[]): Promise<void> {
  if (envois.length === 0) return;
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([Promise.allSettled(envois), new Promise((r) => { minuteur = setTimeout(r, 5000); })]);
  clearTimeout(minuteur);
}
/** Envoi noté dans l'historique des mails (à passer à mailsPartis avant de répondre) */
function envoyerMailInscription(sb: unknown, type: string, a: string[], mail: { subject: string; html: string; attachments?: { filename: string; content: string }[] }): Promise<boolean> {
  const brevoKey = Deno.env.get("BREVO_API_KEY");
  if (!brevoKey) return Promise.resolve(false);
  const tache = (async () => {
    try {
      const res = await sendBrevo(brevoKey, { from: "SACCB <contact@saccb.fr>", to: a, ...mail });
      await logEmailToHistory(sb, { type, subject: mail.subject, recipients: a, status: res.ok ? "sent" : "failed" });
      return res.ok;
    } catch (e) { console.error("[mail inscription]", type, e); return false; }
  })();
  enTacheDeFond(tache);
  return tache;
}

/** « Bien enregistrée, en attente de paiement » : la personne peut payer tout de suite */
function mailInscriptionEnregistree(d: Record<string, unknown>, m: Record<string, unknown>, renouvellement: boolean) {
  const saison = `${d.y1}–${d.y2}`;
  const enLigne = m.paymentMethod === "online";
  return {
    subject: renouvellement ? `📝 Votre renouvellement au SACCB a bien été enregistré — saison ${saison}` : `📝 Votre inscription au SACCB a bien été enregistrée — saison ${saison}`,
    html: cadreMail(`<p style="margin: 0 0 14px;">${escapeHtml(bonjourMail(m.nom))}</p>
      <p>${renouvellement ? "Votre renouvellement d'adhésion" : "Votre inscription"} au SACCB pour la saison <strong>${saison}</strong> a bien été enregistré${renouvellement ? "" : "e"} 🎉</p>
      <p>${renouvellement ? "Il" : "Elle"} est actuellement <strong>en attente de paiement</strong>.</p>
      ${enLigne
        ? `<p style="margin: 16px 0 8px;">Vous avez choisi le <strong>paiement en ligne (HelloAsso)</strong>.</p>
      ${AVIS_DON_HELLOASSO}
      <p>${renouvellement
          ? "Une fois votre paiement validé, vous recevrez automatiquement votre confirmation par email."
          : "Une fois votre paiement validé, vous recevrez automatiquement un email de bienvenue et vous pourrez accéder à votre espace adhérent sur saccb.fr avec le mot de passe que vous avez choisi à l'inscription."}</p>`
        : `<p style="margin: 16px 0 8px;">Vous avez choisi le <strong>paiement par virement</strong>.</p>
      <p>${renouvellement
          ? "Le bureau regarde d'abord votre demande. Une fois acceptée, vous recevrez un email avec le <strong>RIB de l'association</strong>, puis votre confirmation dès que le virement sera reçu."
          : "Le bureau regarde d'abord votre inscription. Une fois acceptée, vous recevrez un email avec le <strong>RIB de l'association</strong> pour faire votre virement. Dès réception de votre paiement, votre adhésion sera activée et vous pourrez accéder à votre espace adhérent avec le mot de passe que vous avez choisi à l'inscription."}</p>`}
      <p style="color: #94a3b8; font-size: 12px; margin-top: 22px; border-top: 1px solid #e2e8f0; padding-top: 14px;">Si vous n'êtes pas à l'origine de cette ${renouvellement ? "demande" : "inscription"}, vous pouvez ignorer cet email.</p>`),
  };
}

/** Au bureau : une personne connue vient de s'inscrire */
function mailBureauInscription(d: Record<string, unknown>, m: Record<string, unknown>) {
  const ligne = (nom: string, valeur: string) => `<tr><td style="padding: 8px 0; color: #64748b; font-size: 13px; width: 140px;">${nom}</td><td style="padding: 8px 0; color: #1e293b;">${valeur}</td></tr>`;
  const ouiNon = (v: unknown) => (v ? "✅ Oui" : "❌ Non");
  return {
    subject: `🔔 Nouvelle inscription : ${m.nom} (${m.type})`,
    html: `<div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
      <div style="background: #059669; padding: 20px 24px; border-radius: 12px 12px 0 0;">
        <h1 style="color: white; margin: 0; font-size: 20px;">🎉 Nouvelle inscription !</h1>
        <p style="color: rgba(255,255,255,0.8); margin: 4px 0 0; font-size: 13px;">Saison ${d.y1}–${d.y2}</p>
      </div>
      <div style="background: #f8fafc; padding: 24px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0;">
        <table cellpadding="0" cellspacing="0" border="0" style="width: 100%; border-collapse: collapse;">
          ${ligne("👤 Nom", `<strong>${escapeHtml(String(m.nom))}</strong>`)}
          ${ligne("📧 Email", `<a href="mailto:${escapeHtml(String(m.email))}" style="color: #1e3a5f;">${escapeHtml(String(m.email))}</a>`)}
          ${ligne("📱 Téléphone", escapeHtml(String(m.tel || "(non renseigné)")))}
          ${ligne("🏷️ Type", escapeHtml(String(m.type)))}
          ${ligne("💰 Paiement", m.paymentMethod === "online" ? "💳 Paiement en ligne (HelloAsso)" : "🏦 Paiement par virement")}
          ${ligne("📰 News", ouiNon(m.newsOptIn))}
          ${ligne("📸 Droit à l'image", ouiNon(m.photoConsent))}
        </table>
        <div style="margin-top: 20px; padding-top: 16px; border-top: 1px solid #e2e8f0;">
          <a href="https://saccb.fr/admin/" style="display: inline-block; background: #1e3a5f; color: white; padding: 10px 20px; border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 14px;">🔑 Accéder à l'admin →</a>
        </div>
        <p style="color: #94a3b8; font-size: 12px; margin-top: 18px; margin-bottom: 0;">Vous recevez cet email parce que vous êtes membre du bureau et que vos coordonnées sont dans la liste « Emails de contact » des paramètres.</p>
      </div>
    </div>`,
  };
}

/** À la personne : sa demande est bien arrivée, rien à payer pour l'instant (noms : tout le groupe) */
function mailDemandeRecue(d: Record<string, unknown>, m: Record<string, unknown>, noms: string[]) {
  return {
    subject: "📝 Votre demande d'inscription au SACCB est bien reçue",
    html: cadreMail(`<p style="margin: 0 0 14px;">${escapeHtml(bonjourMail(m.nom))}</p>
      <p>Votre demande d'inscription au SACCB pour la saison <strong>${d.y1}–${d.y2}</strong> est bien reçue${noms.length > 1 ? `, pour ${escapeHtml(noms.join(", "))}` : ""}.</p>
      <p>Le bureau la regarde et vous répond par mail. Si elle est acceptée, vous recevrez ${m.paymentMethod === "virement" ? "le RIB du club pour votre virement" : "le lien pour payer votre cotisation"}. <strong>Rien n'est à régler pour l'instant.</strong></p>
      <p>Une question ? Répondez simplement à ce mail.</p>
      <p style="color: #94a3b8; font-size: 12px; margin-top: 22px; border-top: 1px solid #e2e8f0; padding-top: 14px;">Si vous n'êtes pas à l'origine de cette demande, vous pouvez ignorer cet email.</p>`),
  };
}

/** Au bureau : une personne inconnue demande à s'inscrire */
function mailBureauDemande(d: Record<string, unknown>, m: Record<string, unknown>, noms: string[]) {
  return {
    subject: `🔔 Demande d'inscription : ${noms.join(", ")}`,
    html: cadreMail(`<p><strong>${escapeHtml(noms.join(", "))}</strong> demande à s'inscrire au SACCB pour la saison ${d.y1}–${d.y2}.${m.dejaVenu ? ` Ancien adhérent (saison ${escapeHtml(String(m.dejaVenu))}).` : ""}</p>
      <p>Mail : <a href="mailto:${escapeHtml(String(m.email))}" style="color: #1e3a5f;">${escapeHtml(String(m.email))}</a><br/>Téléphone : ${escapeHtml(String(m.tel || "non renseigné"))}</p>
      <p>Tant que tu n'as pas répondu, rien n'est payé et aucune place n'est prise.</p>
      ${boutonMail("https://saccb.fr/admin/", "Accepter ou refuser")}`),
  };
}

/** Demande acceptée : ce qu'il reste à payer pour cette adresse (un paiement HelloAsso valide toutes ses fiches) */
async function mailDemandeAcceptee(d: Record<string, unknown>, acceptees: Record<string, unknown>[]) {
  const email = String(acceptees[0].email || "").toLowerCase();
  const enEtude = (m: Record<string, unknown>) => remiseSaison(d, m)?.statut === "demandee";
  const aPayer = listeDe(d, "membres").filter((m) => String(m.email || "").toLowerCase() === email && m.ok !== true && !enEtude(m));
  const total = aPayer.reduce((s, m) => s + prixAdhesion(d, m), 0);
  const virement = acceptees.some((m) => m.paymentMethod === "virement");
  const rib = aPayer.length > 0 && virement ? await pieceJointeRib(d) : [];
  const fin = dateAgendaISO(d.insc_close_date);
  const limite = fin >= aujourdhuiParis(new Date(Date.now())) ? fin : ""; // (déjà passée : on n'en parle pas)
  const cotisation = `<div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px 16px; margin: 16px 0;">
        <p style="margin: 0; color: #1e293b; font-size: 18px; font-weight: 700;">Cotisation à régler : ${total}&nbsp;€</p>
        ${aPayer.length > 1 ? `<p style="margin: 6px 0 0; font-size: 14px;">${aPayer.map((m) => `${escapeHtml(String(m.nom))} : ${prixAdhesion(d, m)}&nbsp;€`).join("<br/>")}</p>` : ""}
        ${limite ? `<p style="margin: 6px 0 0; font-size: 14px;">À régler avant le ${dateFr(new Date(limite))}.</p>` : ""}
      </div>`;
  const paiement = aPayer.length === 0 ? ""
    : virement
      ? `${cotisation}<p>${rib.length ? "Le <strong>RIB du club est joint à ce mail</strong> (PDF)." : "Pour recevoir le RIB du club, répondez simplement à ce mail."} Votre adhésion est validée dès que le virement est reçu.</p>`
      : `${cotisation}${boutonMail(lienCotisation(d, aPayer), "Payer ma cotisation")}
      <p>${aPayer.length > 1 ? `Sur HelloAsso, choisissez la quantité <strong>${aPayer.length}</strong> et indiquez cette même adresse mail` : "Sur HelloAsso, indiquez cette même adresse mail"} : c'est elle qui valide votre adhésion.</p>
      ${AVIS_DON_HELLOASSO}`;
  return {
    subject: `🏸 Votre inscription au SACCB est acceptée`,
    html: cadreMail(`<p style="margin: 0 0 14px;">${escapeHtml(bonjourMail(acceptees[0].nom))}</p>
      <p>Bonne nouvelle : le bureau a accepté ${acceptees.length > 1 ? `les inscriptions de ${escapeHtml(acceptees.map((m) => String(m.nom)).join(", "))}` : "votre inscription"} au SACCB pour la saison <strong>${d.y1}–${d.y2}</strong>.</p>
      ${acceptees.some((m) => m.ok === true) ? "<p><strong>Votre paiement est déjà bien reçu</strong> : votre adhésion est validée.</p>" : ""}
      ${paiement}
      ${acceptees.some(enEtude) ? "<p>Votre demande de <strong>tarif réduit</strong> est encore à l'étude : vous recevrez un autre mail avec la réponse et le lien pour payer.</p>" : ""}
      <p>Votre espace adhérent est sur <a href="https://saccb.fr/?member=1" style="color: #1e3a5f;">saccb.fr</a>, avec le mot de passe choisi à l'inscription.</p>
      <p>À très bientôt sur les terrains,<br/>Le bureau du SACCB</p>`),
    ...(rib.length ? { attachments: rib } : {}),
  };
}

/** Demande refusée (message : mot du bureau, facultatif) */
function mailDemandeRefusee(d: Record<string, unknown>, nom: unknown, message: string) {
  return {
    subject: "Votre demande d'inscription au SACCB",
    html: cadreMail(`<p style="margin: 0 0 14px;">${escapeHtml(bonjourMail(nom))}</p>
      <p>Le bureau du SACCB n'a pas pu accepter votre demande d'inscription pour la saison ${d.y1}–${d.y2}.</p>
      ${message ? `<p style="border-left: 3px solid #cbd5e1; padding-left: 14px;">${escapeHtml(message).replace(/\n/g, "<br/>")}</p>` : ""}
      <p>Les informations que vous aviez données sont effacées, et rien n'est à régler.</p>
      <p>Une question ? Répondez simplement à ce mail.</p>
      <p>Le bureau du SACCB</p>`),
  };
}

/** Les inscriptions rouvrent : à ceux qui ont laissé leur adresse (effacée juste après l'envoi) */
function mailReouverture(d: Record<string, unknown>) {
  return {
    subject: "🏸 Les inscriptions du SACCB sont ouvertes",
    html: cadreMail(`<p style="margin: 0 0 14px;">Bonjour,</p>
      <p>Vous nous aviez demandé de vous prévenir : les inscriptions du SACCB pour la saison <strong>${d.y1}–${d.y2}</strong> sont ouvertes.</p>
      ${boutonMail("https://saccb.fr/inscription/", "M'inscrire")}
      <p>À très bientôt,<br/>Le bureau du SACCB</p>
      <p style="color: #94a3b8; font-size: 12px; margin-top: 22px; border-top: 1px solid #e2e8f0; padding-top: 14px;">Vous recevez ce mail parce que vous avez laissé votre adresse sur saccb.fr. Elle est maintenant effacée : vous n'aurez pas d'autre mail.</p>`),
  };
}

function tshirtSlugOf(url: unknown): string {
  if (typeof url !== "string" || !url) return "";
  try {
    const parts = new URL(url).pathname.split("/").filter(Boolean);
    const last = parts[parts.length - 1] || "";
    return ["widget", "widget-bouton", "widget-vignette"].includes(last) ? (parts[parts.length - 2] || "").toLowerCase() : last.toLowerCase();
  } catch {
    return "";
  }
}

// 🎫 BON DE RETRAIT à présenter au magasin : un PDF (bonPdf.ts) joint aux mails « paiement confirmé » et « ton t-shirt est arrivé ».
// `ou` dit où il est. Si le PDF ne peut pas être fabriqué, le bon est écrit dans le mail (texte, html) : personne ne reste sans bon.
function bonRetraitTshirt(o: Record<string, unknown>, d: Record<string, unknown>): { attachments?: { filename: string; content: string }[]; ou: string; texte: string; html: string } {
  const couleurs = Array.isArray(d.tshirtColors) ? (d.tshirtColors as unknown[]).map(String).filter(Boolean) : [];
  // (pas de montant sur le bon : souhait du bureau)
  const bon = {
    nom: `${String(o.prenom || "")} ${String(o.nom || "")}`.trim(),
    taille: String(o.taille || ""),
    coupe: o.sexe === "H" ? "Homme" : o.sexe === "F" ? "Femme" : "",
    couleur: String(o.couleur || (couleurs.length === 1 ? couleurs[0] : "")), // une seule couleur proposée : c'est forcément elle
    flocage: String(o.nomFloque || ""),
    payeLe: o.paidAt ? new Date(String(o.paidAt)).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" }) : "",
    lieu: tshirtLieuRetraitOf(d),
  };
  try {
    return { attachments: [{ filename: "bon-de-retrait-tshirt-saccb.pdf", content: btoa(dessinerBonPdf(bon)) }], ou: "joint à ce mail (le PDF)", texte: "", html: "" };
  } catch (e) {
    console.error("[bon t-shirt] PDF", e);
    const lignes = [["Nom", bon.nom], ["Taille", bon.taille], ["Coupe", bon.coupe], ["Couleur", bon.couleur], ["Flocage", bon.flocage ? `« ${bon.flocage} »` : "Sans flocage"], ["Payé le", bon.payeLe]].filter(([, v]) => v);
    return {
      ou: "écrit plus bas",
      texte: `— BON DE RETRAIT T-SHIRT SACCB —\n${lignes.map(([k, v]) => `${k} : ${v}`).join("\n")}\nPayé\n\n`,
      html: `<p style="border: 2px dashed #0F1B26; border-radius: 10px; padding: 12px 16px;"><strong>Bon de retrait T-shirt SACCB</strong><br/>${lignes.map(([k, v]) => `${escapeHtml(k)} : <strong>${escapeHtml(v)}</strong>`).join("<br/>")}<br/><strong>Payé</strong></p>`,
    };
  }
}

// ✅ Mail « paiement du t-shirt confirmé », avec le bon de retrait
async function sendTshirtPaidMail(brevoKey: string, to: string, o: Record<string, unknown>, d: Record<string, unknown>): Promise<void> {
  const prenom = String(o.prenom || "");
  const hello = prenom ? `Bonjour ${prenom},` : "Bonjour,";
  const lieu = tshirtLieuRetraitOf(d);
  const bon = bonRetraitTshirt({ ...o, paidAt: o.paidAt || new Date().toISOString() }, d);
  await sendBrevo(brevoKey, {
    from: "SACCB <contact@saccb.fr>",
    to: [to],
    attachments: bon.attachments,
    subject: `${prenom ? prenom + ", " : ""}paiement de ton t-shirt confirmé`,
    text: `${hello}\n\nLe bureau confirme la bonne réception du paiement de ton t-shirt SACCB.\n\nGarde bien le bon de retrait ${bon.ou} : tu le présenteras chez ${lieu} pour récupérer ton t-shirt, sur ton téléphone ou imprimé.\n\n${bon.texte}On te préviendra par mail dès que ton t-shirt sera arrivé. Tu retrouves aussi ce bon dans ton espace adhérent sur saccb.fr.\n\nÀ très vite sur les terrains 🏸\nLe bureau du SACCB`,
    html: `<div style="font-family: Arial, sans-serif; max-width: 560px; color: #1f2937; line-height: 1.6; font-size: 15px;">
      <p>${escapeHtml(hello)}</p>
      <p>Le bureau confirme la bonne réception du paiement de ton t-shirt SACCB.</p>
      <p style="background: #E6F4FB; border-radius: 10px; padding: 12px 16px;">🎫 <strong>Garde bien le bon de retrait ${bon.ou}</strong> : tu le présenteras chez <strong>${escapeHtml(lieu)}</strong> pour récupérer ton t-shirt, sur ton téléphone ou imprimé.</p>
      ${bon.html}
      <p>On te préviendra par mail dès que ton t-shirt sera arrivé. Tu retrouves aussi ce bon dans ton <a href="https://saccb.fr/?member=1" style="color: #1e3a5f;">espace adhérent</a>.</p>
      <p>À très vite sur les terrains <img src="https://saccb.fr/mail/badminton.png" alt="🏸" width="22" height="22" style="vertical-align: -5px; border: 0;"><br/>Le bureau du SACCB</p>
    </div>`,
  }).catch(() => {});
}

// 👕 Tailles de t-shirt : catalogue complet + tailles proposées choisies par l'admin
const TSHIRT_SIZES_ALL = ["XS", "S", "M", "L", "XL", "XXL", "3XL"];
// 📅 Date limite des commandes t-shirt (AAAA-MM-JJ, comprise : on peut commander jusqu'à 23 h 59, heure de Paris)
function aujourdhuiParis(maintenant = new Date()): string {
  return maintenant.toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
}
/** Heure à Paris (0 à 23) */
function heureParis(): number {
  return Number(new Date(Date.now()).toLocaleString("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", hour12: false })) % 24;
}
function tshirtDateLimiteOf(d: Record<string, unknown>): string | null {
  const v = d.tshirtDateLimite;
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}
/** 🏬 Magasin où les adhérents récupèrent leur t-shirt (réglable dans l'admin, Intersport par défaut) */
function tshirtLieuRetraitOf(d: Record<string, unknown>): string {
  const v = typeof d.tshirtLieuRetrait === "string" ? d.tshirtLieuRetrait.trim() : "";
  return v || "Intersport";
}
/** Commandes réellement ouvertes : interrupteur du bureau ET date limite pas dépassée */
function tshirtOuvert(d: Record<string, unknown>): boolean {
  if (d.tshirtOpen !== true) return false;
  const limite = tshirtDateLimiteOf(d);
  return !limite || aujourdhuiParis() <= limite;
}
/** « 1er octobre 2026 » */
function dateFr(d: Date): string {
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }).replace(/^1 /, "1er ");
}
/** « jeudi 1er octobre » */
function dateLongueFr(iso: string): string {
  const [y, m, j] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, j, 12)).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Paris" }).replace(" 1 ", " 1er ");
}
const TSHIRT_SIZES_DEFAULT = ["XS", "S", "M", "L", "XL"];

// ─── 🏸 Sondage de la semaine (« Qui vient jouer ? ») : allumé ou éteint par le bureau (Sondages & AG) ───
// Rien à lancer : la semaine affichée se calcule à chaque lecture (nouveau sondage le dimanche à 9 h, heure de Paris), les jours
// et les heures viennent des horaires du club (Paramètres saison). d.votesSemaine = [{ id: "AAAA-MM-JJ|idAdhérent" }] ;
// après 5 semaines les réponses deviennent un simple nombre par jour (d.presencesSemaine), sans les noms. Un soir proposé où
// personne ne répond y est noté 0 : le graphique « Affluence de la saison » montre aussi les soirs vides.
const JOURS_SEMAINE = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const HORAIRES_DEFAUT = [{ jour: "Lundi", heure: "18h30" }, { jour: "Jeudi", heure: "18h30" }, { jour: "Samedi", heure: "17h30" }]; // (comme DEFAULT_HORAIRES du site)
const SONDAGE_QUESTION = "Des motivés pour venir taper le volant ? 🏸";
const SONDAGE_GARDE_JOURS = 35;
const SONDAGE_MEMOIRE_JOURS = 800; // jours annulés et séances en plus : gardés deux saisons, pour le graphique
const jourPlus = (iso: string, n: number) => new Date(Date.parse(iso + "T12:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
const numeroJour = (iso: string) => new Date(iso + "T12:00:00Z").getUTCDay();
function reglageSondage(d: Record<string, unknown>) {
  const r = (isPlainObject(d.sondageSemaine) ? d.sondageSemaine : {}) as Record<string, unknown>;
  const entier = (v: unknown, max: number, defaut: number) => Number.isInteger(v) && Number(v) >= 0 && Number(v) <= max ? Number(v) : defaut;
  return {
    actif: r.actif === true,
    question: typeof r.question === "string" && r.question ? r.question : SONDAGE_QUESTION,
    jour: entier(r.jour, 6, 0), heure: entier(r.heure, 23, 9),
    fermes: (Array.isArray(r.fermes) ? r.fermes : []).map(String), // jours sans séance, retirés par le bureau (AAAA-MM-JJ)
    // séances en plus, ajoutées par le bureau pour une seule date (l'heure en « HH:MM »)
    ajouts: (Array.isArray(r.ajouts) ? r.ajouts : []).filter(isPlainObject).map((x) => ({ date: String(x.date), heure: String(x.heure) }))
      .filter((x) => vraiJour(x.date) && /^([01]\d|2[0-3]):[0-5]\d$/.test(x.heure)),
  };
}
const vraiJour = (iso: string) => { const t = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? Date.parse(iso + "T12:00:00Z") : NaN; return !isNaN(t) && new Date(t).toISOString().slice(0, 10) === iso; };
const minutesDe = (heure: string) => Number(heure.slice(0, 2)) * 60 + Number(heure.slice(3));
/** Une séance en plus : son identifiant vient de sa date et de son heure, il ne bouge pas quand on en ajoute une autre */
const seanceEnPlus = (x: { date: string; heure: string }) => ({ id: `${x.date}-a${x.heure.replace(":", "")}`, date: x.date, heure: x.heure.replace(/^0/, ""), ajout: true });
type SeanceDuSondage = { id: string; date: string; heure: string; ajout?: boolean };
/** Les séances de la semaine en cours (ou de celle du jour demandé) : du dernier « dimanche 9 h » au suivant, dans l'ordre */
function seancesSemaine(d: Record<string, unknown>, auj = aujourdhuiParis(new Date(Date.now())), heure = heureParis()): SeanceDuSondage[] {
  const r = reglageSondage(d);
  let recul = (numeroJour(auj) - r.jour + 7) % 7;
  if (recul === 0 && heure < r.heure) recul = 7;
  const debut = jourPlus(auj, -recul);
  const regles = (d.clubConfig as { horaires?: { jour?: unknown; heure?: unknown }[] } | undefined)?.horaires;
  const seances: { date: string; heure: string; minutes: number }[] = [];
  for (const h of Array.isArray(regles) && regles.length ? regles : HORAIRES_DEFAUT) {
    const t = String(h?.heure || "").match(/(\d{1,2})\s*[h:]\s*(\d{2})?/i);
    const minutes = t ? Number(t[1]) * 60 + Number(t[2] || 0) : 0;
    const texte = String(h?.jour || "").toLowerCase();
    JOURS_SEMAINE.forEach((nom, i) => {
      if (!texte.includes(nom)) return;
      let ecart = (i - r.jour + 7) % 7;
      if (ecart === 0 && t && minutes < r.heure * 60) ecart = 7; // séance avant l'heure du nouveau sondage : celle de la semaine d'après
      seances.push({ date: jourPlus(debut, ecart), heure: t ? `${t[1]}:${t[2] || "00"}` : "", minutes });
    });
  }
  const vus = new Map<string, number>(); // deux séances le même jour : « AAAA-MM-JJ » puis « AAAA-MM-JJ-2 »
  const dansLOrdre = (a: { date: string; minutes: number }, b: { date: string; minutes: number }) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.minutes - b.minutes;
  const habituelles = seances.sort(dansLOrdre).map(({ date, heure, minutes }) => {
    const n = (vus.get(date) || 0) + 1;
    vus.set(date, n);
    return { id: n > 1 ? `${date}-${n}` : date, date, heure, minutes };
  });
  // Les séances en plus de cette semaine. Celle du dimanche suivant se voit dès maintenant, et reste dans le nouveau sondage ce jour-là.
  const enPlus = r.ajouts.map((x) => ({ ...seanceEnPlus(x), minutes: minutesDe(x.heure) }))
    .filter((x) => x.date <= jourPlus(debut, 7) && (x.date > debut || (x.date === debut && x.minutes >= r.heure * 60)));
  return [...habituelles, ...enPlus].sort(dansLOrdre).map(({ minutes: _m, ...s }) => s);
}
/** Ce qu'on affiche. Les noms seulement si noms = true (adhérents à jour et bureau) ; null : éteint, ou plus de séance jusqu'au prochain */
function vueSondage(d: Record<string, unknown>, moi: Record<string, unknown> | undefined, noms: boolean, bureau = false) {
  const r = reglageSondage(d), auj = aujourdhuiParis(new Date(Date.now()));
  const sansSeance = (s: SeanceDuSondage) => !s.ajout && r.fermes.includes(s.date); // (« Pas de séance » retire la séance habituelle, pas celle ajoutée le même jour)
  const seances = seancesSemaine(d).filter((s) => bureau || !sansSeance(s));
  if (!bureau && (!r.actif || !seances.some((s) => s.date >= auj))) return null;
  const aJour = new Map(listeDe(d, "membres").filter((m) => m.ok === true).map((m) => [String(m.id), String(m.nom || "")]));
  const votes = new Set(listeDe(d, "votesSemaine").map((v) => String(v.id)));
  return {
    question: r.question,
    seances: seances.map(({ ajout, ...s }) => {
      const ids = [...aJour.keys()].filter((id) => votes.has(`${s.id}|${id}`));
      return { ...s, nb: ids.length, passee: s.date < auj, moi: !!moi && ids.includes(String(moi.id)), ...(noms ? { noms: ids.map((id) => aJour.get(id)!) } : {}), ...(bureau ? { fermee: sansSeance({ ...s, ajout }), ajout: ajout === true } : {}) };
    }),
  };
}
/** Séances déjà passées, avec leur nombre de réponses (sans les noms). Pas celles que le bureau a annulées ou retirées. */
function affluenceSondage(d: Record<string, unknown>) {
  const r = reglageSondage(d), auj = aujourdhuiParis(new Date(Date.now())), enPlus = new Set(r.ajouts.map((x) => seanceEnPlus(x).id));
  const nombres = { ...(isPlainObject(d.presencesSemaine) ? d.presencesSemaine : {}) } as Record<string, number>;
  for (const v of listeDe(d, "votesSemaine")) { const s = String(v.id).split("|")[0]; nombres[s] = (nombres[s] || 0) + 1; }
  return Object.entries(nombres).map(([id, nb]) => ({ id, date: id.slice(0, 10), nb: Number(nb) || 0 }))
    .filter((x) => x.date < auj && (x.id.includes("-a") ? enPlus.has(x.id) : !r.fermes.includes(x.date)))
    .sort((a, b) => (a.id < b.id ? 1 : -1)).slice(0, 500);
}
/** Vieilles réponses : on garde seulement le nombre de personnes par séance */
function rangerVotesSemaine(d: Record<string, unknown>) {
  const auj = aujourdhuiParis(new Date(Date.now())), limite = jourPlus(auj, -SONDAGE_GARDE_JOURS);
  const votes = listeDe(d, "votesSemaine"), vieux = votes.filter((v) => String(v.id) < limite);
  const nombres = { ...(isPlainObject(d.presencesSemaine) ? d.presencesSemaine : {}) } as Record<string, number>;
  for (const s of seancesSemaine(d)) if (s.date >= auj) nombres[s.id] ??= 0; // les séances proposées en ce moment
  for (const v of vieux) { const seance = String(v.id).split("|")[0]; nombres[seance] = (nombres[seance] || 0) + 1; }
  d.presencesSemaine = nombres;
  d.votesSemaine = votes.filter((v) => !vieux.includes(v));
}
function tshirtSizesOf(d: Record<string, unknown>): string[] {
  const s = Array.isArray(d.tshirtSizes) ? TSHIRT_SIZES_ALL.filter((x) => (d.tshirtSizes as unknown[]).includes(x)) : [];
  return s.length > 0 ? s : TSHIRT_SIZES_DEFAULT;
}
// 📏 Tailles proposées pour un sexe donné (H = hommes, F = femmes).
// Priorité : tshirtSizesH / tshirtSizesF (nouveau) → tshirtSizes (ancien) → défaut.
// Sans sexe : union des deux (utilisé quand l'adhérent n'a pas précisé).
function tshirtSizesForSexe(d: Record<string, unknown>, sexe?: "H" | "F"): string[] {
  function pickArr(raw: unknown): string[] {
    return Array.isArray(raw) ? TSHIRT_SIZES_ALL.filter((x) => (raw as unknown[]).includes(x)) : [];
  }
  if (sexe === "H") {
    const s = pickArr(d.tshirtSizesH);
    return s.length > 0 ? s : tshirtSizesOf(d);
  }
  if (sexe === "F") {
    const s = pickArr(d.tshirtSizesF);
    return s.length > 0 ? s : tshirtSizesOf(d);
  }
  const union = new Set<string>();
  pickArr(d.tshirtSizesH).forEach((s) => union.add(s));
  pickArr(d.tshirtSizesF).forEach((s) => union.add(s));
  if (union.size === 0) return tshirtSizesOf(d);
  return TSHIRT_SIZES_ALL.filter((x) => union.has(x));
}

// 👕 Retrouve l'adhérent derrière une session t-shirt. Un admin connecté avec son
// code admin a un membreId factice "admin-<email>" : s'il est AUSSI inscrit comme
// adhérent (même email), on le rattache à sa fiche adhérent (en priorité celle payée).
async function resolveTshirtMembre(
  d: Record<string, unknown>,
  email: string,
  code: string,
  membreId: string,
): Promise<Record<string, unknown> | null> {
  if (isAccountLocked(compteurDe(email, code)).locked) return null; // 🔒 trop de codes faux
  const membres = (d.membres || []) as Record<string, unknown>[];
  const membre = await findMembreByCredentials(membres, email, code, membreId);
  if (membre && String(membre.id) === membreId) return membre;
  const legacyAdminId = membreId === `admin-${email}`; // anciennes sessions admin
  // Session admin (ancienne) + code personnel d'adhérent du même email → sa fiche adhérent
  if (legacyAdminId && membre) return membre;
  const adminCredentials = (d.adminCredentials || []) as { email: string; code: string }[];
  if (!(await findAdminCredByCredentials(adminCredentials, email, code))) { if (!membre) recordLoginFailure(compteurDe(email, code)); return null; }
  const sameEmail = membres.filter((m) => String(m.email || "").toLowerCase().trim() === email);
  // Code admin : ancienne session → sa fiche (payée en priorité) ; nouvelle session → la fiche visée
  if (legacyAdminId) return sameEmail.find((m) => m.ok === true) || sameEmail[0] || null;
  return sameEmail.find((m) => String(m.id) === membreId) || null;
}

// 👕 Notification automatique aux adhérents quand les commandes t-shirt s'ouvrent
// deno-lint-ignore no-explicit-any
function notifyTshirtOpen(supabaseAdmin: any, newData: Record<string, unknown>) {
  const brevoKeyT = Deno.env.get("BREVO_API_KEY");
  if (brevoKeyT) {
    const tshirtPrice = typeof newData.tshirtPrice === "number" ? newData.tshirtPrice : null;
    const hasPayUrl = typeof newData.tshirtPaymentUrl === "string" && newData.tshirtPaymentUrl !== "";
    const priceText = hasPayUrl
      ? (tshirtPrice !== null
          ? `Le prix du t-shirt est de ${tshirtPrice}€. Tu peux le régler en ligne depuis ton espace adhérent, puis tu n'auras plus qu'à venir le chercher.`
          : "Tu pourras le régler en ligne depuis ton espace adhérent, puis tu n'auras plus qu'à venir le chercher.")
      : (tshirtPrice !== null
          ? `Le prix du t-shirt est de ${tshirtPrice}€, à régler directement au magasin quand tu iras chercher ton t-shirt.`
          : "Le prix te sera précisé par le bureau, et il sera à régler directement au magasin quand tu iras chercher ton t-shirt.");
    const limite = tshirtDateLimiteOf(newData);
    const limiteText = limite ? `Les commandes sont ouvertes jusqu'au ${dateLongueFr(limite)} inclus.` : "";
    // 💳 Avec paiement en ligne : seule une commande payée réserve le t-shirt (souhait du bureau, 2026-12-04)
    const reserveText = hasPayUrl
      ? `Important : seules les commandes payées${limite ? ` avant le ${dateLongueFr(limite)} au soir` : ""} seront prises en compte. Ton t-shirt n'est réservé qu'une fois payé.`
      : "";
    const arriveeText = `On te préviendra par mail dès que ton t-shirt sera arrivé chez ${tshirtLieuRetraitOf(newData)}.`;
    // Adhérents payés + newsletter activée (= ceux qui consentent à recevoir les news)
    const paidMembres = ((newData.membres || []) as Record<string, unknown>[])
      .filter((m) => m.ok === true && m.newsOptIn !== false)
      .map((m) => ({ email: String(m.email || ""), prenom: extractFirstName(String(m.nom || "")) }))
      .filter((m) => m.email);
    // Fire-and-forget : on envoie en boucle avec throttle, sans bloquer la réponse admin
    let envoyes = 0;
    const tache = (async () => {
      for (const r of paidMembres) {
        const greeting = r.prenom ? `Bonjour ${escapeHtml(r.prenom)},` : "Bonjour,";
        const greetingText = r.prenom ? `Bonjour ${r.prenom},` : "Bonjour,";
        // 📨 Écrit comme un message du bureau (pas une pub) pour éviter Spam/Promotions :
        // pas de « commande » ni de prix dans l'objet, un seul lien, pas d'image, texte court.
        const subjectPrefix = r.prenom ? `${r.prenom}, ` : "";
        const priceLine = escapeHtml(priceText);
        await sendBrevo(brevoKeyT, {
          from: "SACCB <contact@saccb.fr>",
          to: [r.email],
          subject: `${subjectPrefix}les t-shirts du club sont disponibles`,
          text: `${greetingText}\n\nLe bureau prépare une série de t-shirts aux couleurs du SACCB. Si tu en veux un, indique simplement ta taille dans ton espace adhérent sur saccb.fr (tu peux aussi ajouter un nom ou surnom à floquer).\n\n${limiteText ? limiteText + "\n\n" : ""}${priceText}\n\n${reserveText ? reserveText + "\n\n" : ""}${arriveeText}\n\nTu peux modifier ton choix depuis ton espace tant que tu n'as pas payé.\n\nÀ très vite sur les terrains 🏸\nLe bureau du SACCB\n\n—\nTu reçois ce message parce que tu es adhérent du SACCB. Pour ne plus recevoir les nouvelles du club : {{lien_desabonnement}}`,
          html: `<div style="font-family: Arial, sans-serif; max-width: 560px; color: #1f2937; line-height: 1.6; font-size: 15px;">
            <p>${greeting}</p>
            <p>Le bureau prépare une série de t-shirts aux couleurs du SACCB. Si tu en veux un, indique simplement ta taille dans ton espace adhérent sur <a href="https://saccb.fr/?member=1" style="color: #1e3a5f;">saccb.fr</a> (tu peux aussi ajouter un nom ou surnom à floquer).</p>
            ${limiteText ? `<p><strong>${escapeHtml(limiteText)}</strong></p>` : ""}
            <p>${priceLine}</p>
            ${reserveText ? `<p style="background: #FFF4E5; border-left: 4px solid #E8890C; padding: 8px 12px;"><strong>${escapeHtml(reserveText)}</strong></p>` : ""}
            <p>${escapeHtml(arriveeText)}</p>
            <p>Tu peux modifier ton choix depuis ton espace tant que tu n'as pas payé.</p>
            <p>À très vite sur les terrains <img src="https://saccb.fr/mail/badminton.png" alt="🏸" width="22" height="22" style="vertical-align: -5px; border: 0;"><br/>Le bureau du SACCB</p>
            <p style="font-size: 12px; color: #6b7280; margin-top: 24px;">Tu reçois ce message parce que tu es adhérent du SACCB. Pour ne plus recevoir les nouvelles du club : <a href="{{lien_desabonnement}}" style="color: #6b7280;">se désabonner</a>.</p>
          </div>`,
        }).then((res) => { if (res.ok) envoyes++; }).catch(() => {});
        await sleep(EMAIL_THROTTLE_MS);
      }
      await logEmailToHistory(supabaseAdmin, {
        type: "tshirt_open_notification",
        subject: `Commandes de t-shirts SACCB ouvertes`,
        recipients: paidMembres.map((m) => m.email),
        sentCount: envoyes,
        status: envoyes === paidMembres.length ? "sent" : envoyes > 0 ? "partial" : "failed",
      });
    })();
    enTacheDeFond(tache);
  }
}

// 🔒 Canal d'accès à la base (lecture/écriture protégée contre les écritures simultanées).
// Chaque appel crée un canal INDÉPENDANT : une requête, l'historique des mails, la
// migration des codes… ont chacun leur version lue et leur copie de référence.
// deno-lint-ignore no-explicit-any
function createDbAccess(supabaseAdmin: any, avantEcriture?: (avant: Record<string, unknown>, apres: Record<string, unknown>) => Promise<void>) {
  let loadedRev: number | null = null;
  let loadedSnapshot: Record<string, unknown> | null = null;
  let lectureRatee = false;
  const revOf = (d: unknown) => Number((d as Record<string, unknown> | null)?._rev) || 0;
  const loadDB = async () => {
    const r = await supabaseAdmin.from("saccb_db").select("data").eq("id", 1).single();
    if (r.data?.data) {
      loadedRev = revOf(r.data.data);
      loadedSnapshot = structuredClone(r.data.data as Record<string, unknown>);
    } else lectureRatee = true;
    return r;
  };
  // 🛟 Lecture ratée (coupure d'une seconde) : l'appelant travaille alors sur un objet vide. L'enregistrer remplacerait
  //    TOUTE la base par ce presque rien → refus. Même refus s'il manque une partie essentielle que la base contient.
  const baseIncomplete = (d: Record<string, unknown>) =>
    (lectureRatee && !loadedSnapshot) || !Array.isArray(d.membres) ||
    ["y1", "y2", "config_tournois", "inscrits_tournoi"].some((k) => loadedSnapshot?.[k] !== undefined && d[k] === undefined);
  const saveDB = async (d: Record<string, unknown>): Promise<{ error: unknown }> => {
    if (baseIncomplete(d)) {
      console.error("[saveDB] base incomplète : écriture refusée");
      return { error: "Base de données momentanément illisible : rien n'a été enregistré. Réessaie dans un instant." };
    }
    if (avantEcriture && loadedSnapshot) {
      try { await avantEcriture(loadedSnapshot, d); } catch (e) { console.error("[journal] copie d'avant impossible", e); } // (la modification de l'admin passe avant tout)
    }
    let mine = d;
    let base = loadedSnapshot;
    let expected = loadedRev;
    for (let attempt = 0; attempt < 8; attempt++) {
      if (expected === null) {
        // Pas de lecture préalable dans cette requête : on part de la version actuelle
        const cur = await supabaseAdmin.from("saccb_db").select("data").eq("id", 1).single();
        if (cur.error || !cur.data) return { error: cur.error || "lecture impossible" };
        expected = revOf(cur.data.data);
      }
      const next = { ...mine, _rev: expected + 1 };
      const upd = supabaseAdmin.from("saccb_db").update({ data: next }).eq("id", 1);
      const { data: rows, error } = await (expected === 0 ? upd.is("data->>_rev", null) : upd.eq("data->>_rev", String(expected))).select("id");
      if (error) {
        // Écriture ratée (coupure, base occupée) : on relit, on fusionne et on réessaie, TOUJOURS avec la vérification
        // de version. Écrire sans vérifier effacerait ce que quelqu'un d'autre vient d'enregistrer (score, inscription…).
        console.error("[saveDB] écriture ratée, nouvel essai :", error);
        if (attempt >= 3) return { error };
        await sleep(120 * (attempt + 1));
      }
      if (rows && rows.length > 0) {
        loadedRev = expected + 1;
        loadedSnapshot = structuredClone(next);
        Object.assign(d, next); // garde l'objet de l'appelant à jour (_rev, fusion)
        return { error: null };
      }
      // ⚠️ Quelqu'un a écrit entre-temps → relire et fusionner
      const cur = await supabaseAdmin.from("saccb_db").select("data").eq("id", 1).single();
      if (cur.error || !cur.data) return { error: cur.error || "lecture impossible" };
      const theirs = cur.data.data as Record<string, unknown>;
      if (base) {
        const { _rev: _a, ...b } = base;
        const { _rev: _b, ...m } = mine;
        const { _rev: _c, ...t } = theirs;
        mine = merge3(b, m, t) as Record<string, unknown>;
        if (Array.isArray(m.adminJournal) && Array.isArray(t.adminJournal)) mine.adminJournal = fusionJournal(b.adminJournal, m.adminJournal, t.adminJournal);
      }
      base = structuredClone(theirs);
      expected = revOf(theirs);
      await sleep(20 + Math.floor(Math.random() * 60));
    }
    return { error: "Conflit d'écriture persistant" };
  };
  return { loadDB, saveDB, snapshot: () => loadedSnapshot };
}

// ─── 🚨 Requêtes bloquées : regroupées en mémoire, notées dans la base au plus toutes les 10 min ───
const BLOCAGES_MAX = 300;
const blocagesEnAttente = new Map<string, { ip: string; action: string; motif: string; n: number; debut: string; fin: string }>();
let blocagesEcritsA = 0;
// 🌐 Adresse du visiteur : UNE seule fonction, utilisée partout (limites par adresse, journal, blocages).
// Vérifié en ligne le 14/12/2026 :
// - cf-connecting-ip est posé par Cloudflare devant Supabase (un visiteur qui l'envoie lui-même est refusé) → source sûre ;
// - x-forwarded-for est réécrit par la plateforme (« visiteur, visiteur, passerelle ») : un X-Forwarded-For inventé n'arrive pas.
//   Ne JAMAIS prendre son DERNIER élément : c'est la passerelle Supabase, la même pour tout le monde (tous bloqués ensemble).
// - True-Client-IP et Forwarded passent tels que le visiteur les envoie : ne jamais s'en servir.
export function ipClient(req: Request): string {
  const cf = (req.headers.get("cf-connecting-ip") || "").trim();
  if (cf) return cf;
  return (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
}
// IP partiellement masquée (RGPD) : assez pour reconnaître une même source
const ipMasquee = (ip: string) => ip.includes(":") ? ip.split(":").slice(0, 3).join(":") + ":…" : ip.split(".").slice(0, 3).join(".") + ".x";
function noterBlocage(ip: string, action: string, motif: string) {
  const cle = ipMasquee(ip) + "|" + action + "|" + motif;
  const now = new Date().toISOString();
  const e = blocagesEnAttente.get(cle);
  if (e) { e.n++; e.fin = now; }
  else if (blocagesEnAttente.size < 200) blocagesEnAttente.set(cle, { ip: ipMasquee(ip), action, motif, n: 1, debut: now, fin: now });
}
/** 🚨 5 mauvais codes de suite sur un compte ADMIN : le propriétaire est prévenu (pour un adhérent, c'est un code oublié) */
async function signalerComptesBloques() {
  const emails = [...comptesBloques];
  comptesBloques.clear();
  try {
    const { data } = await createDbAccess(clientCoffre()).loadDB();
    const d = data?.data as Record<string, unknown> | undefined;
    if (!d) return;
    for (const email of emails.filter((e) => estAdminSite(d, e))) {
      await signalerProbleme(`compte-${email}`, "🚨 Compte admin bloqué", `5 mauvais codes de suite pour ${email}. Le compte est bloqué 30 minutes. Si ce n'est pas un oubli, verrouille l'administration depuis le Journal.`, { heures: 1 });
    }
  } catch (e) { console.error("[comptes bloqués]", e); }
}
const BLOCAGES_ALERTE = 200; // requêtes bloquées en 10 minutes : plus qu'un visiteur pressé
async function ecrireBlocages() {
  if (!blocagesEnAttente.size || Date.now() - blocagesEcritsA < 10 * 60_000) return;
  blocagesEcritsA = Date.now();
  const lot = [...blocagesEnAttente.values()];
  blocagesEnAttente.clear();
  const nombre = lot.reduce((s, b) => s + b.n, 0);
  if (nombre >= BLOCAGES_ALERTE) signalerProbleme("attaque", "🚨 Beaucoup de requêtes bloquées", `${nombre} requêtes refusées en quelques minutes. Le site se protège tout seul ; le détail est dans le Journal.`, { vers: versAdmin("admin-journal", "blocages") });
  try {
    const acces = createDbAccess(createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!));
    const { data } = await acces.loadDB();
    if (!data?.data) return;
    const d = data.data as Record<string, unknown>;
    d.securiteBlocages = [...lot, ...((Array.isArray(d.securiteBlocages) ? d.securiteBlocages : []) as unknown[])].slice(0, BLOCAGES_MAX);
    await acces.saveDB(d);
  } catch (e) { console.error("[blocages]", e); }
}

// ─── ⚡ Réponse publique mémorisée : servie telle quelle tant que la base n'a pas changé ───
// 🏁 Jour de tournoi : des dizaines de téléphones demandent la même chose toutes les 5 s. On ne lit que les tournois (pas toute la
// base) et la lecture sert à tout le monde pendant 1,5 s. Si la base ne répond pas, la dernière lecture (1 min au plus) dépanne.
type TournoisLus = { at: number; rev: number; liste: Record<string, unknown>[] };
let tournoisLus: TournoisLus | null = null;
let lectureTournois: Promise<TournoisLus | null> | null = null;
// deno-lint-ignore no-explicit-any
function lireTournois(sb: any): Promise<TournoisLus | null> {
  if (tournoisLus && Date.now() - tournoisLus.at < 1_500) return Promise.resolve(tournoisLus);
  return lectureTournois ??= (async () => {
    try {
      const { data, error } = await sb.from("saccb_db").select("rev:data->>_rev,interclubs:data->interclubs").eq("id", 1).single();
      if (!error && data) return tournoisLus = { at: Date.now(), rev: Number(data.rev) || 0, liste: Array.isArray(data.interclubs) ? data.interclubs : [] };
    } catch (e) { console.error("[tournois]", e); }
    return tournoisLus && Date.now() - tournoisLus.at < 60_000 ? tournoisLus : null;
  })().finally(() => { lectureTournois = null; });
}
let cachePublic: { at: number; rev: string; corps: string; heure: string } | null = null; // heure : la date limite t-shirt et le sondage de la semaine dépendent du moment, pas seulement de la base
const heureEnCours = () => `${aujourdhuiParis(new Date(Date.now()))} ${heureParis()}`;

// ═══════════════════════════════════════════════════════════════════════════════════════
// 🏸 CLASSEMENT MONDIAL BWF + CALENDRIER DES TOURNOIS (affichés sur l'accueil, voir ClassementBwf.tsx)
// Le navigateur n'a pas le droit de contacter Wikipédia (règle de sécurité du site) : c'est CE serveur qui lit
// Wikipédia (tâche quotidienne cron_classement_bwf), garde les photos libres dans notre stockage et range tout
// dans la base. En cas de doute sur une lecture, l'ancien classement valide est conservé : jamais de donnée à moitié.
// ═══════════════════════════════════════════════════════════════════════════════════════
type Discipline = "SH" | "SD" | "DH" | "DD" | "DM";
const DISCIPLINES: { id: Discipline; section: string; paire: boolean }[] = [
  { id: "SH", section: "Men's singles", paire: false },
  { id: "SD", section: "Women's singles", paire: false },
  { id: "DH", section: "Men's doubles", paire: true },
  { id: "DD", section: "Women's doubles", paire: true },
  { id: "DM", section: "Mixed doubles", paire: true },
];
type LigneClassement = { rang: number; joueurs: string[]; pages: string[]; pays: string[]; points: number };
type ClassementDiscipline = { date: string; lignes: LigneClassement[] };
type LectureClassement = { disciplines: Partial<Record<Discipline, ClassementDiscipline>>; erreurs: Partial<Record<Discipline, string>> };
type FinaleBwf = { champions: string[]; finalistes: string[]; score: string };
const ORDRE_FINALES = ["SH", "SD", "DH", "DD", "DM"] as const;
type TournoiBwf = { nom: string; debut: string; fin: string; ville: string; pays: string; niveau: string; dotation?: string; tableaux?: Record<string, number>; finales?: Record<string, FinaleBwf> };
type PhotoStockee = { url: string; auteur: string; licence: string; licenceUrl?: string; fichierUrl: string; source: string };
type ClassementStocke = { maj: string; disciplines: Partial<Record<Discipline, ClassementDiscipline>>; erreurs: Partial<Record<Discipline, string>>; calendrier: TournoiBwf[]; photos: Record<string, PhotoStockee> };

const API_CLASSEMENT_WIKIPEDIA = "https://en.wikipedia.org/w/api.php?action=parse&page=BWF_World_Ranking&prop=wikitext&format=json&formatversion=2";
const apiCalendrier = (annee: number) =>
  `https://en.wikipedia.org/w/api.php?action=parse&page=${annee}_BWF_World_Tour&prop=wikitext&format=json&formatversion=2&redirects=1`;
const API_WIKIPEDIA_PHOTOS = "https://en.wikipedia.org/w/api.php";
const UA_WIKIPEDIA = "SACCB-site/1.0 (https://saccb.fr; contact@saccb.fr)";

// deno-lint-ignore no-explicit-any
async function lireWikipedia(url: string): Promise<any> {
  const r = await fetch(url, { headers: { "User-Agent": UA_WIKIPEDIA, "Api-User-Agent": UA_WIKIPEDIA }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`Wikipédia a répondu ${r.status}`);
  return r.json();
}

const LIEN = /\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/;

/** Nom propre d'un joueur à partir d'un lien Wikipédia [[Nom]] ou [[Page|Nom affiché]] */
function nomDe(texte: string): string | null {
  const m = texte.match(LIEN);
  if (!m) return null;
  const nom = (m[2] || m[1]).replace(/''+/g, "").replace(/\s*\(.*?\)\s*$/, "").replace(/\s+/g, " ").trim();
  return nom || null;
}

/** Titre de la page Wikipédia visée par le premier lien [[…]] */
function pageDe(texte: string): string | null {
  const m = texte.match(LIEN);
  if (!m) return null;
  return m[1].replace(/_/g, " ").replace(/#.*$/, "").trim() || null;
}

/** Texte d'une section (titre de niveau 3 exact) jusqu'au titre suivant */
function sectionDe(texte: string, titre: string): string | null {
  const debut = texte.search(new RegExp(`^===\\s*${titre.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*===\\s*$`, "m"));
  if (debut < 0) return null;
  const reste = texte.slice(debut).replace(/^.*\n/, "");
  const fin = reste.search(/^={2,3}[^=]/m);
  return fin < 0 ? reste : reste.slice(0, fin);
}

function lireDiscipline(section: string, paire: boolean, combien: number): ClassementDiscipline {
  const d = section.match(/\{\{\s*as of\s*\|\s*(\d{4})\s*\|\s*(\d{1,2})\s*\|\s*(\d{1,2})/i);
  if (!d) throw new Error("date du classement introuvable");
  const date = `${d[1]}-${d[2].padStart(2, "0")}-${d[3].padStart(2, "0")}`;

  const lignes: LigneClassement[] = [];
  const rangees = section.split(/\n\|-[^\n]*\n/);
  for (let i = 0; i < rangees.length && lignes.length < combien; i++) {
    const r = rangees[i].trim();
    const rang = r.match(/^!\s*(?:rowspan="\d+"\s*\|\s*)?(\d+)\s*(?:\n|$)/);
    if (!rang) continue;
    const pays = r.match(/\{\{([A-Z]{3})\}\}/);
    const nom = nomDe(r);
    const points = r.match(/align="right"[^|\n]*\|\s*(\d{1,3}(?:,\d{3})+|\d+)\s*(?:\n|$)/);
    if (!pays || !nom || !points) throw new Error(`ligne du rang ${rang[1]} illisible`);
    const joueurs = [nom];
    const pages = [pageDe(r) || nom];
    const codes = [pays[1]];
    if (paire) {
      // Un double occupe deux lignes : le partenaire est sur la ligne suivante (qui ne commence pas par « ! »)
      const suite = (rangees[i + 1] || "").trim();
      const nomP = suite.startsWith("!") ? null : nomDe(suite);
      const paysP = suite.match(/\{\{([A-Z]{3})\}\}/);
      if (!nomP || !paysP) throw new Error(`partenaire du rang ${rang[1]} introuvable`);
      joueurs.push(nomP);
      pages.push(pageDe(suite) || nomP);
      codes.push(paysP[1]);
    }
    lignes.push({ rang: Number(rang[1]), joueurs, pages, pays: codes, points: Number(points[1].replace(/,/g, "")) });
  }

  // Garde-fous : on veut exactement les rangs 1, 2, 3 dans l'ordre, avec des points qui ne remontent pas
  if (lignes.length < combien) throw new Error(`seulement ${lignes.length} ligne(s) lue(s) sur ${combien}`);
  lignes.forEach((l, k) => { if (l.rang !== k + 1) throw new Error(`rangs inattendus (${lignes.map((x) => x.rang).join(", ")})`); });
  for (let k = 1; k < lignes.length; k++) if (lignes[k].points > lignes[k - 1].points) throw new Error("points qui ne descendent pas");
  if (lignes.some((l) => l.points <= 0 || l.joueurs.some((j) => j.length < 2))) throw new Error("valeur invraisemblable");
  return { date, lignes };
}

/** Lit le top (3 par défaut) de chaque discipline dans le texte brut de la page Wikipédia */
function lireClassementBwf(wikitexte: string, combien = 3): LectureClassement {
  const resultat: LectureClassement = { disciplines: {}, erreurs: {} };
  const debut = wikitexte.search(/^==\s*Player rankings\s*==\s*$/m);
  if (debut < 0) {
    for (const d of DISCIPLINES) resultat.erreurs[d.id] = "section « Player rankings » introuvable";
    return resultat;
  }
  const apres = wikitexte.slice(debut).replace(/^.*\n/, "");
  const fin = apres.search(/^==[^=]/m);
  const bloc = fin < 0 ? apres : apres.slice(0, fin);
  for (const d of DISCIPLINES) {
    const section = sectionDe(bloc, d.section);
    if (!section) { resultat.erreurs[d.id] = "tableau introuvable"; continue; }
    try { resultat.disciplines[d.id] = lireDiscipline(section, d.paire, combien); }
    catch (e) { resultat.erreurs[d.id] = e instanceof Error ? e.message : "lecture impossible"; }
  }
  return resultat;
}


const MOIS_NOMS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const numeroMois = (nom: string) => MOIS_NOMS.findIndex((m) => m.toLowerCase() === nom.toLowerCase()) + 1;

const PAYS_FR: Record<string, string> = {
  "South Korea": "Corée du Sud", India: "Inde", Malaysia: "Malaisie", China: "Chine", Japan: "Japon", Indonesia: "Indonésie",
  Thailand: "Thaïlande", France: "France", Germany: "Allemagne", Denmark: "Danemark", England: "Angleterre", Switzerland: "Suisse",
  Netherlands: "Pays-Bas", Spain: "Espagne", Singapore: "Singapour", "Hong Kong": "Hong Kong", Taiwan: "Taïwan", "Chinese Taipei": "Taïwan",
  Australia: "Australie", Canada: "Canada", "United States": "États-Unis", Vietnam: "Vietnam", Macau: "Macao", Philippines: "Philippines",
  Scotland: "Écosse", Poland: "Pologne", Finland: "Finlande", Sweden: "Suède", Austria: "Autriche", Belgium: "Belgique", Turkey: "Turquie",
  Brazil: "Brésil", Mexico: "Mexique", Peru: "Pérou", Egypt: "Égypte", Italy: "Italie", Bulgaria: "Bulgarie", Ireland: "Irlande",
};

/** Texte brut d'un extrait Wikipédia : liens, modèles, balises et gras retirés */
function nettoyer(t: string): string {
  return t
    .replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, "$1")
    .replace(/\{\{[^}]*\}\}/g, "")
    .replace(/<[^>]*>/g, "")
    .replace(/''+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const champ = (morceau: string, nom: string) => {
  const m = morceau.match(new RegExp(`\\*'''${nom}:'''\\s*([^\\n]+)`));
  return m ? nettoyer(m[1]) : "";
};

/** Noms d'une cellule de finale : un nom en simple, deux en double (séparés par <br />) */
const nomsCellule = (t: string): string[] =>
  t.split(/<br\s*\/?>/i).map((x) => nettoyer(x.replace(/^\|/, "")).replace(/\s*\(badminton\)\s*$/i, "")).filter(Boolean);

/** Les 5 finales d'un tournoi, ou rien si la lecture est douteuse (jamais de résultat à moitié rempli) */
function lireFinales(morceau: string): Record<string, FinaleBwf> | undefined {
  const cellules = morceau.split("\n").filter((l) => /^\|(?!-|\s*colspan)/.test(l) && /flagicon/.test(l));
  const scores = [...morceau.matchAll(/'''Score:'''\s*([^\n]+)/g)].map((m) => nettoyer(m[1]));
  if (cellules.length !== 10 || scores.length !== 5) return undefined;
  const out: Record<string, FinaleBwf> = {};
  for (let i = 0; i < 5; i++) {
    const champions = nomsCellule(cellules[2 * i]);
    const finalistes = nomsCellule(cellules[2 * i + 1]);
    const attendu = i < 2 ? 1 : 2;
    if (champions.length !== attendu || finalistes.length !== attendu) return undefined;
    out[ORDRE_FINALES[i]] = { champions, finalistes, score: scores[i] };
  }
  return out;
}

const CODES_TABLEAU: Record<string, string> = { MS: "SH", WS: "SD", MD: "DH", WD: "DD", XD: "DM" };
/** « 48MS/32WS/32MD/32WD/32XD » → { SH: 48, SD: 32, … } ; rien si le format est incomplet */
function lireTableaux(format: string): Record<string, number> | undefined {
  const out: Record<string, number> = {};
  for (const m of format.matchAll(/(\d+)(MS|WS|MD|WD|XD)/g)) out[CODES_TABLEAU[m[2]]] = Number(m[1]);
  return Object.keys(out).length === 5 ? out : undefined;
}

const jj = (n: number) => String(n).padStart(2, "0");

/** Tournois d'une page « 20XX BWF World Tour » (tous les mois), dans l'ordre du calendrier */
function lireCalendrierBwf(wikitexte: string, annee: number): TournoiBwf[] {
  const resultat: TournoiBwf[] = [];
  for (const mois of MOIS_NOMS) {
    const a = wikitexte.indexOf(`=== ${mois} ===`);
    if (a < 0) continue;
    const reste = wikitexte.slice(a).replace(/^.*\n/, "");
    const f = reste.search(/\n={2,3}[^=]/);
    const bloc = f < 0 ? reste : reste.slice(0, f);

    // Les dates (« 3–8 November » ou « 28 November – 3 December ») précèdent le ou les tournois de la semaine
    const dates = [...bloc.matchAll(/^\|\s*(?:rowspan="\d+"\s*\|\s*)?(\d{1,2})(?:\s+([A-Za-z]+))?\s*[–—-]\s*(\d{1,2})\s+([A-Za-z]+)\s*$/gm)]
      .map((m) => ({ pos: m.index ?? 0, j1: Number(m[1]), m1: m[2] || m[4], j2: Number(m[3]), m2: m[4] }));
    const entetes = [...bloc.matchAll(/^'''\[\[([^\]|]+)(?:\|([^\]]+))?\]\]'''/gm)];

    entetes.forEach((e, k) => {
      const pos = e.index ?? 0;
      const morceau = bloc.slice(pos, k + 1 < entetes.length ? (entetes[k + 1].index ?? bloc.length) : bloc.length);
      const d = dates.filter((x) => x.pos < pos).pop();
      if (!d) return;
      const n1 = numeroMois(d.m1);
      const n2 = numeroMois(d.m2);
      if (!n1 || !n2 || d.j1 < 1 || d.j2 < 1 || d.j1 > 31 || d.j2 > 31) return;
      const debut = `${annee}-${jj(n1)}-${jj(d.j1)}`;
      const fin = `${annee}-${jj(n2)}-${jj(d.j2)}`;
      if (fin < debut) return; // incohérent : on ignore plutôt que d'afficher faux
      const nom = nettoyer(e[2] || e[1]).replace(/\s*\(badminton\)\s*$/i, "");
      const hote = champ(morceau, "Host");
      const virgule = hote.lastIndexOf(",");
      const ville = virgule < 0 ? hote : hote.slice(0, virgule).trim();
      const paysEn = virgule < 0 ? "" : hote.slice(virgule + 1).trim();
      const niveau = champ(morceau, "Level");
      const prix = champ(morceau, "Prize").replace(/^\$\s*/, "").replace(/,/g, " ");
      if (!nom || !niveau) return;
      resultat.push({ nom, debut, fin, ville, pays: PAYS_FR[paysEn] || paysEn, niveau, dotation: prix ? `${prix} $` : undefined, tableaux: lireTableaux(champ(morceau, "Format")), finales: lireFinales(morceau) });
    });
  }
  return resultat.sort((x, y) => (x.debut < y.debut ? -1 : x.debut > y.debut ? 1 : 0));
}


// 📸 Photo libre de chaque joueur : image principale de sa page Wikipédia, avec auteur et licence (à créditer)
async function appelerPhotos(params: Record<string, string>) {
  const q = new URLSearchParams({ format: "json", formatversion: "2", origin: "*", ...params });
  return lireWikipedia(`${API_WIKIPEDIA_PHOTOS}?${q}`);
}
function texteSeul(html: string): string {
  return String(html || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ").trim();
}
const par50 = <T,>(liste: T[]): T[][] => {
  const lots: T[][] = [];
  for (let i = 0; i < liste.length; i += 50) lots.push(liste.slice(i, i + 50));
  return lots;
};
type PhotoTrouvee = { url: string; auteur: string; licence: string; licenceUrl?: string; fichierUrl: string };
async function chargerPhotos(pages: string[]): Promise<Record<string, PhotoTrouvee>> {
  const demandes = [...new Set(pages.filter(Boolean))];
  const resultat: Record<string, PhotoTrouvee> = {};
  if (demandes.length === 0) return resultat;
  const parFinal = new Map<string, { source: string; fichier: string }>();
  const versFinal = new Map<string, string>();
  for (const lot of par50(demandes)) {
    const j = await appelerPhotos({ action: "query", prop: "pageimages", piprop: "thumbnail|name", pithumbsize: "480", redirects: "1", titles: lot.join("|") });
    const normalise = new Map<string, string>(((j.query?.normalized || []) as { from: string; to: string }[]).map((x) => [x.from, x.to]));
    const redirige = new Map<string, string>(((j.query?.redirects || []) as { from: string; to: string }[]).map((x) => [x.from, x.to]));
    for (const t of lot) {
      const n = normalise.get(t) || t;
      versFinal.set(t, redirige.get(n) || n);
    }
    for (const p of (j.query?.pages || []) as { title: string; thumbnail?: { source: string }; pageimage?: string }[]) {
      if (p.thumbnail?.source && p.pageimage) parFinal.set(p.title, { source: p.thumbnail.source, fichier: p.pageimage.replace(/_/g, " ") });
    }
  }
  const fichiers = [...new Set([...parFinal.values()].map((v) => v.fichier))];
  const infos = new Map<string, { auteur: string; licence: string; licenceUrl?: string; fichierUrl: string }>();
  for (const lot of par50(fichiers)) {
    const j = await appelerPhotos({ action: "query", prop: "imageinfo", iiprop: "extmetadata|url", titles: lot.map((f) => "File:" + f).join("|") });
    for (const p of (j.query?.pages || []) as { title: string; imageinfo?: { descriptionurl?: string; extmetadata?: Record<string, { value: string }> }[] }[]) {
      const ii = p.imageinfo?.[0];
      if (!ii) continue;
      const m = ii.extmetadata || {};
      infos.set(p.title.replace(/^File:/, "").replace(/_/g, " "), {
        auteur: texteSeul(m.Artist?.value) || texteSeul(m.Credit?.value) || "Auteur non précisé",
        licence: texteSeul(m.LicenseShortName?.value) || "Licence libre",
        licenceUrl: m.LicenseUrl?.value ? texteSeul(m.LicenseUrl.value) : undefined,
        fichierUrl: ii.descriptionurl || `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(p.title.replace(/^File:/, ""))}`,
      });
    }
  }
  for (const t of demandes) {
    const img = parFinal.get(versFinal.get(t) || t);
    if (!img) continue;
    const info = infos.get(img.fichier);
    if (!info) continue; // sans auteur ni licence connus : pas de photo plutôt qu'une photo non créditée
    if (/fair use|non-?free|copyrighted/i.test(info.licence)) continue; // jamais une image non libre
    resultat[t] = { url: img.source, ...info };
  }
  return resultat;
}

/** Photos du classement : on garde celles déjà copiées chez nous, on copie les nouvelles (joueur arrivé dans le top 3) */
// deno-lint-ignore no-explicit-any
async function copierPhotosClassement(supabaseAdmin: any, pages: string[], anciennes: Record<string, PhotoStockee>): Promise<Record<string, PhotoStockee>> {
  const resultat: Record<string, PhotoStockee> = {};
  const manquantes: string[] = [];
  for (const p of new Set(pages)) { if (anciennes[p]) resultat[p] = anciennes[p]; else manquantes.push(p); }
  if (manquantes.length === 0) return resultat;
  let trouvees: Record<string, PhotoTrouvee> = {};
  try { trouvees = await chargerPhotos(manquantes); } catch { return resultat; }
  for (const [page, ph] of Object.entries(trouvees)) {
    try {
      const r = await fetch(ph.url, { headers: { "User-Agent": UA_WIKIPEDIA }, signal: AbortSignal.timeout(20_000) });
      const type = (r.headers.get("content-type") || "").split(";")[0].trim();
      if (!r.ok || !/^image\/(jpeg|png|webp)$/.test(type)) continue;
      const octets = new Uint8Array(await r.arrayBuffer());
      if (octets.length === 0 || octets.length > 2_000_000) continue;
      const ext = type === "image/jpeg" ? "jpg" : type.slice(6);
      const nom = page.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase().slice(0, 40) || "joueur";
      const chemin = `classement/${nom}-${Date.now().toString(36)}.${ext}`;
      const { error } = await supabaseAdmin.storage.from("actualities").upload(chemin, octets, { contentType: type, upsert: true });
      if (error) continue;
      const { data } = supabaseAdmin.storage.from("actualities").getPublicUrl(chemin);
      const url = String(data?.publicUrl || "");
      if (url) resultat[page] = { ...ph, url, source: ph.url };
    } catch { /* cette photo sera retentée au prochain passage */ }
  }
  return resultat;
}

let derniereMajClassementBwf = 0; // heure de la dernière mise à jour demandée depuis l'admin

/** Relit Wikipédia et prépare le nouveau contenu. Tout ce qui n'est pas lisible proprement reste comme avant. */
// deno-lint-ignore no-explicit-any
async function actualiserClassementBwf(supabaseAdmin: any, ancien: ClassementStocke | undefined, maintenant = new Date()): Promise<{ nouveau: ClassementStocke; change: boolean; rapport: string[] }> {
  const rapport: string[] = [];
  const nouveau: ClassementStocke = {
    maj: maintenant.toISOString(),
    disciplines: { ...(ancien?.disciplines ?? {}) },
    erreurs: {},
    calendrier: ancien?.calendrier ?? [],
    photos: ancien?.photos ?? {},
  };

  // 1) Classement des 5 disciplines
  try {
    const j = await lireWikipedia(API_CLASSEMENT_WIKIPEDIA);
    const lecture = lireClassementBwf(String(j?.parse?.wikitext ?? ""));
    for (const { id } of DISCIPLINES) {
      const nv = lecture.disciplines[id];
      const vieux = ancien?.disciplines?.[id];
      if (!nv) { nouveau.erreurs[id] = lecture.erreurs[id] || "lecture impossible"; rapport.push(`${id} : ${nouveau.erreurs[id]}`); continue; }
      if (vieux && nv.date < vieux.date) continue; // la source est en retard sur ce qu'on a déjà : on garde le plus récent
      // Les points varient lentement d'une semaine à l'autre : un grand saut vient d'une erreur ou d'une modification douteuse
      if (vieux && Math.abs(nv.lignes[0].points - vieux.lignes[0].points) / vieux.lignes[0].points > 0.25) {
        nouveau.erreurs[id] = "variation suspecte des points, ancien classement conservé";
        rapport.push(`${id} : ${nouveau.erreurs[id]}`);
        continue;
      }
      nouveau.disciplines[id] = nv;
    }
  } catch (e) {
    rapport.push("classement : " + (e instanceof Error ? e.message : "erreur"));
  }

  // 2) Calendrier et résultats : de 4 mois en arrière à 10 mois en avant
  const annee = maintenant.getUTCFullYear();
  const annees = maintenant.getUTCMonth() < 2 ? [annee - 1, annee, annee + 1] : [annee, annee + 1];
  const tous: TournoiBwf[] = [];
  for (const a of annees) {
    try {
      const j = await lireWikipedia(apiCalendrier(a));
      if (j?.parse?.wikitext) tous.push(...lireCalendrierBwf(String(j.parse.wikitext), a));
    } catch (e) { rapport.push(`calendrier ${a} : ${e instanceof Error ? e.message : "erreur"}`); }
  }
  const auj = maintenant.toISOString().slice(0, 10);
  const jours = (n: number) => new Date(maintenant.getTime() + n * 86_400_000).toISOString().slice(0, 10);
  const fenetre = tous.filter((t) => t.fin >= jours(-120) && t.debut <= jours(300));
  if (fenetre.filter((t) => t.fin >= auj).length >= 3) {
    nouveau.calendrier = fenetre.map((t) => (t.fin < auj ? t : { ...t, finales: undefined }));
  } else {
    rapport.push("calendrier : trop peu de tournois lus, ancien calendrier conservé");
  }

  // 3) Photos des joueurs du top 3 actuel (les autres photos sont retirées de la liste, pas du stockage)
  const pages = Object.values(nouveau.disciplines).flatMap((dd) => dd!.lignes.flatMap((l) => l.pages));
  nouveau.photos = await copierPhotosClassement(supabaseAdmin, pages, ancien?.photos ?? {});

  const fige = (x?: ClassementStocke) => JSON.stringify(x ? { ...x, maj: undefined } : null);
  return { nouveau, change: fige(nouveau) !== fige(ancien), rapport };
}


const ENVOI_MAX = 70_000_000;
Deno.serve(async (req) => {
  const ip = ipClient(req);
  let action = "";
  let avecIdentite = false; // fetch_public d'un adhérent connecté : jamais servi depuis la mémoire commune
  let avecCode = false;
  const debut = performance.now();
  // 🔒 Rien de légitime ne dépasse cette taille (un fichier de sauvegarde remis fait 50 Mo au plus) : refusé avant d'être lu
  if (Number(req.headers.get("content-length") || 0) > ENVOI_MAX) return avecOrigine(req, json({ ok: false, reason: "Envoi trop lourd." }, 413));
  if (req.method === "POST") {
    try {
      const b = await req.clone().json();
      action = String(b?.action || "").slice(0, 40);
      avecIdentite = !!b?.email;
      avecCode = !!(b?.code || b?.adminCode || b?.oldCode);
    } catch { /* corps invalide */ }
  }
  if (action === "fetch_public") veillerSauvegardePC();
  // ⚡ Site public : même réponse pour tout le monde, recalculée seulement si la base a changé
  if (action === "fetch_public" && !avecIdentite && cachePublic && cachePublic.heure === heureEnCours()) {
    let frais = Date.now() - cachePublic.at < 5_000;
    if (!frais) {
      try {
        const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
        const { data } = await sb.from("saccb_db").select("rev:data->>_rev").eq("id", 1).single();
        if (data && String((data as { rev?: unknown }).rev ?? "") === cachePublic.rev) { cachePublic.at = Date.now(); frais = true; }
      } catch { /* on recalcule */ }
    }
    if (frais) return avecOrigine(req, new Response(cachePublic.corps, { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }));
  }
  let res: Response;
  try {
    res = await traiter(req, action);
  } catch (e) {
    console.error("[serveur]", action, e);
    res = json({ ok: false, reason: "Erreur serveur." }, 500);
  }
  if (res.status >= 500) signalerProbleme(`erreur-${action || "autre"}`, "⚠️ Erreur sur le site", `Une action n'a pas abouti (${action || "appel extérieur"}). Si ça continue, le site a un problème.`);
  if (res.status === 429) {
    let motif = "";
    try { const j = await res.clone().json(); motif = String(j.reason || j.error || "").slice(0, 120); } catch { /* ignore */ }
    noterBlocage(ip, action || req.method, motif);
  }
  if (action === "fetch_public" && res.status === 200) {
    try {
      const corps = await res.clone().text();
      const j = JSON.parse(corps) as { __rev?: unknown; __vue?: unknown };
      const rev = String(j.__rev ?? "");
      // 🔒 On ne garde en mémoire commune QUE la version visiteur (jamais celle d'un adhérent)
      if (rev && j.__vue === "visiteur") cachePublic = { at: Date.now(), rev, corps, heure: heureEnCours() };
    } catch { /* pas de mémoire cette fois */ }
  }
  // en tâche de fond, ne ralentit pas la réponse
  enTacheDeFond(ecrireBlocages());
  if (comptesBloques.size) enTacheDeFond(signalerComptesBloques());
  // 🔒 Un mauvais mot de passe est refusé au bout du même temps, que l'adresse soit inscrite ou non : vérifier un vrai
  // mot de passe prend du temps, et la différence permettait de deviner qui est adhérent.
  if (avecCode && refus.has(res)) {
    const reste = Number(Deno.env.get("REFUS_MS") ?? 600) - (performance.now() - debut);
    if (reste > 0) await sleep(reste);
  }
  return avecOrigine(req, res);
});

async function traiter(req: Request, annoncee: string): Promise<Response> {
  // Pré-vol CORS
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  // 🔕 Lien de désinscription des mails (…/public-api?desabonner=JETON)
  //    POST = « Se désabonner » de Gmail / Yahoo (en un clic, RFC 8058) ; GET = lien ouvert dans un navigateur
  //    → page de confirmation sur saccb.fr (un GET ne désinscrit jamais : les antivirus des messageries ouvrent les liens).
  // 📅 Agenda du club pour le téléphone d'un adhérent (…/public-api?agenda=JETON), lu par l'appli Calendrier
  const jetonAgendaUrl = new URL(req.url).searchParams.get("agenda");
  if (jetonAgendaUrl !== null && (req.method === "GET" || req.method === "HEAD")) {
    const ipA = ipClient(req);
    if (isRateLimited(ipA)) return new Response("Trop de requêtes", { status: 429 });
    const ics = await agendaPourJeton(jetonAgendaUrl.slice(0, 64));
    if (ics === null) return new Response("Lien d'agenda invalide.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    return new Response(req.method === "HEAD" ? null : ics, { status: 200, headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="saccb.ics"', "Cache-Control": "private, max-age=1800" } });
  }

  const jetonUrl = new URL(req.url).searchParams.get("desabonner");
  if (jetonUrl !== null) {
    const ipD = ipClient(req);
    if (req.method === "GET") return Response.redirect(`https://saccb.fr/desabonnement/?t=${encodeURIComponent(jetonUrl.slice(0, 64))}`, 302);
    if (isRateLimited(ipD)) return new Response("Trop de requêtes", { status: 429 });
    const r = await appliquerDesabonnement(jetonUrl, ipD);
    return new Response(r.ok ? "Désinscription enregistrée." : "Lien invalide.", { status: r.ok ? 200 : 400, headers: { ...corsHeaders, "Content-Type": "text/plain; charset=utf-8" } });
  }

  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  // Rate limiting
  const ip = ipClient(req);
  if (!ACTIONS_TOURNOI.has(annoncee) && isRateLimited(ip)) {
    return json({ error: "Trop de requêtes, réessayez dans une minute." }, 429);
  }

  // Client Supabase avec service_role (jamais exposé au frontend)
  const supabaseAdmin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  // 🔒 Lecture / écriture de la base avec protection contre les écritures simultanées.
  // Chaque lecture mémorise la version (_rev) et une copie de la base. Une écriture
  // n'aboutit que si la version n'a pas bougé ; sinon on relit, on fusionne (merge3)
  // nos changements avec ceux de l'autre requête, et on réessaie. Rien n'est écrasé.
  let retour: { action: string; qui: string } | null = null; // 💾 action d'un admin que le Journal peut annuler (choisie plus bas)
  const dbAccess = createDbAccess(supabaseAdmin, async (avant, apres) => { if (retour) await garderRetour(supabaseAdmin, avant, apres, retour.action, retour.qui, ip); });
  const loadDB = dbAccess.loadDB;
  const saveDB = dbAccess.saveDB;
  // 👤 Admins = adhérents : partout où l'on vérifie un adhérent (email + code), le code
  // ADMIN du même email est aussi accepté et renvoie sa fiche adhérent (payée en priorité).
  // Un admin peut ainsi voir les actus réservées, voter, s'inscrire aux tournois, etc.
  // 🔒 Toutes les vérifications de code d'adhérent passent par ici : après 5 codes faux en 15 min,
  // le compte est bloqué 30 min, quelle que soit l'action utilisée (empêche de deviner un code).
  // 👥 Plusieurs personnes avec le même mail et le même mot de passe : c'est celle de la session (body.membreId) qui compte.
  const findMembreOuAdmin = async (membres: Record<string, unknown>[], email: string, code: string, membreId = String(body.membreId || "")): Promise<Record<string, unknown> | undefined> => {
    const e = String(email || "").toLowerCase().trim();
    const verrou = await cleVerrou(dbAccess.snapshot() as Record<string, unknown> | undefined, e, body, code);
    if (!e || isAccountLocked(verrou).locked) return undefined;
    const m = await findMembreByCredentials(membres, email, code, membreId);
    if (m) return m;
    const creds = ((dbAccess.snapshot()?.adminCredentials || []) as { email: string; code: string }[]);
    if (!(await findAdminCredByCredentials(creds, email, code, verrou))) { recordLoginFailure(verrou); return undefined; }
    const same = membres.filter((x) => String(x.email || "").toLowerCase() === e);
    return same.find((x) => String(x.id) === membreId) || same.find((x) => x.ok === true) || same[0];
  };


  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }
  if (body.code || body.adminCode || body.oldCode) await chargerEchecs(); // 🔒 essais ratés vus par les autres exemplaires du serveur

  // ─── WEBHOOK HELLOASSO (notification automatique de paiement) ───
  // HelloAsso envoie un payload avec eventType, pas de champ "action"
  if (body.eventType === "Payment" || body.eventType === "Order") {
    // 🔒 SÉCURITÉ : exiger un secret partagé en query param ou header
    // Configurer côté HelloAsso : URL = https://....functions/v1/public-api?secret=XXX
    // Et côté Supabase : variable d'env HELLOASSO_WEBHOOK_SECRET = XXX
    const expectedSecret = Deno.env.get("HELLOASSO_WEBHOOK_SECRET");
    if (!expectedSecret) {
      console.error("[HelloAsso webhook] HELLOASSO_WEBHOOK_SECRET non configuré — webhook refusé");
      return json({ ok: false, reason: "Webhook non configuré." }, 503);
    }
    const url = new URL(req.url);
    const providedSecret =
      url.searchParams.get("secret") ||
      req.headers.get("x-helloasso-secret") ||
      "";
    if (!constantTimeEqual(String(providedSecret || ""), expectedSecret)) {
      console.warn("[HelloAsso webhook] Secret invalide depuis IP", ip);
      return json({ ok: false, reason: "Non autorisé." }, 401);
    }

    // Extraire l'email du payeur
    const paymentData = body.data as Record<string, unknown> | undefined;
    const payer = paymentData?.payer as Record<string, unknown> | undefined;
    const payerEmail = String(payer?.email || "").toLowerCase().trim();

    if (!payerEmail) {
      return json({ ok: false, reason: "No payer email" }, 400);
    }

    // Pour les paiements, vérifier que le statut est "Authorized"
    if (body.eventType === "Payment") {
      const state = paymentData?.state as string;
      if (state !== "Authorized") {
        // Ignorer les remboursements, échecs, etc.
        return json({ ok: true, ignored: true });
      }
    }

    // Lire la BDD
    const { data, error } = await loadDB();

    if (error || !data) return json({ ok: false }, 500);

    const currentData = data.data as Record<string, unknown>;
    const membres = (currentData.membres || []) as Record<string, unknown>[];

    // 👕 Paiement de la campagne T-SHIRTS (et pas d'une adhésion) ?
    // HelloAsso envoie toutes les campagnes de l'asso au même webhook : on reconnaît la
    // campagne t-shirts grâce au lien enregistré dans l'admin (dernier segment = formSlug).
    const order = paymentData?.order as Record<string, unknown> | undefined;
    const recu = Number(body.eventType === "Payment" ? paymentData?.amount : (paymentData?.amount as Record<string, unknown> | undefined)?.total) / 100;
    const montant = Number.isFinite(recu) && recu > 0 ? `${String(recu).replace(".", ",")} €` : "un paiement";
    const formSlug = String(paymentData?.formSlug || order?.formSlug || "").toLowerCase();
    const tshirtSlug = tshirtSlugOf(currentData.tshirtPaymentUrl);
    if (formSlug && tshirtSlug && formSlug === tshirtSlug) {
      const orders = (currentData.tshirtOrders || []) as Record<string, unknown>[];
      // HelloAsso prévient deux fois du même achat (Order puis Payment) : le 2e message ne doit pas valider un autre t-shirt
      const refAchat = String((body.eventType === "Order" ? paymentData?.id : order?.id) || "");
      if (refAchat && orders.some((o) => o.paiementRef === refAchat)) return json({ ok: true, tshirt: true, matched: 0, dejaVu: true });
      const norm = (s: unknown) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
      const nomPayeur = `${norm(payer?.firstName)} ${norm(payer?.lastName)}`;
      const participants = new Set(((paymentData?.items || order?.items || []) as Record<string, unknown>[]).map((it) => { const u = it.user as Record<string, unknown> | undefined; return `${norm(u?.firstName)} ${norm(u?.lastName)}`; }));
      const nomCommande = (o: Record<string, unknown>) => `${norm(o.prenom)} ${norm(o.nom)}`;
      const membresDuPayeur = new Set(membres.filter((m) => String(m.email || "").toLowerCase() === payerEmail).map((m) => String(m.id)));
      const duPayeur = orders.filter((o) => membresDuPayeur.has(String(o.membreId)));
      let aMarquer = duPayeur.filter((o) => o.paid !== true);
      // 👥 Plusieurs commandes sur la même adresse, mais pas assez d'argent pour toutes : seulement celle(s) au nom indiqué
      const prixTshirt = Number(currentData.tshirtPrice) || 0;
      if (aMarquer.length > 1 && prixTshirt > 0 && Number.isFinite(recu) && recu > 0 && recu + 0.01 < prixTshirt * aMarquer.length) {
        const couverts = Math.floor((recu + 0.01) / prixTshirt);
        const enAttente = aMarquer;
        aMarquer = [enAttente.filter((o) => participants.has(nomCommande(o))), enAttente.filter((o) => nomCommande(o) === nomPayeur)].find((l) => l.length > 0 && l.length === couverts) || [];
        if (aMarquer.length === 0) {
          signalerProbleme(`tshirt-${payerEmail}`, "💳 T-shirt payé : pour qui ?", `HelloAsso a reçu ${montant} de ${payerEmail}, mais il y a ${enAttente.length} commandes à cette adresse : ${enAttente.map((o) => `${o.prenom || ""} ${o.nom || ""}`.trim()).join(", ")}. Marque « payé » la bonne personne dans l'admin.`, { heures: 72, vers: versAdmin("admin-tshirts") });
          return json({ ok: true, tshirt: true, matched: 0 });
        }
      }
      if (aMarquer.length === 0) {
        // Repli : payé avec une autre adresse → on compare les nom/prénom des participants HelloAsso
        const memesNoms = orders.filter((o) => participants.has(nomCommande(o)) || nomCommande(o) === nomPayeur);
        aMarquer = memesNoms.filter((o) => o.paid !== true);
        // (HelloAsso prévient deux fois : une commande déjà marquée payée est normale)
        if (duPayeur.length === 0 && memesNoms.length === 0) signalerProbleme(`tshirt-${payerEmail}`, "💳 T-shirt payé sans commande", `HelloAsso a reçu ${montant} de ${payerEmail} pour un t-shirt, mais cette personne n'a pas de commande sur le site.`, { heures: 72, vers: versAdmin("admin-tshirts") });
      }
      if (aMarquer.length === 0) {
        console.warn("[HelloAsso webhook] paiement t-shirt sans commande à marquer");
        return json({ ok: true, tshirt: true, matched: 0 });
      }
      for (const o of aMarquer) { o.paid = true; o.paidAt = new Date().toISOString(); o.paidVia = "helloasso"; if (refAchat) o.paiementRef = refAchat; }
      await saveDB(currentData);
      const brevoKeyT = Deno.env.get("BREVO_API_KEY");
      alerterProprietaire(currentData, "tshirts", "👕 T-shirt payé", `${aMarquer.map((o) => `${o.prenom || ""} ${o.nom || ""}`.trim()).join(", ")} : ${montant} par HelloAsso.`, `tshirt-${aMarquer[0].id}`, versAdmin("admin-tshirts", aMarquer[0].id));
      if (brevoKeyT) for (const o of aMarquer) await sendTshirtPaidMail(brevoKeyT, payerEmail, o, currentData);
      return json({ ok: true, tshirt: true, matched: aMarquer.length });
    }

    // 💳 Payé, mais personne n'a cette adresse dans la liste des adhérents
    if (!membres.some((m) => String(m.email || "").toLowerCase() === payerEmail)) {
      const siennes = demandesInscription(currentData).filter((x) => String(x.email || "").toLowerCase() === payerEmail);
      if (siennes.length > 0) {
        // Sa demande attend encore la réponse du bureau : le paiement est noté dessus, et comptera quand elle sera acceptée
        if (siennes.some((x) => !x.paiement)) {
          for (const x of siennes) x.paiement ??= { le: new Date().toISOString(), ...(Number.isFinite(recu) ? { montant: recu } : {}) };
          await saveDB(currentData);
          alerterAdmins(currentData, "membres", "💳 Demande d'inscription déjà payée", `${siennes.map((x) => x.nom).join(", ")} : ${montant} par HelloAsso. Il ne manque que ta réponse.`, `demande-${siennes[0].id}`, versAdmin("admin-membres", siennes[0].id));
        }
      } else {
        signalerProbleme(`paiement-${payerEmail}`, "💳 Paiement sans adhérent", `HelloAsso a reçu ${montant} de ${payerEmail}, mais aucun adhérent n'a cette adresse. Retrouve la personne et valide-la à la main dans l'admin.`, { heures: 72, vers: versAdmin("admin-membres") });
      }
      return json({ ok: true, matched: false });
    }

    // Chercher le membre par email
    let found = false;
    const valides: Record<string, unknown>[] = [];
    for (const m of membres) {
      if (String(m.email || "").toLowerCase() === payerEmail && !m.ok) {
        m.ok = true;
        m.paymentDate = new Date().toISOString();
        m.paymentMethod = "online";
        // 💶 Tarif remisé accepté : le montant payé est noté tout de suite (compta, reçu)
        if (remiseSaison(currentData, m)?.statut === "acceptee" && typeof m.montantPaye !== "number") m.montantPaye = prixRemise(currentData);
        found = true;
        valides.push(m);
        // Pas de break : on marque TOUS les membres avec cet email (inscriptions groupées)
      }
    }
    // 🔒 Contrôle du paiement : montant payé et formulaire HelloAsso. L'adhésion est quand même validée
    // (on ne bloque pas un adhérent), mais l'admin voit une alerte s'il manque de l'argent ou si le
    // paiement vient d'un autre formulaire (don, autre campagne, lien étudiant utilisé par un adulte…).
    if (valides.length > 0) {
      const attendu = valides.reduce((s, m) => s + prixAdhesion(currentData, m), 0);
      const urls = (((currentData.clubConfig || {}) as Record<string, unknown>).helloassoUrls || {}) as Record<string, unknown>;
      const slugsAdhesion = new Set(["tarif-adulte", "tarif-adulte-1", "tarif-etudiant",
        ...["adulte", "etudiant", "mixte", "remise"].map((k) => tshirtSlugOf(urls[k])).filter(Boolean)]);
      const montantFaible = Number.isFinite(recu) && recu > 0 && recu + 0.01 < attendu;
      const formulaireInconnu = !!formSlug && !slugsAdhesion.has(formSlug);
      if (montantFaible || formulaireInconnu) {
        for (const m of valides) {
          m.paiementAlerte = { le: new Date().toISOString(), ...(Number.isFinite(recu) ? { recu } : {}), attendu, ...(formSlug ? { formulaire: formSlug } : {}), motif: montantFaible ? "montant" : "formulaire" };
        }
        console.warn("[HelloAsso webhook] paiement à vérifier", payerEmail, { recu, attendu, formSlug });
      }
      const qui = valides.map((m) => m.nom).join(", ");
      if (montantFaible || formulaireInconnu) alerterProprietaire(currentData, "problemes", "⚠️ Paiement à vérifier", `${qui} : ${montant} reçus, ${attendu} € attendus${formulaireInconnu ? ` (formulaire « ${formSlug} »)` : ""}.`, `paiement-${valides[0].id}`, versAdmin("admin-membres", valides[0].id));
      else alerterProprietaire(currentData, "adherents", "💳 Cotisation payée", `${qui} : ${montant} par HelloAsso.`, `paiement-${valides[0].id}`, versAdmin("admin-membres", valides[0].id));
      if (valides.length === 1 && Number.isFinite(recu) && recu > 0 && typeof valides[0].montantPaye !== "number" && montantFaible) valides[0].montantPaye = recu;
    }

    if (found) {
      currentData.membres = membres;
      await saveDB(currentData);

      // Email de confirmation (fire and forget)
      const paidMembre = membres.find((m) => String(m.email || "").toLowerCase() === payerEmail);
      const brevoKey = Deno.env.get("BREVO_API_KEY");
      if (brevoKey && paidMembre) {
        const prix = prixAdhesion(currentData, paidMembre);
        const membreCode = String(paidMembre.code || "");
        await sendBrevo(brevoKey, {
            from: "SACCB <contact@saccb.fr>",
            to: [String(paidMembre.email)],
            subject: "🏸 Votre paiement est bien reçu, bienvenue au SACCB",
            html: `
              <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
                <div style="background: #1e3a5f; padding: 24px; border-radius: 12px 12px 0 0; display: flex; align-items: center;">
                  <img src="https://saccb.fr/logo.png" alt="SACCB" width="56" height="56" style="background: white; border-radius: 12px; padding: 4px; display: block; margin-right: 16px;" />
                  <div>
                    <h1 style="color: white; margin: 0; font-size: 24px;">SACCB</h1>
                    <p style="color: rgba(255,255,255,0.7); margin: 4px 0 0;">Sainte-Adresse Club Compétition Badminton</p>
                  </div>
                </div>
                <div style="background: #f8fafc; padding: 24px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0;">
                  <h2 style="color: #16a34a; margin-top: 0;">✅ Paiement confirmé !</h2>
                  <p style="color: #475569;">Bonjour <strong>${paidMembre.nom}</strong>,</p>
                  <p style="color: #475569;">Votre paiement a bien été reçu. Votre adhésion au SACCB pour la saison ${currentData.y1}–${currentData.y2} est désormais <strong>validée</strong>.</p>
                  <div style="background: white; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 16px 0;">
                    <p style="margin: 0 0 8px; color: #64748b; font-size: 13px;">RÉCAPITULATIF</p>
                    <p style="margin: 4px 0; color: #1e293b;"><strong>Nom :</strong> ${paidMembre.nom}</p>
                    <p style="margin: 4px 0; color: #1e293b;"><strong>Type :</strong> ${paidMembre.type}</p>
                    <p style="margin: 4px 0; color: #1e293b;"><strong>Montant réglé :</strong> ${prix}€</p>
                  </div>
                  <div style="background: #fef3c7; border: 1px solid #fde68a; border-radius: 8px; padding: 16px; margin: 16px 0;">
                    <p style="margin: 0 0 6px; color: #92400e; font-size: 13px; font-weight: bold;">🔑 Connexion à votre espace adhérent</p>
                    <p style="margin: 0; color: #92400e; font-size: 13px;">Utilisez le code personnel que vous avez choisi à l'inscription pour vous connecter sur saccb.fr. Si vous l'avez oublié, cliquez sur « Code oublié ? » sur la page de connexion.</p>
                  </div>

                  <!-- ✨ Bloc "Tout ce que vous pouvez faire sur le site" -->
                  <div style="background: linear-gradient(135deg, #eff6ff 0%, #ecfdf5 100%); border: 1px solid #bfdbfe; border-radius: 12px; padding: 20px; margin: 20px 0;">
                    <h3 style="margin: 0 0 14px; color: #1e3a5f; font-size: 16px;">✨ Ce que vous pouvez faire sur le site</h3>
                    <table cellpadding="0" cellspacing="0" border="0" width="100%" style="font-size: 13px; color: #334155;">
                      <tr><td style="padding: 6px 0; vertical-align: top; width: 30px;">🏸</td><td style="padding: 6px 0;"><strong>Vous inscrire aux tournois</strong> en quelques clics avec votre binôme</td></tr>
                      <tr><td style="padding: 6px 0; vertical-align: top;">📊</td><td style="padding: 6px 0;"><strong>Voir vos statistiques perso</strong> : participations, podiums, équipiers</td></tr>
                      <tr><td style="padding: 6px 0; vertical-align: top;">🏆</td><td style="padding: 6px 0;"><strong>Consulter le classement des binômes</strong> et l'historique des tournois passés</td></tr>
                      <tr><td style="padding: 6px 0; vertical-align: top;">📅</td><td style="padding: 6px 0;"><strong>Ajouter les tournois</strong> à votre agenda (Google Calendar, iPhone, Outlook)</td></tr>
                      <tr><td style="padding: 6px 0; vertical-align: top;">📋</td><td style="padding: 6px 0;"><strong>Lire les comptes-rendus</strong> des réunions et AG (saison actuelle + années précédentes)</td></tr>
                      <tr><td style="padding: 6px 0; vertical-align: top;">📊</td><td style="padding: 6px 0;"><strong>Voter aux sondages</strong> du bureau et participer aux décisions de l'association</td></tr>
                      <tr><td style="padding: 6px 0; vertical-align: top;">💡</td><td style="padding: 6px 0;"><strong>Proposer vos questions et idées</strong> pour préparer la prochaine assemblée générale</td></tr>
                      <tr><td style="padding: 6px 0; vertical-align: top;">📝</td><td style="padding: 6px 0;"><strong>Générer votre procuration AG</strong> en 1 clic si vous ne pouvez pas être présent(e)</td></tr>
                      <tr><td style="padding: 6px 0; vertical-align: top;">🔑</td><td style="padding: 6px 0;"><strong>Modifier votre code personnel</strong> à tout moment</td></tr>
                      <tr><td style="padding: 6px 0; vertical-align: top;">📱</td><td style="padding: 6px 0;"><strong>Installer le site comme une app</strong> sur votre téléphone — voir le bloc ci-dessous 👇</td></tr>
                    </table>
                  </div>

                  <!-- 📱 Installer l'app sur téléphone -->
                  <div style="background: #faf5ff; border: 1px solid #e9d5ff; border-radius: 12px; padding: 20px; margin: 20px 0;">
                    <h3 style="margin: 0 0 12px; color: #6b21a8; font-size: 16px;">📱 Installer SACCB sur votre téléphone</h3>
                    <p style="margin: 0 0 14px; color: #475569; font-size: 13px;">Comme une vraie app : icône sur l'écran d'accueil, ouverture en plein écran, et toujours à jour automatiquement.</p>

                    <!-- iPhone -->
                    <div style="background: white; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; margin-bottom: 10px;">
                      <p style="margin: 0 0 8px; color: #1e3a5f; font-size: 14px; font-weight: bold;">🍎 iPhone (Safari)</p>
                      <ol style="margin: 0; padding-left: 20px; color: #475569; font-size: 13px; line-height: 1.7;">
                        <li>Ouvrez <strong>saccb.fr</strong> dans <strong>Safari</strong> (pas Chrome)</li>
                        <li>Appuyez sur le bouton <strong>Partager</strong> (carré avec flèche ↑) en bas de l'écran</li>
                        <li>Faites défiler et touchez <strong>"Sur l'écran d'accueil"</strong></li>
                        <li>Touchez <strong>"Ajouter"</strong> en haut à droite ✅</li>
                      </ol>
                    </div>

                    <!-- Android -->
                    <div style="background: white; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px;">
                      <p style="margin: 0 0 8px; color: #1e3a5f; font-size: 14px; font-weight: bold;">🤖 Android (Chrome)</p>
                      <ol style="margin: 0; padding-left: 20px; color: #475569; font-size: 13px; line-height: 1.7;">
                        <li>Ouvrez <strong>saccb.fr</strong> dans <strong>Chrome</strong></li>
                        <li>Appuyez sur le menu <strong>⋮</strong> (3 points) en haut à droite</li>
                        <li>Touchez <strong>"Installer l'application"</strong> ou <strong>"Ajouter à l'écran d'accueil"</strong></li>
                        <li>Confirmez ✅</li>
                      </ol>
                    </div>
                  </div>

                  ${currentData.whatsappLink ? `
                  <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 16px; margin-top: 16px;">
                    <p style="margin: 0 0 10px; color: #166534; font-size: 14px;">📱 Rejoignez aussi le groupe WhatsApp de l'association :</p>
                    <a href="${currentData.whatsappLink}" style="display: inline-flex; align-items: center; gap: 8px; background: #25D366; color: white; padding: 10px 20px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 14px;">
                      💬 Rejoindre le groupe WhatsApp
                    </a>
                  </div>
                  ` : ""}

                  <div style="text-align: center; margin: 24px 0 16px;">
                    <a href="https://saccb.fr/?member=1" style="display: inline-block; background: #1e3a5f; color: white; padding: 14px 32px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 15px;">
                      🚀 Accéder à mon espace adhérent →
                    </a>
                  </div>
                  <table cellpadding="0" cellspacing="0" border="0" style="margin-top: 28px; border-top: 1px solid #e2e8f0; padding-top: 18px; width: 100%;">
                    <tr><td>
                      <p style="margin: 0; color: #1e3a5f; font-size: 14px; font-weight: 600;">À très bientôt sur les terrains !</p>
                      <p style="margin: 4px 0 14px; color: #64748b; font-size: 13px;">Le bureau vous souhaite une excellente journée 🏸</p>
                      <p style="margin: 0 0 2px; color: #1e293b; font-size: 13px; font-weight: 600;">Hernan Camara <span style="color: #64748b; font-weight: 400;">· Président</span></p>
                      <p style="margin: 0 0 14px; color: #64748b; font-size: 12px; font-style: italic;">&amp; toute l'équipe du SACCB</p>
                      <table cellpadding="0" cellspacing="0" border="0"><tr>
                        <td style="vertical-align: middle; padding-right: 12px;"><img src="https://saccb.fr/logo.png" alt="SACCB" width="44" height="44" style="display: block; border-radius: 8px;" /></td>
                        <td style="vertical-align: middle;">
                          <p style="margin: 0; color: #1e3a5f; font-weight: 700; font-size: 13px;">SACCB</p>
                          <p style="margin: 0; color: #64748b; font-size: 11px;">Sainte-Adresse Club Compétition Badminton</p>
                          <p style="margin: 4px 0 0; color: #94a3b8; font-size: 11px;"><a href="mailto:contact@saccb.fr" style="color: #1e3a5f; text-decoration: none;">contact@saccb.fr</a> &middot; <a href="https://saccb.fr" style="color: #1e3a5f; text-decoration: none;">saccb.fr</a></p>
                        </td>
                      </tr></table>
                    </td></tr>
                  </table>
                </div>
              </div>
            `,
          }).catch(() => {});
      }

      // Sync Google Sheets
      const sheetsWebhook = Deno.env.get("SHEETS_WEBHOOK");
      if (sheetsWebhook) {
        fetch(sheetsWebhook, {
          method: "POST",
          body: JSON.stringify(pourSheets(currentData)),
        }).catch(() => {});
      }
    }

    // Toujours retourner 200 pour que HelloAsso ne re-tente pas
    return json({ ok: true, matched: found });
  }

  // ─── WEBHOOK BREVO INBOUND PARSING (réceptions des réponses email) ───
  // Brevo envoie un POST avec un tableau `items` contenant les emails reçus
  // sur l'adresse configurée (ex: replies@inbox.saccb.fr). On vérifie un secret
  // partagé puis on enregistre chaque mail comme un ContactMessage avec
  // source: "email_reply", visible dans l'admin "Messages reçus".
  if (Array.isArray(body.items) && body.items.length > 0 && body.items[0]?.From) {
    const expectedSecret = Deno.env.get("BREVO_INBOUND_SECRET");
    if (!expectedSecret) {
      console.error("[Brevo Inbound] BREVO_INBOUND_SECRET non configuré — webhook refusé");
      return json({ ok: false, reason: "Webhook non configuré." }, 503);
    }
    const url = new URL(req.url);
    const providedSecret =
      url.searchParams.get("secret") ||
      req.headers.get("x-brevo-inbound-secret") ||
      "";
    if (!constantTimeEqual(String(providedSecret || ""), expectedSecret)) {
      console.warn("[Brevo Inbound] Secret invalide depuis IP", ip);
      return json({ ok: false, reason: "Non autorisé." }, 401);
    }

    // 📥 Lecture de la DB courante
    const { data: dbRow, error: dbErr } = await loadDB();
    if (dbErr || !dbRow) return json({ ok: false, reason: "Erreur DB" }, 500);
    const dbCurrent = dbRow.data as Record<string, unknown>;
    const messages = ((dbCurrent.contactMessages || []) as Record<string, unknown>[]);

    let processed = 0;
    for (const item of body.items as Record<string, unknown>[]) {
      try {
        const fromObj = item.From as Record<string, unknown> | undefined;
        const fromName = String(fromObj?.Name || "").trim();
        const fromEmail = String(fromObj?.Address || "").toLowerCase().trim();
        if (!fromEmail) continue;
        const subject = String(item.Subject || "").trim().slice(0, 200);
        // Corps du mail : on prend en priorité le texte simple, sinon le markdown extrait
        const rawText = String(
          item.ExtractedMarkdownMessage ||
          item.RawTextBody ||
          item.PlainText ||
          ""
        ).trim();
        if (!rawText) continue;
        // Nettoyage léger : on coupe au-dessus du séparateur de citation classique
        // pour ne garder QUE le nouveau contenu de la réponse, pas le mail original.
        const cleaned = rawText
          .split(/\n-{2,}\s*\nLe .+ a écrit\s?:/)[0]
          .split(/\nOn .+ wrote:/)[0]
          .split(/\n>{1,}/)[0]
          .trim()
          .slice(0, 5000);
        // Thread key : in-reply-to ou message-id du mail original
        const threadKey = String(item.InReplyTo || item["In-Reply-To"] || item.MessageId || "").slice(0, 200);
        messages.push({
          id: `email-${Date.now()}-${processed}`,
          name: fromName || fromEmail.split("@")[0],
          email: fromEmail,
          message: cleaned,
          subject,
          threadKey,
          source: "email_reply",
          createdAt: new Date().toISOString(),
        });
        processed++;
      } catch (err) {
        console.warn("[Brevo Inbound] Item ignoré :", err);
      }
    }

    if (processed > 0) {
      // Trim à 200 messages max (rolling window)
      const trimmed = messages.length > 200 ? messages.slice(messages.length - 200) : messages;
      dbCurrent.contactMessages = trimmed;
      const { error: errInbound } = await saveDB(dbCurrent);
      if (!errInbound) {
        const dernier = messages[messages.length - 1];
        alerterAdmins(dbCurrent, "emailing", processed > 1 ? `✉️ ${processed} nouveaux messages reçus` : "✉️ Nouveau message reçu",
          `${String(dernier?.name || "")} : ${String(dernier?.subject || dernier?.message || "")}`, "message", versAdmin("admin-messages", dernier?.id)); // 🔔
      }
    }

    return json({ ok: true, processed });
  }

  const action = body.action as string;

  // 🕵️ Journal du propriétaire : tout ce que font les admins y est noté, et leurs modifications peuvent être annulées
  const quiAdmin = sanitize(String(body.adminEmail || body.email || "")).toLowerCase();
  // (liste « me prévenir » : l'adresse est promise effacée dès que le mail est parti, donc pas de copie d'avant)
  if (ACTIONS_ANNULABLES.has(action) && !(action === "admin_prevenir_reouverture" && body.op !== "retirer")) retour = { action, qui: quiAdmin };
  const noter = (d: Record<string, unknown>, ...lignes: string[]) => { d.adminJournal = noterJournal(d.adminJournal, quiAdmin, ip, lignes); };
  const mailAuJournal = (e: EntreeHistorique) => logEmailToHistory(supabaseAdmin, { ...e, journal: { qui: quiAdmin, ip } });

  // ─── ACTION: Track view (analytics ultra-léger, sans cookie, anonyme) ───
  if (action === "track_view") {
    const rawPath = String(body.path || "/").slice(0, 100);
    const path = rawPath.split("?")[0].split("#")[0] || "/";
    const refRaw = String(body.referrer || "").slice(0, 200);
    const ua = String(req.headers.get("user-agent") || "").toLowerCase();
    const device = /mobile|android|iphone|ipad/i.test(ua) ? "mobile" : /tablet/i.test(ua) ? "tablet" : "desktop";
    let ref = "direct";
    if (refRaw && refRaw !== "null") {
      try {
        const u = new URL(refRaw);
        ref = u.hostname.replace(/^www\./, "");
        if (ref.includes("saccb.fr")) ref = "interne";
      } catch { ref = "direct"; }
    }
    const today = new Date().toISOString().slice(0, 10);
    try {
      const { data } = await loadDB();
      if (!data) return json({ ok: true });
      const d = data.data as Record<string, unknown>;
      const list = ((d.analyticsDaily || []) as Record<string, unknown>[]);
      let entry = list.find((e) => e.date === today) as undefined | {
        date: string; views: number; paths: Record<string, number>; refs: Record<string, number>; devices: Record<string, number>;
      };
      if (!entry) {
        entry = { date: today, views: 0, paths: {}, refs: {}, devices: {} };
        list.push(entry);
      }
      entry.views = (entry.views || 0) + 1;
      entry.paths = entry.paths || {};
      // 🔒 Plafonds : un robot ne peut pas remplir la base de pages ou de sites inventés
      const pageOk = /^\/[a-z0-9\/_-]{0,40}$/i.test(path);
      const cle = pageOk && (entry.paths[path] !== undefined || Object.keys(entry.paths).length < 60) ? path : "autre";
      entry.paths[cle] = (entry.paths[cle] || 0) + 1;
      entry.refs = entry.refs || {};
      const refCle = /^[a-z0-9.-]{1,60}$/i.test(ref) && (entry.refs[ref] !== undefined || Object.keys(entry.refs).length < 40) ? ref : "autre";
      entry.refs[refCle] = (entry.refs[refCle] || 0) + 1;
      entry.devices = entry.devices || {};
      entry.devices[device] = (entry.devices[device] || 0) + 1;
      const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - 90);
      const cutoffStr = cutoff.toISOString().slice(0, 10);
      d.analyticsDaily = list.filter((e) => String(e.date) >= cutoffStr);
      await saveDB(d);
    } catch (_e) {}
    return json({ ok: true });
  }

  // ─── ACTION: Récupérer les données publiques ───
  if (action === "fetch_public") {
    const { data, error } = await loadDB();

    if (error || !data) return json({ error: "DB error" }, 500);

    const d = data.data as Record<string, unknown>;

    // On ne renvoie JAMAIS les données sensibles (emails, tels, factures)
    // 🔒 Pour les sondages : on retire les votes individuels (juste les compteurs côté client)
    // 🔒 Pour les questions AG : on retire les noms si anonyme
    const polls = ((d.polls as Record<string, unknown>[] | undefined) ?? []).map((p) => ({
      ...p,
      // Renvoyer juste l'agrégat des votes (compteurs par option) — pas les membreId
      voteCounts: ((p.votes as { optionIdx: number }[]) ?? []).reduce((acc: Record<number, number>, v) => {
        acc[v.optionIdx] = (acc[v.optionIdx] || 0) + 1;
        return acc;
      }, {}),
      totalVotes: ((p.votes as unknown[]) ?? []).length,
      votes: undefined, // ne pas exposer les votes individuels
    }));
    const agItems = ((d.agItems as Record<string, unknown>[] | undefined) ?? []).map((q) => ({
      ...q,
      authorMembreId: null, // 🔒 identifiant d'adhérent jamais public (seul le nom est affiché)
      authorNom: q.anonymous ? null : q.authorNom,
    }));

    // 🔒 Ce que le site n'affiche qu'aux adhérents connectés (noms des binômes, covoiturages avec
    // lieu et téléphone, sondages, questions AG, comptes-rendus) n'est envoyé qu'à eux.
    // Le visiteur reçoit seulement des nombres (places prises, « réservé aux adhérents »).
    // Adhérent reconnu = même vérification que check_session (jeton de session)
    // ET adhésion de la saison validée (un ancien adhérent qui n'a pas renouvelé = visiteur),
    // ou admin avec son code. Mode présentation : le bureau a choisi de tout montrer.
    const emailLecteur = sanitize(String(body.email || "")).toLowerCase();
    let adherent = d.presentationMode === true;
    let moi: Record<string, unknown> | undefined;
    if (!adherent && emailLecteur) {
      const lecteur = await membreDeSession((d.membres || []) as Record<string, unknown>[], body);
      moi = lecteur?.membre;
      adherent = lecteur?.membre.ok === true;
      const codeLecteur = sanitize(String(body.code || ""));
      if (!adherent && codeLecteur && await appareilReconnu(d, emailLecteur, body)) {
        adherent = !!(await findAdminCredByCredentials((d.adminCredentials || []) as { email: string; code: string }[], emailLecteur, codeLecteur));
      }
    }
    const rapportsVisibles = (l: unknown) => ((Array.isArray(l) ? l : []) as Record<string, unknown>[]).filter((r) => r.visible !== false);
    const inscritsVus = (l: unknown) => ((Array.isArray(l) ? l : []) as Record<string, unknown>[])
      .map((i) => adherent ? i : { id: i.id, tournoiId: i.tournoiId }); // visiteur : juste de quoi compter les places
    // Saisons archivées : jamais la comptabilité (factures), ni les anciens sondages / questions AG
    const archives = ((d.archives as Record<string, unknown>[] | undefined) ?? []).map((a) => ({
      y1: a.y1, y2: a.y2, membresCount: a.membresCount,
      config_tournois: Array.isArray(a.config_tournois) ? a.config_tournois : [],
      inscrits_tournoi: inscritsVus(a.inscrits_tournoi),
      ...(adherent ? { reunionReports: rapportsVisibles(a.reunionReports) } : {}),
    }));
    const reunionReports = rapportsVisibles(d.reunionReports);

    return json({
      __rev: String(d._rev ?? ""),
      __vue: adherent ? "adherent" : moi ? "inscrit" : "visiteur", // (« visiteur » seul est gardé en mémoire commune)
      // Visiteur : nombre d'éléments réservés (affiche « Espace réservé aux adhérents »)
      nbEngagementReserve: adherent ? undefined : polls.length + agItems.length + reunionReports.length,
      insc_open: d.insc_open ?? true,
      validationInscriptions: d.validationInscriptions !== false, // 🚪 les nouveaux attendent la réponse du bureau
      y1: d.y1 ?? 2024,
      y2: d.y2 ?? 2025,
      quota: d.quota ?? 65,
      config_tournois: d.config_tournois ?? [],
      inscrits_tournoi: inscritsVus(d.inscrits_tournoi),
      // 🤝 Partenaires et liste d'attente : adhérents à jour seulement (contacts personnels : jamais en mode présentation)
      ...(adherent && d.presentationMode !== true ? listesPartenaires(d, moi) : {}),
      actualites: ((d.actualites as Record<string,unknown>[] | undefined) ?? []).filter((a: Record<string,unknown>) => !a.private && a.masquee !== true).map(actuSansPersonnes),
      // Nombre d'actus réservées aux adhérents (le contenu n'est envoyé qu'aux personnes connectées)
      actualitesReservees: ((d.actualites as Record<string,unknown>[] | undefined) ?? []).filter((a: Record<string,unknown>) => a.private === true && a.masquee !== true).length,
      archives,
      // 🔒 Le lien WhatsApp n'est plus public : seulement un indicateur. Le lien est
      // donné aux adhérents payés via check_session.
      whatsappEnabled: !!d.whatsappLink,
      membresCount: ((d.membres as unknown[]) || []).length,
      // 🔒 Les noms des adhérents ne sont plus publics : envoyés aux adhérents connectés (check_session)
      polls: adherent ? polls : [],
      agItems: adherent ? agItems : [],
      reunionReports: adherent ? reunionReports : [],
      // 🏸 Sondage de la semaine : réservé aux personnes connectées (demande du bureau le 2026-12-29), les noms seulement aux adhérents à jour.
      // Visiteur : rien, l'accueil garde les horaires. Mode présentation : les nombres, jamais les noms.
      sondageSemaine: adherent || moi ? vueSondage(d, moi, adherent && d.presentationMode !== true) : null,
      // 🏛️ Assemblée générale à venir : seulement à ceux qui sont convoqués, une fois connectés
      assemblees: moi && d.presentationMode !== true ? vueAssemblees(d, moi) : [],
      // Migration douce : si engagementOpen=true (ancien format), équivaut aux 2 toggles
      pollsOpen: d.pollsOpen === true || d.engagementOpen === true,
      agOpen: d.agOpen === true || d.engagementOpen === true,
      reportsOpen: d.reportsOpen === true || (d.reportsOpen === undefined && (d.pollsOpen === true || d.engagementOpen === true)),
      clubRules: d.clubRules ?? "",
      clubRulesPdfUrl: d.clubRulesPdfUrl ?? null,
      clubRulesPdfName: d.clubRulesPdfName ?? null,
      bureauMembers: d.bureauMembers ?? [],
      presidentName: d.presidentName ?? null,
      presentationMode: d.presentationMode === true,
      maintenanceMode: d.maintenanceMode === true,
      sectionsVisible: d.sectionsVisible ?? {},
      classementBwf: d.classementBwf ?? null, // 🏸 classement mondial + calendrier (relevés par cron_classement_bwf)
      clubConfig: d.clubConfig ?? {},
      tshirtOpen: tshirtOuvert(d), // tient compte de la date limite
      tshirtDateLimite: tshirtDateLimiteOf(d),
      tshirtPrice: typeof d.tshirtPrice === "number" ? d.tshirtPrice : null,
      emailSignature: typeof d.emailSignature === "string" ? d.emailSignature : "",
      // 🏆 URL de l'appli Smash (mini-tournois entraînement). Exposée côté
      // public pour que le bouton « Mini-tournoi entre nous » s'affiche dans
      // Mon espace dès que l'admin l'a renseignée.
      smashUrl: typeof d.smashUrl === "string" ? d.smashUrl : null,
      officialDocsOpen: d.officialDocsOpen === true,
      officialDocs: (adherent || moi) && Array.isArray(d.officialDocs) ? d.officialDocs : [], // montrés dans « Mon espace » seulement
      faqOpen: d.faqOpen === true,
      faqItems: questionsAide(d), // ❓ celles du bureau, sinon celles du site (faqOrigine.ts)
    });
  }

  // ❓ ADHÉRENT pose une nouvelle question pour la FAQ (en attente de réponse admin)
  // 🚪 [MEMBRE] Toggle "je ne renouvelle pas cette saison"
  // Le membre ne recevra plus les rappels de cotisation pour la saison
  // actuelle. À la saison suivante, la valeur ne matche plus → les rappels reprennent.
  if (action === "member_toggle_renewal_skip") {
    const email = sanitize(String(body.email || "")).toLowerCase();
    const code = sanitize(String(body.code || ""));
    const membreId = String(body.membreId || "");
    const skip = body.skip === true;
    if (!email || !code || !membreId) return json({ ok: false, reason: "Paramètres manquants." }, 400);

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const membres = (d.membres || []) as Record<string, unknown>[];
    const membre = await findMembreOuAdmin(membres, email, code);
    if (!membre || String(membre.id) !== membreId) return json({ ok: false, reason: "Session invalide." }, 403);

    const idx = membres.findIndex((m) => m.id === membreId);
    if (idx === -1) return json({ ok: false, reason: "Adhérent introuvable." }, 404);

    const currentSeasonKey = `${d.y1}-${d.y2}`;
    if (skip) {
      membres[idx] = { ...membres[idx], renewalSkippedFor: currentSeasonKey };
      alerterProprietaire(d, "adherents", "🚪 Ne renouvelle pas", `${membre.nom} a indiqué ne pas renouveler cette saison.`, `renouvellement-${membre.id}`, versAdmin("admin-membres", membre.id), email);
    } else {
      const next = { ...membres[idx] };
      delete next.renewalSkippedFor;
      membres[idx] = next;
    }
    d.membres = membres;
    await saveDB(d);
    return json({ ok: true, renewalSkippedFor: skip ? currentSeasonKey : null });
  }

  // 🔕 [MEMBRE] Toggle "pas intéressé(e) par ce tournoi"
  // Le membre ne recevra pas le rappel de ce tournoi.
  if (action === "member_toggle_tournoi_ignored") {
    const email = sanitize(String(body.email || "")).toLowerCase();
    const code = sanitize(String(body.code || ""));
    const membreId = String(body.membreId || "");
    const tournoiId = String(body.tournoiId || "");
    const ignored = body.ignored === true; // true = ne plus recevoir, false = réactiver
    if (!email || !code || !membreId || !tournoiId) return json({ ok: false, reason: "Paramètres manquants." }, 400);

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const membres = (d.membres || []) as Record<string, unknown>[];
    const membre = await findMembreOuAdmin(membres, email, code);
    if (!membre || String(membre.id) !== membreId) return json({ ok: false, reason: "Session invalide." }, 403);

    const idx = membres.findIndex((m) => m.id === membreId);
    if (idx === -1) return json({ ok: false, reason: "Adhérent introuvable." }, 404);

    const current = Array.isArray(membres[idx].tournoisIgnored) ? (membres[idx].tournoisIgnored as string[]) : [];
    const next = ignored
      ? Array.from(new Set([...current, tournoiId]))
      : current.filter((id) => id !== tournoiId);
    membres[idx] = { ...membres[idx], tournoisIgnored: next };
    d.membres = membres;
    await saveDB(d);
    return json({ ok: true, tournoisIgnored: next });
  }

  if (action === "faq_ask_question") {
    const email = sanitize(String(body.email || "")).toLowerCase();
    const code = sanitize(String(body.code || ""));
    const membreId = String(body.membreId || "");
    const question = sanitize(String(body.question || "")).slice(0, 500);
    if (!email || !code || !membreId) return json({ ok: false, reason: "Authentification requise." }, 400);
    if (!question.trim() || question.trim().length < 5) return json({ ok: false, reason: "Question trop courte (5 caractères minimum)." }, 400);

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const membres = (d.membres || []) as Record<string, unknown>[];
    const membre = await findMembreOuAdmin(membres, email, code);
    if (!membre || String(membre.id) !== membreId) return json({ ok: false, reason: "Session invalide." }, 403);
    if (membre.ok !== true) return json({ ok: false, reason: "Votre adhésion doit être validée pour poser une question." }, 403);

    const pending = (d.faqPending || []) as Record<string, unknown>[];
    // Anti-spam : 1 question max par membre toutes les 60 secondes
    const recentByMember = pending.find((p) => p.membreId === membreId && (Date.now() - new Date(String(p.createdAt)).getTime()) < 60_000);
    if (recentByMember) return json({ ok: false, reason: "Patientez quelques secondes avant de poser une nouvelle question." }, 429);

    pending.push({
      id: `faq-q-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      question: question.trim(),
      membreId,
      membreNom: String(membre.nom || ""),
      membreEmail: email,
      createdAt: new Date().toISOString(),
    });
    d.faqPending = pending;
    const { error: saveErr } = await saveDB(d);
    if (saveErr) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    alerterAdmins(d, "engagement", "❓ Question pour la FAQ", `${extractFirstName(String(membre.nom || "")) || "Un adhérent"} : ${question.trim()}`, "faq", versAdmin("admin-faq", pending[pending.length - 1].id)); // 🔔

    // 📧 Notification aux admins (fire and forget)
    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (brevoKey) {
      const adminEmails = parseAdminEmails((d.adminEmails as unknown[]) || []).map((e) => e.email);
      const adminCreds = ((d.adminCredentials || []) as { email: string }[]).map((c) => String(c.email || "").toLowerCase()).filter(Boolean);
      const allAdmins = Array.from(new Set([...adminEmails, ...adminCreds]));
      if (allAdmins.length > 0) {
        const safeQuestion = escapeHtml(question.trim());
        const safeName = escapeHtml(String(membre.nom || ""));
        (async () => {
          for (const adm of allAdmins) {
            await sendBrevo(brevoKey, {
              from: "SACCB <contact@saccb.fr>",
              to: [adm],
              subject: `❓ Nouvelle question FAQ de ${String(membre.nom || "")}`,
              text: `${String(membre.nom || "")} a posé une nouvelle question pour la FAQ :\n\n"${question.trim()}"\n\nRendez-vous dans l'admin (section FAQ adhérents) pour répondre :\nhttps://saccb.fr/admin#admin-faq`,
              html: `<div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
                <div style="background: #1e3a5f; padding: 18px 24px; border-radius: 12px 12px 0 0;">
                  <h1 style="color: white; margin: 0; font-size: 18px;">❓ Nouvelle question FAQ</h1>
                </div>
                <div style="background: #ffffff; padding: 24px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0;">
                  <p style="color: #475569; margin: 0 0 12px;"><strong>${safeName}</strong> a posé une nouvelle question pour la FAQ :</p>
                  <div style="background: #f1f5f9; border-left: 4px solid #1e3a5f; padding: 14px; margin: 12px 0; border-radius: 4px;">
                    <p style="margin: 0; color: #1e293b; font-style: italic;">« ${safeQuestion} »</p>
                  </div>
                  <a href="https://saccb.fr/admin#admin-faq" style="display: inline-block; background: #1e3a5f; color: white; padding: 12px 22px; border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 14px; margin-top: 12px;">Répondre dans l'admin →</a>
                </div>
              </div>`,
            }).catch(() => {});
            await sleep(EMAIL_THROTTLE_MS);
          }
          await logEmailToHistory(supabaseAdmin, {
            type: "faq_question_notification",
            subject: `Nouvelle question FAQ de ${String(membre.nom || "")}`,
            recipients: allAdmins,
            sentCount: allAdmins.length,
            status: "sent",
          });
        })();
      }
    }

    return json({ ok: true });
  }

  // ❓ ADMIN : valider une question en attente avec une réponse (la déplace dans faqItems)
  if (action === "admin_faq_answer") {
    const pendingId = String(body.pendingId || "");
    const answer = sanitize(String(body.answer || "")).slice(0, 2000);
    const category = sanitize(String(body.category || "")).slice(0, 40);
    if (!pendingId || !answer.trim()) return json({ ok: false, reason: "Paramètres manquants." }, 400);

    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;

    const pending = (d.faqPending || []) as Array<{ id: string; question: string; membreEmail?: string; membreNom?: string }>;
    const entry = pending.find((p) => p.id === pendingId);
    if (!entry) return json({ ok: false, reason: "Question introuvable." }, 404);

    const faqItems = questionsAide(d); // sans ça, la première réponse du bureau effaçait toutes les autres questions
    faqItems.push({
      id: `faq-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      question: entry.question,
      answer: answer.trim(),
      category: category.trim() || undefined,
      order: faqItems.length,
    });
    d.faqItems = faqItems;
    d.faqPending = pending.filter((p) => p.id !== pendingId);
    noter(d, `❓ Réponse publiée dans la FAQ : ${extrait(entry.question)}`);
    await saveDB(d);

    // 📧 Notifier l'adhérent que sa question a été répondue — sauf si l'admin a refusé l'envoi
    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (brevoKey && entry.membreEmail && body.notify !== false) {
      const safeName = escapeHtml(String(entry.membreNom || ""));
      const safeQ = escapeHtml(entry.question);
      const safeA = escapeHtml(answer.trim()).replace(/\n/g, "<br/>");
      await mailsPartis(sendBrevo(brevoKey, {
        from: "SACCB <contact@saccb.fr>",
        to: [entry.membreEmail],
        subject: "💬 Le bureau a répondu à ta question",
        text: `Bonjour ${String(entry.membreNom || "")},\n\nTa question pour la FAQ a été publiée avec une réponse :\n\nQuestion : ${entry.question}\n\nRéponse : ${answer.trim()}\n\nTu peux la retrouver à tout moment sur https://saccb.fr/faq\n\nLe bureau du SACCB`,
        html: `<div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #1e3a5f; padding: 18px 24px; border-radius: 12px 12px 0 0;">
            <h1 style="color: white; margin: 0; font-size: 18px;">✅ Le bureau a répondu à ta question</h1>
          </div>
          <div style="background: #ffffff; padding: 24px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0;">
            <p style="color: #475569; margin: 0 0 12px;">Bonjour <strong>${safeName}</strong>,</p>
            <p style="color: #475569;">Ta question pour la FAQ a été publiée avec une réponse 🎉</p>
            <div style="background: #f1f5f9; border-left: 4px solid #1e3a5f; padding: 14px; margin: 14px 0; border-radius: 4px;">
              <p style="margin: 0 0 4px; color: #64748b; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; font-weight: 600;">Question</p>
              <p style="margin: 0; color: #1e293b; font-style: italic;">${safeQ}</p>
            </div>
            <div style="background: #f0fdf4; border-left: 4px solid #16a34a; padding: 14px; margin: 14px 0; border-radius: 4px;">
              <p style="margin: 0 0 4px; color: #15803d; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; font-weight: 600;">Réponse</p>
              <p style="margin: 0; color: #1e293b;">${safeA}</p>
            </div>
            <p style="color: #64748b; font-size: 13px;">Tu peux la retrouver à tout moment dans la <a href="https://saccb.fr/faq" style="color: #1e3a5f; font-weight: 600;">FAQ du site</a>.</p>
            <p style="margin-top: 18px; color: #1e3a5f; font-size: 14px; font-weight: 600;">À très bientôt sur les terrains 🏸</p>
            <p style="margin: 4px 0 0; color: #64748b; font-size: 13px;">Le bureau du SACCB</p>
          </div>
        </div>`,
      }).catch(() => {}));
    }

    return json({ ok: true });
  }

  // ❓ ADMIN : refuser/supprimer une question en attente
  if (action === "admin_faq_reject") {
    const pendingId = String(body.pendingId || "");
    if (!pendingId) return json({ ok: false, reason: "pendingId manquant." }, 400);
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const refusee = ((d.faqPending || []) as Record<string, unknown>[]).find((p) => p.id === pendingId);
    if (refusee) noter(d, `❓ Question refusée pour la FAQ : ${refusee.membreNom || "?"} (« ${extrait(refusee.question)} »)`);
    d.faqPending = ((d.faqPending || []) as { id: string }[]).filter((p) => p.id !== pendingId);
    await saveDB(d);
    return json({ ok: true });
  }

  // ❓ ADMIN : lister les questions en attente
  if (action === "admin_faq_pending_list") {
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    return json({ ok: true, pending: d.faqPending || [] });
  }

  // ─── ACTION: Récupérer les actualités privées (membres authentifiés) ───
  if (action === "fetch_private_actualites") {
    const email = sanitize(String(body.email || "")).toLowerCase();
    const code = sanitize(String(body.code || ""));
    const membreId = String(body.membreId || "");

    if (!email || !code) return json({ ok: false, reason: "Auth requise." }, 401);

    const { data, error } = await loadDB();

    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);

    const d = data.data as Record<string, unknown>;
    const membres = (d.membres || []) as Record<string, unknown>[];
    const adminCredentials = ((d.adminCredentials || []) as { email: string; code: string }[]);

    // Vérifier que le membre existe et que le code est correct
    const matchedMembre = await findMembreOuAdmin(membres, email, code);
    const membre = matchedMembre && String(matchedMembre.id || "") === membreId ? matchedMembre : undefined;
    const matchedAdminCred = await findAdminCredByCredentials(adminCredentials, email, code);
    const isAdmin = !!matchedAdminCred;

    if (!membre && !isAdmin) {
      return json({ ok: false, reason: "Non autorisé." }, 403);
    }
    // 🔒 Actus réservées : adhérents À JOUR seulement (un ancien adhérent qui n'a pas renouvelé ne les voit plus)
    if (!isAdmin && membre?.ok !== true) {
      return json({ ok: false, reason: "Réservé aux adhérents à jour de leur cotisation." }, 403);
    }

    const privateActualites = ((d.actualites as Record<string,unknown>[] | undefined) ?? []).filter(
      (a: Record<string,unknown>) => a.private === true && a.masquee !== true
    ).map(actuSansPersonnes);

    return json({ ok: true, actualites: privateActualites });
  }

  // ─── ACTION: Vérification membre (connexion espace membre) ───
  if (action === "verify_membre") {
    // 🔒 SÉCURITÉ : rate limit pour empêcher le brute force des codes
    if (isLoginRateLimited(ip)) {
      return json({ ok: false, reason: "Trop de tentatives de connexion. Réessayez dans 15 minutes." }, 429);
    }

    const email = sanitize(String(body.email || "")).toLowerCase();
    const code = sanitize(String(body.code || ""));
    const code2fa = sanitize(String(body.code2fa || ""));
    const trustToken = String(body.trustToken || "").trim();

    if (!email || !code) return json({ ok: false, reason: "Email et code requis." }, 400);
    if (estCleSession(code)) return json({ ok: false, reason: "Entre ton mot de passe." }, 400);

    const { data, error } = await loadDB();

    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);

    const currentData = data.data as Record<string, unknown>;
    // 🔒 Compte bloqué après 5 tentatives ratées ?
    const verrouEssais = await cleVerrou(currentData, email, body, code);
    const lockStatus = isAccountLocked(verrouEssais);
    if (lockStatus.locked) {
      return json({ ok: false, reason: `Compte temporairement bloqué après plusieurs tentatives. Réessayez dans ${lockStatus.minutesLeft} min ou contactez l'association.` }, 429);
    }
    const membres = (currentData.membres || []) as Record<string, unknown>[];
    const adminCredentials = ((currentData.adminCredentials || []) as { email: string; code: string }[]);
    const adminEmailEntries = parseAdminEmails(currentData.adminEmails as unknown[] || []);
    const adminEmails = adminEmailEntries.map((e) => e.email);

    const require2FA = currentData.require2FA === true;
    const resend2FA = body.resend2FA === true;
    // Le serveur émettra (ou ré-émettra) un trust token après un 2FA réussi,
    // ou ré-utilisera celui passé par le client s'il est encore valide.
    let issuedTrustToken: string | null = null;

    // Vérifie / déclenche 2FA si activé. Retourne null si OK pour continuer,
    // sinon retourne une Response qu'il faut renvoyer directement.
    async function handle2FA(): Promise<Response | null> {
      if (!require2FA) return null;

      // 🛡️ Si le client envoie un trust token valide → on saute le 2FA
      // (ré-auth depuis le même navigateur dans les 14 jours suivant le 1er 2FA)
      if (await appareilVerifie(currentData, email, trustToken, 24 * 3_600_000)) {
        issuedTrustToken = trustToken; // on renvoie le même au client
        return null;
      }

      const brevoKey = Deno.env.get("BREVO_API_KEY");
      if (!brevoKey) return json({ ok: false, reason: "Le code de connexion ne peut pas être envoyé (service mail non configuré)." }, 503);

      // Pas de code fourni OU demande explicite de renvoi → on génère + envoie
      if (!code2fa || resend2FA) {
        if (tropDeCodesMail(email)) return json({ ok: false, requires2FA: true, reason: "Trop de codes demandés. Réessaie dans une heure." }, 429);
        const newCode = code6Chiffres();
        set2FAEntry(currentData, email, await hashCode(newCode));
        // Persister immédiatement (sinon une autre invocation ne verra pas le code)
        const { error: erreurCode } = await saveDB(currentData);
        if (erreurCode) return json({ ok: false, reason: "Erreur serveur. Réessaie dans un instant." }, 500);
        let parti = false;
        try {
          const envoi = await sendBrevo(brevoKey, {
            from: "SACCB <contact@saccb.fr>",
            to: [email],
            subject: `Code de connexion admin SACCB : ${newCode}`,
            html: `<div style="font-family:sans-serif;max-width:480px;margin:auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px"><h2 style="color:#1e3a5f">🔐 Code de connexion</h2><p>Votre code à usage unique pour accéder au panneau admin :</p><p style="font-size:32px;font-weight:bold;letter-spacing:6px;text-align:center;background:#f1f5f9;padding:16px;border-radius:8px">${newCode}</p><p style="color:#64748b;font-size:13px">Ce code est valable 10 minutes. Si vous n'êtes pas à l'origine de cette connexion, changez immédiatement votre mot de passe et prévenez le bureau.</p></div>`,
            text: `Votre code de connexion admin SACCB : ${newCode}\nValable 10 minutes.`,
          });
          parti = envoi.ok;
        } catch { /* dit à l'écran */ }
        if (!parti) return json({ ok: false, requires2FA: true, reason: "Le mail avec le code n'est pas parti. Réessaie dans une minute avec « Renvoyer »." });
        return json({ ok: false, requires2FA: true, reason: resend2FA ? "Nouveau code envoyé par email." : "Un code de connexion a été envoyé à votre email. Saisissez-le pour continuer." });
      }
      // Code fourni → on vérifie depuis la DB
      const entry = find2FAEntry(currentData, email);
      if (!entry) {
        return json({ ok: false, requires2FA: true, reason: "Code expiré ou inexistant. Demandez-en un nouveau." });
      }
      const ok2fa = await verifyCode(entry.codeHash, code2fa);
      if (!ok2fa) {
        // 5 essais par code, comptés dans la base : ensuite il faut en demander un nouveau
        entry.essais = (entry.essais ?? 0) + 1;
        if (entry.essais >= 5) delete2FAEntry(currentData, email);
        else currentData.twoFAPending = [...get2FAList(currentData).filter((e) => e.email !== email), entry];
        await saveDB(currentData);
        recordLoginFailure(verrouEssais);
        return json({ ok: false, requires2FA: true, reason: "Code 2FA incorrect." });
      }
      // Consomme l'entrée (usage unique) + émet un trust token + persiste
      delete2FAEntry(currentData, email);
      issuedTrustToken = await issueTrustToken(currentData, email);
      await saveDB(currentData);
      return null; // OK, on continue
    }

    // Vérifier d'abord les credentials admin indépendants (pas besoin d'être adhérent)
    const adminCred = await findAdminCredByCredentials(adminCredentials, email, code, verrouEssais);
    if (adminCred) {
      // 🚨 Verrou d'urgence : compte admin sans fiche adhérent → connexion refusée (pas de code 2FA envoyé non plus)
      const verrouConnexion = refusVerrou(currentData, email, ip, "verify_membre");
      if (verrouConnexion) return verrouConnexion;
      // 🔑 Gate 2FA admin si activé
      const gate = await handle2FA();
      if (gate) return gate;
      clearLoginFailures(verrouEssais); // 🔒 seulement après le code du mail : sinon ses essais ratés repartiraient de zéro à chaque fois
      // Migration douce du code en clair → hashé
      if (needsRehash(adminCred.code, true)) { // ancien format → PBKDF2
        const nouveauCode = await migrateCodeIfNeeded(supabaseAdmin, currentData, { type: "adminCred", email, plainCode: code });
        if (nouveauCode) adminCred.code = nouveauCode; // 🗝️ même code chiffré qu'en base (la clé de session en dépend)
      }
      // 🔔 Alerte mail au propriétaire quand c'est SON compte qui se connecte (après le code mail s'il est demandé)
      if (email === JOURNAL_PROPRIETAIRE) await prevenirConnexionProprietaire(currentData, ip, req.headers.get("user-agent") || "", String(body.telConfiance || ""));
      // 🔐 Log de connexion admin (audit trail, 50 dernières conservées)
      try {
        const log = ((currentData.adminLoginLog || []) as { email: string; date: string; ip?: string }[]);
        log.unshift({ email, date: new Date().toISOString(), ip });
        currentData.adminLoginLog = log.slice(0, 50);
        await saveDB(currentData);
      } catch { /* best-effort */ }
      alerterProprietaire(currentData, "problemes", "🔐 Connexion d'un admin", `${email} vient de se connecter à l'administration.`, `connexion-${email}`, versAdmin("admin-journal", "connexions"), email);
      // 👤 Admins = adhérents : si une fiche adhérent existe avec cet email, la session
      // prend son identité (nom, type, statut payé) — sinon identité « admin » minimale.
      const ficheAdmin = membres.filter((m) => String(m.email || "").toLowerCase() === email);
      const fiche = ficheAdmin.find((m) => m.ok === true) || ficheAdmin[0];
      return json({
        ok: true,
        paid: fiche ? fiche.ok === true : true,
        isAdmin: true,
        membre: fiche
          ? { id: String(fiche.id), nom: String(fiche.nom || email), type: fiche.type === "Etudiant" ? "Etudiant" : "Adulte", email, newsOptIn: fiche.newsOptIn !== false }
          : { id: "admin-" + email, nom: email, type: "Adulte", email },
        trustToken: issuedTrustToken ?? undefined,
        cle: await cleDeSession(currentData, email, code), // 🗝️ gardée par le navigateur à la place du mot de passe
        jeton: fiche ? await creerJetonSession(fiche) : undefined,
      });
    }

    // Sinon vérifier dans les adhérents normaux
    const membre = await findMembreOuAdmin(membres, email, code);

    if (!membre) {
      // 🚪 Demande d'inscription sans réponse : on le dit, mais seulement avec le bon mot de passe
      for (const x of demandesInscription(currentData)) {
        if (String(x.email || "").toLowerCase() !== email || !(await verifyCode(String(x.code || ""), code))) continue;
        clearLoginFailures(email);
        return json({ ok: false, reason: "Votre demande d'inscription attend encore la réponse du bureau. Vous la recevrez par mail." });
      }
      // (échec déjà compté par findMembreOuAdmin)
      return json({ ok: false, reason: "Email ou code incorrect." });
    }

    // Migration douce du code en clair → hashé
    if (needsRehash(String(membre.code || ""))) { // ancien format → PBKDF2
      const nouveauCode = await migrateCodeIfNeeded(supabaseAdmin, currentData, { type: "membre", id: String(membre.id), plainCode: code });
      if (nouveauCode) membre.code = nouveauCode; // 🎫 même code chiffré qu'en base (le jeton de session en dépend)
    }

    // 🚨 Verrou d'urgence : un adhérent qui est aussi admin se connecte comme simple adhérent (sans 2FA ni accès admin)
    const adminVerrouille = adminEmails.includes(email) && verrouAdminActif(currentData) && email !== JOURNAL_PROPRIETAIRE;
    if (adminVerrouille) noterBlocage(ip, "verify_membre", "Verrou d'urgence : connexion admin refusée");
    const isAdmin = adminEmails.includes(email) && !adminVerrouille;
    // 🔑 Code provisoire (donné par le bureau) : la marque reste sur la fiche tant que la personne n'a pas choisi son propre code.
    // Pas pour les admins : ils ont la double vérification, qui bloquerait le changement pendant un verrou d'urgence.
    const codeJustReset = membre.codeJustReset === true && !estAdminSite(currentData, email);

    // 🔑 Gate 2FA pour admin via membre
    if (isAdmin) {
      const gate = await handle2FA();
      if (gate) return gate;
    }
    clearLoginFailures(verrouEssais); // (après le code du mail pour un admin)

    // 🔐 Log de connexion admin (audit trail, 50 dernières conservées)
    if (isAdmin) {
      try {
        const log = ((currentData.adminLoginLog || []) as { email: string; date: string; ip?: string }[]);
        log.unshift({ email, date: new Date().toISOString(), ip });
        currentData.adminLoginLog = log.slice(0, 50);
        // enregistré juste après
      } catch { /* best-effort */ }
    }
    // 🔔 Alerte mail au propriétaire quand c'est SON compte qui se connecte à l'administration
    if (isAdmin && email === JOURNAL_PROPRIETAIRE) await prevenirConnexionProprietaire(currentData, ip, req.headers.get("user-agent") || "", String(body.telConfiance || ""));
    if (isAdmin) alerterProprietaire(currentData, "problemes", "🔐 Connexion d'un admin", `${email} vient de se connecter à l'administration.`, `connexion-${email}`, versAdmin("admin-journal", "connexions"), email);

    if (isAdmin) {
      try {
        await saveDB(currentData);
      } catch { /* best-effort */ }
    }

    return json({
      ok: true,
      paid: membre.ok === true,
      isAdmin,
      ...(adminVerrouille ? { adminVerrouille: true } : {}),
      codeJustReset,
      membre: {
        id: membre.id,
        nom: membre.nom,
        type: membre.type,
        email: membre.email,
        newsOptIn: membre.newsOptIn !== false, // true par défaut pour les anciens comptes
        tournoisIgnored: Array.isArray(membre.tournoisIgnored) ? membre.tournoisIgnored : [],
        renewalSkippedFor: membre.renewalSkippedFor ? String(membre.renewalSkippedFor) : undefined,
      },
      trustToken: issuedTrustToken ?? undefined,
      cle: await cleDeSession(currentData, email, code), // 🗝️ gardée par le navigateur à la place du mot de passe
      jeton: await creerJetonSession(membre),
    });
  }

  // ─── ACTION: Mettre à jour les préférences news d'un membre ───
  if (action === "update_news_optin") {
    const email = sanitize(String(body.email || "")).toLowerCase();
    const code = sanitize(String(body.code || ""));
    const membreId = String(body.membreId || "");
    const newsOptIn = body.newsOptIn === true;

    if (!email || !code || !membreId) return json({ ok: false, reason: "Paramètres manquants." }, 400);

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);

    const d = data.data as Record<string, unknown>;
    const membres = (d.membres || []) as Record<string, unknown>[];

    const matched = await findMembreOuAdmin(membres, email, code);
    const idx = matched ? membres.findIndex((m) => m.id === matched.id && String(m.id || "") === membreId) : -1;
    if (idx === -1) return json({ ok: false, reason: "Membre introuvable ou code incorrect." }, 403);

    membres[idx] = { ...membres[idx], newsOptIn };
    d.membres = membres;
    const { error: saveErr } = await saveDB(d);
    if (saveErr) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    if (!newsOptIn) alerterProprietaire(d, "adherents", "🔕 Désabonnement", `${membres[idx].nom} ne veut plus recevoir les nouvelles du club.`, `news-${membreId}`, versAdmin("admin-membres", membreId), email);
    return json({ ok: true });
  }

  // ─── ACTION: Récupérer toute la DB en tant qu'admin membre ───
  if (action === "admin_fetch") {
    const email = sanitize(String(body.email || "")).toLowerCase();
    const code = sanitize(String(body.code || ""));
    const refusCle = cleRefusee(code);
    if (refusCle) return refusCle;
    if (!email || !code) return json({ ok: false, reason: "Identifiants manquants." }, 400);
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);

    const d = data.data as Record<string, unknown>;
    const verrouEssais = await cleVerrou(d, email, body, code);
    const bloque = adminBloque(verrouEssais, ip);
    if (bloque) return bloque;
    const membres = (d.membres || []) as Record<string, unknown>[];
    const adminEmailEntries = parseAdminEmails(d.adminEmails as unknown[] || []);
    const adminEmails = adminEmailEntries.map((e) => e.email);
    const adminCredentials = ((d.adminCredentials || []) as { email: string; code: string; readOnly?: boolean; permissions?: string[] }[]);

    // Vérifier via adminCredentials (admin sans adhérent) OU via membres
    const validAdminCred = await findAdminCredByCredentials(adminCredentials, email, code, verrouEssais);
    const validMembre = await findMembreOuAdmin(membres, email, code);

    if (!validAdminCred && !validMembre) { adminEchec(verrouEssais, ip); return json({ ok: false, reason: "Identifiants incorrects." }); }
    if (!adminEmails.includes(email) && !validAdminCred) return json({ ok: false, reason: "Accès non autorisé." });
    const verrouFetch = refusVerrou(d, email, ip, "admin_fetch"); // 🚨 verrou d'urgence
    if (verrouFetch) return verrouFetch;
    const appareilFetch = await refusAppareil(d, email, body, ip); // 🔐 double vérification
    if (appareilFetch) return appareilFetch;

    const adminEmailEntry = adminEmailEntries.find((e) => e.email === email);
    const isReadOnly = validAdminCred?.readOnly === true || adminEmailEntry?.readOnly === true;
    const permissions = validAdminCred?.permissions ?? adminEmailEntry?.permissions ?? undefined;

    // 🔒 Anciens codes encore enregistrés en clair : chiffrés une fois pour toutes
    // (un admin peut toujours envoyer un nouveau code avec « Réinitialiser le code »)
    let codesAChiffrer = false;
    for (const m of membres) { const c = String(m.code || ""); if (c && !isHashedCode(c)) { m.code = await hashCode(c); codesAChiffrer = true; } }
    for (const c of adminCredentials) { const v = String(c.code || ""); if (v && !isHashedCode(v)) { c.code = await hashCode(v); codesAChiffrer = true; } }
    if (codesAChiffrer) { d.membres = membres; d.adminCredentials = adminCredentials; await saveDB(d); }

    // 🔒 SÉCURITÉ : masquer les codes hashés dans la réponse admin (l'admin n'a pas besoin de les voir)
    // Les codes en clair restent visibles (legacy, l'admin doit pouvoir les transmettre aux membres)
    const maskedMembres = (membres as Record<string, unknown>[]).map(({ vuLe, resetTokenHash: _lien, resetTokenExpires: _fin, ...m }) => ({
      ...m,
      ...(email === JOURNAL_PROPRIETAIRE && vuLe ? { vuLe } : {}), // 👀 visites : propriétaire seul
      code: isHashedCode(String(m.code || "")) ? "" : m.code,
      _codeHashed: isHashedCode(String(m.code || "")),
    }));
    const maskedAdminCreds = (adminCredentials as { email: string; code: string }[]).map((c) => ({
      ...c,
      code: isHashedCode(c.code) ? "" : c.code,
      _codeHashed: isHashedCode(c.code),
    }));

    // Normalise adminEmails en format objet (compat ancien format string[])
    const { adminJournal: _journal, securiteBlocages: _blocages, ...dSansJournal } = sansAppareils(d);
    const normalizedData = {
      ...dSansJournal,
      faqItems: questionsAide(d), // l'admin voit les mêmes questions que le site
      // 🕵️ Le journal des actions admin n'est envoyé qu'au propriétaire du site
      ...(email === JOURNAL_PROPRIETAIRE ? { adminJournal: journalAffiche(d.adminJournal), securiteBlocages: d.securiteBlocages ?? [] } : {}),
      // 🔑 Clé du PC : seulement ses dates, et seulement pour le propriétaire
      ...(email === JOURNAL_PROPRIETAIRE ? { clePC: { creee: !!clePCDe(d).empreinte, creeLe: clePCDe(d).creeLe, utiliseeLe: clePCDe(d).utiliseeLe } } : {}),
      // 📱 Téléphone de confiance : lequel et depuis quand, pour le propriétaire seul (jamais son empreinte)
      ...(email === JOURNAL_PROPRIETAIRE && telConfianceDe(d) ? { telConfiance: (({ id, nom, depuis }) => ({ id, nom, depuis }))(telConfianceDe(d)!) } : {}),
      adminEmails: adminEmailEntries,
      ...(d.demandesInscription ? { demandesInscription: demandesInscription(d).map(({ code: _code, ...x }) => x) } : {}),
      membres: maskedMembres,
      adminCredentials: maskedAdminCreds,
    };
    return json({ ok: true, data: normalizedData, readOnly: isReadOnly, permissions });
  }

  // ─── ACTION: Exporter la DB complète (pour sauvegarde locale) — AUTH ADMIN REQUISE ───
  // Retourne le JSON complet de saccb_db sans masquage des codes hashés
  // (la sauvegarde doit être fidèle pour permettre une restauration)
  // ─── ACTION: 💾 Copie de la base gardée sur le serveur (avant nouvelle saison / réinitialisation) ───
  // Même format qu'un fichier de sauvegarde (se restaure avec « Restaurer une sauvegarde »). Jamais écrasée.
  const copieSurServeur = async (d: Record<string, unknown>, motif: string): Promise<string | null> => {
    const { adminJournal: _j, securiteBlocages: _sb, ...copie } = sansAppareils(d);
    const maintenant = new Date().toISOString();
    let chemin = `${maintenant.slice(0, 19).replace(/[T:]/g, "-")}_${motif}.json`;
    const octets = new TextEncoder().encode(JSON.stringify({ ok: true, exportedAt: maintenant, motif, data: copie }));
    const envoyer = () => supabaseAdmin.storage.from(BUCKET_COPIES).upload(chemin, octets, { upsert: false, contentType: "application/json" });
    let { error: upErr } = await envoyer();
    if (upErr) {
      if (/exist|duplicate/i.test(String((upErr as { message?: string }).message || ""))) chemin = chemin.replace(".json", `-${crypto.randomUUID().slice(0, 6)}.json`); // deux copies dans la même seconde
      else try { await supabaseAdmin.storage.createBucket(BUCKET_COPIES, { public: false }); } catch { /* existe déjà */ }
      ({ error: upErr } = await envoyer());
    }
    return upErr ? null : chemin;
  };
  if (action === "admin_copie_serveur") {
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const currentData = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, currentData);
    if (authError) return authError;
    const qui = sanitize(String(body.adminEmail || body.email || "")).toLowerCase();
    if (droitsAdmin(currentData, qui).sections !== undefined) return json({ ok: false, reason: "Réservé aux admins à accès complet." }, 403);
    const motif = body.motif === "reinitialisation" ? "avant-reinitialisation" : "avant-nouvelle-saison";
    const chemin = await copieSurServeur(currentData, motif);
    if (!chemin) return json({ ok: false, reason: "Copie impossible sur le serveur." }, 500);
    noter(currentData, `💾 Copie de la base gardée sur le serveur (${motif.replaceAll("-", " ")})`);
    await saveDB(currentData);
    return json({ ok: true, chemin });
  }

  // ─── ACTION: 🔑 Clé du PC de sauvegarde (propriétaire seul) : en créer une, ou la supprimer ───
  if (action === "admin_cle_pc") {
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const qui = String(body.adminEmail || body.email || "").toLowerCase().trim();
    if (qui !== JOURNAL_PROPRIETAIRE) return json({ ok: false, reason: "Réservé au propriétaire du site." }, 403);
    const avant = clePCDe(d);
    const fermee = avant.fermee === true || !!avant.utiliseeLe; // la clé a déjà servi une fois : le mot de passe seul ne sera plus jamais accepté
    let cle = "";
    if (body.op === "creer") {
      cle = PREFIXE_CLE_PC + b64u(crypto.getRandomValues(new Uint8Array(32)));
      d.clePC = { empreinte: await sha256Hex(cle), creeLe: new Date(Date.now()).toISOString(), ...(fermee ? { fermee } : {}) };
    } else if (body.op === "supprimer") {
      d.clePC = { fermee: true };
    } else return json({ ok: false, reason: "Opération inconnue." }, 400);
    d.adminJournal = noterJournal(d.adminJournal, qui, ip, [cle ? "🔑 Clé du PC de sauvegarde créée" : "🔑 Clé du PC de sauvegarde supprimée"]);
    if ((await saveDB(d)).error) return json({ ok: false, reason: "Erreur serveur." }, 500);
    return json({ ok: true, cle: cle || undefined });
  }

  // ─── ACTION: 📱 Téléphone de confiance (propriétaire seul) : demander le code par mail, le valider, ou enlever le téléphone ───
  if (action === "admin_tel_confiance") {
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const qui = String(body.adminEmail || body.email || "").toLowerCase().trim();
    if (qui !== JOURNAL_PROPRIETAIRE) return json({ ok: false, reason: "Réservé au propriétaire du site." }, 403);
    const cle = `tel|${qui}`; // (rangé avec les codes de connexion, mais sous un autre nom : l'un ne marche jamais à la place de l'autre)
    const noter = (ligne: string) => { d.adminJournal = noterJournal(d.adminJournal, qui, ip, [`📱 Téléphone de confiance ${ligne}`]); };
    if (body.op === "demander") {
      if (isRegistrationRateLimited(cle, 10)) return json({ ok: false, reason: "Trop de codes demandés. Réessaie plus tard." }, 429);
      const brevoKey = Deno.env.get("BREVO_API_KEY");
      if (!brevoKey) return json({ ok: false, reason: "Le code ne peut pas être envoyé (service mail non configuré)." }, 503);
      const nouveau = code6Chiffres(), nom = nomAppareil(req.headers.get("user-agent") || ""), cetAppareil = `${nom.startsWith("t") ? "ce" : "cet"} ${nom}`;
      set2FAEntry(d, cle, await hashCode(nouveau));
      if ((await saveDB(d)).error) return json({ ok: false, reason: "Erreur serveur. Réessaie dans un instant." }, 500);
      const envoi = await sendBrevo(brevoKey, {
        from: "SACCB <contact@saccb.fr>", to: [JOURNAL_PROPRIETAIRE],
        subject: `Code pour ton téléphone de confiance : ${nouveau}`,
        text: `Ton code : ${nouveau}\nValable 10 minutes.\n\nIl sert à choisir ${cetAppareil} comme téléphone de confiance : il ne t'enverra plus qu'un mail de connexion par mois.\n\nCe n'est pas toi ? Ne donne ce code à personne et change ton mot de passe admin : quelqu'un est entré dans ton administration.`,
        html: `<div style="font-family:sans-serif;max-width:480px;margin:auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px"><h2 style="color:#1e3a5f">📱 Téléphone de confiance</h2><p>Ton code :</p><p style="font-size:32px;font-weight:bold;letter-spacing:6px;color:#1e3a5f;text-align:center;margin:16px 0">${nouveau}</p><p>Valable 10 minutes. Il sert à choisir ${escapeHtml(cetAppareil)} comme téléphone de confiance : il ne t'enverra plus qu'un mail de connexion par mois.</p><p style="font-size:14px;color:#64748b">Ce n'est pas toi ? Ne donne ce code à personne et change ton mot de passe admin : quelqu'un est entré dans ton administration.</p></div>`,
      });
      return envoi.ok ? json({ ok: true }) : json({ ok: false, reason: "Le mail avec le code n'est pas parti. Réessaie dans une minute." });
    }
    if (body.op === "valider") {
      const attendu = find2FAEntry(d, cle);
      if (!attendu) return json({ ok: false, reason: "Ce code n'est plus valable. Demandes-en un nouveau." });
      if (!await verifyCode(attendu.codeHash, String(body.codeMail || "").replace(/\D/g, "").slice(0, 6))) {
        attendu.essais = (attendu.essais ?? 0) + 1; // (5 essais, comme pour la connexion)
        delete2FAEntry(d, cle);
        if (attendu.essais < 5) d.twoFAPending = [...get2FAList(d), attendu];
        await saveDB(d);
        return json({ ok: false, reason: attendu.essais < 5 ? "Ce n'est pas le bon code." : "Trop d'essais. Demande un nouveau code." });
      }
      delete2FAEntry(d, cle);
      const preuve = b64u(crypto.getRandomValues(new Uint8Array(32))), maintenant = new Date(Date.now()).toISOString();
      const tel: TelConfiance = { id: crypto.randomUUID().slice(0, 8), empreinte: await sha256Hex(preuve), nom: nomAppareil(req.headers.get("user-agent") || ""), depuis: maintenant, mailLe: maintenant, connexions: 0 };
      noter(`${telConfianceDe(d) ? "changé" : "choisi"} : ${tel.nom}`);
      d.telConfiance = tel;
      if ((await saveDB(d)).error) return json({ ok: false, reason: "Erreur serveur. Réessaie dans un instant." }, 500);
      return json({ ok: true, preuve, tel: { id: tel.id, nom: tel.nom, depuis: tel.depuis } });
    }
    if (body.op === "enlever") {
      if (telConfianceDe(d)) { delete d.telConfiance; noter("enlevé"); }
      if ((await saveDB(d)).error) return json({ ok: false, reason: "Erreur serveur." }, 500);
      return json({ ok: true });
    }
    return json({ ok: false, reason: "Opération inconnue." }, 400);
  }

  if (action === "admin_export_backup") {
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const currentData = data.data as Record<string, unknown>;
    // 🔑 Le PC de sauvegarde donne sa clé à la place du mot de passe ; tout le reste passe par la double vérification
    const parLePC = !adminBloque("cle-du-pc", ip) && await clePCValide(currentData, String(body.adminCode || body.code || "").trim());
    if (!parLePC) {
      const script = !req.headers.get("origin"); // (un navigateur envoie toujours « Origin »)
      const authError = await checkAdminAuth({ ...body, __ip: ip }, currentData, { sansAppareil: script && ancienneSauvegardeAcceptee(currentData) });
      if (authError) return authError;
    }
    const qui = parLePC ? JOURNAL_PROPRIETAIRE : sanitize(String(body.adminEmail || body.email || "")).toLowerCase();
    // 🔒 Sauvegarde complète (codes chiffrés, factures, fichiers) : admins à accès complet uniquement
    if (droitsAdmin(currentData, qui).sections !== undefined) return json({ ok: false, reason: "La sauvegarde complète est réservée aux admins à accès complet." }, 403);
    // 🕵️ Le journal ne sort que pour le propriétaire du site
    const { adminJournal: _j, securiteBlocages: _sb, ...sansJournal } = sansAppareils(currentData);
    const exporte: Record<string, unknown> = { ...(qui === JOURNAL_PROPRIETAIRE ? sansAppareils(currentData) : sansJournal) };
    // 💾 Chaque sauvegarde téléchargée est notée au journal (permet de vérifier la sauvegarde de nuit)
    const noterSauvegarde = async () => {
      try {
        currentData.adminJournal = noterJournal(currentData.adminJournal, qui, ip, [parLePC ? "💾 Sauvegarde complète téléchargée par le PC (avec sa clé)" : "💾 Sauvegarde complète téléchargée"]);
        currentData.lastBackupExport = new Date(Date.now()).toISOString();
        // 🌙 Sauvegarde de nuit du PC : c'est un script, pas un navigateur (aucun en-tête « Origin »)
        if (parLePC || !req.headers.get("origin")) currentData.sauvegardePC = currentData.lastBackupExport;
        if (parLePC) currentData.clePC = { ...clePCDe(currentData), utiliseeLe: currentData.lastBackupExport }; // l'ancienne méthode est fermée
        await saveDB(currentData);
      } catch { /* la sauvegarde passe avant tout */ }
    };
    const exportedAt = new Date().toISOString();
    if (body.sansFichiers === true) {
      await noterSauvegarde();
      return json({ ok: true, exportedAt, data: exporte });
    }

    // 📁 Avec les fichiers (photos, factures, PDF) : la réponse est envoyée AU FIL DE L'EAU, fichier par fichier.
    // Avant, tout était chargé en mémoire d'un coup → « WORKER_RESOURCE_LIMIT » quand les fichiers ont grossi.
    // Le format reste identique : { ok, exportedAt, data: { ...base, _fichiers: { at, fichiers[], nombre, octets, nonCopies } } }
    const enc = new TextEncoder();
    async function* morceaux(): AsyncGenerator<string> {
      const base = JSON.stringify(exporte);
      yield `{"ok":true,"exportedAt":${JSON.stringify(exportedAt)},"data":${base.slice(0, -1)}${base.length > 2 ? "," : ""}"_fichiers":{"at":${JSON.stringify(new Date().toISOString())},"fichiers":[`;
      const nonCopies: string[] = [];
      let total = 0, nombre = 0;
      for (const bucket of BUCKETS_SAUVEGARDE) {
        for (const f of await listerFichiers(supabaseAdmin, bucket)) {
          if (total + f.taille > SAUVEGARDE_FICHIERS_MAX) { nonCopies.push(`${bucket}/${f.path}`); continue; }
          const { data: blob, error: dlErr } = await supabaseAdmin.storage.from(bucket).download(f.path);
          if (dlErr || !blob) { nonCopies.push(`${bucket}/${f.path}`); continue; }
          const o = new Uint8Array(await blob.arrayBuffer());
          total += o.length;
          const meta = JSON.stringify({ bucket, path: f.path, type: f.type, taille: o.length });
          yield `${nombre > 0 ? "," : ""}${meta.slice(0, -1)},"base64":"`;
          // base64 par tranches de 768 Ko (multiple de 3) : jamais tout le fichier converti d'un coup
          const TRANCHE = 3 * 256 * 1024; // 768 Ko (multiple de 3)
          for (let i = 0; i < o.length; i += TRANCHE) yield octetsEnBase64(o.subarray(i, i + TRANCHE));
          yield `"}`;
          nombre++;
        }
      }
      yield `],"nombre":${nombre},"octets":${total},"nonCopies":${JSON.stringify(nonCopies)}}}}`;
      await noterSauvegarde(); // notée seulement une fois tous les fichiers envoyés
    }
    const it = morceaux();
    const flux = new ReadableStream<Uint8Array>({
      async pull(ctrl) {
        try {
          const { value, done } = await it.next();
          if (done) ctrl.close(); else ctrl.enqueue(enc.encode(value));
        } catch (e) {
          console.error("[sauvegarde] envoi interrompu", e);
          ctrl.error(e);
        }
      },
    });
    return new Response(flux, { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }

  // ─── ACTION: Restaurer la DB depuis une sauvegarde JSON — AUTH ADMIN REQUISE ───
  // Remplace integralement le contenu de saccb_db.data par le payload fourni.
  // Securite : double check sur la structure + flag explicite confirmRestore=true.
  if (action === "admin_import_backup") {
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const currentData = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, currentData);
    if (authError) return authError;
    const quiRestaure = sanitize(String(body.adminEmail || body.email || "")).toLowerCase();
    if (droitsAdmin(currentData, quiRestaure).sections !== undefined) return json({ ok: false, reason: "La restauration est réservée aux admins à accès complet." }, 403);

    let newData = body.backupData as Record<string, unknown> | undefined;
    // Copie gardée par le serveur, ou réponse enregistrée telle quelle par le PC : la base est dans « data » (voir src/lib/fichierSauvegarde.ts)
    if (newData && !Array.isArray(newData.membres) && Array.isArray((newData.data as Record<string, unknown> | undefined)?.membres)) newData = newData.data as Record<string, unknown>;
    if (!newData || typeof newData !== "object") {
      return json({ ok: false, reason: "Ce fichier n'est pas une sauvegarde du site." }, 400);
    }
    delete newData._fichiers; // les fichiers sont remis à part (admin_restaurer_fichier)
    // Verifications minimales que ca ressemble bien a une DB SACCB
    const contenu = newData;
    if (!Array.isArray(contenu.membres) || ["y1", "y2", "config_tournois", "inscrits_tournoi"].some((k) => currentData[k] !== undefined && contenu[k] === undefined)) {
      return json({ ok: false, reason: "Ce fichier n'est pas une sauvegarde complète du site. Rien n'a été changé." }, 400);
    }
    if (body.confirmRestore !== true) {
      return json({ ok: false, reason: "Flag de confirmation manquant." }, 400);
    }
    // 💾 La base actuelle est gardée avant d'être remplacée : une restauration par erreur se rattrape
    if (body.sansCopie !== true && !(await copieSurServeur(currentData, "avant-restauration"))) {
      return json({ ok: false, copieImpossible: true, reason: "La copie de sécurité de la base actuelle n'a pas pu être faite. Rien n'a été changé." }, 500);
    }

    // 🚨 Une restauration ne lève pas le verrou d'urgence, et ne fait pas repartir des rappels déjà envoyés
    const envoisAG = { ...envoisDe(newData), ...envoisDe(currentData) }; // (convocations déjà parties : jamais oubliées)
    for (const cle of CLES_DU_SERVEUR) if (currentData[cle] === undefined) delete newData[cle]; else newData[cle] = currentData[cle];
    if (Object.keys(envoisAG).length > 0) newData.envoisAG = envoisAG;
    for (const cle of LISTES_DU_SERVEUR) {
      const actuelle = VERSION_ACTUELLE_GAGNE.has(cle);
      const sauvees = listeDe(actuelle ? currentData : newData, cle);
      const reunies = [...sauvees, ...listeDe(actuelle ? newData : currentData, cle).filter((x) => !sauvees.some((y) => String(y.id) === String(x.id)))];
      if (reunies.length > 0) newData[cle] = reunies;
    }
    // 🔐 Un fichier (même trafiqué) ne coupe pas la double vérification, et ne donne pas d'accès admin sauf à un super-administrateur
    if (currentData.require2FA === true) newData.require2FA = true;
    if (!SUPER_ADMINS.includes(quiRestaure)) for (const cle of ["adminEmails", "adminCredentials"]) if (currentData[cle] === undefined) delete newData[cle]; else newData[cle] = currentData[cle];
    // 🕵️ Une restauration ne doit pas effacer le journal : on garde l'actuel et on la note
    newData.adminJournal = noterJournal(currentData.adminJournal, sanitize(String(body.email || "")).toLowerCase(), ip, ["♻️ Base restaurée depuis une sauvegarde"]);
    const { error: updateError } = await saveDB(newData);
    if (updateError) return json({ ok: false, reason: "Erreur lors de la restauration : " + String((updateError as { message?: string }).message ?? updateError) }, 500);

    const stats = {
      membres: Array.isArray(newData.membres) ? (newData.membres as unknown[]).length : 0,
      tournois: Array.isArray(newData.config_tournois) ? (newData.config_tournois as unknown[]).length : 0,
      actualites: Array.isArray(newData.actualites) ? (newData.actualites as unknown[]).length : 0,
    };
    return json({ ok: true, restoredAt: new Date().toISOString(), stats });
  }

  // ─── ACTION: Sauvegarder la DB en tant qu'admin membre ───
  if (action === "admin_save") {
    const email = sanitize(String(body.email || "")).toLowerCase();
    const code = sanitize(String(body.code || ""));
    const refusCle = cleRefusee(code);
    if (refusCle) return refusCle;
    let newData = body.data as Record<string, unknown>;
    if (!email || !code || !newData) return json({ ok: false, reason: "Données manquantes." }, 400);
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);

    const d = data.data as Record<string, unknown>;
    const verrouEssais = await cleVerrou(d, email, body, code);
    const bloque = adminBloque(verrouEssais, ip);
    if (bloque) return bloque;
    d.faqItems = questionsAide(d); // la même liste que celle envoyée à l'admin
    const membres = (d.membres || []) as Record<string, unknown>[];
    const adminEmailEntries = parseAdminEmails(d.adminEmails as unknown[] || []);
    const adminEmails = adminEmailEntries.map((e) => e.email);
    const adminCredentialsCheck = ((d.adminCredentials || []) as { email: string; code: string }[]);

    const validAdminCredSave = await findAdminCredByCredentials(adminCredentialsCheck, email, code, verrouEssais);
    const validMembreSave = await findMembreOuAdmin(membres, email, code);

    if (!validAdminCredSave && !validMembreSave) { adminEchec(verrouEssais, ip); return json({ ok: false, reason: "Identifiants incorrects." }); }
    if (!adminEmails.includes(email) && !validAdminCredSave) return json({ ok: false, reason: "Accès non autorisé." });
    const verrouSave = refusVerrou(d, email, ip, "admin_save"); // 🚨 verrou d'urgence
    if (verrouSave) return verrouSave;
    const appareilSave = await refusAppareil(d, email, body, ip); // 🔐 double vérification
    if (appareilSave) return appareilSave;

    // 🧱 Une liste reste une liste : un envoi abîmé (ou trafiqué) est refusé au lieu de casser le site
    const abimees = Object.keys(d).filter((cle) => Array.isArray(d[cle]) && newData[cle] !== undefined && newData[cle] !== null && !Array.isArray(newData[cle]));
    if (!isPlainObject(newData) || abimees.length) return json({ ok: false, reason: `Données invalides${abimees.length ? ` (${abimees.join(", ")})` : ""} : recharge la page.` }, 400);
    // 🔒 Lecture seule et sections autorisées : vérifiées par le serveur, pas seulement par l'écran
    const droits = droitsAdmin(d, email);
    if (droits.lectureSeule) return json({ ok: false, reason: "Compte admin en lecture seule : modification impossible." }, 403);
    if (droits.sections !== undefined) {
      // On compare à la version que l'admin a chargée (codes masqués des deux côtés) ; champs tenus par le serveur ignorés
      const reference = isPlainObject(body.base) ? (body.base as Record<string, unknown>) : d;
      const sansMasques = (v: unknown) => Array.isArray(v)
        ? v.map((x) => (isPlainObject(x) ? (({ code: _c, _codeHashed: _h, vuLe: _v, ...r }) => r)(x) : x))
        : v;
      const interdites = Object.keys(newData).filter((cle) => !CLES_POUR_TOUS.has(cle) && !CLES_DU_SERVEUR.includes(cle) && !LISTES_DU_SERVEUR.includes(cle)
        && !(Object.hasOwn(SECTION_DE_LA_CLE, cle) ? SECTION_DE_LA_CLE[cle] : []).some((x) => droits.sections!.includes(x)) && !sameValue(sansMasques(reference[cle]), sansMasques(newData[cle])));
      // Les mots de passe sont masqués dans la comparaison : un nouveau mot de passe d'adhérent se voit donc à part
      if (!droits.sections.includes("membres") && Array.isArray(newData.membres) && newData.membres.some((m) => isPlainObject(m) && m.code && !isHashedCode(String(m.code)) && m.code !== membres.find((x) => x.id === m.id)?.code)) interdites.push("membres");
      if (interdites.length) return json({ ok: false, reason: `Ton compte admin n'a pas accès à cette partie (${interdites.join(", ")}).` }, 403);
    }

    // Seuls les super-admins peuvent modifier la liste adminEmails (ajout/suppression)
    // (vérifié plus bas, une fois les changements réunis : adresses, mais aussi rubriques permises et lecture seule)

    // 🔒 L'admin envoie aussi la version de la base sur laquelle il a travaillé (base) :
    // on n'applique QUE ses changements par-dessus la base actuelle. Inscriptions,
    // commandes, votes… arrivés entre-temps sont conservés au lieu d'être écrasés.
    const clientBase = body.base;
    if (isPlainObject(clientBase)) {
      const { _rev: _rb, ...b } = clientBase;
      const { _rev: _rm, ...m } = newData;
      const { _rev: _rt, ...t } = d;
      newData = merge3(b, m, t) as Record<string, unknown>;
    }

    // 🔐 Double vérification et comptes admin : seul un super-administrateur peut y toucher (l'écran les cache déjà aux autres)
    const superAdmin = SUPER_ADMINS.includes(email);
    const coupeA2F = d.require2FA === true && newData.require2FA !== true;
    if (coupeA2F && !superAdmin) return json({ ok: false, reason: "Seul un super-administrateur peut couper la double vérification." }, 403);
    const comptesAdmin = (v: unknown) => (Array.isArray(v) ? v : []).filter(isPlainObject).map(({ code, _codeHashed: _h, ...c }) => ({ ...c, change: !!code && !isHashedCode(String(code)) }));
    const listeAdmins = (v: unknown) => parseAdminEmails((v as unknown[]) || []).sort((a, b) => a.email.localeCompare(b.email));
    if (!superAdmin && !sameValue(listeAdmins(d.adminEmails), listeAdmins(newData.adminEmails))) {
      return json({ ok: false, reason: "Seul un super-administrateur peut modifier la liste des admins." }, 403);
    }
    if (!superAdmin && !sameValue(comptesAdmin(adminCredentialsCheck).map((c) => ({ ...c, change: false })), comptesAdmin(newData.adminCredentials))) {
      return json({ ok: false, reason: "Seul un super-administrateur peut modifier les comptes admin." }, 403);
    }

    // 🔒 SÉCURITÉ : préserver les codes hashés et hasher les nouveaux codes en clair
    // Si le code envoyé est vide (= masqué côté admin) → garder l'ancien code de la DB
    // Si le code envoyé est nouveau et en clair → le hasher avant sauvegarde
    const oldMembresMap = new Map<string, Record<string, unknown>>();
    membres.forEach((m) => oldMembresMap.set(String(m.id || ""), m));
    const newMembres = (newData.membres || []) as Record<string, unknown>[];
    if (!superAdmin) for (const m of newMembres) {
      const avant = String(oldMembresMap.get(String(m.id || ""))?.email || "").toLowerCase().trim(), apres = String(m.email || "").toLowerCase().trim();
      const nouveauCode = !!m.code && !isHashedCode(String(m.code));
      if ((nouveauCode || avant !== apres) && [avant, apres].some((a) => a && a !== email && estAdminSite(d, a))) {
        return json({ ok: false, reason: "Le mot de passe et l'adresse d'un administrateur ne se changent que par un super-administrateur." }, 403);
      }
    }
    for (const m of newMembres) {
      // Nettoyer le flag de masquage (si présent) avant de sauvegarder
      delete (m as Record<string, unknown>)._codeHashed;
      const c = String(m.code || "");
      const choisiParLeBureau = !!c && !isHashedCode(c); // adhérent ajouté à la main : son code est provisoire
      if (!c) {
        // Code masqué côté admin → restaurer l'ancien code (hashé) depuis la DB
        const old = oldMembresMap.get(String(m.id || ""));
        if (old) m.code = old.code;
      } else if (!isHashedCode(c)) {
        // Nouveau code en clair → hasher avant sauvegarde
        m.code = await hashCode(c);
      } else {
        // Code déjà chiffré : celui de la base fait foi (un code chiffré ne vient jamais de l'écran)
        const old = oldMembresMap.get(String(m.id || ""));
        if (old) m.code = old.code;
      }
      // 👀 Date de visite : tenue par le serveur seul (le client ne peut ni l'effacer ni l'inventer)
      const ancienne = oldMembresMap.get(String(m.id || ""));
      if (ancienne?.vuLe) m.vuLe = ancienne.vuLe;
      else delete m.vuLe;
      // 🔑 Code provisoire : pareil, un écran admin ouvert avant la réinitialisation ne doit pas effacer la marque
      if (choisiParLeBureau || ancienne?.codeJustReset) m.codeJustReset = true;
      else delete m.codeJustReset;
      // 📜 Preuve d'acceptation des CGV : jamais effacée ni inventée depuis l'admin
      if (ancienne?.conditionsAcceptees) m.conditionsAcceptees = ancienne.conditionsAcceptees;
      else delete m.conditionsAcceptees;
    }

    const oldAdminCredsMap = new Map<string, { email: string; code: string }>();
    adminCredentialsCheck.forEach((c) => oldAdminCredsMap.set(String(c.email || "").toLowerCase(), c));
    const newAdminCreds = (newData.adminCredentials || []) as { email: string; code: string }[];
    for (const c of newAdminCreds) {
      delete (c as Record<string, unknown>)._codeHashed;
      const v = String(c.code || "");
      if (!v) {
        const old = oldAdminCredsMap.get(String(c.email || "").toLowerCase());
        if (old) c.code = old.code;
      } else if (!isHashedCode(v)) {
        if (v.length < CODE_MIN_ADMIN || codeTropFacile(v, String(c.email || ""))) return json({ ok: false, reason: `Mot de passe admin trop simple : au moins ${CODE_MIN_ADMIN} caractères.` }, 400);
        c.code = await hashCode(v);
      } else {
        c.code = oldAdminCredsMap.get(String(c.email || "").toLowerCase())?.code ?? ""; // un code déjà chiffré ne vient jamais de l'écran
      }
    }

    for (const cle of [...CLES_DU_SERVEUR, ...LISTES_DU_SERVEUR]) if (d[cle] === undefined) delete newData[cle]; else newData[cle] = d[cle];
    for (const c of newAdminCreds) { // mot de passe d'un admin changé : ses appareils doivent redonner un code
      const avant = oldAdminCredsMap.get(String(c.email || "").toLowerCase());
      if (avant && avant.code !== c.code) await oublierAppareils(newData, String(c.email || ""), String(c.email || "").toLowerCase() === email ? String(body.trustToken || "") : "");
    }
    if (coupeA2F) alerterProprietaire(d, "problemes", "🚨 Double vérification coupée", `${email} vient de couper la double vérification des admins. Si ce n'est pas voulu, réactive-la dans les paramètres.`, "a2f", versAdmin("admin-saison-securite"), "", true);
    // 🚫 Expéditeurs bloqués : format vérifié côté serveur (jamais un domaine de messagerie très répandu)
    if (newData.contactBloques !== undefined) newData.contactBloques = nettoyerContactBloques(newData.contactBloques);

    if (sameValue(newData.faqItems, FAQ_ORIGINE)) { delete newData.faqItems; delete d.faqItems; } // questions du site inchangées : on ne les recopie pas dans la base
    // 🕵️ Journal : ce que cet admin vient de changer (le journal lui-même n'est jamais modifiable par le client)
    const changements = resumeChangements(d, newData);
    newData.adminJournal = noterJournal(d.adminJournal, email, ip, changements); // (la copie d'avant est gardée par garderRetour, juste avant l'écriture)

    // 🚨 Alerte au propriétaire quand un AUTRE admin supprime quelque chose
    const suppressions = changements.filter((c) => COLLECTIONS_JOURNAL.some((x) => x.alerte && c.startsWith(`🗑 ${x.libelle} supprimé(e) : `)));
    if (suppressions.length > 0) alerterProprietaire(d, "problemes", `🗑 ${email} a supprimé ${suppressions.length > 1 ? `${suppressions.length} éléments` : "un élément"}`, suppressions.map((c) => c.replace(/^🗑\s*/, "")).join(", "), "suppression", versAdmin("admin-journal", "liste"), email);
    const brevoAlerte = Deno.env.get("BREVO_API_KEY");
    if (suppressions.length > 0 && email !== JOURNAL_PROPRIETAIRE && brevoAlerte) {
      const liste = suppressions.slice(0, 20);
      await mailsPartis(sendBrevo(brevoAlerte, {
        from: "SACCB <contact@saccb.fr>",
        to: [JOURNAL_PROPRIETAIRE],
        subject: `🗑 ${email} a supprimé ${suppressions.length > 1 ? suppressions.length + " éléments" : "un élément"} sur le site`,
        text: `${email} vient de supprimer :\n\n${liste.map((c) => "• " + c.replace(/^🗑\s*/, "")).join("\n")}\n\nSi c'est une erreur : Admin → Journal (privé) → bouton ↩️ Annuler.\nhttps://saccb.fr/admin/`,
        html: `<div style="font-family: Arial, sans-serif; max-width: 560px; color: #1f2937; line-height: 1.6; font-size: 15px;">
          <p><strong>${escapeHtml(email)}</strong> vient de supprimer :</p>
          <ul>${liste.map((c) => `<li>${escapeHtml(c.replace(/^🗑\s*/, ""))}</li>`).join("")}</ul>
          <p>Si c'est une erreur, va dans <strong>Admin → Journal (privé)</strong> et clique sur <strong>↩️ Annuler</strong> à côté de cette action.</p>
          <p><a href="https://saccb.fr/admin/" style="display:inline-block;background:#1e3a5f;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:bold">Ouvrir l'admin</a></p>
        </div>`,
      }).catch((e) => console.warn("[admin_save] alerte suppression:", e)));
    }

    // ⏳ Binôme retiré ou places ajoutées : la place est gardée pour le premier de la liste d'attente, prévenu par mail
    const aPrevenir = avancerAttente(newData);
    const { error: saveError } = await saveDB(newData);
    if (saveError) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    await prevenirAttente(newData, supabaseAdmin, aPrevenir);

    // 🔄 Sync Google Sheets en temps réel après chaque modification admin (fire and forget)
    const sheetsWebhookSync = Deno.env.get("SHEETS_WEBHOOK");
    if (sheetsWebhookSync) {
      fetch(sheetsWebhookSync, {
        method: "POST",
        body: JSON.stringify(pourSheets(newData)),
      }).catch((e) => console.warn("[admin_save] Sheets sync failed:", e));
    }

    // 👕 Notification automatique aux adhérents quand les commandes t-shirt s'ouvrent

    return json({ ok: true });
  }

  // ─── ACTION: Inscription publique (nouvelle personne ou renouvellement : voir « QUI PEUT S'INSCRIRE ») ───
  if (action === "add_membre") {
    // 🛡️ Honeypot anti-bot
    if (body.website || body.hp_url) {
      return json({ ok: true }); // fake success
    }
    // 📜 Vérifié avant les compteurs : un refus ici ne consomme pas d'essai
    if (body.conditionsAcceptees !== true) return json({ ok: false, reason: MSG_CONDITIONS }, 400);
    // 🔒 SÉCURITÉ : rate limit pour empêcher le spam d'inscriptions automatiques
    if (isRegistrationRateLimited(`adhesion:${ip}`, 12)) {
      return json({ ok: false, reason: "Trop d'inscriptions depuis cette connexion aujourd'hui. Réessayez plus tard ou écrivez-nous depuis la page Contact." }, 429);
    }
    const nom = sanitize(String(body.nom || ""));
    const email = sanitize(String(body.email || "")).toLowerCase();
    const tel = sanitize(String(body.tel || ""));
    const type = body.type === "Etudiant" ? "Etudiant" : "Adulte";
    const paymentMethod = body.paymentMethod === "virement" ? "virement" : "online";
    const code = sanitize(String(body.code || ""));
    const newsOptIn = body.newsOptIn === true || body.newsOptIn === "true";
    const photoConsent = body.photoConsent === true || body.photoConsent === "true";
    const sexe = body.sexe === "F" || body.sexe === "H" ? body.sexe : undefined; // F = fille/femme, H = garçon/homme
    const grouped = body.grouped === true; // plusieurs personnes inscrites ensemble avec la même adresse
    const remiseDemandee = body.remiseDemandee === true && type === "Adulte"; // 💶 demande de tarif adulte remisé

    // Validation
    if (!nom || nom.length < 2) return json({ ok: false, reason: "Nom invalide." }, 400);
    if (!isValidEmail(email)) return json({ ok: false, reason: "Email invalide." }, 400);
    // 🔒 Une même adresse ne peut pas recevoir des dizaines de mails d'inscription (même depuis plusieurs connexions)
    if (!grouped && isForgotEmailLimited("insc:" + email)) return json({ ok: false, reason: "Trop de tentatives pour cette adresse. Réessayez dans une heure." }, 429);
    if (!isValidPhone(tel)) return json({ ok: false, reason: "Téléphone invalide." }, 400);
    if (!code || code.length < 4) {
      return json({ ok: false, reason: "Le mot de passe doit contenir au moins 4 caractères." }, 400);
    }
    if (estCleSession(code)) return json({ ok: false, reason: "Choisissez un mot de passe." }, 400);
    if (codeTropFacile(code, email)) return json({ ok: false, reason: MSG_CODE_FACILE }, 400);

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    // 🔒 Vérifié aussi ici : cacher le formulaire ne suffit pas
    if (d.insc_open === false) return json({ ok: false, reason: "Les inscriptions sont fermées pour le moment." }, 403);

    const membres = listeDe(d, "membres");
    const demandes = demandesInscription(d);
    const cetteAdresse = (x: Record<string, unknown>) => String(x.email || "").toLowerCase() === email;
    const fiches = membres.filter(cetteAdresse);
    const fiche = fiches.find((m) => memeNom(m.nom, nom)); // déjà dans la liste : renouvellement

    if (fiche?.ok === true || (!grouped && !fiche && fiches.some((m) => m.ok === true))) {
      // 🔒 Message volontairement neutre (anti-énumération d'emails) tout en restant compréhensible pour un vrai adhérent
      return json({ ok: false, connexion: true, reason: grouped ? `${nom} est déjà inscrit(e) avec une adhésion active !` : "Une adhésion active existe déjà pour ces informations. Connectez-vous à votre espace adhérent ou contactez l'association." });
    }

    // 🔒 Nouveau mot de passe : 8 caractères. (Un adhérent qui renouvelle tape son mot de passe actuel, même plus court.)
    if (fiches.length === 0 && code.length < CODE_MIN) return json({ ok: false, reason: `Choisissez un mot de passe d'au moins ${CODE_MIN} caractères.` }, 400);

    // 🔒 Adresse déjà connue : il faut son mot de passe. Sinon un inconnu pourrait changer le nom et le mot de passe d'un
    // adhérent pas encore à jour, ou se greffer sur son compte (un paiement valide toutes les fiches de la même adresse).
    const aProuver = fiche ? [fiche] : [...fiches, ...demandes.filter(cetteAdresse)];
    if (aProuver.length > 0) {
      const verrou = isAccountLocked(email);
      if (verrou.locked) return json({ ok: false, reason: `Compte temporairement bloqué après plusieurs tentatives. Réessayez dans ${verrou.minutesLeft} min.` }, 429);
      let bonCode = !!(await findAdminCredByCredentials(listeDe(d, "adminCredentials") as { email: string; code: string }[], email, code));
      for (const x of aProuver) bonCode ||= await verifyCode(String(x.code || ""), code);
      if (!bonCode) {
        recordLoginFailure(email);
        return json(fiches.length > 0
          ? { ok: false, connexion: true, reason: "Une fiche existe déjà avec cette adresse mail. Connectez-vous à votre espace adhérent pour renouveler (« Code oublié ? » si besoin)." }
          : { ok: false, reason: "Une demande est déjà en attente avec cette adresse mail. Le bureau vous répondra par mail." });
      }
    }
    if (fiches.length > 0 && !fiche && !grouped) { // bon mot de passe, autre nom : on n'écrase jamais la fiche de quelqu'un
      return json({ ok: false, connexion: true, reason: `Cette adresse mail est déjà celle de ${extractFirstName(String(fiches[0].nom || "")) || "quelqu'un"}. Vous avez changé de nom ? Corrigez-le dans votre espace adhérent. Vous inscrivez quelqu'un d'autre ? Écrivez-nous depuis la page Contact.` });
    }

    const versSheets = () => { // Webhook Google Sheets (fire and forget)
      const sheetsWebhook = Deno.env.get("SHEETS_WEBHOOK");
      if (sheetsWebhook) fetch(sheetsWebhook, { method: "POST", body: JSON.stringify(pourSheets(d)) }).catch(() => {});
    };
    const resume = `${nom} (${remiseDemandee ? "tarif réduit demandé" : type}), ${paymentMethod === "online" ? "paiement en ligne" : "virement"}.`;

    // ── Renouvellement : sa fiche est mise à jour ──
    if (fiche) {
      Object.assign(fiche, { tel, type, paymentMethod, newsOptIn, photoConsent, ...(sexe ? { sexe } : {}) });
      noterConditions(d, fiche, "renouvellement");
      if (remiseDemandee) demanderRemise(d, fiche, "inscription");
      else delete fiche.remise;
      if ((await saveDB(d)).error) return json({ ok: false, reason: "Erreur serveur." }, 500);
      if (remiseDemandee) await notifierDemandeRemise(d, fiche);
      const mail = envoyerMailInscription(supabaseAdmin, "registration_pending", [email], mailInscriptionEnregistree(d, fiche, true));
      alerterProprietaire(d, "adherents", "🔁 Renouvellement", resume, `inscription-${fiche.id}`, versAdmin("admin-membres", fiche.id));
      versSheets();
      await mailsPartis(mail);
      return json({ ok: true, membreId: String(fiche.id), renewed: true });
    }

    // Vérifier quota (dynamique, 65 par défaut)
    if (membres.length >= ((d.quota as number) || 65)) return json({ ok: false, reason: "L'association est complète !" });

    const nouveau: Record<string, unknown> = {
      id: Date.now().toString(),
      nom, email, tel, type,
      ok: false,
      paymentMethod,
      code: await hashCode(code), // 🔒 Code hashé en base
      newsOptIn, photoConsent,
      ...(sexe ? { sexe } : {}),
    };
    noterConditions(d, nouveau, "inscription");
    if (remiseDemandee) demanderRemise(d, nouveau, "inscription");

    // ── Personne inconnue : sa demande attend la réponse du bureau ──
    // En groupe (un seul paiement pour tous), une personne inconnue suffit : toutes les nouvelles attendent.
    const groupe = (Array.isArray(body.groupe) ? body.groupe : []).filter(isPlainObject).slice(0, 5)
      .map((p) => ({ nom: sanitize(String(p.nom || "")), email: sanitize(String(p.email || "")).toLowerCase() }));
    const dejaDansLaListe = (p: { nom: string; email: string }) => membres.some((m) => String(m.email || "").toLowerCase() === p.email && memeNom(m.nom, p.nom));
    const connue = (p: { nom: string; email: string }) => dejaDansLaListe(p) || listeDe(d, "invitesInscription").some((i) => memeNom(i.nom, p.nom));
    if (d.validationInscriptions !== false && ![{ nom, email }, ...groupe].every(connue)) {
      const ancienne = demandes.find((x) => cetteAdresse(x) && memeNom(x.nom, nom)); // elle redemande : sa dernière version compte
      if (!ancienne && demandes.length >= DEMANDES_MAX) return json({ ok: false, reason: "Trop de demandes sont déjà en attente. Écrivez-nous depuis la page Contact." }, 429);
      const partie = listeDe(d, "formerMembers").filter((m) => cetteAdresse(m) || memeNom(m.nom, nom)).pop();
      const { ok: _ok, ...infos } = nouveau;
      const demande: Record<string, unknown> = {
        ...infos, demandeLe: new Date(Date.now()).toISOString(),
        ...(partie ? { dejaVenu: String(partie.saison || "précédente") } : {}),
        ...(ancienne ? { id: ancienne.id, justificatif: ancienne.justificatif, paiement: ancienne.paiement } : {}),
      };
      d.demandesInscription = [...demandes.filter((x) => x !== ancienne), demande];
      if ((await saveDB(d)).error) return json({ ok: false, reason: "Erreur serveur." }, 500);
      // Un seul mail (et une seule alerte) pour tout le groupe : à la première personne nouvelle
      const ensemble = groupe.filter((p) => p.email === email && !dejaDansLaListe(p)).map((p) => p.nom);
      if (ensemble.length === 0 || memeNom(ensemble[0], nom)) {
        const noms = ensemble.length > 1 ? ensemble : [nom];
        const mails = [
          envoyerMailInscription(supabaseAdmin, "demande_inscription", [email], mailDemandeRecue(d, demande, noms)),
          envoyerMailInscription(supabaseAdmin, "admin_demande_inscription", mailsDuBureau(d), mailBureauDemande(d, demande, noms)),
        ];
        alerterAdmins(d, "membres", "📝 Demande d'inscription", `${noms.join(", ")} : accepte ou refuse dans l'admin.`, `demande-${demande.id}`, versAdmin("admin-membres", demande.id));
        await mailsPartis(...mails);
      }
      return json({ ok: true, demande: true, membreId: String(demande.id) });
    }

    // ── Personne connue (ou validation coupée) : inscrite, elle peut payer ──
    d.membres = [...membres, nouveau];
    retirerInvitation(d, nom);
    if ((await saveDB(d)).error) return json({ ok: false, reason: "Erreur serveur." }, 500);
    if (remiseDemandee) await notifierDemandeRemise(d, nouveau);
    const mails = [
      envoyerMailInscription(supabaseAdmin, "registration_pending", [email], mailInscriptionEnregistree(d, nouveau, false)),
      // 🔔 Au bureau (liste « Emails de contact » des réglages, sinon les super-admins)
      envoyerMailInscription(supabaseAdmin, "admin_new_registration_notif", mailsDuBureau(d), mailBureauInscription(d, nouveau)),
    ];
    alerterProprietaire(d, "adherents", "🎉 Nouvelle inscription", resume, `inscription-${nouveau.id}`, versAdmin("admin-membres", nouveau.id));
    versSheets();
    await mailsPartis(...mails);
    return json({ ok: true, membreId: String(nouveau.id) });
  }

  // ─── ACTION: 🔔 Inscriptions fermées : « Me prévenir à la réouverture » ───
  if (action === "prevenir_reouverture") {
    if (body.website) return json({ ok: true }); // 🛡️ robot : faux succès
    const email = sanitize(String(body.email || "")).toLowerCase();
    if (!isValidEmail(email)) return json({ ok: false, reason: "Adresse mail invalide." }, 400);
    if (isRegistrationRateLimited(`reouverture:${ip}`, 5)) return json({ ok: false, reason: "Trop d'essais. Réessayez plus tard." }, 429);
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    if (d.insc_open !== false) return json({ ok: true, ouvertes: true });
    const liste = listeDe(d, "attenteReouverture");
    if (liste.some((x) => x.email === email)) return json({ ok: true }); // déjà notée
    if (liste.length >= 300) return json({ ok: false, reason: "La liste est pleine. Écrivez-nous depuis la page Contact." }, 429);
    d.attenteReouverture = [...liste, { id: crypto.randomUUID(), email, le: new Date(Date.now()).toISOString() }];
    if ((await saveDB(d)).error) return json({ ok: false, reason: "Erreur serveur." }, 500);
    alerterProprietaire(d, "adherents", "🔔 Quelqu'un attend la réouverture", `${email} veut être prévenu quand les inscriptions rouvriront (${liste.length + 1} en attente).`, "reouverture", versAdmin("admin-saison", "reouverture"));
    return json({ ok: true });
  }

  // ─── ACTION: 🔔 [ADMIN] Prévenir ceux qui attendent (op "envoyer", 20 par appel) ou retirer une adresse (op "retirer") ───
  if (action === "admin_prevenir_reouverture") {
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const qui = sanitize(String(body.adminEmail || body.email || "")).toLowerCase();
    const refusSection = sectionInterdite(d, qui, "saison");
    if (refusSection) return refusSection;
    const liste = listeDe(d, "attenteReouverture");
    let partis: Record<string, unknown>[] = [];
    if (body.op === "retirer") partis = liste.filter((x) => String(x.id) === String(body.id || ""));
    else {
      const brevoKey = Deno.env.get("BREVO_API_KEY");
      if (d.insc_open === false) return json({ ok: false, reason: "Ouvre d'abord les inscriptions." });
      if (!brevoKey) return json({ ok: false, reason: "Service email non configuré." });
      const mail = mailReouverture(d);
      for (const x of liste.slice(0, 20)) {
        const res = await sendBrevo(brevoKey, { from: "SACCB <contact@saccb.fr>", to: [String(x.email)], ...mail }).catch(() => null);
        if (res?.ok) partis.push(x);
        await sleep(EMAIL_THROTTLE_MS);
      }
    }
    // L'adresse ne servait qu'à ce mail : effacée dès qu'il est parti
    d.attenteReouverture = liste.filter((x) => !partis.includes(x));
    if ((await saveDB(d)).error) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    if (body.op !== "retirer" && partis.length > 0) {
      await mailAuJournal({ type: "reouverture", subject: mailReouverture(d).subject, recipients: partis.map(() => "(adresse effacée)"), sentBy: qui });
    }
    return json({ ok: true, envoyes: body.op === "retirer" ? 0 : partis.length, reste: listeDe(d, "attenteReouverture").length });
  }

  // ─── ACTION: 🎄 [ADMIN] Mails de fête : voir (aperçu), allumer / éteindre, ajouter un mot, s'envoyer un essai ───
  if (action === "admin_mails_fetes") {
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const qui = sanitize(String(body.adminEmail || body.email || "")).toLowerCase();
    const refusSection = sectionInterdite(d, qui, "emailing");
    if (refusSection) return refusSection;
    const aujourdhui = aujourdhuiParis(), an = Number(aujourdhui.slice(0, 4));
    const fete = MAILS_FETES.find((f) => f.id === body.id);
    if (body.op !== "voir" && !fete) return json({ ok: false, reason: "Mail inconnu." }, 400);
    const partis = (isPlainObject(d.mailsFetesPartis) ? d.mailsFetesPartis : {}) as Record<string, { date?: string }>;
    const prochaine = (f: MailFete) => [f.date(an), f.date(an + 1)].find((x) => x > aujourdhui || (joursEntre(x, aujourdhui) <= 1 && partis[f.id]?.date !== x))!;
    const programme = (f: MailFete) => partis[f.id]?.date === prochaine(f); // déjà confié au service d'envoi
    if (body.op === "regler" && fete) {
      if (programme(fete)) return json({ ok: false, reason: `Ce mail est déjà programmé : il part ${quandFete(fete, prochaine(fete))}. On ne peut plus le changer ici.` });
      const avant = reglageFete(d, fete.id);
      d.mailsFetes = { ...(isPlainObject(d.mailsFetes) ? d.mailsFetes : {}), [fete.id]: {
        actif: typeof body.actif === "boolean" ? body.actif : avant.actif,
        mot: typeof body.mot === "string" ? body.mot.replace(/[<>]/g, "").trim().slice(0, 600) : avant.mot,
      } };
      const apres = reglageFete(d, fete.id);
      noter(d, `${fete.emoji} Mail « ${fete.nom} » ${apres.actif !== avant.actif ? (apres.actif ? "allumé" : "éteint") : "modifié"}`);
      if ((await saveDB(d)).error) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    }
    const moi = extractFirstName(String(listeDe(d, "membres").find((m) => String(m.email || "").toLowerCase() === qui)?.nom || "")) || "Camille";
    const fabriquer = (f: MailFete) => mailFete(f, [moi], Number(prochaine(f).slice(0, 4)), reglageFete(d, f.id).mot);
    if (body.op === "essai" && fete) { // (seulement à l'admin qui clique)
      const brevoKey = Deno.env.get("BREVO_API_KEY");
      if (!brevoKey) return json({ ok: false, reason: "Service email non configuré." });
      const res = await sendBrevo(brevoKey, { from: "SACCB <contact@saccb.fr>", to: [qui], ...fabriquer(fete), resendDabord: true }).catch(() => null);
      return res?.ok ? json({ ok: true }) : json({ ok: false, reason: "Le mail d'essai n'est pas parti. Réessaie dans un instant." });
    }
    return json({ ok: true, destinataires: destinatairesFete(d).length, mails: MAILS_FETES.map((f) => {
      const m = fabriquer(f);
      return { id: f.id, nom: f.nom, emoji: f.emoji, date: prochaine(f), quand: quandFete(f, prochaine(f)), programme: programme(f), objet: m.subject, html: m.html.replaceAll("{{lien_desabonnement}}", "#"), ...reglageFete(d, f.id) };
    }).sort((a, b) => (a.date < b.date ? -1 : 1)) });
  }

  // ─── ACTION: ⚠️ Problème vu par un contrôle automatique extérieur (GitHub) : site injoignable, mise en ligne ou tâche ratée ───
  // Les textes sont fixés ici : l'appel dit seulement lequel.
  if (action === "signaler_probleme") {
    const secretTaches = Deno.env.get("CRON_SECRET");
    if (!secretTaches || !constantTimeEqual(String(body.secret || ""), secretTaches)) return json({ ok: false, reason: "Non autorisé." }, 401);
    const quoi = String(body.quoi || "");
    const probleme = PROBLEMES_EXTERIEURS.get(quoi);
    if (!probleme) return json({ ok: false, reason: "Problème inconnu." }, 400);
    return json({ ok: true, annonce: await signalerProbleme(quoi, probleme[0], probleme[1]) });
  }

  // ─── ACTION: 🚪 [ADMIN] Accepter ou refuser une demande d'inscription (ids : les personnes d'une même adresse) ───
  if (action === "admin_inscription_decision") {
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const qui = sanitize(String(body.adminEmail || body.email || "")).toLowerCase();
    const refusSection = sectionInterdite(d, qui, "membres");
    if (refusSection) return refusSection;

    const ids = (Array.isArray(body.ids) ? body.ids : []).map(String);
    const demandes = demandesInscription(d);
    const choisies = demandes.filter((x) => ids.includes(String(x.id)));
    const email = String(choisies[0]?.email || "").toLowerCase();
    if (!email || choisies.some((x) => String(x.email || "").toLowerCase() !== email)) return json({ ok: false, reason: "Demande introuvable : elle a peut-être déjà reçu une réponse." }, 404);
    const accepter = body.accepter === true;
    const membres = listeDe(d, "membres");
    // Ajoutée entre-temps à la main par le bureau : pas de double fiche
    const nouvelles = choisies.filter((x) => !membres.some((m) => String(m.email || "").toLowerCase() === email && memeNom(m.nom, x.nom)));
    const acceptees: Record<string, unknown>[] = [];
    if (accepter) {
      const places = ((d.quota as number) || 65) - membres.length;
      if (nouvelles.length > places) return json({ ok: false, reason: places <= 0 ? "Le club est complet : augmente le nombre de places dans « Saison & réglages » pour accepter cette demande." : `Il ne reste que ${places} place${places > 1 ? "s" : ""} : augmente le nombre de places dans « Saison & réglages ».` });
      for (const { demandeLe: _le, dejaVenu: _deja, paiement, ...infos } of nouvelles) {
        const paye = isPlainObject(paiement) ? paiement : null; // a payé avant la réponse du bureau
        acceptees.push({ ...infos, accepteLe: new Date(Date.now()).toISOString(), ok: !!paye, ...(paye ? { paymentDate: paye.le, paymentMethod: "online" } : {}) });
        retirerInvitation(d, infos.nom);
      }
      d.membres = [...membres, ...acceptees];
    }
    d.demandesInscription = demandes.filter((x) => !choisies.includes(x));
    d.adminJournal = noterJournal(d.adminJournal, qui, ip, choisies.map((x) => `${accepter ? "✅ Inscription acceptée" : "🚫 Inscription refusée"} : ${x.nom}`));
    if ((await saveDB(d)).error) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);

    if (!accepter) { // refusée : son justificatif de scolarité est effacé avec le reste (au bout de 6 mois, le temps de pouvoir revenir en arrière)
      const fichiers = choisies.map((x) => (x.justificatif as { path?: string } | undefined)?.path).filter((p): p is string => !!p);
      if (fichiers.length) await mettreALaCorbeille(supabaseAdmin, "justificatifs", fichiers);
    }
    const aEcrire = accepter ? acceptees.length > 0 : body.notify !== false;
    const mailEnvoye = aEcrire && await envoyerMailInscription(supabaseAdmin, accepter ? "demande_acceptee" : "demande_refusee", [email],
      accepter ? await mailDemandeAcceptee(d, acceptees) : mailDemandeRefusee(d, choisies[0].nom, String(body.message || "").replace(/[<>]/g, "").trim().slice(0, 1000)));
    return json({ ok: true, mailEnvoye, dejaInscrit: accepter && acceptees.length === 0 });
  }

  // ─── ACTION: Vérifier le statut de paiement d'un membre (retour HelloAsso) ───
  // ⚠️ SÉCURITÉ : cette action ne marque PLUS le paiement (l'ancienne version permettait
  // à n'importe qui de marquer un membre comme payé). Le paiement est uniquement validé
  // via le webhook HelloAsso (avec secret) ou manuellement par l'admin.
  // Cette action sert juste à vérifier l'état pour l'UX du retour HelloAsso.
  if (action === "mark_paid") {
    const membreId = String(body.membreId || "");
    if (!membreId) return json({ ok: false }, 400);

    const { data, error } = await loadDB();

    if (error || !data) return json({ ok: false }, 500);

    const currentData = data.data as Record<string, unknown>;
    const membres = (currentData.membres || []) as Record<string, unknown>[];

    // On retourne juste le statut actuel (déjà payé ou pas), sans modification
    const membre = membres.find((m) => m.id === membreId);
    if (!membre) return json({ ok: false, reason: "Membre introuvable." });

    return json({ ok: true, paid: membre.ok === true });
  }


  // ─── ACTION: Sync Google Sheets (appelé depuis l'admin après saveDB) ───
  if (action === "sync_sheets") {
    // 🔒 SÉCURITÉ : Auth admin obligatoire (sinon n'importe qui peut spammer le webhook Sheets)
    const { data: dbDataSync } = await loadDB();
    if (!dbDataSync) return json({ ok: false }, 500);
    const dSync = dbDataSync.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, dSync);
    if (authError) return authError;

    const sheetsWebhook = Deno.env.get("SHEETS_WEBHOOK");
    if (sheetsWebhook) {
      fetch(sheetsWebhook, {
        method: "POST",
        body: JSON.stringify(pourSheets(dSync)), // (la base du serveur, jamais ce que l'écran envoie)
      }).catch(() => {});
    }
    return json({ ok: true });
  }

  // ─── ACTION: Inscription tournoi ───
  if (action === "register_tournoi") {
    // 🔒 SÉCURITÉ : rate limit pour empêcher le spam d'inscriptions tournoi
    if (isRegistrationRateLimited(`tournoi:${ip}`, 30)) {
      return json({ ok: false, reason: "Trop d'inscriptions depuis cette connexion aujourd'hui. Réessayez plus tard ou contactez le bureau." }, 429);
    }
    const tournoiId = sanitize(String(body.tournoiId || ""));
    const p1 = sanitize(String(body.p1 || ""));
    const p2 = sanitize(String(body.p2 || ""));
    // 🔒 SÉCURITÉ : auth membre obligatoire pour s'inscrire à un tournoi
    const memberEmail = sanitize(String(body.email || "")).toLowerCase();
    const memberCode = sanitize(String(body.code || ""));

    if (!tournoiId || !p1 || !p2) return json({ ok: false, reason: "Champs manquants." }, 400);
    if (p1.length < 2 || p2.length < 2) return json({ ok: false, reason: "Noms trop courts." }, 400);
    if (!memberEmail || !memberCode) return json({ ok: false, reason: "Vous devez être connecté pour vous inscrire à un tournoi." }, 401);

    const { data, error } = await loadDB();

    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);

    // 🔒 Vérifier que le membre existe ET qu'il a payé son adhésion
    const dbDataReg = data.data as Record<string, unknown>;
    const membresReg = (dbDataReg.membres || []) as Record<string, unknown>[];
    const membreReg = await findMembreOuAdmin(membresReg, memberEmail, memberCode);
    if (!membreReg) return json({ ok: false, reason: "Identifiants incorrects." }, 401);
    if (membreReg.ok !== true) return json({ ok: false, reason: "Votre adhésion doit être validée pour vous inscrire à un tournoi." }, 403);

    const currentData = data.data as Record<string, unknown>;
    const tournois = (currentData.config_tournois || []) as Record<string, unknown>[];
    const inscrits = (currentData.inscrits_tournoi || []) as Record<string, unknown>[];

    const tournoi = tournois.find((t) => t.id === tournoiId);
    if (!tournoi) return json({ ok: false, reason: "Tournoi introuvable." });
    // Une page restée ouverte peut encore montrer « S'inscrire » après la date limite
    if (!tournoiOuvert(tournoi)) return json({ ok: false, reason: "Les inscriptions sont fermées pour ce tournoi." });
    if (memeNom(p1, p2)) return json({ ok: false, reason: "Choisis deux joueurs différents." });

    // Vérifier quota
    const tournoiInscrits = inscrits.filter((i) => i.tournoiId === tournoiId);
    // Les deux partenaires s'inscrivent souvent chacun de leur côté : le binôme ne doit pas prendre deux places
    for (const joueur of [p1, p2]) {
      const deja = tournoiInscrits.find((i) => memeJoueur(i, { joueurs: joueur }));
      if (deja) return json({ ok: false, reason: `${joueur} est déjà inscrit(e) à ce tournoi (${deja.joueurs}).` });
    }
    if (tournoi.quota && tournoiInscrits.length >= (tournoi.quota as number)) {
      return json({ ok: false, reason: "Ce tournoi est complet !" });
    }
    // ⏳ Une place libérée est d'abord pour la liste d'attente
    const devant = fileAttente(currentData, tournoiId).filter((e) => !memeJoueur(e, { joueurs: `${p1} / ${p2}` }));
    if (placesLibres(currentData, tournoi) <= devant.length) {
      return json({ ok: false, reason: "La place qui reste est gardée pour la liste d'attente. Vous pouvez vous y inscrire : rechargez la page." });
    }

    // Covoiturage (optionnel)
    const covoRaw = body.covoiturage as Record<string, unknown> | undefined;
    const covoData = covoRaw && typeof covoRaw === "object" && Number(covoRaw.seats) > 0
      ? {
          seats: Math.min(Math.max(1, Number(covoRaw.seats)), 7),
          depart: covoRaw.depart ? String(covoRaw.depart).slice(0, 100) : undefined,
          contact: covoRaw.contact ? String(covoRaw.contact).slice(0, 100) : undefined,
        }
      : null;

    const newInscrit: Record<string, unknown> = {
      id: crypto.randomUUID(), // (l'heure seule : deux inscriptions à la même milliseconde se remplaçaient)
      tournoiId,
      joueurs: `${p1} / ${p2}`,
    };
    if (covoData) newInscrit.covoiturage = covoData;

    inscrits.push(newInscrit);
    currentData.inscrits_tournoi = inscrits;
    const aPrevenir = avancerAttente(currentData);

    const { error: updateError } = await saveDB(currentData);

    if (updateError) return json({ ok: false, reason: "Erreur serveur." }, 500);
    await prevenirAttente(currentData, supabaseAdmin, aPrevenir);
    alerterProprietaire(currentData, "tournois", `🏸 ${tournoi.name}`, `${p1} / ${p2} : inscrits (${tournoiInscrits.length + 1}${tournoi.quota ? ` sur ${tournoi.quota}` : ""}).`, `tournoi-${newInscrit.id}`, versAdmin("admin-inscriptions", newInscrit.id), memberEmail);

    const sheetsWebhook = Deno.env.get("SHEETS_WEBHOOK");
    if (sheetsWebhook) {
      fetch(sheetsWebhook, {
        method: "POST",
        body: JSON.stringify(pourSheets(currentData)),
      }).catch(() => {});
    }

    return json({ ok: true });
  }

  // ─── ACTION: 🤝 « Je cherche un partenaire » et ⏳ liste d'attente (adhérent connecté et à jour) ───
  if (action === "tournoi_partenaire" || action === "tournoi_attente") {
    if (isRegistrationRateLimited(`tournoi-listes:${ip}`, 60)) return json({ ok: false, reason: "Trop d'essais aujourd'hui. Réessaie plus tard." }, 429);
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const moi = (await membreDeSession(listeDe(d, "membres"), body))?.membre;
    if (!moi) return json({ ok: false, reason: "Session expirée, reconnecte-toi." }, 401);
    if (moi.ok !== true) return json({ ok: false, reason: "Ton adhésion doit être validée." }, 403);
    const t = listeDe(d, "config_tournois").find((x) => x.id === String(body.tournoiId || ""));
    if (!t) return json({ ok: false, reason: "Tournoi introuvable." }, 404);
    const op = String(body.op || "");
    const le = new Date(Date.now()).toISOString();
    let alerte: [string, string] | null = null;
    if (op !== "retirer" && op !== "quitter" && !tournoiOuvert(t)) return json({ ok: false, reason: "Les inscriptions sont fermées pour ce tournoi." }, 403);

    if (action === "tournoi_partenaire") {
      const autres = listeDe(d, "cherchePartenaire").filter((c) => !(c.tournoiId === t.id && String(c.membreId) === String(moi.id)));
      if (op === "retirer") d.cherchePartenaire = autres;
      else if (op === "chercher") {
        const contact = sanitize(String(body.contact || "")).slice(0, 60), mot = sanitize(String(body.mot || "")).slice(0, 120);
        if (contact.length < 3) return json({ ok: false, reason: "Indique comment te joindre (téléphone, WhatsApp…)." }, 400);
        if (inscritsAu(d, t.id).some((i) => memeJoueur(i, { joueurs: moi.nom }))) return json({ ok: false, reason: "Tu es déjà inscrit(e) à ce tournoi." }, 400);
        d.cherchePartenaire = [...autres, { id: crypto.randomUUID(), tournoiId: t.id, membreId: String(moi.id), nom: String(moi.nom || ""), contact, ...(mot ? { mot } : {}), le }];
        alerte = [`🤝 ${t.name}`, `${moi.nom} cherche un partenaire.`];
      } else return json({ ok: false, reason: "Action inconnue." }, 400);
    } else {
      const liste = listeDe(d, "attenteTournois");
      const mienne = fileAttente(d, t.id).find((e) => String(e.membreId) === String(moi.id) || memeJoueur(e, { joueurs: moi.nom }));
      if (op === "inscrire") {
        const p1 = sanitize(String(body.p1 || "")), p2 = sanitize(String(body.p2 || ""));
        if (p1.length < 2 || p2.length < 2 || memeNom(p1, p2)) return json({ ok: false, reason: "Choisis les deux joueurs." }, 400);
        const joueurs = `${p1} / ${p2}`;
        if (inscritsAu(d, t.id).some((i) => memeJoueur(i, { joueurs }))) return json({ ok: false, reason: "L'un des deux joueurs est déjà inscrit à ce tournoi." }, 400);
        const file = fileAttente(d, t.id);
        if (mienne || file.some((e) => memeJoueur(e, { joueurs }))) return json({ ok: false, reason: "Ce binôme est déjà sur la liste d'attente." }, 400);
        if (placesLibres(d, t) > file.length) return json({ ok: false, reason: "Il reste de la place : inscris-toi directement (recharge la page)." }, 400);
        d.attenteTournois = [...liste, { id: crypto.randomUUID(), tournoiId: t.id, membreId: String(moi.id), joueurs, le }];
        alerte = [`⏳ ${t.name}`, `${joueurs} : sur la liste d'attente (n° ${file.length + 1}).`];
      } else if (op === "quitter") {
        if (mienne) { d.attenteTournois = liste.filter((e) => e.id !== mienne.id); alerte = [`⏳ ${t.name}`, `${mienne.joueurs} : ont quitté la liste d'attente.`]; }
      } else if (op === "prendre") {
        if (!mienne?.jusqua) return json({ ok: false, reason: "Cette place n'est plus gardée pour toi. Recharge la page." }, 400);
        if (placesLibres(d, t) <= 0) return json({ ok: false, reason: "Le tournoi est de nouveau complet." }, 400);
        d.inscrits_tournoi = [...listeDe(d, "inscrits_tournoi"), { id: crypto.randomUUID(), tournoiId: t.id, joueurs: mienne.joueurs }];
        alerte = [`🏸 ${t.name}`, `${mienne.joueurs} : inscrits depuis la liste d'attente (${inscritsAu(d, t.id).length}${t.quota ? ` sur ${t.quota}` : ""}).`];
      } else return json({ ok: false, reason: "Action inconnue." }, 400);
    }
    const aPrevenir = avancerAttente(d);
    const { error: saveError } = await saveDB(d);
    if (saveError) return json({ ok: false, reason: "Erreur serveur." }, 500);
    if (alerte) alerterProprietaire(d, "tournois", alerte[0], alerte[1], `${action}-${t.id}-${moi.id}`, versAdmin("admin-inscriptions", t.id), String(moi.email || ""));
    await prevenirAttente(d, supabaseAdmin, aPrevenir);
    return json({ ok: true, ...listesPartenaires(d, moi) });
  }

  // ─── ACTION: 🏸 « Je viens » / « je ne viens plus » à une séance de la semaine (adhérent à jour) ───
  if (action === "sondage_repondre") {
    if (isRegistrationRateLimited(`sondage:${ip}`, 300)) return json({ ok: false, reason: "Trop d'essais aujourd'hui. Réessaie plus tard." }, 429);
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const moi = (await membreDeSession(listeDe(d, "membres"), body))?.membre;
    if (!moi) return json({ ok: false, reason: "Session expirée, reconnecte-toi." }, 401);
    if (moi.ok !== true) return json({ ok: false, reason: "Ton adhésion doit être validée pour répondre." }, 403);
    const seance = vueSondage(d, moi, false)?.seances.find((s) => s.id === String(body.seance || ""));
    // (page restée ouverte depuis la semaine d'avant : on lui rend le sondage du moment)
    if (!seance || seance.passee) return json({ ok: false, reason: "Cette séance n'est plus dans le sondage.", sondage: vueSondage(d, moi, true) });
    const id = `${seance.id}|${moi.id}`;
    if (seance.moi !== (body.oui === true)) {
      d.votesSemaine = body.oui === true ? [...listeDe(d, "votesSemaine"), { id }] : listeDe(d, "votesSemaine").filter((v) => v.id !== id);
      rangerVotesSemaine(d);
      if ((await saveDB(d)).error) return json({ ok: false, reason: "Erreur serveur." }, 500);
    }
    return json({ ok: true, sondage: vueSondage(d, moi, true) });
  }

  // ─── ACTION: 🏸 [ADMIN] Sondage de la semaine : voir (avec les noms), allumer / éteindre, question, jour et heure, jour sans séance ───
  if (action === "admin_sondage_semaine") {
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const qui = sanitize(String(body.adminEmail || body.email || "")).toLowerCase();
    const refusSection = sectionInterdite(d, qui, "engagement");
    if (refusSection) return refusSection;
    if (body.op === "regler") {
      const avant = reglageSondage(d), auj = aujourdhuiParis(new Date(Date.now()));
      const nombre = (v: unknown, max: number, sinon: number) => Number.isInteger(v) && Number(v) >= 0 && Number(v) <= max ? Number(v) : sinon;
      let fermes = avant.fermes.filter((x) => x >= jourPlus(auj, -SONDAGE_MEMOIRE_JOURS));
      if (/^\d{4}-\d{2}-\d{2}$/.test(String(body.date || ""))) fermes = [...fermes.filter((x) => x !== body.date), ...(body.ferme === true ? [String(body.date)] : [])];
      const apres = {
        actif: typeof body.actif === "boolean" ? body.actif : avant.actif,
        question: typeof body.question === "string" ? body.question.replace(/[<>]/g, "").trim().slice(0, 120) || SONDAGE_QUESTION : avant.question,
        jour: nombre(body.jour, 6, avant.jour), heure: nombre(body.heure, 23, avant.heure), fermes, ajouts: avant.ajouts,
      };
      d.sondageSemaine = apres;
      d.adminJournal = noterJournal(d.adminJournal, qui, ip, [`🏸 Sondage de la semaine ${apres.actif !== avant.actif ? (apres.actif ? "allumé" : "éteint") : "modifié"}`]);
      if ((await saveDB(d)).error) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    }
    // Une séance en plus, pour une seule date ; et la retirer (les réponses restent : remise au même moment, elle les retrouve)
    if (body.op === "ajouter" || body.op === "enlever") {
      const avant = reglageSondage(d), auj = aujourdhuiParis(new Date(Date.now()));
      let ajouts = avant.ajouts.filter((x) => x.date >= jourPlus(auj, -SONDAGE_MEMOIRE_JOURS)), ligne = "";
      if (body.op === "ajouter") {
        const date = String(body.date || ""), heure = String(body.horaire || "");
        if (!vraiJour(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(heure)) return json({ ok: false, reason: "Choisis un jour et une heure." });
        if (date < auj) return json({ ok: false, reason: "Ce jour est déjà passé." });
        if (date > jourPlus(auj, 92)) return json({ ok: false, reason: "C'est trop loin : choisis un jour dans les trois mois." });
        const nouvelle = seanceEnPlus({ date, heure });
        const meme = seancesSemaine(d, date, 23).find((s) => s.date === date && s.heure === nouvelle.heure);
        if (meme && !meme.ajout && avant.fermes.includes(date)) return json({ ok: false, reason: "Cette séance est déjà dans la liste : touche « Remettre »." });
        if (meme || ajouts.some((x) => x.date === date && x.heure === heure)) return json({ ok: false, reason: "Il y a déjà une séance ce jour-là à cette heure." });
        if (ajouts.filter((x) => x.date >= auj).length >= 20) return json({ ok: false, reason: "Il y a déjà 20 séances ajoutées. Retires-en une d'abord." });
        ajouts = [...ajouts, { date, heure }];
        ligne = `séance ajoutée, ${dateLongueFr(date)} à ${nouvelle.heure}`;
      } else {
        const x = ajouts.find((y) => seanceEnPlus(y).id === body.id);
        ajouts = ajouts.filter((y) => y !== x);
        if (x) ligne = `séance ajoutée retirée, ${dateLongueFr(x.date)} à ${seanceEnPlus(x).heure}`;
      }
      if (ligne) {
        d.sondageSemaine = { ...avant, ajouts };
        d.adminJournal = noterJournal(d.adminJournal, qui, ip, [`🏸 Sondage de la semaine : ${ligne}`]);
        if ((await saveDB(d)).error) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
      }
    }
    const { fermes: _f, ajouts, ...reglage } = reglageSondage(d);
    const seances = vueSondage(d, undefined, true, true)!.seances, auj = aujourdhuiParis(new Date(Date.now()));
    return json({ ok: true, ...reglage, seances,
      plusTard: ajouts.map(seanceEnPlus).filter((x) => x.date >= auj && !seances.some((s) => s.id === x.id)).sort((a, b) => (a.id < b.id ? -1 : 1)),
      passees: affluenceSondage(d) });
  }

  // ─── ACTION: 🏛️ Répondre à la convocation : je viens, je donne mon pouvoir à…, je ne viens pas (adhérent convoqué) ───
  if (action === "ag_repondre") {
    if (isRegistrationRateLimited(`ag:${ip}`, 200)) return json({ ok: false, reason: "Trop d'essais aujourd'hui. Réessaie plus tard." }, 429);
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const moi = (await membreDeSession(listeDe(d, "membres"), body))?.membre;
    if (!moi) return json({ ok: false, reason: "Session expirée, reconnecte-toi." }, 401);
    const refus = repondreAG(d, moi, String(body.ag || ""), String(body.choix || ""), sanitize(String(body.a || "")), memeNom);
    if (!refus && (await saveDB(d)).error) return json({ ok: false, reason: "Erreur serveur." }, 500);
    return json({ ok: !refus, ...(refus ? { reason: refus } : {}), assemblees: vueAssemblees(d, moi) });
  }

  // ─── ACTION: 🏛️ [ADMIN] Assemblées générales : voir, préparer, annuler, envoyer la convocation (par petits paquets) et le rappel ───
  if (action === "admin_ag_voir" || action === "admin_convocation_ag") {
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const op = action === "admin_ag_voir" ? "voir" : String(body.op || "");
    const voir = (plus: Record<string, unknown> = {}) => {
      const membres = listeDe(d, "membres"), club = (isPlainObject(d.clubConfig) ? d.clubConfig : {}) as Record<string, unknown>;
      return json({ ok: true, ...plus, assemblees: assembleesDe(d).map((ag) => vueBureau(d, ag, extractFirstName)),
        lieuHabituel: [club.salleName || "Salle Paul Vatine", club.salleAdresse || "30bis Rue Georges Boissaye du Bocage, 76310 Sainte-Adresse"].join(", "),
        aJour: membres.filter((m) => m.ok === true).length, nonPayes: membres.filter((m) => m.ok !== true && m.enAttente !== true).length });
    };
    if (op === "voir") return voir();
    const ag = assembleesDe(d).find((x) => x.id === String(body.id || ""));
    const passee = !!ag && ag.date < aujourdhuiParis(new Date(Date.now()));
    const nom = (x: AG) => `Assemblée générale du ${dateFr(new Date(`${x.date}T12:00:00Z`))}`;
    const remplacer = (x: AG) => { d.assemblees = assembleesDe(d).map((y) => (y.id === x.id ? x : y)); };
    const maintenant = new Date(Date.now()).toISOString();

    if (op === "enregistrer") {
      if (body.id && (!ag || ag.annulee || passee)) return json({ ok: false, reason: "Cette assemblée ne peut plus être changée." });
      const f = lireFormulaire(body.ag);
      if (typeof f === "string") return json({ ok: false, reason: f });
      const suite: AG = ag ? { ...ag, ...f } : { id: `ag-${Date.now()}`, ...f, saison: saisonCle(d), creeLe: maintenant };
      if (ag) remplacer(suite); else d.assemblees = [...assembleesDe(d), suite];
      noter(d, `🏛️ ${nom(suite)} ${ag ? "modifiée" : "préparée"}`);
      if ((await saveDB(d)).error) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
      return voir({ id: suite.id });
    }
    if (!ag) return json({ ok: false, reason: "Cette assemblée n'existe plus. Recharge la page." });
    if (op === "annuler" || op === "remettre") {
      if (passee && envoisDe(d)[ag.id]) return json({ ok: false, reason: "Cette assemblée est déjà passée." });
      const { annulee: _a, ...reste } = ag;
      if (op === "remettre") remplacer(reste);
      else if (envoisDe(d)[ag.id]) remplacer({ ...ag, annulee: maintenant });
      else d.assemblees = assembleesDe(d).filter((x) => x.id !== ag.id); // (jamais envoyée : un brouillon qu'on jette ; le Journal peut le rendre)
      noter(d, `🏛️ ${nom(ag)} ${op === "remettre" ? "remise en place" : envoisDe(d)[ag.id] ? "annulée" : "effacée avant envoi"}`);
      if ((await saveDB(d)).error) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
      return voir();
    }

    // ── Les mails ──
    if (op !== "essai" && op !== "envoyer" && op !== "relancer") return json({ ok: false, reason: "Action inconnue." }, 400);
    if (ag.annulee || passee) return json({ ok: false, reason: ag.annulee ? "Cette assemblée est annulée." : "Cette assemblée est déjà passée." });
    const pdf = String(body.pdf || "");
    if (!/^JVBERi[A-Za-z0-9+/]+=*$/.test(pdf) || pdf.length > 2_800_000) return json({ ok: false, reason: "Le PDF de la convocation n'a pas pu être préparé. Recharge la page et réessaie." });
    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (!brevoKey) return json({ ok: false, reason: "Service email non configuré." });
    const jourAG = `${dateLongueFr(ag.date)} ${ag.date.slice(0, 4)}`;
    const signature = d.presidentName ? `${d.presidentName}\npour le bureau du SACCB` : "Le bureau du SACCB";
    const ecrire = async (a: string, prenoms: string[], sorte: "convocation" | "corrigee" | "rappel", essai = false) => {
      const m = mailConvocation(ag, prenoms, sorte, jourAG, signature);
      const res = await sendBrevo(brevoKey, {
        from: "SACCB <contact@saccb.fr>", to: [a], subject: `${essai ? "[Essai] " : ""}${m.subject}`, html: cadreMail(m.html), resendDabord: true,
        attachments: [{ filename: `Convocation-AG-SACCB-${ag.date}.pdf`, content: pdf }],
      }).catch(() => null);
      return res?.ok === true;
    };
    if (op === "essai") { // (seulement à l'admin qui clique)
      const prenom = extractFirstName(String(listeDe(d, "membres").find((m) => String(m.email || "").toLowerCase() === quiAdmin)?.nom || "")) || "Camille";
      if (!(await ecrire(quiAdmin, [prenom], "convocation", true))) return json({ ok: false, reason: "Le mail d'essai n'est pas parti. Réessaie dans un instant." });
      return voir();
    }

    const avant = envoisDe(d)[ag.id] as EnvoiAG | undefined, rappel = op === "relancer";
    let envoi: EnvoiAG;
    if (rappel) {
      if (!avant) return json({ ok: false, reason: "Envoie d'abord la convocation." });
      if (body.debut === true && avant.rappel?.fini && aujourdhuiParis(new Date(avant.rappel.le)) === aujourdhuiParis(new Date(Date.now()))) return json({ ok: false, reason: "Un rappel est déjà parti aujourd'hui. Attends demain pour en refaire un." });
      envoi = avant.rappel && !(body.debut === true && avant.rappel.fini) ? avant : { ...avant, rappel: { le: maintenant, partis: [], rates: [] } };
    } else if (!avant) envoi = { le: maintenant, contenu: contenuAG(ag), partis: [], rates: [] };
    else if (body.debut === true && avant.contenu !== contenuAG(ag)) envoi = { le: maintenant, contenu: contenuAG(ag), partis: [], rates: [], corrigee: true };
    else envoi = avant;
    const { enCours, ...suivi } = rappel ? envoi.rappel! : envoi;
    const paquet = (rappel ? avant?.rappel : avant)?.enCours; // (un autre admin est peut-être en train d'envoyer)
    if (paquet && Date.now() - Date.parse(paquet.le) < 3 * 60_000) return json({ ok: false, reason: "Un envoi est déjà en cours. Attends trois minutes, puis recharge la page." });
    if (body.reessayer === true) suivi.rates = [];
    if (enCours) suivi.rates = [...new Set([...suivi.rates, ...enCours.emails])];
    const { enCours: _vieux, ...envoiNet } = envoi;
    const restants = destinatairesAG(d, ag, extractFirstName, rappel).filter((x) => !suivi.partis.includes(x.email) && !suivi.rates.includes(x.email));
    const lot = restants.slice(0, 8), reste = restants.length - lot.length, dejaPartis = suivi.partis;
    const garder = (x: Partial<EnvoiAG>) => { d.envoisAG = { ...envoisDe(d), [ag.id]: rappel ? { ...envoi, rappel: { ...suivi, ...x } } : { ...envoiNet, ...suivi, ...x } }; };
    const titre = rappel ? "Rappel de la convocation" : envoi.corrigee ? "Convocation corrigée" : "Convocation";
    // Noté AVANT de partir : une coupure au milieu, et la suite reprend sans que personne ne reçoive deux fois le même mail
    garder({ ...(lot.length > 0 ? { enCours: { le: maintenant, emails: lot.map((x) => x.email) } } : {}), fini: false });
    if (dejaPartis.length === 0 && lot.length > 0) noter(d, `🏛️ ${nom(ag)} : envoi commencé (${titre.toLowerCase()})`);
    if ((await saveDB(d)).error) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    const rates: string[] = [];
    for (const x of lot) {
      if (!(await ecrire(x.email, x.prenoms, rappel ? "rappel" : envoi.corrigee ? "corrigee" : "convocation"))) rates.push(x.email);
      await sleep(EMAIL_THROTTLE_MS);
    }
    const panne = lot.length >= 3 && rates.length === lot.length; // (les deux services de mail en panne : ce paquet n'est pas compté, il repartira)
    const partis = panne ? dejaPartis : [...dejaPartis, ...lot.map((x) => x.email).filter((e) => !rates.includes(e))];
    garder({ partis, rates: panne ? suivi.rates : [...suivi.rates, ...rates], fini: !panne && reste === 0 });
    if ((await saveDB(d)).error) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    if (panne) return json({ ok: false, panne: true, reason: "Les mails ne partent pas en ce moment. Rien n'est perdu : réessaie plus tard, l'envoi reprendra où il en est." });
    if (reste === 0 && lot.length > 0) await mailAuJournal({
      type: "convocation_ag", subject: `${titre} : ${nom(ag)}`, sentBy: quiAdmin,
      // (envoi déjà fini une première fois : seulement ceux d'aujourd'hui, ajoutés ou réessayés)
      ...(suivi.fini ? { recipients: lot.map((x) => x.email), sentCount: lot.length - rates.length } : { recipients: [...partis, ...suivi.rates, ...rates], sentCount: partis.length }),
      status: suivi.rates.length + rates.length === 0 ? "sent" : partis.length > 0 ? "partial" : "failed", attachmentNames: [`Convocation-AG-SACCB-${ag.date}.pdf`],
    });
    return voir({ reste });
  }

  // ─── ACTION: 👥 Passer à une autre personne du même compte (même mail, même mot de passe) ───
  if (action === "changer_profil") {
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const membres = listeDe(d, "membres");
    const moi = (await membreDeSession(membres, body))?.membre;
    if (!moi) return json({ ok: false, reason: "Session expirée, reconnecte-toi." }, 401);
    const email = String(moi.email || "").toLowerCase();
    const cible = membres.find((m) => String(m.id) === String(body.vers || "") && String(m.email || "").toLowerCase() === email);
    if (!cible) return json({ ok: false, reason: "Cette personne n'est pas sur ton compte. Recharge la page." }, 404);
    const code = sanitize(String(body.code || ""));
    if (!code) return json({ ok: false, reason: "Déconnecte-toi puis reconnecte-toi pour changer de personne." }, 401);
    const trouve = await findMembreOuAdmin(membres, email, code, String(cible.id));
    if (!trouve) return json({ ok: false, reason: "Mot de passe à confirmer : déconnecte-toi puis reconnecte-toi." }, 401);
    if (trouve !== cible) return json({ ok: false, reason: `${extractFirstName(String(cible.nom || "")) || "Cette personne"} a un autre mot de passe. Pour remettre le même à tout le monde : déconnecte-toi, puis « Code oublié ? ».` }, 403);
    if (needsRehash(String(cible.code || "")) && await verifyCode(String(cible.code || ""), code)) {
      const nouveau = await migrateCodeIfNeeded(supabaseAdmin, d, { type: "membre", id: String(cible.id), plainCode: code });
      if (nouveau) cible.code = nouveau;
    }
    return json({
      ok: true,
      paid: cible.ok === true,
      membre: {
        id: cible.id, nom: cible.nom, type: cible.type, email: cible.email, newsOptIn: cible.newsOptIn !== false,
        tournoisIgnored: Array.isArray(cible.tournoisIgnored) ? cible.tournoisIgnored : [],
        renewalSkippedFor: cible.renewalSkippedFor ? String(cible.renewalSkippedFor) : undefined,
      },
      jeton: await creerJetonSession(cible),
    });
  }

  // ─── ACTION: ↩️ Se désinscrire d'un tournoi (l'un des deux joueurs, jusqu'à la date limite) ───
  if (action === "tournoi_retrait") {
    if (isRegistrationRateLimited(`tournoi-listes:${ip}`, 60)) return json({ ok: false, reason: "Trop d'essais aujourd'hui. Réessaie plus tard." }, 429);
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const membres = listeDe(d, "membres");
    const moi = (await membreDeSession(membres, body))?.membre;
    if (!moi) return json({ ok: false, reason: "Session expirée, reconnecte-toi." }, 401);
    const binome = listeDe(d, "inscrits_tournoi").find((i) => String(i.id) === String(body.inscritId || ""));
    const t = binome && listeDe(d, "config_tournois").find((x) => x.id === binome.tournoiId);
    if (!t || !joueursDe(binome).some((n) => memeNom(n, moi.nom))) return json({ ok: false, reason: "Inscription introuvable. Recharge la page." }, 404);
    if (!tournoiOuvert(t)) return json({ ok: false, reason: "La date limite est passée : écris au bureau pour te désinscrire." }, 403);
    d.inscrits_tournoi = listeDe(d, "inscrits_tournoi").filter((i) => i !== binome);
    d.adminJournal = noterJournal(d.adminJournal, String(moi.email || ""), ip, [`↩️ Binôme désinscrit par un joueur : ${binome.joueurs} (${t.name})`]);
    const aPrevenir = avancerAttente(d);
    if ((await saveDB(d)).error) return json({ ok: false, reason: "Erreur serveur." }, 500);
    alerterProprietaire(d, "tournois", `↩️ ${t.name}`, `${moi.nom} a retiré son binôme : ${binome.joueurs}.`, `retrait-${binome.id}`, versAdmin("admin-inscriptions", t.id), String(moi.email || ""));
    await prevenirAttente(d, supabaseAdmin, aPrevenir);
    // L'autre joueur doit le savoir (s'il est adhérent)
    const autreNom = joueursDe(binome).find((n) => !memeNom(n, moi.nom));
    const autre = membres.find((m) => m !== moi && memeNom(m.nom, autreNom) && m.email);
    const previent = !!autre && String(autre.email).toLowerCase() !== String(moi.email).toLowerCase();
    if (previent) {
      await mailsPartis(envoyerMailInscription(supabaseAdmin, "binome_retire", [String(autre!.email)], {
        subject: `🏸 Votre binôme n'est plus inscrit : ${t.name}`,
        html: cadreMail(`<p style="margin: 0 0 14px;">${escapeHtml(bonjourMail(autre!.nom))}</p>
      <p><strong>${escapeHtml(String(moi.nom))}</strong> a désinscrit votre binôme de <strong>${escapeHtml(String(t.name))}</strong>${dateAgendaISO(t.date) ? ` (${dateLongueFr(dateAgendaISO(t.date))})` : ""}.</p>
      <p>Vous voulez toujours jouer ? Sur la page des tournois, vous pouvez vous inscrire avec quelqu'un d'autre ou toucher « Je cherche un partenaire ».</p>
      ${boutonMail("https://saccb.fr/tournois/", "Voir le tournoi")}
      <p>Le bureau du SACCB</p>`),
      }));
    }
    return json({ ok: true, partenairePrevenu: previent });
  }

  // ─── ACTION: Notifier les adhérents par email ───
  if (action === "notify_membres") {
    const tournoiId = sanitize(String(body.tournoiId || ""));
    const tournoiName = sanitize(String(body.tournoiName || ""));
    const brevoKey = Deno.env.get("BREVO_API_KEY");

    if (!brevoKey) {
      return json({ ok: false, reason: "Service email non configuré (BREVO_API_KEY manquant)." });
    }

    const { data, error } = await loadDB();

    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);

    const currentData = data.data as Record<string, unknown>;

    // 🔒 SÉCURITÉ : Auth admin obligatoire pour empêcher le spam de masse
    const authError = await checkAdminAuth({ ...body, __ip: ip }, currentData);
    if (authError) return authError;

    const membres = (currentData.membres || []) as Record<string, unknown>[];
    const tournois = (currentData.config_tournois || []) as Record<string, unknown>[];

    const tournoi = tournois.find((t) => t.id === tournoiId);
    if (!tournoi) return json({ ok: false, reason: "Tournoi introuvable." });

    // Récupère les membres ayant payé ET abonnés aux news (avec prénom pour personnalisation)
    // 👫 Tournoi Femmes → seulement les filles, Hommes → seulement les garçons, Mixte/Libre → tout le monde
    const recipientsNotify = membres
      .filter((m) => m.ok === true && m.newsOptIn !== false && tournoiConcerne(tournoi, m))
      .map((m) => ({ email: String(m.email || ""), prenom: extractFirstName(String(m.nom || "")) }))
      .filter((r) => r.email);
    const emails = recipientsNotify.map((r) => r.email);

    if (emails.length === 0) {
      return json({ ok: false, reason: "Aucun adhérent actif trouvé." });
    }

    const limiteTournoi = parseFlexibleDate(String(tournoi.dateLimit || ""));
    const dateStr = tournoi.dateLimit
      ? `Date limite d'inscription : ${limiteTournoi ? dateFr(limiteTournoi) : tournoi.dateLimit}`
      : `Date du tournoi : ${tournoi.date}`;

    // 📧 Envoi INDIVIDUEL personnalisé (1 email par destinataire avec son prénom)
    let sentCount = 0;
    let lastError = "";
    for (const recipient of recipientsNotify) {
      const greetingN = recipient.prenom ? `Bonjour ${escapeHtml(recipient.prenom)},` : "Bonjour,";
      const greetingTextN = recipient.prenom ? `Bonjour ${recipient.prenom},` : "Bonjour,";
      const plainTextN = `${greetingTextN}\n\nUn nouveau tournoi vient d'être ajouté sur le site de l'association : ${tournoi.name}\n${dateStr}\n\nConnectez-vous à votre espace adhérent pour inscrire votre binôme : https://saccb.fr/#tournois\n\n--\nSACCB - Sainte-Adresse Club Compétition Badminton\ncontact@saccb.fr · saccb.fr${piedNouvelles("vous").texte}`;
      const sendRes = await sendBrevo(brevoKey, {
          from: "SACCB <contact@saccb.fr>",
          to: [recipient.email],
          subject: recipient.prenom
            ? `${recipient.prenom}, nouveau tournoi : ${tournoi.name}`
            : `Nouveau tournoi : ${tournoi.name}`,
          text: plainTextN,
          html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <div style="background: #1e3a5f; padding: 24px; border-radius: 12px 12px 0 0; display: flex; align-items: center;">
              <img src="https://saccb.fr/logo.png" alt="SACCB" width="56" height="56" style="background: white; border-radius: 12px; padding: 4px; display: block; margin-right: 16px;" />
              <div>
                <h1 style="color: white; margin: 0; font-size: 24px;">SACCB</h1>
                <p style="color: rgba(255,255,255,0.7); margin: 4px 0 0;">Sainte-Adresse Club Compétition Badminton</p>
              </div>
            </div>
            <div style="background: #f8fafc; padding: 24px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0;">
              <p style="color: #475569; margin: 0 0 16px;">${greetingN}</p>
              <h2 style="color: #1e3a5f; margin-top: 0;">🏸 Nouveau tournoi disponible !</h2>
              <p style="color: #475569;">Un nouveau tournoi vient d'être ajouté sur le site de l'association :</p>
              <div style="background: white; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 16px 0;">
                <p style="margin: 0; font-size: 20px; font-weight: bold; color: #1e3a5f;">${tournoi.name}</p>
                <p style="margin: 8px 0 0; color: #64748b;">${dateStr}</p>
                ${tournoi.type ? `<p style="margin: 4px 0 0; color: #64748b;">Type : Double ${tournoi.type}</p>` : ""}
              </div>
              <p style="color: #475569;">Connectez-vous à votre espace adhérent pour inscrire votre binôme.</p>
              <a href="https://saccb.fr/#tournois" style="display: inline-block; background: #1e3a5f; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; margin-top: 8px;">
                Voir les tournois →
              </a>
              <table cellpadding="0" cellspacing="0" border="0" style="margin-top: 28px; border-top: 1px solid #e2e8f0; padding-top: 18px; width: 100%;">
                <tr><td>
                  <p style="margin: 0; color: #1e3a5f; font-size: 14px; font-weight: 600;">À très bientôt sur les terrains !</p>
                  <p style="margin: 4px 0 14px; color: #64748b; font-size: 13px;">Le bureau vous souhaite une excellente journée 🏸</p>
                  <p style="margin: 0 0 2px; color: #1e293b; font-size: 13px; font-weight: 600;">Hernan Camara <span style="color: #64748b; font-weight: 400;">· Président</span></p>
                  <p style="margin: 0 0 14px; color: #64748b; font-size: 12px; font-style: italic;">&amp; toute l'équipe du SACCB</p>
                  <table cellpadding="0" cellspacing="0" border="0"><tr>
                    <td style="vertical-align: middle; padding-right: 12px;"><img src="https://saccb.fr/logo.png" alt="SACCB" width="44" height="44" style="display: block; border-radius: 8px;" /></td>
                    <td style="vertical-align: middle;">
                      <p style="margin: 0; color: #1e3a5f; font-weight: 700; font-size: 13px;">SACCB</p>
                      <p style="margin: 0; color: #64748b; font-size: 11px;">Sainte-Adresse Club Compétition Badminton</p>
                      <p style="margin: 4px 0 0; color: #94a3b8; font-size: 11px;"><a href="mailto:contact@saccb.fr" style="color: #1e3a5f; text-decoration: none;">contact@saccb.fr</a> &middot; <a href="https://saccb.fr" style="color: #1e3a5f; text-decoration: none;">saccb.fr</a></p>
                    </td>
                  </tr></table>
                  ${piedNouvelles("vous").html}
                </td></tr>
              </table>
            </div>
          </div>
        `,
        });
      if (sendRes.ok) {
        sentCount++;
      } else {
        lastError = await sendRes.text().catch(() => "");
      }
      await sleep(EMAIL_THROTTLE_MS);
    }

    if (sentCount === 0) {
      return json({ ok: false, reason: "Aucun email envoyé. Erreur : " + lastError.slice(0, 200) });
    }

    await mailAuJournal({
      type: "tournament_notification",
      subject: `Nouveau tournoi : ${tournoi.name}`,
      body: `Notification "nouveau tournoi" envoyée pour ${tournoi.name} (${tournoi.date || ""})`,
      recipients: emails,
      sentBy: String(body.adminEmail || "").toLowerCase().trim() || "admin",
      status: sentCount < emails.length ? "partial" : "sent",
      sentCount,
    });
    return json({ ok: true, sent: sentCount, total: emails.length });
  }

  // ─── ACTION: Notifier tous les anciens adhérents du début de nouvelle saison ───
  if (action === "notify_new_season") {
    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (!brevoKey) return json({ ok: false, reason: "Service email non configuré." });

    const { data, error } = await loadDB();

    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);

    const d = data.data as Record<string, unknown>;

    // 🔒 SÉCURITÉ : Auth admin obligatoire pour empêcher le spam de masse
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;

    const membres = (d.membres || []) as Record<string, unknown>[];

    // Envoyer à tous les membres (anciens adhérents), peu importe newsOptIn (avec prénom pour personnalisation)
    const recipientsSeason = membres
      .map((m) => ({ email: String(m.email || ""), prenom: extractFirstName(String(m.nom || "")) }))
      .filter((r) => r.email);
    const emails = recipientsSeason.map((r) => r.email);

    if (emails.length === 0) return json({ ok: false, reason: "Aucun adhérent trouvé." });

    // 📧 Envoi INDIVIDUEL personnalisé (1 email par destinataire avec son prénom)
    let sentCountSeason = 0;
    let lastErrorSeason = "";
    for (const recipient of recipientsSeason) {
      const greetingS = recipient.prenom ? `Bonjour ${escapeHtml(recipient.prenom)},` : "Bonjour,";
      const greetingTextS = recipient.prenom ? `Bonjour ${recipient.prenom},` : "Bonjour,";
      const plainTextS = `${greetingTextS}\n\nLa saison ${d.y1}-${d.y2} du SACCB est maintenant ouverte !\nVous pouvez dès maintenant renouveler votre adhésion.\n\nVotre code personnel vous permettra de vous reconnecter directement sur le site.\nSi vous l'avez oublié, cliquez sur "Code oublié ?" sur la page de connexion.\n\nJe renouvelle mon adhésion : https://saccb.fr/?member=1\n\n--\nSACCB - Sainte-Adresse Club Compétition Badminton\ncontact@saccb.fr · saccb.fr${piedNouvelles("vous").texte}`;
      const sendRes = await sendBrevo(brevoKey, {
          from: "SACCB <contact@saccb.fr>",
          to: [recipient.email],
          subject: recipient.prenom
            ? `${recipient.prenom}, votre adhésion SACCB ${d.y1}–${d.y2}`
            : `Votre adhésion SACCB ${d.y1}–${d.y2}`,
          text: plainTextS,
          html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <div style="background: #1e3a5f; padding: 24px; border-radius: 12px 12px 0 0; display: flex; align-items: center;">
              <img src="https://saccb.fr/logo.png" alt="SACCB" width="56" height="56" style="background: white; border-radius: 12px; padding: 4px; display: block; margin-right: 16px;" />
              <div>
                <h1 style="color: white; margin: 0; font-size: 24px;">SACCB</h1>
                <p style="color: rgba(255,255,255,0.7); margin: 4px 0 0;">Sainte-Adresse Club Compétition Badminton</p>
              </div>
            </div>
            <div style="background: #f8fafc; padding: 24px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0;">
              <p style="color: #475569; margin: 0 0 16px;">${greetingS}</p>
              <h2 style="color: #1e3a5f; margin-top: 0;">🎉 La nouvelle saison est lancée !</h2>
              <p style="color: #475569;">
                La saison <strong>${d.y1}–${d.y2}</strong> du SACCB est maintenant ouverte !
                Vous pouvez dès maintenant renouveler votre adhésion.
              </p>
              <div style="background: white; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 16px 0;">
                <p style="margin: 0 0 4px; color: #64748b; font-size: 13px;">Votre code personnel vous permettra de vous reconnecter directement sur le site.</p>
                <p style="margin: 0; color: #64748b; font-size: 13px;">Si vous l'avez oublié, cliquez sur <strong>"Code oublié ?"</strong> sur la page de connexion.</p>
              </div>
              <a href="https://saccb.fr/?member=1" style="display: inline-block; background: #1e3a5f; color: white; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 16px; margin-top: 8px;">
                🏸 Je renouvelle mon adhésion →
              </a>
              <table cellpadding="0" cellspacing="0" border="0" style="margin-top: 28px; border-top: 1px solid #e2e8f0; padding-top: 18px; width: 100%;">
                <tr><td>
                  <p style="margin: 0; color: #1e3a5f; font-size: 14px; font-weight: 600;">À très bientôt sur les terrains !</p>
                  <p style="margin: 4px 0 14px; color: #64748b; font-size: 13px;">Le bureau vous souhaite une excellente journée 🏸</p>
                  <p style="margin: 0 0 2px; color: #1e293b; font-size: 13px; font-weight: 600;">Hernan Camara <span style="color: #64748b; font-weight: 400;">· Président</span></p>
                  <p style="margin: 0 0 14px; color: #64748b; font-size: 12px; font-style: italic;">&amp; toute l'équipe du SACCB</p>
                  <table cellpadding="0" cellspacing="0" border="0"><tr>
                    <td style="vertical-align: middle; padding-right: 12px;"><img src="https://saccb.fr/logo.png" alt="SACCB" width="44" height="44" style="display: block; border-radius: 8px;" /></td>
                    <td style="vertical-align: middle;">
                      <p style="margin: 0; color: #1e3a5f; font-weight: 700; font-size: 13px;">SACCB</p>
                      <p style="margin: 0; color: #64748b; font-size: 11px;">Sainte-Adresse Club Compétition Badminton</p>
                      <p style="margin: 4px 0 0; color: #94a3b8; font-size: 11px;"><a href="mailto:contact@saccb.fr" style="color: #1e3a5f; text-decoration: none;">contact@saccb.fr</a> &middot; <a href="https://saccb.fr" style="color: #1e3a5f; text-decoration: none;">saccb.fr</a></p>
                    </td>
                  </tr></table>
                  ${piedNouvelles("vous").html}
                </td></tr>
              </table>
            </div>
          </div>
        `,
        });
      if (sendRes.ok) {
        sentCountSeason++;
      } else {
        lastErrorSeason = await sendRes.text().catch(() => "");
      }
      await sleep(EMAIL_THROTTLE_MS);
    }

    if (sentCountSeason === 0) {
      return json({ ok: false, reason: "Aucun email envoyé. Erreur : " + lastErrorSeason.slice(0, 200) });
    }

    await mailAuJournal({
      type: "new_season",
      subject: `Nouvelle saison ${d.y1}–${d.y2}`,
      body: `Notification "nouvelle saison" envoyée aux anciens adhérents (renouvellement)`,
      recipients: emails,
      sentBy: String(body.adminEmail || "").toLowerCase().trim() || "admin",
      status: sentCountSeason < emails.length ? "partial" : "sent",
      sentCount: sentCountSeason,
    });
    return json({ ok: true, sent: sentCountSeason, total: emails.length });
  }

  // ─── ACTION: Tâche automatique, toutes les 2 heures : fermetures, contrôles du jour, rappels ───
  if (action === "check_reminders") {
    const debutTache = Date.now();
    // 🔒 Tâche planifiée uniquement (GitHub Actions) : sinon n'importe qui pourrait
    // déclencher des vagues de mails vers les adhérents
    const cronOk = Deno.env.get("CRON_SECRET");
    if (!cronOk || !constantTimeEqual(String(body.secret || ""), cronOk)) return json({ ok: false, reason: "Non autorisé." }, 401);
    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (!brevoKey) return json({ ok: false, reason: "BREVO_API_KEY manquant." });

    const { data, error } = await loadDB();

    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);

    const d = data.data as Record<string, unknown>;
    const jour = aujourdhuiParis(new Date(debutTache));
    const heure = typeof body.heure === "number" ? body.heure : heureParis(); // (imposée par les tests)
    const results: Record<string, unknown> = {};

    // ── Fermetures : le jour de la date limite est compris, on ferme le lendemain dès minuit ──
    // (les personnes non payées sont retirées par cleanup_expired, qui prévient le bureau)
    const limiteSaison = dateAgendaISO(d.insc_close_date);
    if (limiteSaison && jour > limiteSaison && d.insc_open === true) {
      d.insc_open = false;
      if (d.seasonRemindersDisabled === true) d.seasonRemindersDisabled = false; // fin d'une réouverture temporaire
      results.inscriptions_fermees = true;
      alerterProprietaire(d, "adherents", "🔒 Inscriptions fermées", `La date limite (${dateFr(new Date(limiteSaison))}) est passée : les inscriptions se sont fermées toutes seules.`, "inscriptions", versAdmin("admin-saison"));
    }
    const tournois = (d.config_tournois || []) as Record<string, unknown>[];
    const fermes = tournois.filter((t) => !t.closed && limiteTournoi(t) && jour > limiteTournoi(t));
    for (const t of fermes) t.closed = true;
    if (fermes.length > 0) results.tournois_closed = fermes.map((t) => t.name);

    // ── Contrôles, une fois par jour ──
    const taches = (isPlainObject(d.taches) ? d.taches : {}) as { vu?: string; controle?: string };
    if (taches.controle !== jour) {
      results.controles = await controlesDuJour(d);
      const rangees = rangerAssemblees(d); // 🏛️ assemblée d'hier : la liste des présents et des pouvoirs est gardée avec les noms
      if (rangees > 0) results.assemblees_rangees = rangees;
      taches.controle = jour;
      // 🤝 Listes des tournois supprimés ou archivés, et des personnes qui ne sont plus dans la liste : plus utiles
      const idsTournois = new Set(tournois.map((t) => t.id)), idsMembres = new Set(listeDe(d, "membres").map((m) => String(m.id)));
      for (const cle of ["cherchePartenaire", "attenteTournois"]) {
        if (Array.isArray(d[cle])) d[cle] = listeDe(d, cle).filter((x) => idsTournois.has(x.tournoiId) && idsMembres.has(String(x.membreId)));
      }
    }
    // ⏳ Place non prise dans les 48 h : au binôme suivant (jamais de mail la nuit)
    const aPrevenir = heure >= 9 && heure <= 20 ? avancerAttente(d) : [];
    taches.vu = new Date(debutTache).toISOString();
    d.taches = taches;

    // ── Rappels : rangés dans la base AVANT le premier envoi ──
    const rappels = rappelsAEnvoyer(d, jour);
    d.rappels = rappels;
    if ((await saveDB(d)).error) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    await prevenirAttente(d, supabaseAdmin, aPrevenir);
    if (aPrevenir.length > 0) results.attente_prevenus = aPrevenir.length;

    const membres = (d.membres || []) as Record<string, unknown>[];

    // Membres non payés (inscrits mais pas encore réglé) — destinataires des rappels de réinscription
    // 🚪 On exclut ceux qui ont coché "je ne renouvelle pas" pour cette saison
    const currentSeasonKey = `${d.y1}-${d.y2}`;
    const unpaidRecipients = membres
      .filter((m) => m.ok !== true && m.enAttente !== true && String(m.renewalSkippedFor || "") !== currentSeasonKey)
      .map((m) => ({ email: String(m.email || ""), prenom: extractFirstName(String(m.nom || "")) }))
      .filter((r) => r.email);

    // Membres payés ayant accepté les news — destinataires des rappels tournois
    // On garde aussi l'id et la liste des tournois ignorés pour pouvoir filtrer
    // les rappels tournois (le membre a dit "pas intéressé" pour ce tournoi)
    const newsRecipients = membres
      .filter((m) => m.ok === true && m.newsOptIn !== false)
      .map((m) => ({
        email: String(m.email || ""),
        nom: String(m.nom || ""),
        prenom: extractFirstName(String(m.nom || "")),
        sexe: m.sexe,
        tournoisIgnored: Array.isArray(m.tournoisIgnored) ? (m.tournoisIgnored as string[]) : [],
      }))
      .filter((r) => r.email);

    // ── Rappel de cotisation, envoyé aux membres NON PAYÉS (daysLeft : jours restants AUJOURD'HUI, 0 = dernier jour) ──
    const rappelSaison = async (limite: string, daysLeft: number) => {
        const closeFormatted = dateFr(new Date(limite));
        const isUrgent = daysLeft <= 5;
        const dernierDelai = daysLeft <= 1;
        let envoyes = 0;
        // Sujets sobres et personnels (= moins classés en Promotions par Gmail)
        const headingLabel = daysLeft === 0 ? "⏰ Il vous reste jusqu'à ce soir" : daysLeft === 1 ? "⏰ Il vous reste jusqu'à demain" : `⏰ Il vous reste ${daysLeft} jours`;
        // 📧 Envoi INDIVIDUEL personnalisé (1 email par destinataire avec son prénom)
        for (const recipient of unpaidRecipients) {
          const greeting = recipient.prenom ? `Bonjour ${escapeHtml(recipient.prenom)},` : "Bonjour,";
          const greetingText = recipient.prenom ? `Bonjour ${recipient.prenom},` : "Bonjour,";
          // Objet sobre : « URGENT », sirènes et « dernière chance » attirent les filtres anti-spam
          const echeance = daysLeft === 0 ? "avant ce soir" : daysLeft === 1 ? "avant demain soir" : `d'ici le ${closeFormatted.replace(/ \d{4}$/, "")}`;
          const subjectLabel = `${isUrgent ? "⏰" : "📢"} ${recipient.prenom ? `${recipient.prenom}, votre` : "Votre"} adhésion SACCB est à régler ${echeance}`;
          const closeFormattedSafe = closeFormatted;
          const plainText = `${greetingText}\n\nVotre adhésion au SACCB pour la saison ${d.y1}-${d.y2} n'est pas encore finalisée.\nLa date limite de paiement est le ${closeFormattedSafe}.\n\n${dernierDelai ? "Pensez à régler votre cotisation dès aujourd'hui." : "Vous pouvez régler en ligne via HelloAsso ou par virement bancaire. Si vous n'avez plus le RIB de l'association, merci de nous le demander via la page contact (https://saccb.fr/contact) et nous vous l'enverrons."}\n\nFinaliser mon adhésion : https://saccb.fr/?member=1\n\n--\nSACCB - Sainte-Adresse Club Compétition Badminton\ncontact@saccb.fr · saccb.fr`;
          const res = await sendBrevo(brevoKey, {
              from: "SACCB <contact@saccb.fr>",
              to: [recipient.email],
              subject: subjectLabel,
              text: plainText,
              html: `
              <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
                <div style="background: ${isUrgent ? "#b91c1c" : "#1e3a5f"}; padding: 24px; border-radius: 12px 12px 0 0; display: flex; align-items: center;">
                  <img src="https://saccb.fr/logo.png" alt="SACCB" width="56" height="56" style="background: white; border-radius: 12px; padding: 4px; display: block; margin-right: 16px;" />
                  <div>
                    <h1 style="color: white; margin: 0; font-size: 24px;">SACCB</h1>
                    <p style="color: rgba(255,255,255,0.7); margin: 4px 0 0;">Sainte-Adresse Club Compétition Badminton</p>
                  </div>
                </div>
                <div style="background: #f8fafc; padding: 24px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0;">
                  ${isUrgent
                    ? '<div style="display:inline-block;background:#fee2e2;color:#991b1b;padding:6px 14px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;margin-bottom:14px;">⚠️ Annonce importante</div>'
                    : '<div style="display:inline-block;background:#dbeafe;color:#1e3a5f;padding:6px 14px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;margin-bottom:14px;">📢 Annonce</div>'}
                  <p style="color: #475569; margin: 0 0 16px;">${greeting}</p>
                  <h2 style="color: ${isUrgent ? "#b91c1c" : "#1e3a5f"}; margin-top: 0;">${headingLabel}</h2>
                  <p style="color: #475569;">Votre adhésion au SACCB pour la saison ${d.y1}–${d.y2} n'est pas encore finalisée.</p>
                  <p style="color: #475569;">La date limite de paiement est le <strong>${closeFormatted}</strong>. Passé cette date, votre inscription sera annulée automatiquement.</p>
                  ${dernierDelai
                    ? `<p style="color: #b91c1c; font-weight: bold;">Pensez à régler votre cotisation dès aujourd'hui.</p>`
                    : `<p style="color: #475569;">Vous pouvez régler en ligne via <strong>HelloAsso</strong> ou par <strong>virement bancaire</strong>.</p>
                       <div style="background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; padding: 12px 14px; margin: 12px 0;"><p style="margin: 0; color: #1e40af; font-size: 13px;">💡 Si vous n'avez plus le <strong>RIB de l'association</strong>, merci de nous le demander via la <a href="https://saccb.fr/contact" style="color: #1e40af; font-weight: 600;">page contact</a> et nous vous l'enverrons.</p></div>`
                  }
                  <a href="https://saccb.fr/?member=1" style="display: inline-block; background: ${isUrgent ? "#b91c1c" : "#1e3a5f"}; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; margin-top: 8px;">
                    Finaliser mon adhésion →
                  </a>
                  <table cellpadding="0" cellspacing="0" border="0" style="margin-top: 28px; border-top: 1px solid #e2e8f0; padding-top: 18px; width: 100%;">
                    <tr><td>
                      <p style="margin: 0; color: #1e3a5f; font-size: 14px; font-weight: 600;">À très bientôt sur les terrains !</p>
                      <p style="margin: 4px 0 14px; color: #64748b; font-size: 13px;">Le bureau vous souhaite une excellente journée 🏸</p>
                      <p style="margin: 0 0 2px; color: #1e293b; font-size: 13px; font-weight: 600;">Hernan Camara <span style="color: #64748b; font-weight: 400;">· Président</span></p>
                      <p style="margin: 0 0 14px; color: #64748b; font-size: 12px; font-style: italic;">&amp; toute l'équipe du SACCB</p>
                      <table cellpadding="0" cellspacing="0" border="0"><tr>
                        <td style="vertical-align: middle; padding-right: 12px;"><img src="https://saccb.fr/logo.png" alt="SACCB" width="44" height="44" style="display: block; border-radius: 8px;" /></td>
                        <td style="vertical-align: middle;">
                          <p style="margin: 0; color: #1e3a5f; font-weight: 700; font-size: 13px;">SACCB</p>
                          <p style="margin: 0; color: #64748b; font-size: 11px;">Sainte-Adresse Club Compétition Badminton</p>
                          <p style="margin: 4px 0 0; color: #94a3b8; font-size: 11px;"><a href="mailto:contact@saccb.fr" style="color: #1e3a5f; text-decoration: none;">contact@saccb.fr</a> &middot; <a href="https://saccb.fr" style="color: #1e3a5f; text-decoration: none;">saccb.fr</a></p>
                        </td>
                      </tr></table>
                      <p style="margin: 14px 0 0; color: #6b7280; font-size: 12px;">Vous recevez cet email car vous avez une inscription en attente de paiement au SACCB.</p>
                    </td></tr>
                  </table>
                </div>
              </div>
            `,
            }).catch(() => null);
          if (res?.ok) envoyes++;
          await sleep(EMAIL_THROTTLE_MS);
        }
        await logEmailToHistory(supabaseAdmin, {
          type: "rappel_saison", subject: `Rappel de cotisation (date limite : ${closeFormatted})`, recipients: unpaidRecipients.map((r) => r.email),
          sentCount: envoyes, status: envoyes === unpaidRecipients.length ? "sent" : envoyes > 0 ? "partial" : "failed",
        });
        results.season_reminder = { sent: envoyes, daysLeft };
    };

    // ── Rappel d'un tournoi (tDaysLeft : jours restants AUJOURD'HUI, 0 = dernier jour) ──
    const inscritsTournoi = (d.inscrits_tournoi || []) as Record<string, unknown>[];
    const tournoiRemindersSent: string[] = [];
    const rappelTournoi = async (t: Record<string, unknown>, limite: string, tDaysLeft: number) => {
      const tournoiId = String(t.id || "");
      const inscritsCeTournoi = inscritsTournoi.filter((i) => i.tournoiId === tournoiId);
      if (t.quota && inscritsCeTournoi.length >= Number(t.quota)) return; // complet : inutile de relancer
      const joueurs = inscritsCeTournoi.flatMap((i) => String(i.joueurs || "").split("/"));
      const newsRecipientsForThisT = newsRecipients.filter((r) =>
        !r.tournoisIgnored.includes(tournoiId) // 🔕 a coché « pas intéressé(e) »
        && tournoiConcerne(t, r) // 👫 tournoi Femmes / Hommes
        && !joueurs.some((j) => designe(j, r.nom))); // déjà inscrit

      if (newsRecipientsForThisT.length === 0) return;

      const dateFormatted = dateFr(new Date(limite));
      const tIsUrgent = tDaysLeft <= 5;
      const reste = tDaysLeft === 0 ? "dernier jour" : tDaysLeft === 1 ? "jusqu'à demain" : `dans ${tDaysLeft} jours`;
      const tHeading = tDaysLeft === 0 ? "Dernier jour pour s'inscrire" : tDaysLeft === 1 ? "Il reste jusqu'à demain pour s'inscrire" : `Plus que ${tDaysLeft} jours pour s'inscrire`;
      let envoyes = 0;

      // 📧 Envoi INDIVIDUEL personnalisé (1 email par destinataire avec son prénom)
      // Exclut les membres déjà inscrits à ce tournoi
      for (const recipient of newsRecipientsForThisT) {
        const greetingT = recipient.prenom ? `Bonjour ${escapeHtml(recipient.prenom)},` : "Bonjour,";
        const greetingTextT = recipient.prenom ? `Bonjour ${recipient.prenom},` : "Bonjour,";
        // Sujet personnalisé : 'Marie, inscription au tournoi X' au lieu de '🚨 Tournoi X — plus que 24H'
        const tSubject = recipient.prenom
          ? `${recipient.prenom}, inscription au tournoi ${t.name} (${reste})`
          : `Inscription au tournoi ${t.name} (${reste})`;
        const plainTextT = `${greetingTextT}\n\nLa date limite d'inscription pour le tournoi "${t.name}" approche !\nDate limite : ${dateFormatted}\n${tHeading}.\n\nVoir les tournois : https://saccb.fr/#tournois\n\n--\nSACCB - Sainte-Adresse Club Compétition Badminton\ncontact@saccb.fr · saccb.fr${piedNouvelles("vous").texte}`;
        const res = await sendBrevo(brevoKey, {
            from: "SACCB <contact@saccb.fr>",
            to: [recipient.email],
            subject: tSubject,
            text: plainTextT,
            html: `
            <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
              <div style="background: ${tIsUrgent ? "#b91c1c" : "#1e3a5f"}; padding: 24px; border-radius: 12px 12px 0 0; display: flex; align-items: center;">
                <img src="https://saccb.fr/logo.png" alt="SACCB" width="56" height="56" style="background: white; border-radius: 12px; padding: 4px; display: block; margin-right: 16px;" />
                <div>
                  <h1 style="color: white; margin: 0; font-size: 24px;">SACCB</h1>
                  <p style="color: rgba(255,255,255,0.7); margin: 4px 0 0;">Sainte-Adresse Club Compétition Badminton</p>
                </div>
              </div>
              <div style="background: #f8fafc; padding: 24px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0;">
                <p style="color: #475569; margin: 0 0 16px;">${greetingT}</p>
                <h2 style="color: ${tIsUrgent ? "#b91c1c" : "#1e3a5f"}; margin-top: 0;">${tHeading}</h2>
                <p style="color: #475569;">La date limite d'inscription pour le tournoi <strong>${t.name}</strong> approche !</p>
                <div style="background: white; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 16px 0;">
                  <p style="margin: 0; font-size: 18px; font-weight: bold; color: #1e3a5f;">${t.name}</p>
                  <p style="margin: 8px 0 0; color: #64748b;">📅 Date limite : <strong>${dateFormatted}</strong></p>
                  ${t.type ? `<p style="margin: 4px 0 0; color: #64748b;">Type : Double ${t.type}</p>` : ""}
                </div>
                <a href="https://saccb.fr/#tournois" style="display: inline-block; background: ${tIsUrgent ? "#b91c1c" : "#1e3a5f"}; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; margin-top: 8px;">
                  Voir les tournois →
                </a>
                <table cellpadding="0" cellspacing="0" border="0" style="margin-top: 28px; border-top: 1px solid #e2e8f0; padding-top: 18px; width: 100%;">
                  <tr><td>
                    <p style="margin: 0; color: #1e3a5f; font-size: 14px; font-weight: 600;">À très bientôt sur les terrains !</p>
                    <p style="margin: 4px 0 14px; color: #64748b; font-size: 13px;">Le bureau vous souhaite une excellente journée 🏸</p>
                    <p style="margin: 0 0 2px; color: #1e293b; font-size: 13px; font-weight: 600;">Hernan Camara <span style="color: #64748b; font-weight: 400;">· Président</span></p>
                    <p style="margin: 0 0 14px; color: #64748b; font-size: 12px; font-style: italic;">&amp; toute l'équipe du SACCB</p>
                    <table cellpadding="0" cellspacing="0" border="0"><tr>
                      <td style="vertical-align: middle; padding-right: 12px;"><img src="https://saccb.fr/logo.png" alt="SACCB" width="44" height="44" style="display: block; border-radius: 8px;" /></td>
                      <td style="vertical-align: middle;">
                        <p style="margin: 0; color: #1e3a5f; font-weight: 700; font-size: 13px;">SACCB</p>
                        <p style="margin: 0; color: #64748b; font-size: 11px;">Sainte-Adresse Club Compétition Badminton</p>
                        <p style="margin: 4px 0 0; color: #94a3b8; font-size: 11px;"><a href="mailto:contact@saccb.fr" style="color: #1e3a5f; text-decoration: none;">contact@saccb.fr</a> &middot; <a href="https://saccb.fr" style="color: #1e3a5f; text-decoration: none;">saccb.fr</a></p>
                      </td>
                    </tr></table>
                    ${piedNouvelles("vous").html}
                  </td></tr>
                </table>
              </div>
            </div>
          `,
          }).catch(() => null);
        if (res?.ok) envoyes++;
        await sleep(EMAIL_THROTTLE_MS);
      }
      await logEmailToHistory(supabaseAdmin, {
        type: "rappel_tournoi", subject: `Rappel : inscription au tournoi ${t.name}`, recipients: newsRecipientsForThisT.map((r) => r.email),
        sentCount: envoyes, status: envoyes === newsRecipientsForThisT.length ? "sent" : envoyes > 0 ? "partial" : "failed",
      });
      tournoiRemindersSent.push(String(t.name));
    };

    // ── Envoi, un rappel après l'autre. Chacun est rayé de la liste AVANT de partir : en cas de coupure, jamais deux fois ──
    if (heure >= RAPPELS_HEURES.debut && heure < RAPPELS_HEURES.fin) {
      while (rappels.file.length > 0 && Date.now() - debutTache < 60_000) { // (le serveur est coupé à 150 s : la suite au prochain passage)
        const r = rappels.file.shift()!;
        if ((await saveDB(d)).error) break;
        const reste = joursEntre(jour, r.limite);
        if (reste < 0) continue; // trop tard
        if (r.type === "bureau") {
          const a = dateAgendaISO(d.insc_close_date) === r.limite ? alerteNonPayes(d, r.limite, reste) : null;
          if (a) results.bureau_prevenu = await alerterAdmins(d, "membres", a[0], a[1], "non-payes", versAdmin("admin-membres"));
        } else if (r.type === "saison") {
          if (dateAgendaISO(d.insc_close_date) === r.limite && d.seasonRemindersDisabled !== true && unpaidRecipients.length > 0) await rappelSaison(r.limite, reste);
        } else {
          const t = tournois.find((x) => String(x.id) === r.id);
          if (t && !t.closed && limiteTournoi(t) === r.limite) await rappelTournoi(t, r.limite, reste); // (date changée ou tournoi fermé entre-temps : pas de rappel)
        }
      }
    }
    // ── 🎄 Mails de fête allumés par le bureau. Avant chaque paquet, on note jusqu'à quelle adresse on est allé :
    //    coupure au milieu = la suite au prochain passage, et personne n'en reçoit deux ──
    {
      const an = Number(jour.slice(0, 4)), essai = MAILS_FETES.find((f) => f.id === body.fete); // (fete : imposée par les tests, sa prochaine date)
      const jourFete = essai ? (essai.date(an) < jour ? essai.date(an + 1) : essai.date(an)) : jour;
      for (const { fete, date, avance } of fetesAEnvoyer(d, jourFete)) {
        if (!avance && (heure < RAPPELS_HEURES.debut || heure >= RAPPELS_HEURES.fin)) continue; // (programmer un mail ne réveille personne)
        const minuit = minuitParis(date);
        const partis = (isPlainObject(d.mailsFetesPartis) ? d.mailsFetesPartis : {}) as Record<string, EnvoiFete>;
        const annee = Number(date.slice(0, 4)), { mot } = reglageFete(d, fete.id);
        const deja = partis[fete.id]?.date === date ? partis[fete.id] : undefined;
        const avant = !deja || deja.tous ? deja?.avant : deja.fini ? "~" : deja.jusqua || ""; // (« ~ » : après toutes les adresses)
        const depuis = deja?.tous ? deja.jusqua || "" : "";
        let reste = destinatairesFete(d).filter((x) => x.email > depuis && (avant === undefined || x.sansNews || x.email > avant));
        const envoyesA: string[] = [];
        let essayes = 0;
        while (Date.now() - debutTache < 90_000) {
          const lot = reste.slice(0, 15), dejaPartis = d.mailsFetesPartis ?? {}, reglages = d.mailsFetes ?? {};
          reste = reste.slice(15);
          d.mailsFetesPartis = { ...partis, [fete.id]: { date, jusqua: lot.at(-1)?.email ?? depuis, fini: reste.length === 0, tous: true, ...(avant === undefined ? {} : { avant }) } };
          // Le mot du bureau ne sert qu'une fois : « la salle rouvre le 4 janvier » serait faux l'année d'après
          if (reste.length === 0 && mot) d.mailsFetes = { ...(reglages as Record<string, unknown>), [fete.id]: { actif: true, mot: "" } };
          if ((await saveDB(d)).error) break;
          const nbAvant = envoyesA.length;
          for (const x of lot) {
            essayes++;
            const res = await sendBrevo(brevoKey, {
              from: "SACCB <contact@saccb.fr>", to: [x.email], ...mailFete(fete, x.prenoms, annee, mot), resendDabord: true,
              ...(avance && Date.parse(minuit) - Date.now() > 120_000 ? { programme: minuit } : {}),
            }).catch(() => null);
            if (res?.ok) envoyesA.push(x.email);
            await sleep(EMAIL_THROTTLE_MS);
          }
          if (avance && lot.length > 0 && envoyesA.length === nbAvant) { // les deux services en panne : on a le temps, ce paquet repartira au prochain passage
            d.mailsFetesPartis = dejaPartis;
            d.mailsFetes = reglages;
            await saveDB(d);
            reste = [...lot, ...reste];
            break;
          }
          if (reste.length === 0) break;
        }
        if (essayes > 0) {
          await logEmailToHistory(supabaseAdmin, {
            type: "mail_fete", subject: mailFete(fete, [], annee).subject + (avance ? ` (programmé ${quandFete(fete, date)})` : ""), recipients: envoyesA,
            sentCount: envoyesA.length, status: envoyesA.length === essayes ? "sent" : envoyesA.length > 0 ? "partial" : "failed",
          });
          results.mail_fete = { id: fete.id, envoyes: envoyesA.length, reste: reste.length };
          const s = envoyesA.length > 1;
          if (reste.length === 0 && avance) alerterProprietaire(d, "messages", `${fete.emoji} Mail « ${fete.nom} » prêt`, `${envoyesA.length} mail${s ? "s" : ""}${avant === undefined ? "" : " de plus"} ${s ? "partiront tout seuls" : "partira tout seul"} aux adhérents ${quandFete(fete, date)}.`, "emailing", versAdmin("admin-emailing", "fetes"));
          else if (reste.length === 0) alerterProprietaire(d, "messages", `${fete.emoji} Mail « ${fete.nom} » envoyé`, `${envoyesA.length} mail${s ? "s sont partis" : " est parti"} aux adhérents.`, "emailing", versAdmin("admin-emailing", "fetes"));
        }
      }
    }
    if (tournoiRemindersSent.length > 0) results.tournoi_reminders = tournoiRemindersSent;
    if (rappels.file.length > 0) results.rappels_en_attente = rappels.file.length;

    return json({ ok: true, ...results });
  }

  // ─── ACTION: Code oublié — RÉINITIALISE le code (ne le récupère plus, car hashé en base) ───
  if (action === "forgot_code") {
    // 🔒 SÉCURITÉ : rate limit strict pour empêcher l'énumération d'emails
    if (isForgotRateLimited(ip)) {
      return json({ ok: false, reason: "Trop de demandes. Réessayez dans une heure." }, 429);
    }

    const email = sanitize(String(body.email || "")).toLowerCase();
    if (!isValidEmail(email)) return json({ ok: false, reason: "Email invalide." }, 400);
    // 🔒 3 demandes par heure et par adresse (même depuis plusieurs connexions) : on ne peut pas inonder
    // la boîte d'un adhérent. Réponse identique pour ne pas révéler si l'adresse est inscrite.
    if (isForgotEmailLimited(email)) return json({ ok: true });

    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (!brevoKey) return json({ ok: false, reason: "Service email non configuré." });

    const { data, error } = await loadDB();

    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);

    const currentData = data.data as Record<string, unknown>;
    const membres = (currentData.membres || []) as Record<string, unknown>[];

    // ⚠️ Pas de filtre m.ok === true ici : un adhérent doit pouvoir récupérer son code
    // même s'il n'a pas encore (re)payé son adhésion (sinon il ne peut pas se reconnecter pour renouveler)
    const membreIdx = membres.findIndex(
      (m) => String(m.email || "").toLowerCase() === email
    );
    const membre = membreIdx !== -1 ? membres[membreIdx] : undefined;

    // 🔒 Ne pas révéler si l'adresse est inscrite : même réponse, au bout de la même durée. Le mail part pendant cette attente
    // (et la tâche de fond le protège si le service de mail est plus lent) : il ne dépend pas de ce qui se passe après la réponse.
    // La base est enregistrée une fois dans les deux cas (son numéro de version est public : il trahirait l'adresse).
    const travail = (async () => {
      if (!membre) { await saveDB(currentData); return; }
      // 🔒 Lien de réinitialisation à usage unique (valable 1 h). L'ancien code reste valable
      // tant que le lien n'est pas utilisé : taper l'email de quelqu'un ne casse plus son accès.
      // Le jeton est posé sur toutes les fiches de cet email (comptes groupés = même code).
      const resetToken = (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, "");
      const resetTokenHash = await sha256Hex(resetToken);
      const resetTokenExpires = Date.now() + 60 * 60 * 1000;
      for (let i = 0; i < membres.length; i++) {
        if (String(membres[i].email || "").toLowerCase() === email) {
          membres[i] = { ...membres[i], resetTokenHash, resetTokenExpires };
        }
      }
      currentData.membres = membres;
      ajouterHistorique(currentData, {
        type: "code_forgot",
        subject: "🔑 Réinitialiser votre code personnel SACCB",
        body: `Réinitialisation du code suite à un "Code oublié ?" pour ${membre.nom}`,
        recipients: [email],
        sentBy: "system",
      });
      const { error: erreurBase } = await saveDB(currentData);
      if (erreurBase) { // le lien ne marcherait pas : pas de mail, et le propriétaire est prévenu
        signalerProbleme("code-oublie", "⚠️ « Code oublié » en panne", "Un lien « Code oublié » n'a pas pu être créé. Si ça continue, le site a un problème.");
        return;
      }
      // 🔒 Pas d'adresse mail dans le lien (vie privée ; et les faux mails font ça, donc les filtres s'en méfient) : le jeton suffit
      const resetUrl = `https://saccb.fr/?reset=${resetToken}`;
      await sendBrevo(brevoKey, {
          from: "SACCB <contact@saccb.fr>",
          to: [email],
          resendDabord: true,
          // (L'heure rend chaque objet différent : sinon, à la 2e demande, Gmail range les deux mails ensemble et CACHE le bouton,
          // parce que le texte est déjà dans le premier. Vu dans une vraie boîte le 2026-12-23.)
          subject: `🔑 Réinitialiser votre code personnel SACCB (${new Date(Date.now()).toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" })})`,
          text: `Bonjour ${membre.nom},\n\nVous avez demandé à réinitialiser votre code personnel SACCB.\n\nCliquez sur ce lien pour choisir votre nouveau code (valable 1 heure) :\n${resetUrl}\n\nSi vous n'êtes pas à l'origine de cette demande, ignorez simplement cet email : votre code actuel reste valable.\n\nLe bureau du SACCB`,
          html: `
            <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
              <div style="background: #1e3a5f; padding: 24px; border-radius: 12px 12px 0 0; display: flex; align-items: center;">
                <img src="https://saccb.fr/logo.png" alt="SACCB" width="56" height="56" style="background: white; border-radius: 12px; padding: 4px; display: block; margin-right: 16px;" />
                <div>
                  <h1 style="color: white; margin: 0; font-size: 24px;">SACCB</h1>
                  <p style="color: rgba(255,255,255,0.7); margin: 4px 0 0;">Sainte-Adresse Club Compétition Badminton</p>
                </div>
              </div>
              <div style="background: #f8fafc; padding: 24px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0;">
                <h2 style="color: #1e3a5f; margin-top: 0;">Réinitialisation de code</h2>
                <p style="color: #475569;">Bonjour <strong>${membre.nom}</strong>,</p>
                <p style="color: #475569;">Vous avez demandé à réinitialiser votre code personnel. Cliquez sur le bouton ci-dessous pour <strong>choisir directement votre nouveau code</strong> (8 caractères ou plus).</p>
                <a href="${resetUrl}" style="display: inline-block; background: #1e3a5f; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; margin-top: 8px;">
                  Choisir mon nouveau code →
                </a>
                <p style="color: #64748b; font-size: 13px; margin-top: 16px;">Ce lien est valable 1 heure et ne fonctionne qu'une fois. Votre code actuel reste valable tant que vous ne l'avez pas changé.</p>
                <table cellpadding="0" cellspacing="0" border="0" style="margin-top: 28px; border-top: 1px solid #e2e8f0; padding-top: 18px; width: 100%;">
                  <tr><td>
                    <p style="margin: 0; color: #1e3a5f; font-size: 14px; font-weight: 600;">À très bientôt sur les terrains !</p>
                    <p style="margin: 4px 0 14px; color: #64748b; font-size: 13px;">Le bureau vous souhaite une excellente journée 🏸</p>
                    <p style="margin: 0 0 2px; color: #1e293b; font-size: 13px; font-weight: 600;">Hernan Camara <span style="color: #64748b; font-weight: 400;">· Président</span></p>
                    <p style="margin: 0 0 14px; color: #64748b; font-size: 12px; font-style: italic;">&amp; toute l'équipe du SACCB</p>
                    <table cellpadding="0" cellspacing="0" border="0"><tr>
                      <td style="vertical-align: middle; padding-right: 12px;"><img src="https://saccb.fr/logo.png" alt="SACCB" width="44" height="44" style="display: block; border-radius: 8px;" /></td>
                      <td style="vertical-align: middle;">
                        <p style="margin: 0; color: #1e3a5f; font-weight: 700; font-size: 13px;">SACCB</p>
                        <p style="margin: 0; color: #64748b; font-size: 11px;">Sainte-Adresse Club Compétition Badminton</p>
                        <p style="margin: 4px 0 0; color: #94a3b8; font-size: 11px;"><a href="mailto:contact@saccb.fr" style="color: #1e3a5f; text-decoration: none;">contact@saccb.fr</a> &middot; <a href="https://saccb.fr" style="color: #1e3a5f; text-decoration: none;">saccb.fr</a></p>
                      </td>
                    </tr></table>
                    <p style="margin: 14px 0 0; color: #6b7280; font-size: 12px;">Si vous n'êtes pas à l'origine de cette demande, ignorez simplement cet email.</p>
                  </td></tr>
                </table>
              </div>
            </div>
          `,
        });
    })().catch((e) => {
      console.error("[code oublié]", e);
      signalerProbleme("code-oublie", "⚠️ « Code oublié » en panne", "Un mail « Code oublié » n'a pas pu être préparé. Si ça continue, le site a un problème.");
    });
    enTacheDeFond(travail);
    await sleep(Number(Deno.env.get("ATTENTE_CODE_OUBLIE_MS") ?? 2500));

    return json({ ok: true });
  }

  // ─── ACTION: Envoyer un rappel "virement à effectuer" avec le RIB en PJ ───
  // Spécifique aux adhérents qui ont choisi paymentMethod="virement" et non encore payés.
  if (action === "admin_send_virement_reminder") {
    const membreId = String(body.membreId || "");
    if (!membreId) return json({ ok: false, reason: "membreId manquant." }, 400);

    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (!brevoKey) return json({ ok: false, reason: "Service email non configuré." });

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const currentData = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, currentData);
    if (authError) return authError;

    const membres = (currentData.membres || []) as Record<string, unknown>[];
    const membre = membres.find((m) => m.id === membreId);
    if (!membre) return json({ ok: false, reason: "Adhérent introuvable." });
    if (membre.ok === true) return json({ ok: false, reason: "Cet adhérent est déjà payé." });
    if (membre.paymentMethod !== "virement") {
      return json({ ok: false, reason: "Cet adhérent a choisi le paiement en ligne, pas le virement." });
    }
    const email = String(membre.email || "");
    if (!email) return json({ ok: false, reason: "Adhérent sans email." });

    const ribAttachments = await pieceJointeRib(currentData); // 📎

    const prenom = extractFirstName(String(membre.nom || ""));
    const greeting = prenom ? `Bonjour ${escapeHtml(prenom)},` : "Bonjour,";
    const greetingText = prenom ? `Bonjour ${prenom},` : "Bonjour,";
    const prix = prixAdhesion(currentData, membre);
    const yearLabel = `${currentData.y1}–${currentData.y2}`;
    const inscCloseDate = String(currentData.insc_close_date || "");
    const closeFormatted = inscCloseDate
      ? dateFr(new Date(inscCloseDate))
      : "";
    const hasRib = ribAttachments.length > 0;

    const sendRes = await sendBrevo(brevoKey, {
      from: "SACCB <contact@saccb.fr>",
      to: [email],
      subject: prenom
        ? `💳 ${prenom}, le RIB pour votre adhésion SACCB`
        : `💳 Le RIB pour votre adhésion SACCB`,
      text: `${greetingText}\n\nVous avez choisi de régler votre adhésion au SACCB par virement bancaire. Voici les informations nécessaires :\n\nMontant à régler : ${prix} €\nSaison : ${yearLabel}\n${hasRib ? "\nVous trouverez notre RIB en pièce jointe à ce mail.\n" : ""}${inscCloseDate ? `\nMerci d'effectuer votre virement avant le ${closeFormatted}.\n` : ""}\nDès réception du virement, votre adhésion sera marquée comme payée et vous pourrez accéder à votre espace adhérent sur saccb.fr avec le mot de passe que vous avez choisi lors de l'inscription.\n\nSi vous avez la moindre question, n'hésitez pas à nous écrire en répondant à ce mail.\n\nÀ très vite sur les terrains 🏸\nLe bureau du SACCB\n\n--\nSACCB · Sainte-Adresse Club Compétition Badminton\ncontact@saccb.fr · saccb.fr`,
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: linear-gradient(135deg, #1e3a5f 0%, #2d5a8e 100%); padding: 24px; border-radius: 12px 12px 0 0; display: flex; align-items: center;">
            <img src="https://saccb.fr/logo.png" alt="SACCB" width="56" height="56" style="background: white; border-radius: 12px; padding: 4px; display: block; margin-right: 16px;" />
            <div>
              <h1 style="color: white; margin: 0; font-size: 24px;">SACCB</h1>
              <p style="color: rgba(255,255,255,0.7); margin: 4px 0 0;">Sainte-Adresse Club Compétition Badminton</p>
            </div>
          </div>
          <div style="background: #f8fafc; padding: 24px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0;">
            <p style="color: #475569; margin: 0 0 16px;">${greeting}</p>
            <p style="color: #475569; line-height: 1.6;">Vous avez choisi de régler votre adhésion au SACCB par <strong>virement bancaire</strong>. Voici les informations nécessaires :</p>
            <div style="background: white; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 16px 0;">
              <p style="margin: 0 0 6px; color: #64748b; font-size: 12px; text-transform: uppercase; letter-spacing: 1px;">Montant à régler</p>
              <p style="margin: 0; color: #1e293b; font-size: 24px; font-weight: 700;">${prix} €</p>
              <p style="margin: 8px 0 0; color: #64748b; font-size: 13px;">Saison ${yearLabel}</p>
            </div>
            ${hasRib ? `
            <div style="background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 8px; padding: 14px; margin: 16px 0;">
              <p style="margin: 0; color: #065f46; font-size: 14px;">📎 <strong>Notre RIB est joint à ce mail</strong> (PDF).</p>
            </div>
            ` : `
            <div style="background: #fef3c7; border: 1px solid #fde68a; border-radius: 8px; padding: 14px; margin: 16px 0;">
              <p style="margin: 0; color: #92400e; font-size: 13px;">ℹ️ Pour obtenir le RIB de l'association, merci de nous contacter en répondant à ce mail ou via la page contact.</p>
            </div>
            `}
            ${inscCloseDate ? `<p style="color: #475569;">Merci d'effectuer votre virement avant le <strong>${closeFormatted}</strong>.</p>` : ""}
            <p style="color: #475569;">Dès réception du virement, votre adhésion sera marquée comme payée et vous pourrez accéder à votre espace adhérent sur <a href="https://saccb.fr" style="color: #1e3a5f;">saccb.fr</a> avec le mot de passe que vous avez choisi lors de l'inscription.</p>
            <p style="color: #64748b; font-size: 13px; margin-top: 18px;">Si vous avez la moindre question, n'hésitez pas à nous écrire en répondant à ce mail.</p>
            <p style="color: #1e3a5f; font-size: 14px; font-weight: 600; margin: 18px 0 4px;">À très vite sur les terrains 🏸</p>
            <p style="color: #64748b; font-size: 13px; margin: 0;">Le bureau du SACCB</p>
            <table cellpadding="0" cellspacing="0" border="0" style="margin-top: 22px; padding-top: 14px; border-top: 1px solid #e2e8f0; width: 100%;">
              <tr>
                <td style="vertical-align: middle; padding-right: 12px; width: 44px;">
                  <img src="https://saccb.fr/logo.png" alt="SACCB" width="44" height="44" style="display: block; border-radius: 8px;" />
                </td>
                <td style="vertical-align: middle;">
                  <p style="margin: 0; color: #1e3a5f; font-weight: 700; font-size: 13px;">SACCB</p>
                  <p style="margin: 0; color: #64748b; font-size: 11px;">Sainte-Adresse Club Compétition Badminton</p>
                  <p style="margin: 4px 0 0; color: #94a3b8; font-size: 11px;"><a href="mailto:contact@saccb.fr" style="color: #1e3a5f; text-decoration: none;">contact@saccb.fr</a> · <a href="https://saccb.fr" style="color: #1e3a5f; text-decoration: none;">saccb.fr</a></p>
                </td>
              </tr>
            </table>
          </div>
        </div>
      `,
      ...(ribAttachments.length > 0 ? { attachments: ribAttachments } : {}),
    });

    if (!sendRes.ok) {
      const t = await sendRes.text().catch(() => "");
      return json({ ok: false, reason: `Erreur envoi : ${sendRes.status} ${t.slice(0, 100)}` });
    }
    await mailAuJournal({
      type: "virement_reminder",
      subject: `Rappel virement — ${String(membre.nom || "")}`,
      recipients: [email],
      sentBy: String(body.adminEmail || "").toLowerCase().trim() || "admin",
      status: "sent",
      sentCount: 1,
      attachmentNames: ribAttachments.map((a) => a.filename),
    });
    return json({ ok: true });
  }

  // ─── ACTION: Envoyer un rappel de paiement individuel a un adherent — AUTH ADMIN ───
  if (action === "admin_send_payment_reminder") {
    const membreId = String(body.membreId || "");
    if (!membreId) return json({ ok: false, reason: "membreId manquant." }, 400);

    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (!brevoKey) return json({ ok: false, reason: "Service email non configuré." });

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;

    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;

    const membres = (d.membres || []) as Record<string, unknown>[];
    const membre = membres.find((m) => m.id === membreId);
    if (!membre) return json({ ok: false, reason: "Adhérent introuvable." });
    if (membre.ok === true) return json({ ok: false, reason: "Cet adhérent est déjà à jour de cotisation." });
    const email = String(membre.email || "");
    if (!email) return json({ ok: false, reason: "Adhérent sans email." });

    const inscCloseDate = String(d.insc_close_date || "");
    const closeFormatted = inscCloseDate
      ? dateFr(new Date(inscCloseDate))
      : "";
    const prenom = extractFirstName(String(membre.nom || ""));
    const greeting = prenom ? `Bonjour ${escapeHtml(prenom)},` : "Bonjour,";
    const greetingText = prenom ? `Bonjour ${prenom},` : "Bonjour,";
    const y1 = d.y1, y2 = d.y2;

    const sendRes = await sendBrevo(brevoKey, {
      from: "SACCB <contact@saccb.fr>",
      to: [email],
      subject: prenom
        ? `⏰ ${prenom}, pensez à finaliser votre adhésion SACCB`
        : `⏰ Pensez à finaliser votre adhésion SACCB`,
      text: `${greetingText}\n\nVotre adhésion au SACCB pour la saison ${y1}–${y2} n'a pas encore été finalisée.\n\n${inscCloseDate ? `Pour pouvoir continuer à jouer, le règlement doit être effectué avant le ${closeFormatted}.\n\n` : ""}Vous pouvez régler en ligne via HelloAsso ou par virement bancaire.\n\nSi vous n'avez plus le RIB de l'association, merci de nous le demander via la page contact (https://saccb.fr/contact) et nous vous l'enverrons.\n\nAccéder à votre espace : https://saccb.fr/?member=1\n\nSi vous avez un souci ou souhaitez en discuter, répondez simplement à cet email.\n\n--\nLe bureau du SACCB\ncontact@saccb.fr · saccb.fr`,
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: linear-gradient(135deg, #dc2626 0%, #991b1b 100%); padding: 24px; border-radius: 12px 12px 0 0;">
            <h1 style="color: white; margin: 0; font-size: 22px;">SACCB</h1>
            <p style="color: rgba(255,255,255,0.7); margin: 4px 0 0; font-size: 13px;">⚠️ Rappel cotisation</p>
          </div>
          <div style="background: #f8fafc; padding: 24px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0;">
            <div style="display:inline-block;background:#fee2e2;color:#991b1b;padding:6px 14px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;margin-bottom:14px;">⚠️ Annonce importante</div>
            <p style="color: #475569; margin: 0 0 16px;">${greeting}</p>
            <p style="color: #475569;">Votre adhésion au SACCB pour la saison <strong>${y1}–${y2}</strong> n'a pas encore été finalisée.</p>
            ${inscCloseDate ? `<div style="background: #fef3c7; border: 1px solid #fde68a; border-radius: 8px; padding: 14px; margin: 16px 0;"><p style="margin: 0; color: #92400e; font-size: 14px;">⏰ Pour pouvoir continuer à jouer, le règlement doit être effectué avant le <strong>${closeFormatted}</strong>.</p></div>` : ""}
            <p style="color: #475569;">Vous pouvez :</p>
            <ul style="color: #475569; padding-left: 20px;">
              <li>💳 Régler en ligne via <strong>HelloAsso</strong></li>
              <li>🏦 Faire un <strong>virement bancaire</strong></li>
            </ul>
            <div style="background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; padding: 12px 14px; margin: 12px 0;">
              <p style="margin: 0; color: #1e40af; font-size: 13px;">💡 Si vous n'avez plus le <strong>RIB de l'association</strong>, merci de nous le demander via la <a href="https://saccb.fr/contact" style="color: #1e40af; font-weight: 600;">page contact</a> et nous vous l'enverrons.</p>
            </div>
            <a href="https://saccb.fr/?member=1" style="display: inline-block; background: #dc2626; color: white; padding: 14px 28px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 15px; margin-top: 8px;">
              🔑 Accéder à mon espace →
            </a>
            <p style="color: #64748b; font-size: 12px; margin-top: 20px;">
              Si vous avez un souci ou souhaitez en discuter, répondez simplement à cet email.
            </p>
            <table cellpadding="0" cellspacing="0" border="0" style="margin-top: 22px; border-top: 1px solid #e2e8f0; padding-top: 14px; width: 100%;">
              <tr><td>
                <p style="margin: 0; color: #1e3a5f; font-size: 13px; font-weight: 600;">À très bientôt sur les terrains !</p>
                <p style="margin: 4px 0 0; color: #64748b; font-size: 12px;">Le bureau du SACCB 🏸</p>
              </td></tr>
            </table>
          </div>
        </div>
      `,
    });
    if (!sendRes.ok) return json({ ok: false, reason: "Erreur d'envoi : " + sendRes.status });
    await mailAuJournal({
      type: "payment_reminder",
      subject: prenom ? `⏰ ${prenom}, pensez à finaliser votre adhésion SACCB` : `⏰ Pensez à finaliser votre adhésion SACCB`,
      body: `Rappel paiement adhésion saison ${y1}–${y2} envoyé à ${membre.nom}`,
      recipients: [email],
      sentBy: String(body.adminEmail || "").toLowerCase().trim() || "admin",
    });
    return json({ ok: true });
  }

  // ─── ACTION: Réinitialiser le code d'un adhérent depuis l'admin ───
  // Génère un nouveau code aléatoire, le hash, l'envoie par email et lève le flag codeJustReset
  // 🔓 Déblocage manuel d'un compte verrouillé après 5 échecs (admin only)
  if (action === "admin_unlock_account") {
    const targetEmail = sanitize(String(body.targetEmail || "")).toLowerCase();
    if (!targetEmail) return json({ ok: false, reason: "Email cible manquant." }, 400);
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const currentData = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, currentData);
    if (authError) return authError;
    clearLoginFailures(targetEmail);
    noter(currentData, `🔓 Compte débloqué : ${targetEmail}`);
    await saveDB(currentData);
    return json({ ok: true });
  }

  // 🔍 Récupère la liste des comptes actuellement bloqués (admin only)
  if (action === "admin_list_locked_accounts") {
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const currentData = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, currentData);
    if (authError) return authError;
    const now = Date.now();
    const locked: { email: string; minutesLeft: number }[] = [];
    for (const [email, e] of accountLockMap.entries()) {
      if (e.lockUntil > now && !email.startsWith("appareil:")) {
        locked.push({ email, minutesLeft: Math.ceil((e.lockUntil - now) / 60_000) });
      }
    }
    return json({ ok: true, locked });
  }

  if (action === "admin_reset_code") {
    const membreId = String(body.membreId || "");
    if (!membreId) return json({ ok: false, reason: "membreId manquant." }, 400);

    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (!brevoKey) return json({ ok: false, reason: "Service email non configuré." });

    const { data, error } = await loadDB();

    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);

    const currentData = data.data as Record<string, unknown>;

    // 🔒 SÉCURITÉ : Auth admin obligatoire
    const authError = await checkAdminAuth({ ...body, __ip: ip }, currentData);
    if (authError) return authError;

    const membres = (currentData.membres || []) as Record<string, unknown>[];
    const membreIdx = membres.findIndex((m) => m.id === membreId);
    if (membreIdx === -1) return json({ ok: false, reason: "Adhérent introuvable." });

    const membre = membres[membreIdx];
    const email = String(membre.email || "");
    if (!email) return json({ ok: false, reason: "Adhérent sans email." });
    const quiReset = String(body.adminEmail || body.email || "").toLowerCase().trim();
    if (!SUPER_ADMINS.includes(quiReset) && quiReset !== email.toLowerCase().trim() && estAdminSite(currentData, email)) {
      return json({ ok: false, reason: "Le mot de passe d'un administrateur ne se réinitialise que par un super-administrateur." }, 403);
    }

    // 🔒 Nouveau code aléatoire à 6 chiffres + hash + flag codeJustReset
    const newPlainCode = code6Chiffres();
    membres[membreIdx] = { ...membre, code: await hashCode(newPlainCode), codeJustReset: true };
    currentData.membres = membres;
    noter(currentData, `🔑 Nouveau code envoyé par mail : ${membre.nom}`);
    const { error: saveErr } = await saveDB(currentData);
    if (saveErr) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);

    // Envoi email avec le nouveau code en clair
    await sendBrevo(brevoKey, {
      from: "SACCB <contact@saccb.fr>",
      to: [email],
      subject: "🔑 Votre code SACCB a été réinitialisé",
      text: `Bonjour ${membre.nom},\n\nVotre code personnel SACCB vient d'être réinitialisé par un membre du bureau.\n\nNouveau code : ${newPlainCode}\n\nUtilisez ce code avec votre email pour vous connecter à votre espace adhérent sur saccb.fr. Ce code est provisoire : à votre prochaine connexion, vous choisirez votre propre code.\n\n--\nSACCB - Sainte-Adresse Club Compétition Badminton`,
      html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
          <div style="background: #1e3a5f; padding: 24px; border-radius: 12px 12px 0 0;">
            <h1 style="color: white; margin: 0; font-size: 24px;">SACCB</h1>
            <p style="color: rgba(255,255,255,0.7); margin: 4px 0 0;">Sainte-Adresse Club Compétition Badminton</p>
          </div>
          <div style="background: #f8fafc; padding: 24px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0;">
            <h2 style="color: #1e3a5f; margin-top: 0;">Code réinitialisé</h2>
            <p style="color: #475569;">Bonjour <strong>${escapeHtml(String(membre.nom))}</strong>,</p>
            <p style="color: #475569;">Votre code personnel SACCB vient d'être réinitialisé par un membre du bureau. Voici votre <strong>nouveau code</strong> :</p>
            <div style="background: #fef3c7; border: 1px solid #fde68a; border-radius: 8px; padding: 20px; margin: 16px 0; text-align: center;">
              <p style="margin: 0 0 8px; color: #92400e; font-size: 13px; font-weight: bold;">🔑 Nouveau code personnel</p>
              <p style="margin: 0; font-size: 36px; font-weight: bold; letter-spacing: 8px; color: #1e3a5f;">${newPlainCode}</p>
            </div>
            <p style="color: #64748b; font-size: 13px;">Utilisez ce code avec votre email pour vous connecter à votre espace adhérent. Il est provisoire : à votre prochaine connexion, vous choisirez votre propre code.</p>
            <a href="https://saccb.fr" style="display: inline-block; background: #1e3a5f; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; margin-top: 8px;">Se connecter →</a>
          </div>
        </div>
      `,
    });

    await logEmailToHistory(supabaseAdmin, {
      type: "code_reset",
      subject: "🔑 Votre code SACCB a été réinitialisé",
      body: `Réinitialisation du code de ${membre.nom} par un admin`,
      recipients: [email],
      sentBy: String(body.adminEmail || "").toLowerCase().trim() || "admin",
    });
    return json({ ok: true });
  }

  // ─── ACTION: Changer le code personnel d'un membre ───
  // ─── ACTION: Choisir un nouveau code via le lien reçu par email (« Code oublié ? ») ───
  if (action === "reset_code_token") {
    const email = sanitize(String(body.email || "")).toLowerCase(); // seulement dans les liens d'avant le 2026-12-22
    const token = String(body.token || "").trim();
    const newCode = sanitize(String(body.newCode || ""));
    if (!/^[0-9a-f]{64}$/i.test(token)) return json({ ok: false, reason: "Lien invalide." }, 400);

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const currentData = data.data as Record<string, unknown>;
    const membres = (currentData.membres || []) as Record<string, unknown>[];

    const tokenHash = await sha256Hex(token);
    const now = Date.now();
    const targets = membres.filter((m) =>
      (!email || String(m.email || "").toLowerCase() === email) &&
      m.resetTokenHash === tokenHash &&
      typeof m.resetTokenExpires === "number" && (m.resetTokenExpires as number) > now
    );
    if (targets.length === 0) {
      return json({ ok: false, reason: "Ce lien a expiré ou a déjà été utilisé. Refaites une demande « Code oublié ? »." });
    }
    const adresse = String(targets[0].email || "").toLowerCase();
    const court = codeTropCourt(currentData, adresse, newCode);
    if (court) return json({ ok: false, reason: court }, 400); // le lien reste valable
    if (codeTropFacile(newCode, adresse)) return json({ ok: false, reason: MSG_CODE_FACILE }, 400);
    const hashedNew = await hashCode(newCode);
    for (const m of targets) {
      m.code = hashedNew;
      delete m.resetTokenHash;
      delete m.resetTokenExpires;
      delete m.codeJustReset;
    }
    currentData.membres = membres;
    await oublierAppareils(currentData, adresse);
    const { error: saveErr } = await saveDB(currentData);
    if (saveErr) return json({ ok: false, reason: "Erreur serveur." }, 500);
    clearLoginFailures(adresse);
    return json({ ok: true });
  }

  // ─── ACTION: 🎓 Au renouvellement, l'adhérent indique s'il est adulte ou étudiant cette saison ───
  // Seulement tant que la cotisation de la saison n'est pas réglée. Noté sur la fiche (suivi dans l'admin).
  if (action === "member_set_type") {
    const email = sanitize(String(body.email || "")).toLowerCase().trim();
    const code = sanitize(String(body.code || ""));
    const membreId = String(body.membreId || "");
    const type = body.type === "Etudiant" ? "Etudiant" : body.type === "Adulte" ? "Adulte" : body.type === "AdulteRemise" ? "AdulteRemise" : "";
    if (!email || !code || !type) return json({ ok: false, reason: "Session expirée, reconnecte-toi." }, 400);
    if (isAccountLocked(compteurDe(email, code)).locked) return json({ ok: false, reason: "Compte temporairement bloqué après plusieurs tentatives. Réessaie plus tard." }, 429);

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const membres = (d.membres || []) as Record<string, unknown>[];
    const moi = await findMembreOuAdmin(membres, email, code);
    if (!moi) return json({ ok: false, reason: "Session expirée, reconnecte-toi." }); // échec déjà compté par findMembreOuAdmin
    let cible = moi;
    if (membreId && String(moi.id) !== membreId) {
      const autre = membres.find((m) => String(m.id) === membreId && String(m.email || "").toLowerCase() === email);
      if (autre && await verifyCode(autre.code as string, code)) cible = autre;
    }
    if (cible.ok === true) return json({ ok: false, reason: "Ta cotisation de la saison est déjà réglée : demande au bureau pour changer de catégorie." });
    const remise = remiseSaison(d, cible);
    const typeActuel = remise && remise.statut !== "refusee" ? "AdulteRemise" : String(cible.type || "Adulte");
    if (typeActuel === type) return json({ ok: true, type, remise: remise?.statut, inchange: true });

    const libelle = (t: string) => (t === "AdulteRemise" ? "Adulte remisé (demande)" : t);
    cible.coordonneesModifiees = [{ at: new Date().toISOString(), champ: "type", avant: libelle(typeActuel), apres: libelle(type) }, ...((cible.coordonneesModifiees as unknown[]) || [])].slice(0, 10);
    if (type === "AdulteRemise") demanderRemise(d, cible, "renouvellement");
    else { cible.type = type; delete cible.remise; }
    d.membres = membres;
    const { error: saveError } = await saveDB(d);
    if (saveError) return json({ ok: false, reason: "Erreur serveur." }, 500);
    if (type === "AdulteRemise") await notifierDemandeRemise(d, cible);
    else alerterProprietaire(d, "adherents", "✏️ Catégorie changée", `${cible.nom} : ${libelle(typeActuel)} → ${libelle(type)}.`, `type-${cible.id}`, versAdmin("admin-membres", cible.id), email);
    return json({ ok: true, type: type === "AdulteRemise" ? "Adulte" : type, remise: type === "AdulteRemise" ? "demandee" : undefined });
  }

  // ─── ACTION: 💶 Le bureau accepte ou refuse une demande de tarif adulte remisé (mail à l'adhérent) ───
  if (action === "admin_remise_decision") {
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const membres = (d.membres || []) as Record<string, unknown>[];
    const m = membres.find((x) => String(x.id) === String(body.membreId || ""));
    const remise = m ? remiseSaison(d, m) : null;
    if (!m || !remise) return json({ ok: false, reason: "Demande introuvable." }, 404);
    const accepter = body.accepter === true;
    remise.statut = accepter ? "acceptee" : "refusee";
    remise.decideLe = new Date().toISOString();
    remise.par = sanitize(String(body.adminEmail || body.email || "")).toLowerCase();
    if (accepter) m.type = "Adulte";
    d.membres = membres;
    noter(d, `💶 Tarif remisé ${accepter ? "accepté" : "refusé"} : ${m.nom}`);
    const { error } = await saveDB(d);
    if (error) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);

    let mailEnvoye = false;
    const brevoKey = Deno.env.get("BREVO_API_KEY");
    const to = String(m.email || "");
    if (body.notify !== false && brevoKey && to) {
      const prenom = extractFirstName(String(m.nom || ""));
      const bonjour = prenom ? `Bonjour ${escapeHtml(prenom)},` : "Bonjour,";
      const nouveau = remise.origine === "inscription";
      const bloc = accepter
        ? `<div style="background: #ecfdf5; border: 2px solid #10b981; border-radius: 12px; padding: 16px 18px; margin: 16px 0;">
             <p style="margin: 0; color: #047857; font-size: 17px; font-weight: 700;">✅ Tarif adulte remisé accepté par le bureau du SACCB</p>
             <p style="margin: 8px 0 0; color: #065f46;">Montant de ton adhésion pour la saison ${d.y1}–${d.y2} : <strong>${prixRemise(d)} €</strong>.</p>
           </div>
           <p>Tu peux régler ton adhésion en ligne :</p>
           <p><a href="${lienRemise(d)}" style="display: inline-block; background: #10b981; color: white; padding: 12px 20px; border-radius: 8px; text-decoration: none; font-weight: 700;">💳 Payer mon adhésion</a></p>
           <p style="color: #64748b; font-size: 13px;">Tu préfères payer par virement ou en main propre ? Rapproche-toi d'un membre du bureau au prochain entraînement.</p>`
        : `<div style="background: #fef2f2; border: 2px solid #ef4444; border-radius: 12px; padding: 16px 18px; margin: 16px 0;">
             <p style="margin: 0; color: #b91c1c; font-size: 17px; font-weight: 700;">❌ Tarif adulte remisé refusé par le bureau du SACCB</p>
           </div>` + (nouveau
          ? `<p>Merci de <strong>refaire ton inscription</strong> sur le site en choisissant la bonne catégorie (Adulte ou Étudiant).</p>
             <p><a href="https://saccb.fr/#inscription" style="display: inline-block; background: #1e3a5f; color: white; padding: 12px 20px; border-radius: 8px; text-decoration: none; font-weight: 700;">Refaire mon inscription</a></p>`
          : `<p>Connecte-toi à ton <strong>espace adhérent</strong> sur saccb.fr pour choisir ta catégorie (Adulte ou Étudiant), puis régler ton adhésion.</p>
             <p><a href="https://saccb.fr/" style="display: inline-block; background: #1e3a5f; color: white; padding: 12px 20px; border-radius: 8px; text-decoration: none; font-weight: 700;">Aller sur mon espace adhérent</a></p>`);
      const sujet = accepter ? "🎉 Tarif adulte remisé accepté — SACCB" : "Tarif adulte remisé refusé — SACCB";
      try {
        const res = await sendBrevo(brevoKey, {
          from: "SACCB <contact@saccb.fr>",
          to: [to],
          subject: sujet,
          text: `${prenom ? `Bonjour ${prenom},` : "Bonjour,"}\n\n${accepter ? `Tarif adulte remisé accepté par le bureau du SACCB (${prixRemise(d)} €).\nPour payer : ${lienRemise(d)}` : `Tarif adulte remisé refusé par le bureau du SACCB.\n${nouveau ? "Merci de refaire ton inscription avec la bonne catégorie : https://saccb.fr/#inscription" : "Choisis ta catégorie (Adulte ou Étudiant) dans ton espace adhérent : https://saccb.fr/"}`}\n\nSportivement,\nLe bureau du SACCB`,
          html: `<div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; color: #1e293b;"><p>${bonjour}</p>${bloc}<p>Sportivement,<br/>Le bureau du SACCB</p></div>`,
        });
        mailEnvoye = res.ok;
        await logEmailToHistory(supabaseAdmin, { type: accepter ? "remise_acceptee" : "remise_refusee", subject: sujet, recipients: [to], status: res.ok ? "sent" : "failed" });
      } catch (e) { console.error("[remise] mail adhérent", e); }
    }
    return json({ ok: true, mailEnvoye });
  }

  // ─── ACTION: ✏️ L'adhérent consulte / change son email et son téléphone (espace adhérent) ───
  // Sans newEmail/newTel : renvoie les coordonnées actuelles. Chaque changement est noté sur la fiche
  // (coordonneesModifiees) pour que le bureau le voie dans l'admin.
  if (action === "member_contact") {
    const email = sanitize(String(body.email || "")).toLowerCase().trim();
    const code = sanitize(String(body.code || ""));
    const membreId = String(body.membreId || "");
    if (!email || !code) return json({ ok: false, reason: "Session expirée, reconnecte-toi." }, 400);
    if (isAccountLocked(compteurDe(email, code)).locked) return json({ ok: false, reason: "Compte temporairement bloqué après plusieurs tentatives. Réessaie plus tard." }, 429);

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const membres = (d.membres || []) as Record<string, unknown>[];
    const moi = await findMembreOuAdmin(membres, email, code);
    if (!moi) return json({ ok: false, reason: "Session expirée, reconnecte-toi." }); // échec déjà compté par findMembreOuAdmin

    // Fiches du même compte (inscriptions groupées : même email et même code)
    const profils: Record<string, unknown>[] = [];
    for (const m of membres) {
      if (String(m.email || "").toLowerCase() !== email) continue;
      if (m === moi || await verifyCode(m.code as string, code)) profils.push(m);
    }
    if (!profils.includes(moi)) profils.push(moi);
    const cible = profils.find((p) => String(p.id) === membreId) || moi;

    const newEmail = sanitize(String(body.newEmail || "")).toLowerCase().trim();
    const newTel = sanitize(String(body.newTel || "")).trim();
    const newNom = sanitize(String(body.newNom || "")).replace(/\s+/g, " ").trim().slice(0, 80);
    const confirmer = body.confirmer === true; // ✅ « mes informations sont toujours correctes » (renouvellement)
    const infosOk = renouvellementConfirme(d, cible);
    if (confirmer && body.conditionsAcceptees !== true) return json({ ok: false, reason: MSG_CONDITIONS }, 400); // 📜
    const reponse = () => ({ ok: true, nom: cible.nom, email: cible.email, tel: cible.tel || "", infosConfirmees: renouvellementConfirme(d, cible) });
    if (!newEmail && !newTel && !newNom && !confirmer) return json(reponse());

    const changeEmail = !!newEmail && newEmail !== email;
    const changeTel = !!newTel && newTel !== String(cible.tel || "");
    const changeNom = !!newNom && newNom !== String(cible.nom || "");
    if (changeNom && newNom.length < 2) return json({ ok: false, reason: "Nom invalide." }, 400);
    if (changeEmail) {
      if (!isValidEmail(newEmail)) return json({ ok: false, reason: "Adresse mail invalide." }, 400);
      // L'adresse d'un admin sert aussi à l'administration : on ne la change pas d'ici
      const adminMails = [
        ...parseAdminEmails((d.adminEmails as unknown[]) || []).map((e) => e.email),
        ...((d.adminCredentials || []) as { email: string }[]).map((c) => String(c.email || "").toLowerCase()),
      ];
      if (adminMails.includes(email)) return json({ ok: false, reason: "Ton adresse sert aussi à l'administration du site : demande au bureau de la changer." });
      if (membres.some((m) => !profils.includes(m) && String(m.email || "").toLowerCase() === newEmail)) {
        return json({ ok: false, reason: "Cette adresse est déjà utilisée par un autre adhérent. Contacte le bureau." });
      }
    }
    if (changeTel && !isValidPhone(newTel)) return json({ ok: false, reason: "Numéro de téléphone invalide." }, 400);
    if (!changeEmail && !changeTel && !changeNom && (!confirmer || infosOk)) return json({ ...reponse(), inchange: true });

    const at = new Date().toISOString();
    const noter = (p: Record<string, unknown>, champ: "email" | "tel" | "nom", avant: string, apres: string) => {
      p[champ] = apres;
      p.coordonneesModifiees = [{ at, champ, avant, apres }, ...((p.coordonneesModifiees as unknown[]) || [])].slice(0, 10);
    };
    // L'email sert à se connecter : il change pour toutes les fiches du compte ; le téléphone, pour cette fiche
    if (changeEmail) for (const p of profils) noter(p, "email", String(p.email || ""), newEmail);
    if (changeTel) noter(cible, "tel", String(cible.tel || ""), newTel);
    if (changeNom) noter(cible, "nom", String(cible.nom || ""), newNom);
    if (confirmer) { cible.infosConfirmees = { saison: saisonCle(d), le: at }; noterConditions(d, cible, "renouvellement"); }

    d.membres = membres;
    const { error: saveError } = await saveDB(d);
    if (saveError) return json({ ok: false, reason: "Erreur serveur." }, 500);

    if (changeEmail || changeTel || changeNom) {
      const quoi = [changeNom && "nom", changeEmail && "adresse mail", changeTel && "téléphone"].filter(Boolean).join(", ");
      alerterProprietaire(d, "adherents", "✏️ Coordonnées modifiées", `${cible.nom} a changé : ${quoi}.`, `coordonnees-${cible.id}`, versAdmin("admin-membres", cible.id), email);
      const sheetsWebhook = Deno.env.get("SHEETS_WEBHOOK");
      if (sheetsWebhook) fetch(sheetsWebhook, { method: "POST", body: JSON.stringify(pourSheets(d)) }).catch(() => {});
    }

    // 🎫 Nouvelle adresse = nouveau jeton de session (l'adresse est dedans)
    return json({ ...reponse(), nbFiches: changeEmail ? profils.length : 1, jeton: changeEmail ? await creerJetonSession(cible) : undefined });
  }

  if (action === "change_code") {
    const email = sanitize(String(body.email || "")).toLowerCase();
    const oldCode = sanitize(String(body.oldCode || ""));
    const newCode = sanitize(String(body.newCode || ""));

    if (!email || !oldCode || !newCode) return json({ ok: false, reason: "Champs manquants." }, 400);
    if (estCleSession(oldCode) || estCleSession(newCode)) return json({ ok: false, reason: "Tape ton mot de passe actuel." }, 400);
    if (newCode.length < CODE_MIN) return json({ ok: false, reason: `Le mot de passe doit contenir au moins ${CODE_MIN} caractères.` }, 400);
    if (codeTropFacile(newCode, String(body.email || ""))) return json({ ok: false, reason: MSG_CODE_FACILE }, 400);

    const { data, error } = await loadDB();

    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);

    const currentData = data.data as Record<string, unknown>;
    const membres = (currentData.membres || []) as Record<string, unknown>[];
    const adminCredentials = ((currentData.adminCredentials || []) as { email: string; code: string }[]);

    // Vérifier d'abord dans adminCredentials (avec verifyCode pour gérer hash + clair)
    const adminCred = await findAdminCredByCredentials(adminCredentials, email, oldCode);
    // Vérifier ensuite dans les adhérents
    const membre = await findMembreOuAdmin(membres, email, oldCode);

    if (!adminCred && !membre) return json({ ok: false, reason: "Email ou code actuel incorrect." });
    if (estAdminSite(currentData, email)) {
      const refus = await refusAppareil(currentData, email, body, ip); // 🔐 un mot de passe admin volé ne permet pas de le changer
      if (refus) return refus;
      const court = codeTropCourt(currentData, email, newCode);
      if (court) return json({ ok: false, reason: court }, 400);
      await oublierAppareils(currentData, email, String(body.trustToken || ""));
    }

    // 🔒 SÉCURITÉ : hasher le nouveau code avant stockage
    const hashedNew = await hashCode(newCode);
    // 👥 Compte à plusieurs : le nouveau mot de passe vaut pour toutes les personnes qui avaient l'ancien
    for (const x of membres) {
      if (x !== membre && String(x.email || "").toLowerCase() === email.toLowerCase() && await verifyCode(String(x.code || ""), oldCode)) x.code = hashedNew;
    }
    if (membre) {
      membre.code = hashedNew;
      delete (membre as Record<string, unknown>).codeJustReset; // 🔑 ce n'est plus un code provisoire
    }
    if (adminCred) adminCred.code = hashedNew;

    currentData.membres = membres;
    currentData.adminCredentials = adminCredentials;

    const { error: updateError } = await saveDB(currentData);

    if (updateError) return json({ ok: false, reason: "Erreur serveur." }, 500);

    // 🎫 Nouveau mot de passe = nouveau jeton (les anciens, sur les autres appareils, ne marchent plus)
    return json({ ok: true, cle: await cleDeSession(currentData, email, newCode), jeton: membre && membres.includes(membre) ? await creerJetonSession(membre) : undefined });
  }

  // ─── ACTION: 🗝️ Un appareil connecté avant le 29/12/2026 gardait le mot de passe : il le rend et reçoit une clé de session ───
  if (action === "echanger_code") {
    const email = sanitize(String(body.email || "")).toLowerCase(), code = sanitize(String(body.code || ""));
    if (!email || !code || estCleSession(code)) return json({ ok: false, reason: "Paramètres manquants." }, 400);
    if (isRegistrationRateLimited(`echange:${ip}`, 200)) return json({ ok: false, attendre: true, reason: "Trop d'essais. Réessaie plus tard." }, 429);
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, attendre: true, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    if (isAccountLocked(compteurDe(email, code)).locked) return json({ ok: false, attendre: true, reason: "Compte temporairement bloqué. Réessaie plus tard." }, 429);
    if (!(await findMembreOuAdmin(listeDe(d, "membres"), email, code)) && !(await findAdminCredByCredentials(listeDe(d, "adminCredentials") as { email: string; code: string }[], email, code))) {
      return json({ ok: false, reason: "Mot de passe changé depuis." });
    }
    return json({ ok: true, cle: await cleDeSession(d, email, code) }); // (absente si le mot de passe n'est pas encore re-chiffré : prochaine connexion)
  }

  // ─── ACTION: Envoyer l'email de confirmation à un membre (virement validé par admin) ───
  if (action === "send_confirmation") {
    const membreId = String(body.membreId || "");
    if (!membreId) return json({ ok: false, reason: "membreId manquant." }, 400);

    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (!brevoKey) return json({ ok: false, reason: "Service email non configuré." });

    const { data, error } = await loadDB();

    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);

    const currentData = data.data as Record<string, unknown>;

    // 🔒 SÉCURITÉ : Auth admin obligatoire
    const authError = await checkAdminAuth({ ...body, __ip: ip }, currentData);
    if (authError) return authError;

    const membres = (currentData.membres || []) as Record<string, unknown>[];
    const membre = membres.find((m) => m.id === membreId && m.ok === true);

    if (!membre) return json({ ok: false, reason: "Membre introuvable ou paiement non validé." });

    const prix = prixAdhesion(currentData, membre);
    const membreCode = ""; // Codes hashés en base : on n'affiche plus le code dans l'email

    // 📎 Chargement des PDFs marqués 'attachToWelcome' pour les joindre au mail
    // Best-effort : si ça échoue, on continue sans PJ plutôt que de bloquer le mail
    let welcomeAttachments: { filename: string; content: string }[] = [];
    try {
      welcomeAttachments = await loadWelcomeAttachments(currentData);
    } catch (err) {
      console.warn("[send_confirmation] attachments load failed:", err);
    }

    // Helper interne : reconstruit le payload (avec ou sans PJ pour le retry)
    const buildPayload = (atts: typeof welcomeAttachments) => ({
        from: "SACCB <contact@saccb.fr>",
        to: [String(membre.email)],
        subject: "🎉 Votre paiement est bien reçu, bienvenue au SACCB",
        ...(atts.length > 0 ? { attachments: atts } : {}),
        html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <div style="background: linear-gradient(135deg, #059669 0%, #047857 100%); padding: 24px; border-radius: 12px 12px 0 0; display: flex; align-items: center;">
              <img src="https://saccb.fr/logo.png" alt="SACCB" width="56" height="56" style="background: white; border-radius: 12px; padding: 4px; display: block; margin-right: 16px;" />
              <div>
                <h1 style="color: white; margin: 0; font-size: 24px;">SACCB</h1>
                <p style="color: rgba(255,255,255,0.7); margin: 4px 0 0;">Sainte-Adresse Club Compétition Badminton</p>
              </div>
            </div>
            <div style="background: #f8fafc; padding: 24px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0;">
              <div style="display:inline-block;background:#d1fae5;color:#065f46;padding:6px 14px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;margin-bottom:14px;">🎉 Bonne nouvelle</div>
              <h2 style="color: #16a34a; margin-top: 0;">✅ Paiement confirmé !</h2>
              <p style="color: #475569;">Bonjour <strong>${membre.nom}</strong>,</p>
              <p style="color: #475569;">Votre paiement a bien été reçu. Votre adhésion au SACCB pour la saison ${currentData.y1}–${currentData.y2} est désormais <strong>validée</strong>.</p>
              <div style="background: white; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 16px 0;">
                <p style="margin: 0 0 8px; color: #64748b; font-size: 13px;">RÉCAPITULATIF</p>
                <p style="margin: 4px 0; color: #1e293b;"><strong>Nom :</strong> ${membre.nom}</p>
                <p style="margin: 4px 0; color: #1e293b;"><strong>Type :</strong> ${membre.type}</p>
                <p style="margin: 4px 0; color: #1e293b;"><strong>Montant réglé :</strong> ${prix}€</p>
              </div>
              <div style="background: #fef3c7; border: 1px solid #fde68a; border-radius: 8px; padding: 16px; margin: 16px 0;">
                <p style="margin: 0 0 6px; color: #92400e; font-size: 13px; font-weight: bold;">🔑 Connexion à votre espace adhérent</p>
                <p style="margin: 0; color: #92400e; font-size: 13px;">Utilisez le code personnel que vous avez choisi à l'inscription pour vous connecter sur saccb.fr. Si vous l'avez oublié, cliquez sur « Code oublié ? » sur la page de connexion.</p>
              </div>

              <!-- ✨ Bloc "Tout ce que vous pouvez faire sur le site" -->
              <div style="background: linear-gradient(135deg, #eff6ff 0%, #ecfdf5 100%); border: 1px solid #bfdbfe; border-radius: 12px; padding: 20px; margin: 20px 0;">
                <h3 style="margin: 0 0 14px; color: #1e3a5f; font-size: 16px;">✨ Ce que vous pouvez faire sur le site</h3>
                <table cellpadding="0" cellspacing="0" border="0" width="100%" style="font-size: 13px; color: #334155;">
                  <tr><td style="padding: 6px 0; vertical-align: top; width: 30px;">🏸</td><td style="padding: 6px 0;"><strong>Vous inscrire aux tournois</strong> en quelques clics avec votre binôme</td></tr>
                  <tr><td style="padding: 6px 0; vertical-align: top;">📊</td><td style="padding: 6px 0;"><strong>Voir vos statistiques perso</strong> : participations, podiums, équipiers</td></tr>
                  <tr><td style="padding: 6px 0; vertical-align: top;">🏆</td><td style="padding: 6px 0;"><strong>Consulter le classement des binômes</strong> de la saison et l'historique des tournois passés</td></tr>
                  <tr><td style="padding: 6px 0; vertical-align: top;">📅</td><td style="padding: 6px 0;"><strong>Ajouter les tournois</strong> directement dans votre agenda (Google Calendar, iPhone, Outlook)</td></tr>
                  <tr><td style="padding: 6px 0; vertical-align: top;">📋</td><td style="padding: 6px 0;"><strong>Lire les comptes-rendus</strong> des réunions et AG (saison actuelle + années précédentes)</td></tr>
                  <tr><td style="padding: 6px 0; vertical-align: top;">📊</td><td style="padding: 6px 0;"><strong>Voter aux sondages</strong> du bureau et participer aux décisions de l'association</td></tr>
                  <tr><td style="padding: 6px 0; vertical-align: top;">💡</td><td style="padding: 6px 0;"><strong>Proposer vos questions et idées</strong> pour préparer la prochaine assemblée générale</td></tr>
                  <tr><td style="padding: 6px 0; vertical-align: top;">📝</td><td style="padding: 6px 0;"><strong>Générer votre procuration AG</strong> en 1 clic si vous ne pouvez pas être présent(e)</td></tr>
                  <tr><td style="padding: 6px 0; vertical-align: top;">🔑</td><td style="padding: 6px 0;"><strong>Modifier votre code personnel</strong> à tout moment depuis votre espace</td></tr>
                  <tr><td style="padding: 6px 0; vertical-align: top;">📱</td><td style="padding: 6px 0;"><strong>Installer le site comme une app</strong> sur votre téléphone — voir le bloc ci-dessous 👇</td></tr>
                </table>
              </div>

              <!-- 📱 Installer l'app sur téléphone -->
              <div style="background: #faf5ff; border: 1px solid #e9d5ff; border-radius: 12px; padding: 20px; margin: 20px 0;">
                <h3 style="margin: 0 0 12px; color: #6b21a8; font-size: 16px;">📱 Installer SACCB sur votre téléphone</h3>
                <p style="margin: 0 0 14px; color: #475569; font-size: 13px;">Comme une vraie app : icône sur l'écran d'accueil, ouverture en plein écran, et toujours à jour automatiquement.</p>

                <!-- iPhone -->
                <div style="background: white; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px; margin-bottom: 10px;">
                  <p style="margin: 0 0 8px; color: #1e3a5f; font-size: 14px; font-weight: bold;">🍎 iPhone (Safari)</p>
                  <ol style="margin: 0; padding-left: 20px; color: #475569; font-size: 13px; line-height: 1.7;">
                    <li>Ouvrez <strong>saccb.fr</strong> dans <strong>Safari</strong> (pas Chrome)</li>
                    <li>Appuyez sur le bouton <strong>Partager</strong> (carré avec flèche ↑) en bas de l'écran</li>
                    <li>Faites défiler et touchez <strong>"Sur l'écran d'accueil"</strong></li>
                    <li>Touchez <strong>"Ajouter"</strong> en haut à droite ✅</li>
                  </ol>
                </div>

                <!-- Android -->
                <div style="background: white; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px;">
                  <p style="margin: 0 0 8px; color: #1e3a5f; font-size: 14px; font-weight: bold;">🤖 Android (Chrome)</p>
                  <ol style="margin: 0; padding-left: 20px; color: #475569; font-size: 13px; line-height: 1.7;">
                    <li>Ouvrez <strong>saccb.fr</strong> dans <strong>Chrome</strong></li>
                    <li>Appuyez sur le menu <strong>⋮</strong> (3 points) en haut à droite</li>
                    <li>Touchez <strong>"Installer l'application"</strong> ou <strong>"Ajouter à l'écran d'accueil"</strong></li>
                    <li>Confirmez ✅</li>
                  </ol>
                </div>
              </div>

              ${currentData.whatsappLink ? `
              <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 16px; margin-top: 16px;">
                <p style="margin: 0 0 10px; color: #166534; font-size: 14px;">📱 Rejoignez aussi le groupe WhatsApp de l'association pour échanger entre adhérents :</p>
                <a href="${currentData.whatsappLink}" style="display: inline-flex; align-items: center; gap: 8px; background: #25D366; color: white; padding: 10px 20px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 14px;">
                  💬 Rejoindre le groupe WhatsApp
                </a>
              </div>
              ` : ""}

              <div style="text-align: center; margin: 24px 0 16px;">
                <a href="https://saccb.fr/?member=1" style="display: inline-block; background: #1e3a5f; color: white; padding: 14px 32px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 15px;">
                  🚀 Accéder à mon espace adhérent →
                </a>
              </div>

              <table cellpadding="0" cellspacing="0" border="0" style="margin-top: 28px; border-top: 1px solid #e2e8f0; padding-top: 18px; width: 100%;">
                <tr><td>
                  <p style="margin: 0; color: #1e3a5f; font-size: 14px; font-weight: 600;">À très bientôt sur les terrains !</p>
                  <p style="margin: 4px 0 14px; color: #64748b; font-size: 13px;">Le bureau vous souhaite une excellente journée 🏸</p>
                  <p style="margin: 0 0 2px; color: #1e293b; font-size: 13px; font-weight: 600;">Hernan Camara <span style="color: #64748b; font-weight: 400;">· Président</span></p>
                  <p style="margin: 0 0 14px; color: #64748b; font-size: 12px; font-style: italic;">&amp; toute l'équipe du SACCB</p>
                  <table cellpadding="0" cellspacing="0" border="0"><tr>
                    <td style="vertical-align: middle; padding-right: 12px;"><img src="https://saccb.fr/logo.png" alt="SACCB" width="44" height="44" style="display: block; border-radius: 8px;" /></td>
                    <td style="vertical-align: middle;">
                      <p style="margin: 0; color: #1e3a5f; font-weight: 700; font-size: 13px;">SACCB</p>
                      <p style="margin: 0; color: #64748b; font-size: 11px;">Sainte-Adresse Club Compétition Badminton</p>
                      <p style="margin: 4px 0 0; color: #94a3b8; font-size: 11px;"><a href="mailto:contact@saccb.fr" style="color: #1e3a5f; text-decoration: none;">contact@saccb.fr</a> &middot; <a href="https://saccb.fr" style="color: #1e3a5f; text-decoration: none;">saccb.fr</a></p>
                    </td>
                  </tr></table>
                </td></tr>
              </table>
            </div>
          </div>
        `,
      });

    // 1er essai avec les PJ
    let sendRes = await sendBrevo(brevoKey, buildPayload(welcomeAttachments));

    // 🔄 Retry sans PJ si l'envoi échoue avec un 400/413 (payload invalide, trop gros…)
    // Les PJ sont un "bonus", on préfère envoyer le mail sans plutôt que de tout planter
    if (!sendRes.ok && welcomeAttachments.length > 0 && [400, 413].includes(sendRes.status)) {
      console.warn(`[send_confirmation] retry without attachments after ${sendRes.status}`);
      sendRes = await sendBrevo(brevoKey, buildPayload([]));
    }

    if (!sendRes.ok) {
      const errText = await sendRes.text().catch(() => "");
      return json({ ok: false, reason: `Erreur Brevo ${sendRes.status} : ${errText.slice(0, 300)}` });
    }

    await mailAuJournal({
      type: "payment_confirmation",
      subject: "🎉 Votre paiement est bien reçu, bienvenue au SACCB",
      body: `Confirmation paiement envoyée à ${membre.nom} (${prix}€, ${membre.type})`,
      recipients: [String(membre.email)],
      sentBy: String(body.adminEmail || "").toLowerCase().trim() || "admin",
    });
    return json({ ok: true });
  }

  // ─── ACTION: Formulaire de contact public ───
  if (action === "contact") {
    // 🛡️ Honeypot anti-bot : champ caché qui doit rester vide. Si rempli = bot → on simule un succès.
    if (body.website || body.hp_url) {
      return json({ ok: true }); // fake success pour ne pas alerter le bot
    }
    // Rate limit spécifique contact : max 3 par heure par IP
    if (isContactRateLimited(ip)) {
      return json({ ok: false, reason: "Trop de messages envoyés. Réessayez dans une heure." }, 429);
    }

    const name = sanitize(String(body.name || ""));
    const email = sanitize(String(body.email || "")).toLowerCase();
    const message = String(body.message || "").slice(0, 1000).replace(/[<>]/g, "");

    if (!name || name.length < 2) return json({ ok: false, reason: "Nom invalide." }, 400);
    if (!isValidEmail(email)) return json({ ok: false, reason: "Email invalide." }, 400);
    if (!message || message.length < 5) return json({ ok: false, reason: "Message trop court." }, 400);

    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (!brevoKey) return json({ ok: false, reason: "Service email non configuré." });

    // Lire les emails de contact depuis la DB, sinon fallback sur les emails par défaut
    const { data: dbData } = await loadDB();
    const dbD = (dbData?.data ?? {}) as Record<string, unknown>;
    const toEmails = mailsDuBureau(dbD);

    // 🚫 Expéditeur bloqué par le bureau : succès simulé (comme pour un robot), rien n'est enregistré ni envoyé.
    // Les tentatives apparaissent dans « Requêtes bloquées » du Journal.
    const bloque = expediteurBloque(dbD, email);
    if (bloque) {
      noterBlocage(ip, "contact", bloque === "domaine" ? "Formulaire de contact : domaine bloqué" : "Formulaire de contact : adresse bloquée");
      return json({ ok: true });
    }

    // 🔗 Message contenant un lien : probablement du hameçonnage. On l'enregistre quand même (rien n'est perdu),
    // mais le mail d'alerte est marqué « suspect » et le lien y est désactivé.
    // 🔒 50 messages en 24 h, toutes connexions réunies : un robot qui change d'adresse ne vide pas la réserve de mails du club
    if (listeDe(dbD, "contactMessages").filter((m) => Date.now() - Date.parse(String(m.createdAt)) < 86_400_000).length >= CONTACTS_PAR_JOUR) {
      signalerProbleme("contact-plein", "📬 Trop de messages reçus", `Le formulaire de contact a reçu ${CONTACTS_PAR_JOUR} messages en 24 heures : il se repose jusqu'à demain. C'est sûrement un robot.`, { vers: versAdmin("admin-messages") });
      return json({ ok: false, reason: "Trop de messages aujourd'hui. Réessayez demain." }, 429);
    }
    const suspect = extraireLiens(message).length > 0;
    const messageMail = suspect ? neutraliserLiens(message) : message;
    const sujetMail = suspect ? `⚠️ Message suspect (lien) de ${name} via saccb.fr` : `📩 Message de ${name} via saccb.fr`;

    const sendRes = await sendBrevo(brevoKey, {
        from: "SACCB Site <contact@saccb.fr>",
        to: toEmails.length > 0 ? [toEmails[0]] : ["contact@saccb.fr"],
        bcc: toEmails.length > 1 ? toEmails.slice(1) : undefined,
        reply_to: [email],
        subject: sujetMail,
        html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 24px;">
            <h2 style="color: #1e3a5f;">Nouveau message depuis saccb.fr</h2>
            ${suspect ? `<div style="background: #fef2f2; border: 2px solid #f87171; border-radius: 8px; padding: 12px 14px; margin-bottom: 12px; color: #991b1b; font-size: 14px;"><strong>⚠️ Ce message contient un lien.</strong> C'est très souvent du hameçonnage : ne clique sur rien. Le lien est volontairement désactivé ci-dessous (« hxxps » et « [.] »). Tu peux le voir et décider dans l'administration → Messages reçus.</div>` : ""}
            <p><strong>De :</strong> ${name}</p>
            <p><strong>Email :</strong> <a href="mailto:${email}">${email}</a></p>
            <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 16px 0;" />
            <p style="white-space: pre-wrap; color: #475569;">${messageMail}</p>
            <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 16px 0;" />
            <p style="color: #94a3b8; font-size: 12px;">Message reçu via le formulaire de contact de saccb.fr</p>
          </div>
        `,
      });

    if (!sendRes.ok) {
      const errBody = await sendRes.json().catch(() => ({}));
      return json({ ok: false, reason: `Erreur Brevo (${sendRes.status}): ${JSON.stringify(errBody)}` });
    }

    // 💾 Sauvegarde du message dans la boîte de réception partagée admin
    try {
      const dbCurrent = (dbD ?? {}) as Record<string, unknown>;
      const messages = (dbCurrent.contactMessages || []) as Record<string, unknown>[];
      messages.push({
        id: Date.now().toString(),
        name,
        email,
        message,
        createdAt: new Date().toISOString(),
        ...(suspect ? { lienSuspect: true } : {}),
      });
      // Conserver max 200 messages (on coupe les + anciens si > 200)
      const trimmed = messages.length > 200 ? messages.slice(messages.length - 200) : messages;
      dbCurrent.contactMessages = trimmed;
      const { error: errContact } = await saveDB(dbCurrent);
      if (!errContact && !suspect) alerterAdmins(dbCurrent, "emailing", "✉️ Nouveau message reçu", `${name} : ${message}`, "message", versAdmin("admin-messages", messages[messages.length - 1].id)); // 🔔
    } catch (_e) {
      // L'email est parti, c'est l'essentiel — on n'echoue pas si la sauvegarde echoue
    }

    await logEmailToHistory(supabaseAdmin, {
      type: "contact_form",
      subject: sujetMail,
      body: `Message reçu via le formulaire de contact de ${name} (${email}) : ${messageMail.slice(0, 200)}${messageMail.length > 200 ? "..." : ""}`,
      recipients: toEmails,
      sentBy: "system",
    });
    return json({ ok: true });
  }

  // ─── ACTION: Marquer un message comme repondu (boîte partagée) — AUTH ADMIN ───
  if (action === "admin_mark_message_responded") {
    const messageId = String(body.messageId || "");
    if (!messageId) return json({ ok: false, reason: "messageId manquant." }, 400);

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;

    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;

    const adminEmail = sanitize(String(body.adminEmail || "")).toLowerCase();
    const messages = (d.contactMessages || []) as Record<string, unknown>[];
    const idx = messages.findIndex((m) => m.id === messageId);
    if (idx === -1) return json({ ok: false, reason: "Message introuvable." });

    const unmark = body.unmark === true;
    if (unmark) {
      const { respondedBy: _r, respondedAt: _t, ...rest } = messages[idx] as Record<string, unknown>;
      messages[idx] = rest;
    } else {
      messages[idx] = { ...messages[idx], respondedBy: adminEmail, respondedAt: new Date().toISOString() };
    }
    d.contactMessages = messages;
    const recu = COLLECTIONS_JOURNAL.find((c) => c.cle === "contactMessages")!.nom(messages[idx]);
    noter(d, unmark ? `📭 Message remis « à traiter » : ${recu}` : `✅ Message marqué comme traité : ${recu}`);

    const { error: saveError } = await saveDB(d);
    if (saveError) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    return json({ ok: true });
  }

  // ─── ACTION: Archiver/supprimer un message — AUTH ADMIN ───
  if (action === "admin_archive_message") {
    const messageId = String(body.messageId || "");
    if (!messageId) return json({ ok: false, reason: "messageId manquant." }, 400);

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;

    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;

    const messages = (d.contactMessages || []) as Record<string, unknown>[];
    const action_kind = body.delete === true ? "delete" : "archive";
    const vise = messages.find((m) => m.id === messageId);
    if (vise) noter(d, `${action_kind === "delete" ? "🗑 Message supprimé" : body.archived !== false ? "🗄 Message archivé" : "📬 Message sorti des archives"} : ${COLLECTIONS_JOURNAL.find((c) => c.cle === "contactMessages")!.nom(vise)}`);

    if (action_kind === "delete") {
      d.contactMessages = messages.filter((m) => m.id !== messageId);
    } else {
      d.contactMessages = messages.map((m) =>
        m.id === messageId ? { ...m, archived: body.archived !== false } : m
      );
    }
    const { error: saveError } = await saveDB(d);
    if (saveError) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    return json({ ok: true });
  }

  // ─── ACTION: Email de bienvenue (ajout manuel par admin) ───
  if (action === "send_welcome") {
    const membreId = String(body.membreId || "");
    if (!membreId) return json({ ok: false, reason: "membreId manquant." }, 400);

    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (!brevoKey) return json({ ok: false, reason: "Service email non configuré." });

    const { data, error } = await loadDB();

    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);

    const currentData = data.data as Record<string, unknown>;

    // 🔒 SÉCURITÉ : Auth admin obligatoire
    const authError = await checkAdminAuth({ ...body, __ip: ip }, currentData);
    if (authError) return authError;

    const membres = (currentData.membres || []) as Record<string, unknown>[];
    const membreIdx = membres.findIndex((m) => m.id === membreId);
    if (membreIdx === -1) return json({ ok: false, reason: "Membre introuvable." });
    const membre = membres[membreIdx];

    // 🔒 SÉCURITÉ : on génère TOUJOURS un nouveau code aléatoire pour l'envoi de bienvenue
    // (les codes en base sont hashés, on ne peut plus les récupérer)
    const membreCode = code6Chiffres();
    membres[membreIdx] = { ...membre, code: await hashCode(membreCode), codeJustReset: true }; // 🔑 à changer dès la première connexion
    currentData.membres = membres;
    noter(currentData, `🔑 Mail de bienvenue envoyé avec un nouveau code : ${membre.nom}`);
    const { error: erreurCode } = await saveDB(currentData);
    if (erreurCode) return json({ ok: false, reason: "Erreur serveur : code pas enregistré, aucun mail envoyé." }, 500); // (sinon le mail donnerait un code qui ne marche pas)

    // 📎 Chargement des PDFs marqués 'attachToWelcome' pour les joindre au mail
    // Best-effort : si ça échoue, on continue sans PJ plutôt que de bloquer le mail
    let welcomeAttachmentsB: { filename: string; content: string }[] = [];
    try {
      welcomeAttachmentsB = await loadWelcomeAttachments(currentData);
    } catch (err) {
      console.warn("[send_welcome] attachments load failed:", err);
    }

    const buildPayloadW = (atts: typeof welcomeAttachmentsB) => ({
        from: "SACCB <contact@saccb.fr>",
        to: [String(membre.email)],
        subject: "🎉 Bienvenue au SACCB : votre accès à l'espace adhérent",
        ...(atts.length > 0 ? { attachments: atts } : {}),
        html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <div style="background: linear-gradient(135deg, #059669 0%, #047857 100%); padding: 24px; border-radius: 12px 12px 0 0; display: flex; align-items: center;">
              <img src="https://saccb.fr/logo.png" alt="SACCB" width="56" height="56" style="background: white; border-radius: 12px; padding: 4px; display: block; margin-right: 16px;" />
              <div>
                <h1 style="color: white; margin: 0; font-size: 24px;">SACCB</h1>
                <p style="color: rgba(255,255,255,0.7); margin: 4px 0 0;">Sainte-Adresse Club Compétition Badminton</p>
              </div>
            </div>
            <div style="background: #f8fafc; padding: 24px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0;">
              <div style="display:inline-block;background:#d1fae5;color:#065f46;padding:6px 14px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;margin-bottom:14px;">🎉 Bienvenue</div>
              <h2 style="color: #047857; margin-top: 0;">🎉 Bienvenue dans l’association, ${membre.nom} !</h2>
              <p style="color: #475569;">
                Vous avez été inscrit(e) au SACCB pour la saison <strong>${currentData.y1}–${currentData.y2}</strong>.
                Vous avez accès à votre espace adhérent sur le site de l'association.
              </p>

              <div style="background: white; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 16px 0;">
                <p style="margin: 0 0 8px; color: #64748b; font-size: 13px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.05em;">Vos identifiants de connexion</p>
                <p style="margin: 6px 0; color: #1e293b;"><strong>Site :</strong> <a href="https://saccb.fr" style="color: #1e3a5f;">saccb.fr</a></p>
                <p style="margin: 6px 0; color: #1e293b;"><strong>Email :</strong> ${membre.email}</p>
              </div>

              <div style="background: #fef3c7; border: 1px solid #fde68a; border-radius: 8px; padding: 20px; margin: 16px 0; text-align: center;">
                <p style="margin: 0 0 6px; color: #92400e; font-size: 13px; font-weight: bold;">🔑 Votre code provisoire</p>
                <p style="margin: 0 0 12px; color: #92400e; font-size: 12px;">Utilisez ce code pour vous connecter la première fois</p>
                <p style="margin: 0; font-size: 36px; font-weight: bold; letter-spacing: 8px; color: #1e3a5f;">${membreCode}</p>
              </div>

              <div style="background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 8px; padding: 16px; margin: 16px 0;">
                <p style="margin: 0 0 10px; color: #0c4a6e; font-size: 14px; font-weight: bold;">Comment accéder à votre espace adhérent :</p>
                <ol style="margin: 0; padding-left: 20px; color: #0369a1; font-size: 13px; line-height: 1.8;">
                  <li>Rendez-vous sur <a href="https://saccb.fr" style="color: #1e3a5f; font-weight: bold;">saccb.fr</a></li>
                  <li>Cliquez sur <strong>«&nbsp;Espace adhérent&nbsp;»</strong> en haut de la page</li>
                  <li>Entrez votre email et votre code provisoire ci-dessus</li>
                  <li>Choisissez votre propre code (8 caractères ou plus) : il remplace le code provisoire</li>
                </ol>
              </div>

              <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 14px; margin: 16px 0;">
                <p style="margin: 0; color: #166534; font-size: 13px;">
                  💡 <strong>Un oubli ?</strong> Touchez <em>«&nbsp;Code oublié ?&nbsp;»</em> sur la page de connexion pour choisir un nouveau code.
                </p>
              </div>

              ${currentData.whatsappLink ? `
              <div style="background: #f0fdf4; border: 1px solid #bbf7d0; border-radius: 8px; padding: 16px; margin-top: 16px;">
                <p style="margin: 0 0 10px; color: #166534; font-size: 14px;">📱 Rejoignez le groupe WhatsApp de l'association :</p>
                <a href="${currentData.whatsappLink}" style="display: inline-flex; align-items: center; gap: 8px; background: #25D366; color: white; padding: 10px 20px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 14px;">
                  💬 Rejoindre le groupe WhatsApp
                </a>
              </div>
              ` : ""}

              <a href="https://saccb.fr" style="display: inline-block; background: #1e3a5f; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold; margin-top: 16px;">
                Accéder au site →
              </a>
              <table cellpadding="0" cellspacing="0" border="0" style="margin-top: 28px; border-top: 1px solid #e2e8f0; padding-top: 18px; width: 100%;">
                <tr><td>
                  <p style="margin: 0; color: #1e3a5f; font-size: 14px; font-weight: 600;">À très bientôt sur les terrains !</p>
                  <p style="margin: 4px 0 14px; color: #64748b; font-size: 13px;">Le bureau vous souhaite une excellente journée 🏸</p>
                  <p style="margin: 0 0 2px; color: #1e293b; font-size: 13px; font-weight: 600;">Hernan Camara <span style="color: #64748b; font-weight: 400;">· Président</span></p>
                  <p style="margin: 0 0 14px; color: #64748b; font-size: 12px; font-style: italic;">&amp; toute l'équipe du SACCB</p>
                  <table cellpadding="0" cellspacing="0" border="0"><tr>
                    <td style="vertical-align: middle; padding-right: 12px;"><img src="https://saccb.fr/logo.png" alt="SACCB" width="44" height="44" style="display: block; border-radius: 8px;" /></td>
                    <td style="vertical-align: middle;">
                      <p style="margin: 0; color: #1e3a5f; font-weight: 700; font-size: 13px;">SACCB</p>
                      <p style="margin: 0; color: #64748b; font-size: 11px;">Sainte-Adresse Club Compétition Badminton</p>
                      <p style="margin: 4px 0 0; color: #94a3b8; font-size: 11px;"><a href="mailto:contact@saccb.fr" style="color: #1e3a5f; text-decoration: none;">contact@saccb.fr</a> &middot; <a href="https://saccb.fr" style="color: #1e3a5f; text-decoration: none;">saccb.fr</a></p>
                    </td>
                  </tr></table>
                </td></tr>
              </table>
            </div>
          </div>
        `,
      });

    // 1er essai avec les PJ
    let sendRes = await sendBrevo(brevoKey, buildPayloadW(welcomeAttachmentsB));

    // 🔄 Retry sans PJ si payload invalide / trop gros
    if (!sendRes.ok && welcomeAttachmentsB.length > 0 && [400, 413].includes(sendRes.status)) {
      console.warn(`[send_welcome] retry without attachments after ${sendRes.status}`);
      sendRes = await sendBrevo(brevoKey, buildPayloadW([]));
    }

    if (!sendRes.ok) {
      const errText = await sendRes.text().catch(() => "");
      return json({ ok: false, reason: `Erreur Brevo ${sendRes.status} : ${errText.slice(0, 300)}` });
    }

    await logEmailToHistory(supabaseAdmin, {
      type: "welcome",
      subject: "🎉 Bienvenue au SACCB : votre accès à l'espace adhérent",
      body: `Bienvenue + code provisoire envoyé à ${membre.nom}`,
      recipients: [String(membre.email)],
      sentBy: String(body.adminEmail || "").toLowerCase().trim() || "admin",
    });
    return json({ ok: true });
  }

  // ─── ACTION: 🌍 [ADMIN] « Mettre à jour maintenant » le classement mondial (même travail que la tâche quotidienne) ───
  if (action === "admin_classement_bwf_maj") {
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const qui = sanitize(String(body.adminEmail || body.email || "")).toLowerCase();
    if (droitsAdmin(d, qui).lectureSeule) return json({ ok: false, reason: "Votre accès est en lecture seule." }, 403);
    // Pas plus d'une lecture toutes les 30 secondes (on ne harcèle pas Wikipédia)
    if (Date.now() - derniereMajClassementBwf < 30_000) return json({ ok: false, reason: "Une mise à jour vient d'être faite, réessayez dans quelques secondes." }, 429);
    derniereMajClassementBwf = Date.now();
    const { nouveau, change, rapport } = await actualiserClassementBwf(supabaseAdmin, d.classementBwf as ClassementStocke | undefined);
    if (change) {
      d.classementBwf = nouveau;
      d.adminJournal = noterJournal(d.adminJournal, qui, ip, ["🌍 Classement mondial mis à jour à la main"]);
      const { error: saveError } = await saveDB(d);
      if (saveError) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    }
    return json({ ok: true, change, disciplines: Object.keys(nouveau.disciplines).length, tournois: nouveau.calendrier.length, photos: Object.keys(nouveau.photos).length, rapport });
  }

  // ─── ACTION: Mise à jour du classement mondial BWF + calendrier (tâche quotidienne, voir classement-bwf.yml) ───
  if (action === "cron_classement_bwf") {
    const secret = String(body.secret || "");
    const expectedSecret = Deno.env.get("CRON_SECRET");
    if (!expectedSecret || !constantTimeEqual(secret, expectedSecret)) {
      return json({ ok: false, reason: "Non autorisé." }, 401);
    }
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const { nouveau, change, rapport } = await actualiserClassementBwf(supabaseAdmin, d.classementBwf as ClassementStocke | undefined);
    if (!change) return json({ ok: true, change: false, rapport });
    d.classementBwf = nouveau;
    const { error: saveError } = await saveDB(d);
    if (saveError) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    return json({ ok: true, change: true, disciplines: Object.keys(nouveau.disciplines), tournois: nouveau.calendrier.length, photos: Object.keys(nouveau.photos).length, rapport });
  }

  // ─── ACTION: Nettoyage automatique des membres non payés après date limite ───
  if (action === "cleanup_expired") {
    // Sécurisé par un secret pour éviter les appels non autorisés
    const secret = String(body.secret || "");
    const expectedSecret = Deno.env.get("CRON_SECRET");
    if (!expectedSecret || !constantTimeEqual(secret, expectedSecret)) {
      return json({ ok: false, reason: "Non autorisé." }, 401);
    }

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);

    const d = data.data as Record<string, unknown>;

    // 🗃️ D'abord les tournois passés (indépendant des adhésions)
    const tournoisArchives = archiverTournoisPasses(d);
    if (tournoisArchives.length > 0) {
      d.adminJournal = noterJournal(d.adminJournal, "automatique", "", tournoisArchives.map((n) => `🗃️ Tournoi passé rangé dans les archives : ${n}`));
      const { error: erreurArchive } = await saveDB(d);
      if (erreurArchive) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    }

    const inscCloseDate = String(d.insc_close_date || "");

    // Pas de date limite configurée → rien à faire
    if (!inscCloseDate) return json({ ok: true, tournoisArchives: tournoisArchives.length, skipped: true, reason: "Pas de date limite configurée." });

    const today = new Date().toISOString().slice(0, 10);
    // Le jour de la date limite est compris (les mails et l'espace adhérent disent « jusqu'au … ») : on retire le lendemain
    if (today <= inscCloseDate) return json({ ok: true, tournoisArchives: tournoisArchives.length, skipped: true, reason: `Date limite ${inscCloseDate} pas encore passée.` });

    const membres = (d.membres || []) as Record<string, unknown>[];
    const before = membres.length;
    // On garde les payés, les personnes mises « en attente » par le bureau (jamais supprimées automatiquement)
    // et celles dont la demande vient d'être acceptée : elles ont 15 jours pour payer, même après la date limite
    const kept = membres.filter((m) => gardeApresLimite(m));
    const removedList = membres.filter((m) => !gardeApresLimite(m));
    const removed = removedList.length;

    if (removed === 0) return json({ ok: true, tournoisArchives: tournoisArchives.length, removed: 0, reason: "Aucun membre à supprimer." });

    // 🛟 Personne n'a payé et tout le monde serait retiré : sûrement une date limite mal tapée au lancement de la saison
    if (removed >= 5 && !membres.some((m) => m.ok === true)) {
      await signalerProbleme("date-limite", "⚠️ Date limite à vérifier", `La date limite (${inscCloseDate}) est passée et personne n'a payé : les ${removed} adhérents n'ont pas été retirés. Corrige la date dans Paramètres saison.`, { heures: 24 * 6, vers: versAdmin("admin-saison") });
      return json({ ok: true, tournoisArchives: tournoisArchives.length, skipped: true, removed: 0, reason: "Aucun adhérent payé : retrait annulé, date limite à vérifier." });
    }

    // Sauvegarder les anciens membres avant suppression
    const formerMembers = ((d.formerMembers || []) as Record<string, unknown>[]);
    const nowISO = new Date().toISOString();
    const saison = `${d.y1}-${d.y2}`;
    for (const m of removedList) {
      formerMembers.push(ancienAdherent(m, nowISO, saison));
    }
    d.formerMembers = formerMembers;
    d.membres = kept;
    const { error: saveError } = await saveDB(d);
    if (saveError) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    alerterProprietaire(d, "adherents", `🧹 ${removed} non payé${removed > 1 ? "s" : ""} retiré${removed > 1 ? "s" : ""}`, `Date limite passée : ${removedList.map((m) => m.nom).join(", ")}. Leurs fiches restent dans les anciens adhérents.`, "nettoyage", versAdmin("admin-membres"));

    // Notifier les admins par email
    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (brevoKey) {
      await sendBrevo(brevoKey, {
          from: "SACCB <contact@saccb.fr>",
          to: ["gabin.binay@gmail.com", "hernancm68@hotmail.com"],
          subject: `🏸 SACCB — ${removed} adhérent(s) supprimé(s) automatiquement`,
          html: `
            <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 24px;">
              <h2 style="color: #1e3a5f;">Nettoyage automatique effectué</h2>
              <p>La date limite d'inscription (<strong>${inscCloseDate}</strong>) est dépassée.</p>
              <p><strong>${removed} adhérent(s)</strong> non payé(s) ont été supprimés automatiquement.</p>
              <p>Il reste <strong>${kept.length} adhérent(s)</strong> actifs.</p>
              <p style="color: #94a3b8; font-size: 12px;">Ceci est un message automatique de saccb.fr</p>
            </div>
          `,
        }).catch(() => {});
    }

    return json({ ok: true, tournoisArchives: tournoisArchives.length, removed, kept: kept.length });
  }

  // ─── ACTION: 🧪 Exemplaires de contrôle (arrivent-ils dans les spams ?) ───
  // Envoyés UNIQUEMENT au propriétaire du site, sans rien écrire dans la base. Lancé par .github/workflows/mails-de-test.yml,
  // qui fabrique les mails avec des personnes inventées (tests/outils/envoyerMailsDeTest.mjs).
  if (action === "mails_de_test") {
    const secretTaches = Deno.env.get("CRON_SECRET");
    if (!secretTaches || !constantTimeEqual(String(body.secret || ""), secretTaches)) return json({ ok: false, reason: "Non autorisé." }, 401);
    const cleBrevo = Deno.env.get("BREVO_API_KEY") || "";
    const envoyer = async (m: Record<string, unknown>) => (await sendBrevo(m.resend === true ? "" : cleBrevo, {
      from: "SACCB <contact@saccb.fr>",
      to: [JOURNAL_PROPRIETAIRE],
      subject: String(m.sujet || "").slice(0, 200),
      html: String(m.html || ""),
      text: String(m.texte || ""),
      ...(Array.isArray(m.pieces) && m.pieces.length ? { attachments: m.pieces as { filename: string; content: string }[] } : {}),
      ...(m.sansDecor === true ? { sansDecor: true } : {}),
      ...(Number(m.dansMinutes) > 0 ? { programme: new Date(Date.now() + Math.min(Number(m.dansMinutes), 60) * 60_000).toISOString() } : {}),
    })).status;
    const statuts: number[] = [];
    for (const m of (Array.isArray(body.mails) ? body.mails as Record<string, unknown>[] : []).slice(0, 5)) {
      statuts.push(await envoyer(m));
      await sleep(EMAIL_THROTTLE_MS);
    }
    // 🚫 Personnes que Brevo bloque (désabonnement, adresse morte, « spam ») : elles ne reçoivent plus rien et personne ne le voit.
    // La liste part par mail au propriétaire ; la réponse ne donne que le nombre (elle s'affiche dans GitHub, qui est public).
    let bloques: number | undefined;
    if (body.bloques === true) {
      const liste = await lireAdressesBloquees(cleBrevo);
      if (liste) {
        bloques = liste.length;
        const lignes = liste.map((c) => `${c.email} : ${c.raison}${c.le ? ` (${new Date(c.le).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })})` : ""}`);
        await envoyer({
          sujet: `Contrôle des mails du site : ${bloques === 0 ? "aucune adresse bloquée" : `${bloques} adresse${bloques > 1 ? "s" : ""} bloquée${bloques > 1 ? "s" : ""}`}`,
          html: `<div style="font-family: Arial, sans-serif; max-width: 560px; color: #1f2937; line-height: 1.6; font-size: 15px;"><p>${bloques === 0 ? "Aucune adresse n'est bloquée chez Brevo : tout le monde peut recevoir les mails du site." : "Ces personnes ne reçoivent plus les mails du site (bloquées chez Brevo) :"}</p>${bloques ? `<ul>${lignes.map((l) => `<li>${escapeHtml(l)}</li>`).join("")}</ul>` : ""}</div>`,
        });
      }
    }
    return json({ ok: statuts.every((s) => s >= 200 && s < 300), statuts, bloques });
  }

  // ─── ACTION: Vérifier qu'une session membre est toujours valide ───
  // ─── ACTION: Tournoi inter-clubs — page d'un club (lien unique avec token) ───
  // ─── ACTION: Tournoi inter-clubs — écran géant en lecture seule (lien « live ») ───
  if (action === "interclub_live") {
    const liveToken = String(body.liveToken || "").trim();
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(liveToken)) return json({ ok: false, reason: "Lien invalide." }, 400);
    if (isInterclubRateLimited(ip, "ecran")) return json({ ok: false, reason: "Trop de requêtes. Réessayez dans quelques minutes." }, 429);
    const lu = await lireTournois(supabaseAdmin);
    if (!lu) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const t = lu.liste.find((x) => {
      const lt = (x.live as Record<string, unknown> | undefined)?.liveToken;
      return typeof lt === "string" && constantTimeEqual(lt, liveToken);
    });
    if (!t) return json({ ok: false, reason: "Ce lien n'existe pas ou a été désactivé." }, 404);
    return json({ ok: true, rev: lu.rev, tournoi: { name: t.name, date: t.date, type: t.type || "", salleNom: t.salleNom || "", interne: t.interne === true }, live: liveVue(t) });
  }

  if (action === "interclub_get" || action === "interclub_save" || action === "interclub_score") {
    const token = String(body.token || "").trim();
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) return json({ ok: false, reason: "Lien invalide." }, 400);
    if (isInterclubRateLimited(ip, token)) return json({ ok: false, reason: "Trop de requêtes. Réessayez dans quelques minutes." }, 429);

    const lu = await lireTournois(supabaseAdmin);
    if (!lu) return json({ ok: false, reason: "Erreur serveur." }, 500);
    let rev = lu.rev;
    let tournoi: Record<string, unknown> | undefined;
    let club: Record<string, unknown> | undefined;
    for (const t of lu.liste) {
      const c = ((t.clubs || []) as Record<string, unknown>[]).find((x) => typeof x.token === "string" && constantTimeEqual(x.token, token));
      if (c) { tournoi = t; club = c; break; }
    }
    if (!tournoi || !club) return json({ ok: false, reason: "Ce lien n'existe pas ou a été désactivé. Contactez le SACCB." }, 404);

    // 🔑 Code d'accès du club (en plus du lien) : rien n'est montré sans le bon code
    const codeAttendu = typeof club.code === "string" ? club.code.trim().toUpperCase() : "";
    if (codeAttendu) {
      const codeRecu = String(body.code || "").trim().toUpperCase().slice(0, 40);
      if (!codeRecu) return json({ ok: false, needCode: true });
      if (!constantTimeEqual(codeRecu, codeAttendu)) { echecsTournoi.ajouter(`${ip}|${token}`); return json({ ok: false, needCode: true, reason: "Code incorrect." }, 403); }
    }

    const inscriptionsOuvertes = (t: Record<string, unknown>) => t.closed !== true && !t.live && avantLimite(t.dateLimit); // fermé dès que le jour J commence
    const ouvert = inscriptionsOuvertes(tournoi);
    const niveaux = ((tournoi.niveaux || []) as unknown[]).map(String).filter(Boolean);
    const quota = Math.max(0, Number(club.quota) || 0);

    if (action === "interclub_save") {
      if (!ouvert) return json({ ok: false, reason: "Les inscriptions sont fermées pour ce tournoi." }, 403);
      if (tournoi.live) return json({ ok: false, reason: "Le tournoi a commencé : les équipes ne peuvent plus être modifiées." }, 403);
      const recus = Array.isArray(body.binomes) ? (body.binomes as Record<string, unknown>[]) : null;
      if (!recus) return json({ ok: false, reason: "Données manquantes." }, 400);
      if (recus.length > quota) return json({ ok: false, reason: `Votre club est limité à ${quota} binôme${quota > 1 ? "s" : ""}.` }, 400);
      // On repart d'une copie fraîche pour ne modifier que ce club
      const tId = String(tournoi.id), cId = String(club.id);
      const fresh = await loadDB();
      if (fresh.error || !fresh.data) return json({ ok: false, reason: "Erreur serveur." }, 500);
      const fd = fresh.data.data as Record<string, unknown>;
      const ft = ((fd.interclubs || []) as Record<string, unknown>[]).find((t) => String(t.id) === tId);
      const fc = ft ? ((ft.clubs || []) as Record<string, unknown>[]).find((c) => String(c.id) === cId) : undefined;
      if (!ft || !fc) return json({ ok: false, reason: "Ce lien a été désactivé." }, 404);
      if (!inscriptionsOuvertes(ft)) return json({ ok: false, reason: ft.live ? "Le tournoi a commencé : les équipes ne peuvent plus être modifiées." : "Les inscriptions sont fermées pour ce tournoi." }, 403);
      const anciens = new Map(((fc.binomes || []) as Record<string, unknown>[]).map((b) => [String(b.id), b]));
      const binomes: Record<string, unknown>[] = [];
      const gardes = new Set<string>();
      for (const r of recus) {
        const joueur1 = sanitize(String(r.joueur1 || "")).slice(0, 80);
        const joueur2 = sanitize(String(r.joueur2 || "")).slice(0, 80);
        const niveau = String(r.niveau || "");
        if (joueur1.length < 2 || joueur2.length < 2) return json({ ok: false, reason: "Chaque binôme doit avoir deux joueurs (prénom et nom)." }, 400);
        if (niveaux.length > 0 && !niveaux.includes(niveau)) return json({ ok: false, reason: "Niveau invalide." }, 400);
        const id = String(r.id || "");
        const ancien = gardes.has(id) ? undefined : anciens.get(id);
        if (ancien) gardes.add(id);
        binomes.push({
          id: ancien ? id : crypto.randomUUID(),
          joueur1, joueur2,
          niveau: niveaux.length > 0 ? niveau : "",
          createdAt: ancien ? ancien.createdAt : new Date().toISOString(),
        });
      }
      // 👥 Plusieurs personnes du même club peuvent avoir la page ouverte : un binôme ajouté entre-temps par une autre (que cette
      // page n'avait pas encore) est gardé, jamais effacé.
      if (Array.isArray(body.connus)) {
        const connus = new Set((body.connus as unknown[]).map(String));
        for (const [id, b] of anciens) if (!gardes.has(id) && !connus.has(id)) binomes.push(b);
        if (binomes.length > quota) return json({ ok: false, reason: `Quelqu'un de votre club a ajouté un binôme pendant ce temps : votre club est limité à ${quota} binôme${quota > 1 ? "s" : ""}. Rechargez la page pour voir la liste à jour.` }, 400);
      }
      fc.binomes = binomes;
      fc.updatedAt = new Date().toISOString();
      const { error: saveErr } = await saveDB(fd);
      if (saveErr) return json({ ok: false, reason: "Erreur lors de l'enregistrement." }, 500);
      tournoi = ft; club = fc; rev = Number(fd._rev) || rev; tournoisLus = null;
      alerterProprietaire(fd, "tournois", `🏸 ${ft.name}`, `${fc.nom} a enregistré ses équipes (${binomes.length} binôme${binomes.length > 1 ? "s" : ""} sur ${quota}).`, `interclub-${tId}-${cId}`, versAdmin("admin-interclubs", cId));
    }

    // 🏁 Saisie d'un score par un club (uniquement pour les matchs de ses équipes)
    if (action === "interclub_score") {
      const matchId = String(body.matchId || "");
      const toNums = (v: unknown) => (Array.isArray(v) ? v.slice(0, 3).map((x) => Math.round(Number(x))) : []);
      const sa = toNums(body.sa), sb = toNums(body.sb);
      const tId = String(tournoi.id), cId = String(club.id);
      const fresh = await loadDB();
      if (fresh.error || !fresh.data) return json({ ok: false, reason: "Erreur serveur." }, 500);
      const fd = fresh.data.data as Record<string, unknown>;
      const ft = ((fd.interclubs || []) as Record<string, unknown>[]).find((t) => String(t.id) === tId);
      const fc = ft ? ((ft.clubs || []) as Record<string, unknown>[]).find((c) => String(c.id) === cId) : undefined;
      const live = ft?.live as Record<string, unknown> | undefined;
      if (!ft || !fc || !live) return json({ ok: false, reason: "Le tournoi n'a pas commencé." }, 400);
      if (live.termine === true) return json({ ok: false, reason: "Le tournoi est terminé." }, 403);
      const mesEquipes = new Set(((fc.binomes || []) as Record<string, unknown>[]).map((b) => String(b.id)));
      let match: Record<string, unknown> | undefined, format: Record<string, unknown> | undefined, phaseFinie = false;
      for (const ph of (live.phases || []) as Record<string, unknown>[]) {
        for (const po of (ph.poules || []) as Record<string, unknown>[]) {
          const m = ((po.matchs || []) as Record<string, unknown>[]).find((x) => String(x.id) === matchId);
          if (m) { match = m; format = ph.format as Record<string, unknown>; phaseFinie = ph.terminee === true; }
        }
      }
      if (!match || !format) return json({ ok: false, reason: "Match introuvable." }, 404);
      if (!mesEquipes.has(String(match.a)) && !mesEquipes.has(String(match.b))) return json({ ok: false, reason: "Vous ne pouvez saisir que les matchs de vos équipes." }, 403);
      // 📴 Même score envoyé deux fois (réseau coupé avant la réponse) et déjà validé : rien à refaire, tout va bien
      const dejaValide = match.etat === "valide" && body.contester !== true && body.effacer !== true && !match.forfait
        && JSON.stringify(match.sa) === JSON.stringify(sa) && JSON.stringify(match.sb) === JSON.stringify(sb);
      if (!dejaValide && phaseFinie) return json({ ok: false, reason: "Cette phase est terminée." }, 403);
      if (!dejaValide && match.etat === "valide") return json({ ok: false, reason: "Ce score a déjà été validé. Pour une correction, voyez la table de marque." }, 403);
      // ❓ Score contesté : plus rien côté clubs, la table de marque vient au terrain
      if (match.conteste === true) return json({ ok: false, reason: "Score contesté : la table de marque vient régler le match." }, 403);
      // Déroulé : A saisit → B confirme ou corrige → si B a corrigé, A confirme ou conteste
      if (dejaValide) {
        // rien à enregistrer
      } else if (body.contester === true) {
        if (match.etat !== "saisi" || match.par === cId) return json({ ok: false, reason: "Rien à contester sur ce match." }, 400);
        match.conteste = true;
        noteHisto(match, cId, "score contesté");
        match.at = new Date().toISOString();
        const { error: cErr } = await saveDB(fd);
        if (cErr) return json({ ok: false, reason: "Erreur lors de l'enregistrement." }, 500);
      } else if (body.effacer === true) {
        // 🗑 Effacer un score saisi par erreur : seulement par le club qui l'a entré, tant qu'il n'est pas validé
        if (match.par !== cId) return json({ ok: false, reason: "Seul le club qui a saisi ce score peut l'effacer." }, 403);
        if (match.corrige === true && match.ancien) {
          // Effacer une correction : on revient au score saisi au départ par l'autre équipe
          const a = match.ancien as Record<string, unknown>;
          match.sa = a.sa; match.sb = a.sb; match.par = a.par; match.etat = "saisi";
          delete match.corrige; delete match.ancien;
          noteHisto(match, cId, "correction annulée");
        } else {
          delete match.sa; delete match.sb; delete match.etat; delete match.par;
          noteHisto(match, cId, "score effacé");
        }
        match.at = new Date().toISOString();
        const { error: delErr } = await saveDB(fd);
        if (delErr) return json({ ok: false, reason: "Erreur lors de l'enregistrement." }, 500);
      } else {
      const err = erreurScoreLive(sa, sb, format);
      if (err) return json({ ok: false, reason: err }, 400);
      const memeScore = JSON.stringify(match.sa) === JSON.stringify(sa) && JSON.stringify(match.sb) === JSON.stringify(sb);
      const matchJoue0 = Array.isArray(match.sa) && (match.sa as unknown[]).length > 0;
      if (match.etat === "saisi" && match.par !== cId && memeScore) {
        match.etat = "valide"; // l'adversaire confirme le score
        noteHisto(match, cId, "score confirmé");
        delete match.corrige; delete match.ancien;
      } else if (match.etat === "saisi" && match.par && match.par !== cId) {
        // L'adversaire corrige le score saisi par l'autre équipe
        if (match.corrige === true) return json({ ok: false, reason: "L'autre équipe a corrigé votre score : vous pouvez le confirmer ou le contester." }, 403);
        match.ancien = { sa: match.sa, sb: match.sb, par: match.par };
        match.corrige = true;
        match.sa = sa; match.sb = sb; match.par = cId;
        noteHisto(match, cId, "score corrigé");
      } else {
        // Première saisie, ou modification de son propre score
        match.sa = sa; match.sb = sb; match.etat = "saisi"; match.par = cId;
        noteHisto(match, cId, matchJoue0 ? "score modifié" : "score saisi");
      }
      match.at = new Date().toISOString();
      const { error: saveErr } = await saveDB(fd);
      if (saveErr) return json({ ok: false, reason: "Erreur lors de l'enregistrement." }, 500);
      }
      tournoi = ft; club = fc; rev = Number(fd._rev) || rev; tournoisLus = null;
    }

    // Autres clubs : seulement le nom et le nombre d'équipes (pas les joueurs)
    const autres = ((tournoi.clubs || []) as Record<string, unknown>[])
      .filter((c) => c.id !== club!.id)
      .map((c) => ({ nom: String(c.nom || ""), equipes: ((c.binomes || []) as unknown[]).length }));
    return json({
      ok: true, rev,
      ouvert: inscriptionsOuvertes(tournoi),
      tournoi: {
        name: tournoi.name, date: tournoi.date, type: tournoi.type || "", niveaux,
        dateLimit: tournoi.dateLimit || "", deroulement: tournoi.deroulement || "",
        salleNom: tournoi.salleNom || "", salleAdresse: tournoi.salleAdresse || "", sallePhotoUrl: tournoi.sallePhotoUrl || "",
        programme: Array.isArray(tournoi.programme) ? tournoi.programme : [],
      },
      club: { id: club.id, nom: club.nom, quota, binomes: club.binomes || [], updatedAt: club.updatedAt || "" },
      autres,
      live: liveVue(tournoi, String(club.id)),
    });
  }

  // ─── ACTION: 💾 Sauvegarde du jour J par mail (PDF « Tous les scores », restaurable) ───
  if (action === "admin_interclub_sauvegarde_mail") {
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const t = ((d.interclubs || []) as Record<string, unknown>[]).find((x) => String(x.id) === String(body.tournoiId || ""));
    if (!t || !t.live) return json({ ok: false, reason: "Tournoi introuvable ou pas lancé." }, 404);
    const pdf = String(body.pdf || "");
    if (!pdf || pdf.length > 6_000_000 || !/^[A-Za-z0-9+/=]+$/.test(pdf)) return json({ ok: false, reason: "Fichier invalide." }, 400);
    // Plusieurs tables de marque ouvertes : une seule sauvegarde toutes les 4 min par tournoi
    // (la sauvegarde FINALE part toujours, même juste après une autre)
    const fini = (t.live as Record<string, unknown>).termine === true;
    const derniere = SAUVEGARDES_TOURNOI.get(String(t.id));
    if (derniere && Date.now() - derniere.at < 4 * 60_000 && (!fini || derniere.fini)) return json({ ok: true, ignore: true });
    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (!brevoKey) return json({ ok: false, reason: "Envoi de mails non configuré." }, 500);
    SAUVEGARDES_TOURNOI.set(String(t.id), { at: Date.now(), fini });
    const heure = new Date().toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" });
    const nom = String(t.name || "Tournoi");
    const fichier = `scores_${nom.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, "_").replace(/^_|_$/g, "").toLowerCase() || "tournoi"}_${heure.replace(":", "h")}.pdf`;
    const r = await sendBrevo(brevoKey, {
      from: "SACCB <contact@saccb.fr>",
      to: [JOURNAL_PROPRIETAIRE],
      subject: `💾 ${fini ? "Sauvegarde finale" : "Sauvegarde"} « ${nom} » — ${heure}`,
      text: `Sauvegarde automatique du tournoi « ${nom} » à ${heure}.\n\nLe PDF joint contient tous les scores. En cas de problème : table de marque → « Restaurer depuis le PDF des scores », puis choisis ce fichier.`,
      html: `<div style="font-family: Arial, sans-serif; max-width: 560px; color: #1f2937; line-height: 1.6; font-size: 15px;">
        <p>Sauvegarde automatique du tournoi <strong>« ${escapeHtml(nom)} »</strong> à <strong>${heure}</strong>${fini ? " (tournoi terminé)" : ""}.</p>
        <p>Le PDF joint contient tous les scores, tour par tour.</p>
        <p>En cas de problème : <strong>table de marque → « 📥 Restaurer depuis le PDF des scores »</strong>, puis choisis ce fichier. Tout revient comme à ${heure}.</p>
      </div>`,
      attachments: [{ filename: fichier, content: pdf }],
    });
    if (!r.ok) { SAUVEGARDES_TOURNOI.delete(String(t.id)); return json({ ok: false, reason: "Le mail n'a pas pu partir." }, 502); }
    return json({ ok: true });
  }

  // ─── ACTION: ↩️ Annuler une action du journal (propriétaire du site uniquement) ───
  // ─── ACTION: 📁 Remettre un fichier depuis une sauvegarde complète (jamais d'écrasement) ───
  if (action === "admin_restaurer_fichier") {
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const authError = await checkAdminAuth({ ...body, __ip: ip }, data.data as Record<string, unknown>);
    if (authError) return authError;
    const bucket = String(body.bucket || "");
    const path = String(body.path || "");
    const b64 = String(body.base64 || "");
    if (!BUCKETS_SAUVEGARDE.includes(bucket) || !path || path.includes("..") || path.startsWith("/")) return json({ ok: false, reason: "Fichier invalide." }, 400);
    let octets: Uint8Array;
    try { octets = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); } catch { return json({ ok: false, reason: "Contenu invalide." }, 400); }
    const { error: upErr } = await supabaseAdmin.storage.from(bucket).upload(path, octets, { upsert: false, contentType: /^(image\/(jpeg|png|webp|gif)|application\/(pdf|json))$/.test(String(body.type || "")) ? String(body.type) : "application/octet-stream" });
    if (upErr) {
      // Déjà présent : on garde celui du serveur
      if (/exist|duplicate/i.test(String((upErr as { message?: string }).message || ""))) return json({ ok: true, deja: true });
      return json({ ok: false, reason: "Envoi du fichier impossible." }, 500);
    }
    return json({ ok: true });
  }

  // ─── ACTIONS: 🧹 Libérer de l'espace (propriétaire uniquement) ───
  if (action === "admin_espace_analyse" || action === "admin_espace_compresser" || action === "admin_espace_supprimer") {
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const qui = sanitize(String(body.adminEmail || body.email || "")).toLowerCase();
    if (qui !== JOURNAL_PROPRIETAIRE) return json({ ok: false, reason: "Réservé au propriétaire du site." }, 403);

    if (action === "admin_espace_analyse") return json({ ok: true, ...(await analyseEspace(supabaseAdmin, d)) });

    if (action === "admin_espace_compresser") {
      // Même chemin, donc même adresse : les actualités n'ont rien à changer
      const path = String(body.path || "");
      const type = String(body.type || "");
      if (!path || path.includes("..") || !/^image\/(jpeg|webp)$/.test(type)) return json({ ok: false, reason: "Photo invalide." }, 400);
      const liste = await listerFichiers(supabaseAdmin, "actualities", path.split("/").slice(0, -1).join("/"));
      const actuel = liste.find((f) => f.path === path);
      if (!actuel) return json({ ok: false, reason: "Photo introuvable." }, 404);
      let octets: Uint8Array;
      try { octets = Uint8Array.from(atob(String(body.base64 || "")), (c) => c.charCodeAt(0)); } catch { return json({ ok: false, reason: "Contenu invalide." }, 400); }
      if (!octets.length || octets.length >= actuel.taille * 0.9) return json({ ok: true, ignore: true });
      const { error: upErr } = await supabaseAdmin.storage.from("actualities").update(path, octets, { upsert: true, contentType: type, cacheControl: "3600" });
      if (upErr) return json({ ok: false, reason: "Envoi impossible." }, 500);
      return json({ ok: true, avant: actuel.taille, apres: octets.length });
    }

    // Suppression : uniquement des fichiers encore inutilisés au moment du clic
    const demandes = (Array.isArray(body.fichiers) ? body.fichiers : []) as { bucket?: string; path?: string }[];
    const { orphelins } = await analyseEspace(supabaseAdmin, d);
    const ok = new Set(orphelins.map((o) => o.bucket + "/" + o.path));
    const parBucket: Record<string, string[]> = {};
    for (const f of demandes) {
      const cle = String(f.bucket) + "/" + String(f.path);
      if (ok.has(cle)) (parBucket[String(f.bucket)] ||= []).push(String(f.path));
    }
    let supprimes = 0, octetsLiberes = 0;
    for (const [bucket, paths] of Object.entries(parBucket)) {
      const { error: rmErr } = await supabaseAdmin.storage.from(bucket).remove(paths);
      if (!rmErr) {
        supprimes += paths.length;
        octetsLiberes += orphelins.filter((o) => o.bucket === bucket && paths.includes(o.path)).reduce((s, o) => s + o.taille, 0);
      }
    }
    if (supprimes) {
      d.adminJournal = noterJournal(d.adminJournal, qui, ip, [`🧹 ${supprimes} fichier(s) inutilisé(s) supprimé(s) (${(octetsLiberes / 1e6).toFixed(1)} Mo)`]);
      await saveDB(d);
    }
    return json({ ok: true, supprimes, octets: octetsLiberes, ignores: demandes.length - supprimes });
  }

  // ─── ACTION: 🚨 Verrou d'urgence de l'administration (propriétaire uniquement) ───
  // actif = true : plus aucun autre admin ne peut se connecter ni agir (connexion, lecture, écriture, mails…).
  // actif = false : tout redevient normal. Le propriétaire garde toujours son accès.
  if (action === "admin_verrou_admin") {
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const qui = sanitize(String(body.adminEmail || body.email || "")).toLowerCase();
    if (qui !== JOURNAL_PROPRIETAIRE) return json({ ok: false, reason: "Réservé au propriétaire du site." }, 403);
    if (typeof body.actif !== "boolean") return json({ ok: false, reason: "Choix du verrou manquant." }, 400);
    if (body.actif) d.verrouAdmin = { actif: true, le: new Date().toISOString(), par: qui };
    else delete d.verrouAdmin;
    d.adminJournal = noterJournal(d.adminJournal, qui, ip, [body.actif ? "🚨 Verrou d'urgence ACTIVÉ : seul le propriétaire accède à l'administration" : "🔓 Verrou d'urgence retiré : l'administration est de nouveau accessible aux admins"]);
    const { error: saveErr } = await saveDB(d);
    if (saveErr) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    return json({ ok: true, actif: body.actif });
  }

  // ─── ACTION: 📊 Place utilisée sur le serveur (propriétaire uniquement) ───
  if (action === "admin_espace") {
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const qui = sanitize(String(body.adminEmail || body.email || "")).toLowerCase();
    if (qui !== JOURNAL_PROPRIETAIRE) return json({ ok: false, reason: "Réservé au propriétaire du site." }, 403);
    const base = new TextEncoder().encode(JSON.stringify(d)).length;
    const dossiers: Record<string, { nombre: number; octets: number }> = {};
    for (const bucket of BUCKETS_SAUVEGARDE) {
      const l = await listerFichiers(supabaseAdmin, bucket);
      dossiers[bucket] = { nombre: l.length, octets: l.reduce((s, f) => s + f.taille, 0) };
    }
    return json({ ok: true, base, dossiers, limites: { base: 500_000_000, fichiers: 1_000_000_000 } });
  }

  if (action === "admin_journal_annuler") {
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const qui = sanitize(String(body.email || "")).toLowerCase();
    if (qui !== JOURNAL_PROPRIETAIRE) return json({ ok: false, reason: "Réservé au propriétaire du site." }, 403);
    const journal = (Array.isArray(d.adminJournal) ? d.adminJournal : []) as Record<string, unknown>[];
    const entree = journal.find((e) => e.at === String(body.at || ""));
    if (!entree) return json({ ok: false, reason: "Action introuvable dans le journal." }, 404);
    if (entree.annulee) return json({ ok: false, reason: "Cette action a déjà été annulée." }, 400);
    if (String(entree.at) <= limiteRetour()) return json({ ok: false, reason: "Cette action a plus de 6 mois : elle ne peut plus être annulée ici (utilise une sauvegarde)." }, 400);
    const garde = entree.annulation as { delta?: Delta } | undefined;
    const delta = typeof entree.trace === "string" ? (await lireCoffre<{ delta: Delta }>(supabaseAdmin, entree.trace))?.delta : garde?.delta ?? ancienDelta(garde);
    if (!delta || !("o" in delta)) return json({ ok: false, reason: "La copie d'avant cette action est introuvable. Réessaie dans un instant, sinon utilise une sauvegarde." }, 400);

    const bilan = { remis: 0, gardes: 0 };
    if (delta.o.faqItems && d.faqItems === undefined) d.faqItems = questionsAide(d);
    const { actualites: actusAvant } = d;
    const remise = annulerDelta(delta, d, bilan) as Record<string, unknown>;
    if (bilan.remis === 0) return json({ ok: false, reason: bilan.gardes ? "Rien n'a été changé : quelqu'un a modifié la même chose depuis. Annule d'abord la modification la plus récente." : "Rien à remettre : tout est déjà comme avant cette action." }, 409);
    for (const k of Object.keys(delta.o)) if (HORS_RETOUR.has(k)) continue; else if (remise[k] === undefined) delete d[k]; else d[k] = remise[k];

    // 📷 Photo effacée du serveur entre-temps (floutage) : l'actualité garde ses photos actuelles, jamais une image cassée
    const absentes: string[] = [];
    if (delta.o.actualites) for (const p of (Array.isArray(entree.fichiers) ? entree.fichiers : []).map(String)) {
      const dossier = p.split("/").slice(0, -1).join("/");
      if (!(await listerFichiers(supabaseAdmin, "actualities", dossier)).some((f) => f.path === p)) absentes.push(p);
    }
    if (absentes.length) for (const a of listeDe(d, "actualites")) {
      const images = Array.isArray(a.images) ? a.images as Record<string, unknown>[] : [];
      if (!images.some((x) => absentes.includes(String(x.path)))) continue;
      const actuelle = ((Array.isArray(actusAvant) ? actusAvant : []) as Record<string, unknown>[]).find((x) => x.id === a.id);
      a.images = actuelle ? actuelle.images : images.filter((x) => !absentes.includes(String(x.path)));
      bilan.gardes++;
    }

    const quand = new Date(String(entree.at)).toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" });
    const faites = (entree.actions as string[] | undefined) || [];
    const resume = `${faites[0] || "action"}${faites.length > 1 ? ` (+ ${faites.length - 1} autre${faites.length > 2 ? "s" : ""})` : ""}`;
    entree.annulee = { at: new Date(Date.now()).toISOString(), par: qui };
    const premiere = typeof entree.annule === "string" ? journal.find((e) => e.at === entree.annule) : undefined;
    if (premiere) { // on revient sur une annulation : l'action d'origine est de nouveau en place, et peut être annulée
      delete premiere.annulee;
      retour = null;
      d.adminJournal = noterJournal(journal, qui, ip, [`↪️ Remis en place : ${String((premiere.actions as string[] | undefined)?.[0] || "action")}`]);
    } else d.adminJournal = noterJournal(journal, qui, ip, [`↩️ Annulation de : ${resume}`, `Fait par ${entree.email} le ${quand}`], { annule: entree.at });
    const { error: e } = await saveDB(d);
    if (e) return json({ ok: false, reason: "Erreur lors de l'enregistrement." }, 500);
    const { gardes } = bilan;
    return json({ ok: true, gardes });
  }

  // ─── ACTION: Prévenir les adhérents qu'un tournoi interne est ouvert (admin, sur demande) ───
  if (action === "admin_interne_notifier") {
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const t = ((d.interclubs || []) as Record<string, unknown>[]).find((x) => x.interne === true && String(x.id) === String(body.tournoiId || ""));
    if (!t) return json({ ok: false, reason: "Tournoi introuvable." }, 404);
    if (t.visible !== true) return json({ ok: false, reason: "Rends d'abord le tournoi visible par les adhérents." }, 400);
    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (!brevoKey) return json({ ok: false, reason: "Envoi de mails non configuré." }, 500);
    const destinataires = ((d.membres || []) as Record<string, unknown>[])
      .filter((m) => m.ok === true && m.newsOptIn !== false && m.enAttente !== true && tournoiConcerne(t, m))
      .map((m) => ({ email: String(m.email || ""), prenom: extractFirstName(String(m.nom || "")) }))
      .filter((m) => m.email);
    const dateTxt = typeof t.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t.date)
      ? new Date(t.date + "T12:00:00").toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" }) : "";
    const limiteTxt = typeof t.dateLimit === "string" && /^\d{4}-\d{2}-\d{2}$/.test(t.dateLimit)
      ? new Date(t.dateLimit + "T12:00:00").toLocaleDateString("fr-FR", { day: "numeric", month: "long" }) : "";
    const TYPES: Record<string, string> = { Mixte: "en double mixte", Hommes: "en double hommes", Femmes: "en double dames", Libre: "en double libre" };
    const typeTxt = TYPES[String(t.type || "")] || "en double";
    const nom = String(t.name || "Tournoi du club");
    let envoyes = 0;
    for (const r of destinataires) {
      const salut = r.prenom ? `Bonjour ${r.prenom},` : "Bonjour,";
      const lignes = [
        `Le club organise un tournoi entre adhérents : « ${nom} »${dateTxt ? `, le ${dateTxt}` : ""}, ${typeTxt}.`,
        "Pour t'inscrire, choisis ton partenaire dans ton espace adhérent sur saccb.fr (onglet « Mes tournois »)." + (limiteTxt ? ` Inscriptions jusqu'au ${limiteTxt}.` : ""),
        "Le jour du tournoi, tu suivras tes matchs en direct et tu entreras tes scores depuis ce même espace.",
      ];
      const res = await sendBrevo(brevoKey, {
        from: "SACCB <contact@saccb.fr>",
        to: [r.email],
        subject: `${r.prenom ? r.prenom + ", " : ""}un tournoi du club t'attend`,
        text: `${salut}\n\n${lignes.join("\n\n")}\n\nÀ très vite sur les terrains 🏸\nLe bureau du SACCB${piedNouvelles("tu").texte}`,
        html: `<div style="font-family: Arial, sans-serif; max-width: 560px; color: #1f2937; line-height: 1.6; font-size: 15px;">
          <p>${escapeHtml(salut)}</p>
          ${lignes.map((l) => `<p>${escapeHtml(l).replace("saccb.fr", '<a href="https://saccb.fr/?member=1" style="color:#1e3a5f;">saccb.fr</a>')}</p>`).join("")}
          <p>À très vite sur les terrains <img src="https://saccb.fr/mail/badminton.png" alt="🏸" width="22" height="22" style="vertical-align: -5px; border: 0;"><br/>Le bureau du SACCB</p>
          ${piedNouvelles("tu").html}
        </div>`,
      }).catch(() => null);
      if (res && res.ok) envoyes++;
      await sleep(EMAIL_THROTTLE_MS);
    }
    await mailAuJournal({
      type: "tournoi_interne_notification",
      subject: `Tournoi du club : ${nom}`,
      recipients: destinataires.map((m) => m.email),
      sentCount: envoyes,
      status: "sent",
    });
    t.notifieLe = new Date().toISOString();
    await saveDB(d);
    return json({ ok: true, sent: envoyes });
  }

  // ─── ACTIONS: Tournois internes (entre adhérents) — vue, inscription, retrait, scores ───
  if (action === "membre_interne" || action === "membre_interne_inscription" || action === "membre_interne_retrait" || action === "membre_interne_score") {
    const email = sanitize(String(body.email || "")).toLowerCase();
    const code = sanitize(String(body.code || ""));
    if (!email || !code) return json({ ok: false, needCode: true, reason: "Code personnel requis." }, 400);
    if (isInterclubRateLimited(ip, "interne")) return json({ ok: false, reason: "Trop de requêtes. Réessayez dans quelques minutes." }, 429);
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const membres = (d.membres || []) as Record<string, unknown>[];
    const moi = await findMembreOuAdmin(membres, email, code);
    if (!moi) { echecsTournoi.ajouter(`${ip}|interne`); return json({ ok: false, needCode: true, reason: "Email ou code incorrect." }, 403); }
    const membreId = String(moi.id);
    const internes = ((d.interclubs || []) as Record<string, unknown>[]).filter((t) => t.interne === true && t.visible === true);
    const tournoi = body.tournoiId ? internes.find((t) => String(t.id) === String(body.tournoiId)) : undefined;
    if (action !== "membre_interne" && !tournoi) return json({ ok: false, reason: "Tournoi introuvable." }, 404);

    if (action === "membre_interne_inscription") {
      if (!interneOuvert(tournoi!)) return json({ ok: false, reason: "Les inscriptions sont fermées pour ce tournoi." }, 403);
      const partenaireId = String(body.partenaireId || "");
      const partenaire = membres.find((m) => String(m.id) === partenaireId);
      if (!partenaire || partenaireId === membreId) return json({ ok: false, reason: "Choisissez votre partenaire dans la liste." }, 400);
      const binomes = binomesInterne(tournoi!);
      const pris = new Set(binomes.flatMap((b) => ((b.membres || []) as unknown[]).map(String)));
      if (pris.has(membreId)) return json({ ok: false, reason: "Vous êtes déjà inscrit(e) à ce tournoi." }, 400);
      if (pris.has(partenaireId)) return json({ ok: false, reason: `${partenaire.nom} est déjà inscrit(e) avec quelqu'un d'autre.` }, 400);
      const club = ((tournoi!.clubs || []) as Record<string, unknown>[])[0];
      if (!club) return json({ ok: false, reason: "Tournoi mal configuré." }, 500);
      // 🎲 Les places de ceux qui attendent le tirage au sort sont gardées
      const attendent = auTirage(tournoi!, membres).filter((id) => id !== membreId && id !== partenaireId);
      if (binomes.length + Math.floor(attendent.length / 2) >= (Number(club.quota) || 0)) return json({ ok: false, reason: "Le tournoi est complet." }, 400);
      const niveaux = ((tournoi!.niveaux || []) as unknown[]).map(String);
      const niveau = String(body.niveau || "");
      if (niveaux.length > 0 && !niveaux.includes(niveau)) return json({ ok: false, reason: "Choisissez un niveau." }, 400);
      club.binomes = [...((club.binomes || []) as unknown[]), {
        id: crypto.randomUUID(), joueur1: String(moi.nom || ""), joueur2: String(partenaire.nom || ""),
        niveau: niveaux.length ? niveau : "", membres: [membreId, partenaireId], createdAt: new Date().toISOString(),
      }];
      club.updatedAt = new Date().toISOString();
      if (Array.isArray(tournoi!.aTirer)) tournoi!.aTirer = (tournoi!.aTirer as Record<string, unknown>[]).filter((x) => String(x.id) !== membreId && String(x.id) !== partenaireId);
      const { error: e } = await saveDB(d);
      if (e) return json({ ok: false, reason: "Erreur lors de l'enregistrement." }, 500);
      alerterProprietaire(d, "tournois", `🏸 ${tournoi!.name}`, `${moi.nom} / ${partenaire.nom} : inscrits (${binomes.length + 1} sur ${club.quota}).`, `interne-${tournoi!.id}-${membreId}`, versAdmin("admin-interclubs", tournoi!.id), email);
    }

    if (action === "membre_interne_retrait") {
      if (!interneOuvert(tournoi!)) return json({ ok: false, reason: "Les inscriptions sont fermées : contactez le bureau." }, 403);
      const aMoi = (b: Record<string, unknown>) => ((b.membres || []) as unknown[]).map(String).includes(membreId);
      const miens = binomesInterne(tournoi!).filter(aMoi);
      for (const c of (tournoi!.clubs || []) as Record<string, unknown>[]) {
        c.binomes = ((c.binomes || []) as Record<string, unknown>[]).filter((b) => !aMoi(b));
      }
      // 🎲 Binôme tiré au sort : l'autre personne n'a rien demandé, elle revient dans la liste du tirage
      const reviennent = miens.filter((b) => b.tire === true).flatMap((b) => ((b.membres || []) as unknown[]).map(String)).filter((id) => id !== membreId);
      if (Array.isArray(tournoi!.aTirer) || reviennent.length) {
        tournoi!.aTirer = [...((tournoi!.aTirer || []) as Record<string, unknown>[]).filter((x) => String(x.id) !== membreId && !reviennent.includes(String(x.id))), ...reviennent.map((id) => ({ id }))];
      }
      const { error: e } = await saveDB(d);
      if (e) return json({ ok: false, reason: "Erreur lors de l'enregistrement." }, 500);
      alerterProprietaire(d, "tournois", `🏸 ${tournoi!.name}`, miens.length ? `${moi.nom} a retiré son binôme.${reviennent.length ? " L'autre personne revient dans la liste du tirage au sort." : ""}` : `${moi.nom} ne participe plus au tirage au sort.`, `interne-${tournoi!.id}-${membreId}`, versAdmin("admin-interclubs", tournoi!.id), email);
    }

    if (action === "membre_interne_score") {
      const live = tournoi!.live as Record<string, unknown> | undefined;
      if (!live) return json({ ok: false, reason: "Le tournoi n'a pas commencé." }, 400);
      if (live.termine === true) return json({ ok: false, reason: "Le tournoi est terminé." }, 403);
      const mesEquipes = new Set(binomesInterne(tournoi!).filter((b) => ((b.membres || []) as unknown[]).map(String).includes(membreId)).map((b) => String(b.id)));
      const matchId = String(body.matchId || "");
      let match: Record<string, unknown> | undefined, format: Record<string, unknown> | undefined, phaseFinie = false;
      for (const ph of (live.phases || []) as Record<string, unknown>[]) {
        for (const po of (ph.poules || []) as Record<string, unknown>[]) {
          const m = ((po.matchs || []) as Record<string, unknown>[]).find((x) => String(x.id) === matchId);
          if (m) { match = m; format = ph.format as Record<string, unknown>; phaseFinie = ph.terminee === true; }
        }
      }
      if (!match || !format) return json({ ok: false, reason: "Match introuvable." }, 404);
      // L'« acteur » est l'équipe du joueur dans ce match (son partenaire saisit pour la même équipe)
      const acteur = mesEquipes.has(String(match.a)) ? String(match.a) : mesEquipes.has(String(match.b)) ? String(match.b) : "";
      if (!acteur) return json({ ok: false, reason: "Vous ne pouvez saisir que les scores de vos matchs." }, 403);
      const toNums = (v: unknown) => (Array.isArray(v) ? v.slice(0, 3).map((x) => Math.round(Number(x))) : []);
      const sa = toNums(body.sa), sb = toNums(body.sb);
      // Même score envoyé deux fois (double appui, réseau coupé) et déjà validé : rien à refaire
      const dejaValide = match.etat === "valide" && body.contester !== true && body.effacer !== true && !match.forfait
        && JSON.stringify(match.sa) === JSON.stringify(sa) && JSON.stringify(match.sb) === JSON.stringify(sb);
      if (!dejaValide && phaseFinie) return json({ ok: false, reason: "Cette phase est terminée." }, 403);
      if (!dejaValide && match.etat === "valide") return json({ ok: false, reason: "Ce score a déjà été validé. Pour une correction, voyez la table de marque." }, 403);
      if (match.conteste === true) return json({ ok: false, reason: "Score contesté : la table de marque vient régler le match." }, 403);
      if (dejaValide) {
        // rien à enregistrer
      } else if (body.contester === true) {
        if (match.etat !== "saisi" || match.par === acteur) return json({ ok: false, reason: "Rien à contester sur ce match." }, 400);
        match.conteste = true;
        noteHisto(match, acteur, "score contesté");
      } else if (body.effacer === true) {
        if (match.par !== acteur) return json({ ok: false, reason: "Seule l'équipe qui a saisi ce score peut l'effacer." }, 403);
        if (match.corrige === true && match.ancien) {
          const a = match.ancien as Record<string, unknown>;
          match.sa = a.sa; match.sb = a.sb; match.par = a.par; match.etat = "saisi";
          delete match.corrige; delete match.ancien;
          noteHisto(match, acteur, "correction annulée");
        } else {
          delete match.sa; delete match.sb; delete match.etat; delete match.par;
          noteHisto(match, acteur, "score effacé");
        }
      } else {
        const err = erreurScoreLive(sa, sb, format);
        if (err) return json({ ok: false, reason: err }, 400);
        const memeScore = JSON.stringify(match.sa) === JSON.stringify(sa) && JSON.stringify(match.sb) === JSON.stringify(sb);
        const avaitScore = Array.isArray(match.sa) && (match.sa as unknown[]).length > 0;
        if (match.etat === "saisi" && match.par !== acteur && memeScore) {
          match.etat = "valide";
          delete match.corrige; delete match.ancien;
          noteHisto(match, acteur, "score confirmé");
        } else if (match.etat === "saisi" && match.par && match.par !== acteur) {
          if (match.corrige === true) return json({ ok: false, reason: "L'autre équipe a corrigé votre score : vous pouvez le confirmer ou le contester." }, 403);
          match.ancien = { sa: match.sa, sb: match.sb, par: match.par };
          match.corrige = true;
          match.sa = sa; match.sb = sb; match.par = acteur;
          noteHisto(match, acteur, "score corrigé");
        } else {
          match.sa = sa; match.sb = sb; match.etat = "saisi"; match.par = acteur;
          noteHisto(match, acteur, avaitScore ? "score modifié" : "score saisi");
        }
      }
      if (!dejaValide) {
        match.at = new Date().toISOString();
        const { error: e } = await saveDB(d);
        if (e) return json({ ok: false, reason: "Erreur lors de l'enregistrement." }, 500);
      }
    }

    // Réponse commune : tournois internes en cours ou à venir (et ceux terminés depuis moins de 15 jours)
    const recent = (t: Record<string, unknown>) => {
      const l = t.live as Record<string, unknown> | undefined;
      if (!l?.termine) return true;
      const dt = typeof t.date === "string" ? new Date(t.date + "T23:59:59").getTime() : 0;
      return Date.now() - dt < 15 * 86_400_000;
    };
    const adherents = membres
      .filter((m) => String(m.id) !== membreId && m.enAttente !== true)
      .map((m) => ({ id: String(m.id), nom: String(m.nom || "") }))
      .sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
    return json({ ok: true, rev: Number(d._rev) || 0, membreId, adherents, tournois: internes.filter(recent).map((t) => vueInterne(t, membreId, membres)) });
  }

  // 📜 Bandeau de l'espace adhérent : accepter les conditions en un clic (sans mail), pour sa propre fiche
  if (action === "accepter_conditions") {
    if (body.conditionsAcceptees !== true) return json({ ok: false, reason: MSG_CONDITIONS }, 400);
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const m = (await membreDeSession((d.membres || []) as Record<string, unknown>[], body))?.membre;
    if (!m) return json({ ok: false, reason: "Session expirée, reconnecte-toi." });
    if (conditionsDeLaSaison(d, m)) return json({ ok: true, inchange: true }); // déjà fait : on garde la première date
    noterConditions(d, m, "espace");
    const { error: saveError } = await saveDB(d);
    if (saveError) return json({ ok: false, reason: "Erreur serveur." }, 500);
    return json({ ok: true });
  }

  if (action === "check_session") {
    const email = sanitize(String(body.email || "")).toLowerCase();
    const membreId = String(body.membreId || "");

    if (!email || !membreId) return json({ ok: false });

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: true }); // Erreur serveur : on laisse passer

    const d = data.data as Record<string, unknown>;
    const membres = (d.membres || []) as Record<string, unknown>[];
    // 👀 Dernière visite sur l'espace adhérent : le jour seulement (pas d'heure ni d'historique)
    const noterVisite = async (m: Record<string, unknown>) => {
      const jour = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
      if (m.vuLe === jour) return;
      m.vuLe = jour;
      try { await saveDB(d); } catch (e) { console.error("[visite]", e); }
    };
    const adminCredentials = ((d.adminCredentials || []) as { email: string; code: string }[]);

    // Vérifier si c'est un admin credential (pas un adhérent normal)
    const isAdminCred = adminCredentials.some((c) => String(c.email || "").toLowerCase() === email);
    const whatsappLink = typeof d.whatsappLink === "string" && d.whatsappLink ? d.whatsappLink : undefined;
    // ☎️ Numéro d'astreinte : souvent le portable d'un bénévole, donc jamais public
    const astreinte = typeof d.astreinteTel === "string" && d.astreinteTel ? { tel: d.astreinteTel, note: typeof d.astreinteNote === "string" && d.astreinteNote ? d.astreinteNote : undefined } : undefined;
    // 📅 Agenda réservé aux adhérents : événements du bureau + dates des tournois inter-clubs / internes
    // 👥 Noms des adhérents à jour (choix du partenaire à l'inscription d'un tournoi) : réservé aux adhérents
    const membreNoms = membres.filter((m) => m.ok === true).map((m) => String(m.nom || "")).filter(Boolean).sort();
    const questionsOuvertes = (d.sectionsVisible as Record<string, unknown> | undefined)?.questions !== false;
    const agenda = {
      lien: await lienAgendaAbonnement(email), // 📲 abonnement à l'agenda du club dans le téléphone (lien personnel)
      events: [...listeDe(d, "agendaEvents"), ...evenementsAG(d)],
      masques: Array.isArray(d.agendaMasques) ? d.agendaMasques : [],
      tournois: ((d.interclubs || []) as Record<string, unknown>[])
        .filter((t) => !estDemo(t) && (t.interne !== true || t.visible === true))
        .map((t) => ({ id: t.id, name: t.name, date: t.date, interne: t.interne === true, salleNom: t.salleNom, salleAdresse: t.salleAdresse })),
    };
    // 📄 Fiche adhérent (nom, type, montant payé) pour le reçu d'adhésion de l'espace membre
    const adherentInfo = (m: Record<string, unknown> | undefined) =>
      m ? { id: String(m.id || ""), nom: String(m.nom || ""), type: m.type === "Etudiant" ? "Etudiant" : "Adulte", montantPaye: typeof m.montantPaye === "number" ? m.montantPaye : (remiseSaison(d, m)?.statut === "acceptee" ? prixRemise(d) : undefined), ok: m.ok === true,
        infosConfirmees: renouvellementConfirme(d, m),
        conditionsAFaire: m.ok === true && !conditionsDeLaSaison(d, m), // 📜 bandeau (non payé : c'est la case du renouvellement)
        remise: (remiseSaison(d, m)?.statut as string | undefined) || undefined, lienRemise: remiseSaison(d, m)?.statut === "acceptee" ? lienRemise(d) : undefined } : undefined;
    // 👥 Les personnes inscrites avec la même adresse (rien si on est seul)
    const profilsDe = (m: Record<string, unknown>) => {
      const l = membres.filter((x) => String(x.email || "").toLowerCase() === String(m.email || "").toLowerCase());
      return l.length > 1 ? l.map((x) => ({ id: String(x.id), nom: String(x.nom || "") })) : undefined;
    };
    // 🎓 État du justificatif d'une fiche étudiante pour la saison en cours
    const justifInfo = (m: Record<string, unknown> | undefined) => {
      if (!m || m.type !== "Etudiant") return { manquant: false, info: undefined };
      const j = m.justificatif as { saison?: string; uploadedAt?: string; name?: string } | undefined;
      const fourni = j?.saison === `${d.y1}-${d.y2}`;
      return { manquant: !fourni, info: { fourni, date: fourni ? j?.uploadedAt : undefined, nom: fourni ? j?.name : undefined } };
    };
    // 🔒 Même réponse que l'adresse soit celle d'un admin, d'un adhérent ou de personne. (Session « admin-… » = compte admin sans
    // fiche adhérent : elle reste ouverte à l'écran, mais ne donne rien sans le mot de passe et un appareil vérifié.)
    const sessionInconnue = () => json(membreId === `admin-${email}` ? { ok: true } : { ok: false, reason: "Session expirée ou compte supprimé." });
    if (isAdminCred) {
      // Compte admin : on rattache sa fiche adhérent du même email s'il en a une (payée en priorité)
      // 🔒 Un email admin seul ne suffit pas (il peut être connu) : on ne renvoie les infos
      // (lien WhatsApp, fiche) que si l'identifiant de session est celui de sa fiche adhérent.
      const session = await membreDeSession(membres, body);
      let fiche = session && String(session.membre.email || "").toLowerCase() === email ? session.membre : undefined;
      // Ancienne session admin (id « admin-… ») : avec le bon code admin, on retrouve la fiche par email
      const sessionCode = sanitize(String(body.code || ""));
      if (!fiche && sessionCode && await appareilReconnu(d, email, body) && (await findAdminCredByCredentials(adminCredentials, email, sessionCode))) {
        const fiches = membres.filter((m) => String(m.email || "").toLowerCase() === email);
        fiche = fiches.find((m) => m.ok === true) || fiches[0];
      }
      if (!fiche) return sessionInconnue();
      await noterVisite(fiche);
      const jf = justifInfo(fiche);
      const jetonFiche = session?.membre === fiche ? session?.nouveauJeton : await creerJetonSession(fiche);
      return json({ ok: true, profils: profilsDe(fiche), whatsappLink, astreinte, adherent: adherentInfo(fiche), justificatifManquant: jf.manquant, justificatif: jf.info, agenda, membreNoms, questions: questionsOuvertes ? vueQuestionsAdherent(d, String(fiche.id || "")) : undefined, jeton: jetonFiche });
    }

    // Vérifier la session : jeton signé (ou clé de session)
    const sessionMembre = await membreDeSession(membres, body);
    const membre = sessionMembre?.membre;

    if (!membre) return sessionInconnue();
    await noterVisite(membre);
    // 💬 Lien WhatsApp uniquement pour les adhérents à jour de paiement
    // 🎓 Étudiant sans justificatif pour la saison en cours → l'espace membre le lui demande
    const justif = membre.justificatif as { saison?: string; uploadedAt?: string; name?: string } | undefined;
    const justifOk = justif?.saison === `${d.y1}-${d.y2}`;
    const justificatifManquant = membre.type === "Etudiant" && !justifOk;
    return json({
      ok: true,
      jeton: sessionMembre?.nouveauJeton,
      profils: profilsDe(membre),
      paid: membre.ok === true,
      whatsappLink: membre.ok === true ? whatsappLink : undefined,
      astreinte: membre.ok === true ? astreinte : undefined,
      justificatifManquant,
      adherent: adherentInfo(membre),
      agenda,
      membreNoms: membre.ok === true ? membreNoms : [],
      // ❓ Questions au bureau (adhérents à jour seulement) : les siennes + celles « pour tous » qui ont une réponse
      questions: questionsOuvertes && membre.ok === true ? vueQuestionsAdherent(d, String(membre.id || "")) : undefined,
      // 🎓 État du justificatif pour l'espace membre d'un étudiant (fourni le…)
      justificatif: membre.type === "Etudiant" ? { fourni: justifOk, date: justifOk ? justif?.uploadedAt : undefined, nom: justifOk ? justif?.name : undefined } : undefined,
    });
  }

  // ─── ACTION: Upload image via admin (contourne RLS via service_role) ───
  if (action === "upload_image") {
    const email = sanitize(String(body.email || "")).toLowerCase();
    const code = sanitize(String(body.code || ""));
    const refusCle = cleRefusee(code);
    if (refusCle) return refusCle;
    const fileData = String(body.fileData || ""); // base64 (avec ou sans préfixe data:...)
    const fileName = String(body.fileName || "file").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 200);
    const contentType = String(body.contentType || "image/jpeg").slice(0, 100);
    const bucket = String(body.bucket || "actualities");
    const pathPrefix = String(body.pathPrefix || "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 50);

    if (!email || !code) return json({ ok: false, reason: "Identifiants manquants." }, 400);
    if (!fileData) return json({ ok: false, reason: "Données fichier manquantes." }, 400);

    // Buckets autorisés (reports = comptes-rendus de réunion en PDF)
    const allowedBuckets = ["actualities", "factures", "reports"];
    if (!allowedBuckets.includes(bucket)) return json({ ok: false, reason: "Bucket non autorisé." }, 400);

    // Vérifier les credentials admin (avec verifyCode pour gérer hash + clair)
    const { data: dbDataImg, error: dbErrorImg } = await loadDB();
    if (dbErrorImg || !dbDataImg) return json({ ok: false, reason: "Erreur serveur." }, 500);

    const dImg = dbDataImg.data as Record<string, unknown>;
    const membresImg = (dImg.membres || []) as Record<string, unknown>[];
    const adminEmailsImg = parseAdminEmails(dImg.adminEmails as unknown[] || []).map((e) => e.email);
    const adminCredentialsImg = ((dImg.adminCredentials || []) as { email: string; code: string }[]);

    const validAdminCredImg = await findAdminCredByCredentials(adminCredentialsImg, email, code, await cleVerrou(dImg, email, body, code));
    const validMembreImg = await findMembreOuAdmin(membresImg, email, code);

    if (!validAdminCredImg && !validMembreImg) return json({ ok: false, reason: "Identifiants incorrects." }, 401);
    if (!adminEmailsImg.includes(email) && !validAdminCredImg) return json({ ok: false, reason: "Accès non autorisé." }, 403);
    const refusImg = refusVerrou(dImg, email, ip, "upload_image") ?? await refusAppareil(dImg, email, body, ip); // 🚨 verrou, 🔐 double vérification
    if (refusImg) return refusImg;
    if (droitsAdmin(dImg, email).lectureSeule) return json({ ok: false, reason: "Compte admin en lecture seule : modification impossible." }, 403);
    const refusFacture = bucket === "factures" ? sectionInterdite(dImg, email, "comptabilite") : null;
    if (refusFacture) return refusFacture;

    // 🔒 SÉCURITÉ : limite la taille du base64 à ~27MB (= ~20MB de fichier décodé)
    const MAX_BASE64_LENGTH = 27_000_000;
    const base64Data = fileData.includes(",") ? fileData.split(",")[1] : fileData;
    if (base64Data.length > MAX_BASE64_LENGTH) {
      return json({ ok: false, reason: "Fichier trop volumineux (20 Mo max)." }, 413);
    }

    // 🔒 SÉCURITÉ : whitelist des types MIME acceptés
    const allowedTypes = [
      "image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif",
      "application/pdf", // factures
    ];
    if (!allowedTypes.includes(contentType.toLowerCase())) {
      return json({ ok: false, reason: "Type de fichier non autorisé." }, 400);
    }

    // Décoder le base64
    let bytes: Uint8Array;
    try {
      const binaryStr = atob(base64Data);
      bytes = new Uint8Array(binaryStr.length);
      for (let i = 0; i < binaryStr.length; i++) {
        bytes[i] = binaryStr.charCodeAt(i);
      }
    } catch {
      return json({ ok: false, reason: "Données fichier invalides." }, 400);
    }

    // 🔒 SÉCURITÉ : double-check sur la taille décodée (20 Mo max)
    if (bytes.length > 20_000_000) {
      return json({ ok: false, reason: "Fichier trop volumineux (20 Mo max)." }, 413);
    }

    // 🔒 SÉCURITÉ : validation des "magic bytes" pour confirmer le vrai type de fichier
    // (empêche d'envoyer un script en se faisant passer pour une image)
    const isValidMagicBytes = (bytes: Uint8Array, declared: string): boolean => {
      if (bytes.length < 4) return false;
      const t = declared.toLowerCase();
      // JPEG: FF D8 FF
      if (t === "image/jpeg" || t === "image/jpg") {
        return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
      }
      // PNG: 89 50 4E 47
      if (t === "image/png") {
        return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
      }
      // GIF: 47 49 46 38
      if (t === "image/gif") {
        return bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38;
      }
      // WEBP: RIFF....WEBP
      if (t === "image/webp") {
        return bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
      }
      // PDF: %PDF
      if (t === "application/pdf") {
        return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
      }
      return false;
    };
    if (!isValidMagicBytes(bytes, contentType)) {
      return json({ ok: false, reason: "Le contenu du fichier ne correspond pas au type déclaré." }, 400);
    }

    const prefix = pathPrefix ? `${pathPrefix}/` : "";
    const path = `${prefix}${Date.now()}-${fileName}`;

    const { error: uploadError } = await supabaseAdmin.storage
      .from(bucket)
      .upload(path, bytes, { contentType, upsert: false });

    if (uploadError) return json({ ok: false, reason: "Erreur upload : " + uploadError.message }, 500);

    const { data: urlData } = supabaseAdmin.storage.from(bucket).getPublicUrl(path);
    return json({ ok: true, url: urlData.publicUrl, path });
  }

  // ─── ACTION: Voter à un sondage (membre authentifié) ───
  // 👕 Commande de t-shirt par un membre connecté
  if (action === "tshirt_order") {
    const email = sanitize(String(body.email || "")).toLowerCase();
    const code = sanitize(String(body.code || ""));
    const membreId = String(body.membreId || "");
    const taille = String(body.taille || "");
    const nomFloque = sanitize(String(body.nomFloque || "")).slice(0, 12);
    // 👤 Sexe pour le t-shirt — seul "H" ou "F" acceptés ; sinon ignoré.
    const sexeBrut = String(body.sexe || "").toUpperCase();
    const sexeFromClient: "H" | "F" | undefined = sexeBrut === "H" || sexeBrut === "F" ? (sexeBrut as "H" | "F") : undefined;

    if (!email || !code || !membreId) return json({ ok: false, reason: "Authentification requise." }, 400);

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;

    const membre = await resolveTshirtMembre(d, email, code, membreId);
    if (!membre) return json({ ok: false, reason: "Session invalide ou aucune fiche adhérent associée à ce compte." }, 403);
    const realMembreId = String(membre.id);
    if (membre.ok !== true) return json({ ok: false, reason: "Votre adhésion doit être validée pour commander." }, 403);
    if (d.tshirtOpen !== true) return json({ ok: false, reason: "Les commandes de t-shirts ne sont pas ouvertes." }, 403);
    if (!tshirtOuvert(d)) return json({ ok: false, reason: "La date limite des commandes de t-shirts est passée." }, 403);

    // 👤 Sexe pour la commande : priorité au sexe stocké sur l'adhérent (si connu),
    //    sinon celui envoyé par le client lors de cette commande.
    const sexeMembre = String(membre.sexe || "").toUpperCase();
    const sexeCommande: "H" | "F" | undefined =
      sexeMembre === "H" || sexeMembre === "F"
        ? (sexeMembre as "H" | "F")
        : sexeFromClient;

    // Tailles proposées par l'admin pour le sexe correspondant ;
    // on accepte aussi la taille déjà commandée (modif d'une ancienne commande)
    const existingOrder = ((d.tshirtOrders || []) as Record<string, unknown>[]).find((o) => o.membreId === realMembreId);
    const existingTaille = existingOrder?.taille;
    // 🔒 Commande payée : plus de modification par l'adhérent (la commande est peut-être déjà passée au fournisseur).
    //    Il passe par « Demander un changement » et le bureau modifie depuis l'admin.
    if (existingOrder && existingOrder.paid === true) {
      return json({ ok: false, reason: "Ta commande est payée : elle ne peut plus être modifiée ici. Utilise « Demander un changement », le bureau te répondra." }, 403);
    }
    const taillesDispo = tshirtSizesForSexe(d, sexeCommande);
    if (!taillesDispo.includes(taille) && taille !== existingTaille) {
      return json({ ok: false, reason: "Cette taille n'est pas disponible." }, 400);
    }
    // 🎨 Couleur : obligatoire si le bureau a proposé des couleurs (l'ancienne couleur reste acceptée)
    const couleurs = Array.isArray(d.tshirtColors) ? (d.tshirtColors as unknown[]).map(String).filter(Boolean) : [];
    const couleur = sanitize(String(body.couleur || "")).slice(0, 40);
    const existingCouleur = existingOrder?.couleur;
    if (couleurs.length > 0 && !couleurs.includes(couleur) && couleur !== existingCouleur) return json({ ok: false, reason: "Choisissez une couleur disponible." }, 400);

    // 🔒 SÉCURITÉ : on prend nom/prénom UNIQUEMENT depuis le compte du membre, pas du client
    const fullName = String(membre.nom || "").trim();
    const parts = fullName.split(/\s+/);
    const prenom = parts[0] || "";
    const nom = parts.slice(1).join(" ") || "";

    const orders = (d.tshirtOrders || []) as Record<string, unknown>[];
    // 1 commande par membre uniquement (modifier si déjà existante)
    const existingIdx = orders.findIndex((o) => o.membreId === realMembreId);
    const newOrder = {
      // On conserve le suivi admin (payé, relances…) quand l'adhérent modifie sa commande
      ...(existingIdx !== -1 ? orders[existingIdx] : {}),
      id: existingIdx !== -1 ? orders[existingIdx].id : `tshirt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      membreId: realMembreId,
      nom,
      prenom,
      taille,
      // 👤 Sexe conservé sur la commande (pratique pour le fabricant + filtres admin)
      sexe: sexeCommande,
      couleur: couleurs.length > 0 ? couleur : undefined,
      nomFloque: nomFloque || undefined,
      createdAt: existingIdx !== -1 ? orders[existingIdx].createdAt : new Date().toISOString(),
      status: existingIdx !== -1 ? orders[existingIdx].status : "pending",
      saison: `${d.y1}-${d.y2}`,
    };
    if (existingIdx !== -1) orders[existingIdx] = newOrder;
    else orders.push(newOrder);

    d.tshirtOrders = orders;
    const { error: saveErr } = await saveDB(d);
    if (saveErr) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    alerterProprietaire(d, "tshirts", existingIdx !== -1 ? "👕 Commande de t-shirt modifiée" : "👕 Nouvelle commande de t-shirt",
      `${fullName} : ${[`taille ${taille}`, couleur, nomFloque && `flocage « ${nomFloque} »`].filter(Boolean).join(", ")}.`, `tshirt-${newOrder.id}`, versAdmin("admin-tshirts", newOrder.id), email);
    return json({ ok: true });
  }

  // 👕 Récupère la commande t-shirt du membre connecté (tshirt_bon : son bon de retrait en PDF, le même que dans les mails)
  if (action === "tshirt_my_order" || action === "tshirt_bon") {
    const email = sanitize(String(body.email || "")).toLowerCase();
    const code = sanitize(String(body.code || ""));
    const membreId = String(body.membreId || "");
    if (!email || !code || !membreId) return json({ ok: false, reason: "Authentification requise." }, 400);
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const membre = await resolveTshirtMembre(d, email, code, membreId);
    if (!membre) return json({ ok: false, reason: "Session invalide." }, 403);
    const orders = (d.tshirtOrders || []) as Record<string, unknown>[];
    const my = orders.find((o) => o.membreId === String(membre.id)) || null;
    if (action === "tshirt_bon") {
      if (my?.paid !== true) return json({ ok: false, reason: "Le bon de retrait est disponible une fois le t-shirt payé." }, 403);
      const pdf = bonRetraitTshirt(my, d).attachments?.[0];
      if (!pdf) return json({ ok: false, reason: "Le bon n'a pas pu être préparé. Il est aussi joint au mail de confirmation du paiement." }, 500);
      return json({ ok: true, fichier: pdf.filename, base64: pdf.content });
    }
    // 👤 Sexe connu sur la fiche adhérent (si rempli) — sert à filtrer les tailles côté client
    const sexeMembre = String(membre.sexe || "").toUpperCase();
    const membreSexe: "H" | "F" | null = sexeMembre === "H" || sexeMembre === "F" ? (sexeMembre as "H" | "F") : null;
    // 📸 Photos du catalogue (en plus du PDF)
    const photos = Array.isArray(d.tshirtPhotos)
      ? (d.tshirtPhotos as Record<string, unknown>[])
          .filter((p) => p && typeof p.url === "string")
          .map((p) => ({ url: String(p.url), name: String(p.name || "photo"), legende: typeof p.legende === "string" ? p.legende : undefined }))
      : [];
    return json({
      ok: true,
      order: my,
      open: tshirtOuvert(d),
      dateLimite: tshirtDateLimiteOf(d),
      lieuRetrait: tshirtLieuRetraitOf(d),
      price: typeof d.tshirtPrice === "number" ? d.tshirtPrice : null,
      // sizes = ancien champ (fallback compat) ; sizesH/sizesF = nouveau découpage H/F ;
      // sizesAll = union utilisée quand l'adhérent n'a pas encore choisi H ou F.
      sizes: tshirtSizesOf(d),
      sizesH: tshirtSizesForSexe(d, "H"),
      sizesF: tshirtSizesForSexe(d, "F"),
      sizesAll: tshirtSizesForSexe(d),
      membreSexe,
      colors: Array.isArray(d.tshirtColors) ? d.tshirtColors : [],
      catalogue: d.tshirtCatalogue && typeof (d.tshirtCatalogue as Record<string, unknown>).url === "string"
        ? { url: (d.tshirtCatalogue as Record<string, unknown>).url, name: (d.tshirtCatalogue as Record<string, unknown>).name || "catalogue.pdf" }
        : null,
      photos,
      paymentUrl: typeof d.tshirtPaymentUrl === "string" && d.tshirtPaymentUrl ? d.tshirtPaymentUrl : null,
    });
  }

  // 🔕 Désinscription depuis la page saccb.fr/desabonnement (bouton de confirmation)
  // ─── 🔔 [ADMIN] Alertes sur le téléphone : clé publique, activer, désactiver, état ───
  // Chaque admin gère SES appareils. Autorisé aux admins en lecture seule (rien du club n'est modifié).
  if (action === "admin_alertes_cle" || action === "admin_alertes_abonner" || action === "admin_alertes_desabonner" || action === "admin_alertes_etat" || action === "admin_alertes_choix") {
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const qui = sanitize(String(body.adminEmail || body.email || "")).toLowerCase();
    const sb = clientCoffre();
    if (action === "admin_alertes_cle") {
      const cles = await clesVapid(sb);
      if (!cles) return json({ ok: false, reason: "Impossible de préparer les alertes, réessaie plus tard." }, 500);
      return json({ ok: true, cle: cles.publique });
    }
    const ab = (isPlainObject(body.abonnement) ? body.abonnement : {}) as Record<string, unknown>;
    const endpoint = String(ab.endpoint || body.endpoint || "").slice(0, 1000);
    const abonnements = (await lireCoffre<AbonnementAlerte[]>(sb, COFFRE_ABONNEMENTS)) ?? [];
    if (action === "admin_alertes_etat") {
      const ici = abonnements.find((x) => endpoint && x.endpoint === endpoint && x.email === qui);
      return json({ ok: true, actif: !!ici, ...(qui === JOURNAL_PROPRIETAIRE ? { coupees: ici?.coupees ?? [] } : {}) });
    }
    if (action === "admin_alertes_choix") {
      // Couper ou remettre une famille d'alertes sur CET appareil (propriétaire : lui seul les reçoit toutes)
      const ici = abonnements.find((x) => endpoint && x.endpoint === endpoint && x.email === qui);
      if (qui !== JOURNAL_PROPRIETAIRE || !ici) return json({ ok: false, reason: "Active d'abord les alertes sur cet appareil." }, 403);
      const voulues = Array.isArray(body.coupees) ? (body.coupees as unknown[]).map(String) : [];
      ici.coupees = FAMILLES_ALERTES.filter((f) => voulues.includes(f));
      if (!(await ecrireCoffre(sb, COFFRE_ABONNEMENTS, abonnements))) return json({ ok: false, reason: "Erreur d'enregistrement, réessaie." }, 500);
      return json({ ok: true, coupees: ici.coupees });
    }
    if (action === "admin_alertes_desabonner") {
      const reste = abonnements.filter((x) => !(x.endpoint === endpoint && x.email === qui));
      if (reste.length !== abonnements.length && !(await ecrireCoffre(sb, COFFRE_ABONNEMENTS, reste))) return json({ ok: false, reason: "Erreur d'enregistrement, réessaie." }, 500);
      return json({ ok: true });
    }
    // admin_alertes_abonner
    const clesAb = (isPlainObject(ab.keys) ? ab.keys : {}) as Record<string, unknown>;
    const p256dh = String(clesAb.p256dh || "");
    const auth = String(clesAb.auth || "");
    if (!adresseAlerteAutorisee(endpoint)) return json({ ok: false, reason: "Adresse d'alerte refusée." }, 400);
    if (!/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,32}$/.test(auth)) return json({ ok: false, reason: "Abonnement invalide." }, 400);
    const appareil = sanitize(String(body.appareil || "")).replace(/[<>]/g, "").slice(0, 60);
    const autres = abonnements.filter((x) => x.endpoint !== endpoint);
    if (autres.filter((x) => x.email === qui).length >= 10) return json({ ok: false, reason: "Déjà 10 appareils pour ce compte : désactive les alertes sur un ancien téléphone d'abord." }, 400);
    if (autres.length >= 100) return json({ ok: false, reason: "Trop d'appareils enregistrés." }, 400);
    const coupees = abonnements.find((x) => x.endpoint === endpoint && x.email === qui)?.coupees; // réactivation : ses choix restent
    const nouvel: AbonnementAlerte = { email: qui, endpoint, p256dh, auth, appareil, le: new Date().toISOString(), ...(coupees ? { coupees } : {}) };
    if (!(await ecrireCoffre(sb, COFFRE_ABONNEMENTS, [...autres, nouvel]))) return json({ ok: false, reason: "Erreur d'enregistrement, réessaie." }, 500);
    // 🕵️ Journal (privé) : on note l'activation, jamais l'adresse d'envoi
    try {
      d.adminJournal = noterJournal(d.adminJournal, qui, ip, [`🔔 Alertes activées sur un appareil${appareil ? ` (${appareil})` : ""}`]);
      await saveDB(d);
    } catch { /* l'activation passe avant le journal */ }
    // Alerte de bienvenue : prouve que ça marche et met le bon chiffre sur le logo
    let essai = 0;
    try {
      const k = await clesVapid(sb);
      if (k) essai = await envoyerAlerte(nouvel, k, { titre: "✅ Alertes activées", corps: qui === JOURNAL_PROPRIETAIRE ? "Tu recevras ici ce qui se passe sur le site, et les problèmes dès qu'il y en a un." : "Tu recevras ici les questions, les messages, les demandes de changement de t-shirt et les demandes d'inscription.", badge: pastillesAdminServeur(d, qui), url: "/admin/", tag: "bienvenue" });
    } catch { /* l'alerte de bienvenue n'est pas indispensable */ }
    return json({ ok: true, essai });
  }

  // ─── ❓ [ADHÉRENT] Poser une question au bureau (toute l'année, hors AG) ───
  // « perso » : seuls l'adhérent et le bureau la voient. « pour tous » : visible par les adhérents (sans le nom)
  // une fois que le bureau a répondu, avec la réponse en dessous.
  if (action === "membre_question_poser") {
    const email = sanitize(String(body.email || "")).toLowerCase();
    const code = sanitize(String(body.code || ""));
    const membreId = String(body.membreId || "");
    const texte = String(body.texte || "").replace(/\r\n/g, "\n").trim().slice(0, 1500);
    const publique = body.publique === true;
    if (!email || !code || !membreId) return json({ ok: false, reason: "Reconnecte-toi à ton espace adhérent." }, 401);
    if (texte.length < 5) return json({ ok: false, reason: "Ta question est trop courte." }, 400);
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    if ((d.sectionsVisible as Record<string, unknown> | undefined)?.questions === false) return json({ ok: false, reason: "Les questions au bureau sont fermées pour le moment." }, 403);
    const membre = await findMembreOuAdmin((d.membres || []) as Record<string, unknown>[], email, code);
    if (!membre) return json({ ok: false, reason: "Email ou code incorrect. Reconnecte-toi à ton espace adhérent." }, 403);
    if (String(membre.id) !== membreId) return json({ ok: false, reason: "Session périmée. Reconnecte-toi à ton espace adhérent." }, 403);
    if (membre.ok !== true) return json({ ok: false, reason: "Ton adhésion doit être validée pour poser une question." }, 403);
    const questions = (Array.isArray(d.questionsBureau) ? d.questionsBureau : []) as Record<string, unknown>[];
    if (questions.filter((q) => q.membreId === membreId && questionBureauATraiter(q)).length >= 5) {
      return json({ ok: false, reason: "Tu as déjà 5 questions en attente : le bureau te répond d'abord." }, 429);
    }
    const q = { id: `qb-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`, membreId, auteurNom: String(membre.nom || ""), texte, publique, createdAt: new Date().toISOString() };
    questions.push(q);
    d.questionsBureau = questions;
    const { error: saveErr } = await saveDB(d);
    if (saveErr) return json({ ok: false, reason: "Erreur de sauvegarde, réessaie." }, 500);
    alerterAdmins(d, "engagement", "❓ Nouvelle question au bureau", `${extractFirstName(String(membre.nom || "")) || "Un adhérent"}${publique ? "" : " (perso)"} : ${texte}`, "questions", versAdmin("admin-engagement-questions", q.id));
    return json({ ok: true, question: { id: q.id, texte, publique, createdAt: q.createdAt, mienne: true } });
  }

  // ─── ❓ [ADMIN] Répondre à une question au bureau (et l'envoyer par mail à l'adhérent) ───
  if (action === "admin_question_repondre") {
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const qui = sanitize(String(body.adminEmail || body.email || "")).toLowerCase();
    const droits = droitsAdmin(d, qui);
    if (droits.lectureSeule) return json({ ok: false, reason: "Votre accès est en lecture seule." }, 403);
    if (droits.sections !== undefined && !droits.sections.includes("engagement")) return json({ ok: false, reason: "Ton compte admin n'a pas accès à cette partie." }, 403);
    const q = ((Array.isArray(d.questionsBureau) ? d.questionsBureau : []) as Record<string, unknown>[]).find((x) => String(x.id) === String(body.itemId || ""));
    if (!q) return json({ ok: false, reason: "Question introuvable (supprimée ?)." }, 404);
    const reponse = String(body.reponse || "").replace(/\r\n/g, "\n").trim().slice(0, 3000);
    if (reponse.length < 2) return json({ ok: false, reason: "Écris une réponse." }, 400);
    q.reponse = reponse;
    q.reponseDate = new Date().toISOString();
    q.reponduPar = qui;
    q.traitee = true;
    let mailEnvoye = false;
    const membre = ((d.membres || []) as Record<string, unknown>[]).find((m) => String(m.id) === String(q.membreId));
    const to = String(membre?.email || "").trim();
    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (body.mail === true && to && brevoKey) {
      const prenom = extractFirstName(String(membre?.nom || ""));
      const ou = q.publique === true
        ? "Ta question et la réponse sont aussi visibles par les adhérents (sans ton nom) dans la rubrique « Questions » du site."
        : "Tu retrouves aussi la réponse dans la rubrique « Questions » du site (visible seulement par toi).";
      const res = await sendBrevo(brevoKey, {
        from: "SACCB <contact@saccb.fr>",
        to: [to],
        subject: "Le bureau a répondu à ta question — SACCB",
        text: `${prenom ? `Bonjour ${prenom},` : "Bonjour,"}\n\nLe bureau a répondu à la question que tu as posée sur le site.\n\nTa question :\n${String(q.texte || "")}\n\nRéponse du bureau :\n${reponse}\n\n${ou}\nhttps://saccb.fr/#questions\n\nÀ très vite sur les terrains 🏸\nLe bureau du SACCB`,
        html: `<div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; color: #1e293b; line-height: 1.6;">
      <p>${prenom ? `Bonjour ${escapeHtml(prenom)},` : "Bonjour,"}</p>
      <p>Le bureau a répondu à la question que tu as posée sur le site.</p>
      <div style="background: #f8fafc; border-left: 4px solid #94a3b8; border-radius: 6px; padding: 12px 16px; margin: 16px 0;">
        <p style="margin: 0 0 4px; font-size: 13px; font-weight: 700; color: #64748b;">Ta question</p>
        <p style="margin: 0; white-space: pre-wrap;">${escapeHtml(String(q.texte || ""))}</p>
      </div>
      <div style="background: #ecf9fe; border-left: 4px solid #00B0F0; border-radius: 6px; padding: 12px 16px; margin: 16px 0;">
        <p style="margin: 0 0 4px; font-size: 13px; font-weight: 700; color: #007DB0;">Réponse du bureau</p>
        <p style="margin: 0; white-space: pre-wrap;">${escapeHtml(reponse)}</p>
      </div>
      <p>${ou.replace("« Questions » du site", `« Questions » du <a href="https://saccb.fr/#questions" style="color: #007DB0;">site</a>`)}</p>
      <p>À très vite sur les terrains <img src="https://saccb.fr/mail/badminton.png" alt="🏸" width="22" height="22" style="vertical-align: -5px; border: 0;"><br/>Le bureau du SACCB</p>
    </div>`,
      });
      mailEnvoye = res.ok;
      if (mailEnvoye) q.reponseEnvoyeeLe = new Date().toISOString();
      await logEmailToHistory(supabaseAdmin, { type: "question_reponse", subject: "Le bureau a répondu à ta question — SACCB", recipients: [to], status: mailEnvoye ? "sent" : "failed" });
    }
    d.adminJournal = noterJournal(d.adminJournal, qui, ip, [`❓ Réponse à la question de ${String(q.auteurNom || "un adhérent")}${mailEnvoye ? " (envoyée par mail)" : ""}`]);
    const { error: saveErr } = await saveDB(d);
    if (saveErr) return json({ ok: false, reason: "Erreur de sauvegarde, réessaie." }, 500);
    return json({ ok: true, question: q, mailEnvoye, sansAdresse: body.mail === true && !to });
  }

  if (action === "desabonner") {
    const r = await appliquerDesabonnement(String(body.t || "").slice(0, 64), ip);
    if (!r.ok) return json({ ok: false, reason: "Ce lien n'est pas valide." }, 400);
    if (!r.trouve) return json({ ok: false, reason: "Aucun adhérent ne correspond à ce lien (adresse changée ou supprimée ?)." }, 404);
    return json({ ok: true });
  }

  // 🙋 L'adhérent demande un changement sur sa commande payée (le bureau répond depuis l'admin)
  if (action === "tshirt_demande_changement") {
    const email = sanitize(String(body.email || "")).toLowerCase();
    const code = sanitize(String(body.code || ""));
    const membreId = String(body.membreId || "");
    const texte = sanitize(String(body.message || "")).trim().slice(0, 500);
    if (!email || !code || !membreId) return json({ ok: false, reason: "Authentification requise." }, 400);
    if (texte.length < 3) return json({ ok: false, reason: "Explique ce que tu veux changer." }, 400);
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const membre = await resolveTshirtMembre(d, email, code, membreId);
    if (!membre) return json({ ok: false, reason: "Session invalide." }, 403);
    const o = ((d.tshirtOrders || []) as Record<string, unknown>[]).find((x) => x.membreId === String(membre.id));
    if (!o) return json({ ok: false, reason: "Aucune commande à modifier." }, 404);
    const ancienne = o.demande as Record<string, unknown> | undefined;
    if (ancienne?.statut === "en_attente" && Date.now() - new Date(String(ancienne.le)).getTime() < 60_000) {
      return json({ ok: false, reason: "Ta demande vient d'être envoyée, le bureau va la voir." }, 429);
    }
    o.demande = { texte, le: new Date().toISOString(), statut: "en_attente" };
    const { error: saveErr } = await saveDB(d);
    if (saveErr) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    alerterAdmins(d, "engagement", "👕 Demande de changement de t-shirt", `${`${o.prenom || ""} ${o.nom || ""}`.trim() || "Un adhérent"} : ${texte}`, "tshirt", versAdmin("admin-tshirts", o.id)); // 🔔
    return json({ ok: true, demande: o.demande });
  }

  // ➕ [ADMIN] Ajouter une commande t-shirt pour un adhérent (même commandes fermées ou date limite passée). Aucun mail.
  if (action === "admin_tshirt_ajouter") {
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const qui = sanitize(String(body.adminEmail || body.email || "")).toLowerCase();
    if (droitsAdmin(d, qui).lectureSeule) return json({ ok: false, reason: "Votre accès est en lecture seule." }, 403);
    const membre = ((d.membres || []) as Record<string, unknown>[]).find((m) => String(m.id) === String(body.membreId || ""));
    if (!membre) return json({ ok: false, reason: "Adhérent introuvable." }, 404);
    const orders = (d.tshirtOrders || []) as Record<string, unknown>[];
    if (orders.some((o) => String(o.membreId) === String(membre.id))) return json({ ok: false, reason: "Cet adhérent a déjà une commande : utilise « Modifier »." }, 409);
    const taille = String(body.taille || "");
    if (!TSHIRT_SIZES_ALL.includes(taille)) return json({ ok: false, reason: "Taille inconnue." }, 400);
    // 👤 La fiche adhérent fait foi pour la coupe ; sinon celle choisie par le bureau
    const sexe = membre.sexe === "H" || membre.sexe === "F" ? membre.sexe : body.sexe;
    if (sexe !== "H" && sexe !== "F") return json({ ok: false, reason: "Choisis la coupe (homme ou femme)." }, 400);
    const couleurs = Array.isArray(d.tshirtColors) ? (d.tshirtColors as unknown[]).map(String).filter(Boolean) : [];
    const couleur = sanitize(String(body.couleur || "")).slice(0, 40);
    if (couleurs.length > 0 && !couleurs.includes(couleur)) return json({ ok: false, reason: "Choisis une couleur disponible." }, 400);
    const nomFloque = sanitize(String(body.nomFloque || "")).slice(0, 12);
    const parts = String(membre.nom || "").trim().split(/\s+/);
    const maintenant = new Date().toISOString();
    orders.push({
      id: `tshirt-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      membreId: String(membre.id),
      prenom: parts[0] || "",
      nom: parts.slice(1).join(" "),
      taille, sexe,
      couleur: couleurs.length > 0 ? couleur : undefined,
      nomFloque: nomFloque || undefined,
      createdAt: maintenant,
      status: "pending",
      saison: `${d.y1}-${d.y2}`,
      ...(body.paid === true ? { paid: true, paidAt: maintenant } : {}),
    });
    d.tshirtOrders = orders;
    d.adminJournal = noterJournal(d.adminJournal, qui, ip, [`👕 Commande t-shirt ajoutée pour ${String(membre.nom || "un adhérent")} : ${taille}, ${sexe === "H" ? "homme" : "femme"}${couleurs.length > 0 ? `, ${couleur}` : ""}${nomFloque ? `, flocage « ${nomFloque} »` : ""}${body.paid === true ? ", payée" : ""}`]);
    const { error } = await saveDB(d);
    if (error) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    return json({ ok: true });
  }

  // ✏️ [ADMIN] Modifier une commande t-shirt (même payée) et/ou répondre à la demande de changement
  if (action === "admin_tshirt_modifier") {
    const orderId = String(body.orderId || "");
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const qui = sanitize(String(body.adminEmail || body.email || "")).toLowerCase();
    if (droitsAdmin(d, qui).lectureSeule) return json({ ok: false, reason: "Votre accès est en lecture seule." }, 403);
    const o = ((d.tshirtOrders || []) as Record<string, unknown>[]).find((x) => x.id === orderId);
    if (!o) return json({ ok: false, reason: "Commande introuvable." }, 404);
    const changements: string[] = [];
    if (typeof body.taille === "string" && body.taille !== o.taille) {
      if (!TSHIRT_SIZES_ALL.includes(body.taille)) return json({ ok: false, reason: "Taille inconnue." }, 400);
      changements.push(`taille ${o.taille} → ${body.taille}`);
      o.taille = body.taille;
    }
    if (body.sexe === "H" || body.sexe === "F") {
      if (body.sexe !== o.sexe) changements.push(`coupe ${body.sexe === "H" ? "homme" : "femme"}`);
      o.sexe = body.sexe;
    }
    if (typeof body.couleur === "string") {
      const c = sanitize(body.couleur).slice(0, 40);
      if (c !== (o.couleur || "")) { changements.push(`couleur « ${c || "aucune"} »`); if (c) o.couleur = c; else delete o.couleur; }
    }
    if (typeof body.nomFloque === "string") {
      const n = sanitize(body.nomFloque).slice(0, 12);
      if (n !== (o.nomFloque || "")) { changements.push(`flocage « ${n || "aucun"} »`); if (n) o.nomFloque = n; else delete o.nomFloque; }
    }
    // Réponse à la demande de l'adhérent (il la voit dans son espace)
    const demande = o.demande as Record<string, unknown> | undefined;
    if (demande && (body.statut === "acceptee" || body.statut === "refusee")) {
      const reponse = sanitize(String(body.reponse || "")).trim().slice(0, 500);
      o.demande = { ...demande, statut: body.statut, reponse: reponse || undefined, reponduLe: new Date().toISOString() };
      changements.push(body.statut === "acceptee" ? "demande acceptée" : "demande refusée");
    }
    if (changements.length === 0) return json({ ok: true, change: false });
    const qui2 = `${o.prenom || ""} ${o.nom || ""}`.trim() || "un adhérent";
    d.adminJournal = noterJournal(d.adminJournal, qui, ip, [`👕 T-shirt de ${qui2} : ${changements.join(", ")}`]);
    const { error } = await saveDB(d);
    if (error) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    return json({ ok: true, change: true });
  }

  // 💳 [ADMIN] Marquer une commande t-shirt payée / non payée
  if (action === "admin_tshirt_paid") {
    const orderId = String(body.orderId || "");
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const orders = (d.tshirtOrders || []) as Record<string, unknown>[];
    const o = orders.find((x) => x.id === orderId);
    if (!o) return json({ ok: false, reason: "Commande introuvable." }, 404);
    const devientPaye = body.paid === true && o.paid !== true;
    if (body.paid === true) { o.paid = true; o.paidAt = new Date().toISOString(); }
    else { delete o.paid; delete o.paidAt; delete o.paidVia; delete o.paiementRef; }
    noter(d, `💳 T-shirt de ${`${o.prenom || ""} ${o.nom || ""}`.trim() || "?"} : ${body.paid === true ? "payé" : "pas payé"}`);
    const { error } = await saveDB(d);
    if (error) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    // ✅ Mail « paiement confirmé » si l'admin l'a demandé
    let mailEnvoye = false;
    if (devientPaye && body.notify === true) {
      const brevoKey = Deno.env.get("BREVO_API_KEY");
      const m = ((d.membres || []) as Record<string, unknown>[]).find((x) => String(x.id) === String(o.membreId));
      const to = String(m?.email || "");
      if (brevoKey && to) { await sendTshirtPaidMail(brevoKey, to, o, d); mailEnvoye = true; }
    }
    return json({ ok: true, mailEnvoye });
  }

  // 📨 [ADMIN] Relancer par email les commandes t-shirt non payées (toutes, ou celles listées)
  if (action === "admin_tshirt_relance") {
    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (!brevoKey) return json({ ok: false, reason: "Service email non configuré." });
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const ids = Array.isArray(body.orderIds) ? (body.orderIds as unknown[]).map(String) : null;
    const membres = (d.membres || []) as Record<string, unknown>[];
    const orders = ((d.tshirtOrders || []) as Record<string, unknown>[]).filter((o) => o.paid !== true && (!ids || ids.includes(String(o.id))));
    const price = typeof d.tshirtPrice === "number" ? d.tshirtPrice : null;
    const payUrl = typeof d.tshirtPaymentUrl === "string" && d.tshirtPaymentUrl ? d.tshirtPaymentUrl : null;
    let sent = 0;
    for (const o of orders) {
      const m = membres.find((x) => String(x.id) === String(o.membreId));
      const to = String(m?.email || "");
      if (!to) continue;
      const prenom = String(o.prenom || "");
      const hello = prenom ? `Bonjour ${prenom},` : "Bonjour,";
      const prixTxt = price !== null ? ` de ${price}€` : "";
      // Lien HelloAsso enregistré → paiement sur HelloAsso ; sinon → paiement au magasin
      const payTxt = payUrl
        ? `Le paiement se fait sur HelloAsso : ${payUrl}\nUne fois payé, tu n'auras plus qu'à venir chercher ton t-shirt.`
        : `Le paiement se fait directement au magasin, quand tu iras chercher ton t-shirt.`;
      const payHtml = payUrl
        ? `<p>Le paiement se fait sur HelloAsso : <a href="${escapeHtml(payUrl)}" style="color: #1e3a5f;">payer mon t-shirt sur HelloAsso</a>. Une fois payé, tu n'auras plus qu'à venir chercher ton t-shirt.</p>`
        : `<p>Le paiement se fait directement au magasin, quand tu iras chercher ton t-shirt.</p>`;
      const r = await sendBrevo(brevoKey, {
        from: "SACCB <contact@saccb.fr>",
        to: [to],
        subject: `${prenom ? prenom + ", " : ""}ton t-shirt du club`,
        text: `${hello}\n\nPetit rappel du bureau : ton t-shirt SACCB (taille ${o.taille}${o.nomFloque ? `, floqué « ${o.nomFloque} »` : ""}) n'est pas encore réglé. Le montant est${prixTxt}.\n\n${payTxt}\n\nSi tu as déjà payé, ne tiens pas compte de ce message.\n\nÀ très vite sur les terrains 🏸\nLe bureau du SACCB`,
        html: `<div style="font-family: Arial, sans-serif; max-width: 560px; color: #1f2937; line-height: 1.6; font-size: 15px;">
          <p>${escapeHtml(hello)}</p>
          <p>Petit rappel du bureau : ton t-shirt SACCB (taille ${escapeHtml(String(o.taille || ""))}${o.nomFloque ? `, floqué « ${escapeHtml(String(o.nomFloque))} »` : ""}) n'est pas encore réglé. Le montant est${escapeHtml(prixTxt)}.</p>
          ${payHtml}
          <p>Si tu as déjà payé, ne tiens pas compte de ce message.</p>
          <p>À très vite sur les terrains <img src="https://saccb.fr/mail/badminton.png" alt="🏸" width="22" height="22" style="vertical-align: -5px; border: 0;"><br/>Le bureau du SACCB</p>
        </div>`,
      }).catch(() => null);
      if (r && r.ok) {
        sent++;
        o.relances = [...((o.relances as string[] | undefined) ?? []), new Date().toISOString()];
      }
      await sleep(EMAIL_THROTTLE_MS);
    }
    if (sent > 0) await saveDB(d);
    await mailAuJournal({
      type: "tshirt_payment_reminder",
      subject: "Rappel paiement t-shirt",
      recipients: [],
      sentCount: sent,
      status: "sent",
    });
    return json({ ok: true, sent, total: orders.length });
  }

  // 📦 [ADMIN] Prévenir par mail que les t-shirts sont arrivés au magasin (uniquement les commandes PAYÉES)
  //    Sans orderIds : toutes les commandes payées pas encore prévenues. Avec orderIds : celles-là (renvoi possible).
  if (action === "admin_tshirt_arrivee") {
    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (!brevoKey) return json({ ok: false, reason: "Service email non configuré." });
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const qui = sanitize(String(body.adminEmail || body.email || "")).toLowerCase();
    if (droitsAdmin(d, qui).lectureSeule) return json({ ok: false, reason: "Votre accès est en lecture seule." }, 403);
    const ids = Array.isArray(body.orderIds) ? (body.orderIds as unknown[]).map(String) : null;
    const lieu = tshirtLieuRetraitOf(d);
    const membres = (d.membres || []) as Record<string, unknown>[];
    const cibles = ((d.tshirtOrders || []) as Record<string, unknown>[])
      .filter((o) => o.paid === true && (ids ? ids.includes(String(o.id)) : !o.arriveeNotifieeLe));
    let sent = 0;
    for (const o of cibles) {
      const m = membres.find((x) => String(x.id) === String(o.membreId));
      const to = String(m?.email || "");
      if (!to) continue;
      const prenom = String(o.prenom || "");
      const hello = prenom ? `Bonjour ${prenom},` : "Bonjour,";
      const bon = bonRetraitTshirt(o, d);
      const r = await sendBrevo(brevoKey, {
        from: "SACCB <contact@saccb.fr>",
        to: [to],
        attachments: bon.attachments,
        // Pas « est arrivé » ni « Bonne nouvelle » : Gmail le prenait pour une pub de magasin (« Promotions », essais du 2026-12-23)
        subject: `${prenom ? prenom + ", " : ""}ton t-shirt t'attend`,
        text: `${hello}\n\nLe bureau te prévient : ton t-shirt SACCB t'attend chez ${lieu}. Tu peux aller le chercher quand tu veux.\n\nPrésente au magasin le bon de retrait ${bon.ou}, sur ton téléphone ou imprimé.\n\n${bon.texte}À très vite sur les terrains 🏸\nLe bureau du SACCB`,
        html: `<div style="font-family: Arial, sans-serif; max-width: 560px; color: #1f2937; line-height: 1.6; font-size: 15px;">
          <p>${escapeHtml(hello)}</p>
          <p>Le bureau te prévient : ton t-shirt SACCB t'attend chez <strong>${escapeHtml(lieu)}</strong>. Tu peux aller le chercher quand tu veux.</p>
          <p style="background: #E6F4FB; border-radius: 10px; padding: 12px 16px;">🎫 <strong>Présente au magasin le bon de retrait ${bon.ou}</strong>, sur ton téléphone ou imprimé.</p>
          ${bon.html}
          <p>À très vite sur les terrains <img src="https://saccb.fr/mail/badminton.png" alt="🏸" width="22" height="22" style="vertical-align: -5px; border: 0;"><br/>Le bureau du SACCB</p>
        </div>`,
      }).catch(() => null);
      if (r && r.ok) {
        sent++;
        o.arriveeNotifieeLe = new Date().toISOString();
      }
      await sleep(EMAIL_THROTTLE_MS);
    }
    if (sent > 0) {
      d.adminJournal = noterJournal(d.adminJournal, qui, ip, [`📦 T-shirts arrivés chez ${lieu} : ${sent} adhérent${sent > 1 ? "s" : ""} prévenu${sent > 1 ? "s" : ""}`]);
      await saveDB(d);
    }
    await logEmailToHistory(supabaseAdmin, {
      type: "tshirt_arrivee",
      subject: "T-shirt arrivé au magasin",
      recipients: [],
      sentCount: sent,
      status: sent === cibles.length ? "sent" : sent > 0 ? "partial" : "failed",
    });
    return json({ ok: true, sent, total: cibles.length });
  }

  // 👕 [ADMIN] Supprime une commande t-shirt
  if (action === "admin_delete_tshirt_order") {
    const orderId = String(body.orderId || "");
    if (!orderId) return json({ ok: false, reason: "orderId manquant." }, 400);
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    d.tshirtOrders = ((d.tshirtOrders || []) as Record<string, unknown>[]).filter((o) => o.id !== orderId);
    await saveDB(d);
    return json({ ok: true });
  }

  // 🎓 Justificatif de scolarité d'un étudiant (envoyé par l'adhérent lui-même, avec son code)
  if (action === "upload_justificatif") {
    const email = sanitize(String(body.email || "")).toLowerCase();
    const code = sanitize(String(body.code || ""));
    const membreId = String(body.membreId || "");
    const fileData = String(body.fileData || "");
    const contentType = String(body.contentType || "").toLowerCase();
    const fileName = String(body.fileName || "justificatif").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
    if (!email || !code || !membreId || !fileData) return json({ ok: false, reason: "Données manquantes." }, 400);
    if (!["application/pdf", "image/jpeg", "image/png"].includes(contentType)) return json({ ok: false, reason: "Le fichier doit être un PDF, JPG ou PNG." }, 400);

    if (fileData.length > 14_500_000) return json({ ok: false, reason: "Fichier trop lourd (10 Mo max)." }, 413);

    // 🔒 L'identité d'abord : un inconnu ne fait pas travailler le serveur sur un gros fichier
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const membres = (d.membres || []) as Record<string, unknown>[];
    // La fiche visée doit correspondre à l'email ET au code (comptes groupés : même email, même code)
    const m = [...membres, ...demandesInscription(d)].find((x) => String(x.id) === membreId && String(x.email || "").toLowerCase() === email);
    // Code d'adhérent de la fiche, ou code admin du même email (admin qui est aussi étudiant)
    const adminCreds = (d.adminCredentials || []) as { email: string; code: string }[];
    const autorise = !!m && !isAccountLocked(compteurDe(email, code)).locked && ((await verifyCode(m.code as string, code)) || !!(await findAdminCredByCredentials(adminCreds, email, code)));
    if (m && !autorise) recordLoginFailure(compteurDe(email, code));
    if (!m || !autorise) return json({ ok: false, reason: "Identifiants incorrects." }, 403);

    let bytes: Uint8Array;
    try {
      const b64 = fileData.includes(",") ? fileData.split(",")[1] : fileData;
      bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    } catch {
      return json({ ok: false, reason: "Fichier illisible." }, 400);
    }
    if (bytes.length > 10 * 1024 * 1024) return json({ ok: false, reason: "Fichier trop lourd (10 Mo max)." }, 413);
    const magicOk =
      (contentType === "application/pdf" && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) ||
      (contentType === "image/jpeg" && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) ||
      (contentType === "image/png" && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47);
    if (!magicOk) return json({ ok: false, reason: "Le contenu du fichier ne correspond pas à son type." }, 400);

    const path = `${membreId}/${Date.now()}-${fileName}`;
    let up = await supabaseAdmin.storage.from("justificatifs").upload(path, bytes, { contentType, upsert: false });
    if (up.error && /not found/i.test(up.error.message)) {
      // Premier envoi : le dossier privé n'existe pas encore → on le crée
      await supabaseAdmin.storage.createBucket("justificatifs", { public: false });
      up = await supabaseAdmin.storage.from("justificatifs").upload(path, bytes, { contentType, upsert: false });
    }
    if (up.error) return json({ ok: false, reason: "Envoi impossible : " + up.error.message }, 500);

    const old = m.justificatif as { path?: string } | undefined;
    m.justificatif = { path, name: fileName, type: contentType, uploadedAt: new Date().toISOString(), saison: `${d.y1}-${d.y2}` };
    const { error: saveErr } = await saveDB(d);
    if (saveErr) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    if (old?.path) await supabaseAdmin.storage.from("justificatifs").remove([old.path]).catch(() => {});
    // (envoyé dans la foulée de l'inscription : l'alerte d'inscription suffit ; l'identifiant est l'heure de création)
    if (!(Date.now() - Number(m.id) < 15 * 60_000)) alerterProprietaire(d, "adherents", "🎓 Justificatif reçu", `${m.nom} a envoyé son justificatif de scolarité.`, `justificatif-${m.id}`, versAdmin("admin-membres", m.id), email);
    return json({ ok: true });
  }

  // 🧾 [ADMIN] Fichiers des factures (bucket privé) : lien de consultation temporaire ou suppression.
  // Les admins « espace membre » n'ont pas de session Supabase Auth → le navigateur ne peut pas
  // accéder directement au bucket, on passe par le serveur.
  // 🫥 [ADMIN] Floutage d'une photo d'actualité (personnes sans accord photo).
  // L'original est mis à l'abri dans le stockage PRIVÉ (factures/photos-originales/…) ; seule la version
  // floutée (calculée dans le navigateur) est publique. Opérations :
  //  - "envoyer"       : met l'original à l'abri (1re fois) + dépose la version floutée → { url, path, originalPath }
  //  - "lien_original" : lien temporaire (10 min) vers l'original, pour refaire le floutage
  //  - "restaurer"     : remet l'original en public → { url, path }
  //  - "nettoyer"      : supprime un fichier SEULEMENT s'il n'est plus utilisé nulle part dans la base
  // La fiche de l'actu est ensuite enregistrée par l'admin (admin_save) ; rien n'est supprimé avant.
  if (action === "admin_photo_floue") {
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    const qui = String(body.adminEmail || body.email || "").toLowerCase().trim();
    const sectionsFlou = droitsAdmin(d, qui).sections;
    if (sectionsFlou !== undefined && !sectionsFlou.includes("actualites")) return json({ ok: false, reason: "Accès réservé aux admins des actualités." }, 403);

    const PREFIXE_ORIGINAUX = "photos-originales/";
    const cheminOk = (p: string) => !!p && !p.includes("..") && !p.startsWith("/") && p.length < 300;
    const op = String(body.op || "");
    const path = String(body.path || "");

    if (op === "nettoyer") {
      const bucket = String(body.bucket || "");
      if (!cheminOk(path)) return json({ ok: false, reason: "Chemin invalide." }, 400);
      if (bucket !== "actualities" && !(bucket === "factures" && path.startsWith(PREFIXE_ORIGINAUX))) return json({ ok: false, reason: "Fichier non autorisé." }, 400);
      // (le Journal cite l'ancienne photo pour pouvoir revenir en arrière : ça ne doit pas la laisser en ligne)
      const { adminJournal: _j, ...sansJournal } = d;
      if (fichierUtilise(JSON.stringify(sansJournal), path)) return json({ ok: false, reason: "Ce fichier est encore utilisé." }, 409);
      const { error } = await supabaseAdmin.storage.from(bucket).remove([path]);
      if (error) return json({ ok: false, reason: "Suppression impossible." }, 500);
      return json({ ok: true });
    }

    const actuId = String(body.actuId || "");
    const actu = ((d.actualites ?? []) as Record<string, unknown>[]).find((a) => String(a.id) === actuId);
    const img = actu && Array.isArray(actu.images) ? (actu.images as Record<string, unknown>[]).find((i) => i.path === path) : undefined;
    if (!img || !cheminOk(path)) return json({ ok: false, reason: "Photo introuvable (enregistre d'abord l'actualité)." }, 404);
    const dossier = actuId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 50) || "actu";
    const originalExistant = (img.original as { path?: unknown } | undefined)?.path;
    const originalPath = typeof originalExistant === "string" && originalExistant.startsWith(PREFIXE_ORIGINAUX) ? originalExistant : "";

    if (op === "lien_original") {
      if (!originalPath) return json({ ok: false, reason: "Pas d'original pour cette photo." }, 404);
      const { data: s, error } = await supabaseAdmin.storage.from("factures").createSignedUrl(originalPath, 60 * 10);
      if (error || !s) return json({ ok: false, reason: "Original introuvable." }, 404);
      return json({ ok: true, url: s.signedUrl });
    }

    if (op === "restaurer") {
      if (!originalPath) return json({ ok: false, reason: "Pas d'original pour cette photo." }, 404);
      const { data: blob, error } = await supabaseAdmin.storage.from("factures").download(originalPath);
      if (error || !blob) return json({ ok: false, reason: "Original introuvable." }, 404);
      const ext = (originalPath.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "jpg";
      const type = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : ext === "gif" ? "image/gif" : "image/jpeg";
      const nouveau = `${dossier}/${Date.now()}-restauree.${ext}`;
      const { error: upErr } = await supabaseAdmin.storage.from("actualities").upload(nouveau, new Uint8Array(await blob.arrayBuffer()), { upsert: false, contentType: type });
      if (upErr) return json({ ok: false, reason: "Envoi impossible." }, 500);
      const { data: pub } = supabaseAdmin.storage.from("actualities").getPublicUrl(nouveau);
      return json({ ok: true, url: pub.publicUrl, path: nouveau });
    }

    if (op === "envoyer") {
      const brut = String(body.fileData || "");
      const b64 = brut.includes(",") ? brut.split(",")[1] : brut;
      if (!b64 || b64.length > 20_000_000) return json({ ok: false, reason: "Photo floutée manquante ou trop lourde." }, 400);
      let octets: Uint8Array;
      try { octets = new Uint8Array(Buffer.from(b64, "base64")); } catch { return json({ ok: false, reason: "Photo invalide." }, 400); }
      if (octets.length < 4 || octets[0] !== 0xff || octets[1] !== 0xd8 || octets[2] !== 0xff) return json({ ok: false, reason: "La photo floutée doit être un JPEG." }, 400);

      // 1) Original à l'abri (une seule fois : si la photo a déjà été floutée, l'original est déjà rangé)
      let orig = originalPath;
      if (!orig) {
        const { data: blob, error } = await supabaseAdmin.storage.from("actualities").download(path);
        if (error || !blob) return json({ ok: false, reason: "Photo d'origine introuvable." }, 404);
        // nom différent de la photo publique : sinon l'ancienne photo paraîtrait « encore utilisée » et ne pourrait jamais être supprimée
        const extO = (path.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "jpg";
        orig = PREFIXE_ORIGINAUX + dossier + "/" + Date.now() + "-original." + extO;
        const { error: e2 } = await supabaseAdmin.storage.from("factures").upload(orig, new Uint8Array(await blob.arrayBuffer()), { upsert: true, contentType: blob.type || "image/jpeg" });
        if (e2) return json({ ok: false, reason: "Impossible de mettre l'original à l'abri." }, 500);
      }
      // 2) Version floutée publique
      const nouveau = `${dossier}/${Date.now()}-floutee.jpg`;
      const { error: upErr } = await supabaseAdmin.storage.from("actualities").upload(nouveau, octets, { upsert: false, contentType: "image/jpeg" });
      if (upErr) return json({ ok: false, reason: "Envoi impossible." }, 500);
      const { data: pub } = supabaseAdmin.storage.from("actualities").getPublicUrl(nouveau);
      return json({ ok: true, url: pub.publicUrl, path: nouveau, originalPath: orig });
    }
    return json({ ok: false, reason: "Opération inconnue." }, 400);
  }

  if (action === "admin_facture_file") {
    const op = String(body.op || "");
    const path = String(body.path || "");
    // Bucket privé visé : factures (défaut) ou justificatifs étudiants
    const bucket = body.bucket === "justificatifs" ? "justificatifs" : "factures";
    if (!path || path.includes("..") || path.startsWith("/")) return json({ ok: false, reason: "Chemin invalide." }, 400);
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const authError = await checkAdminAuth({ ...body, __ip: ip }, data.data as Record<string, unknown>);
    if (authError) return authError;
    const refusFichier = sectionInterdite(data.data as Record<string, unknown>, String(body.adminEmail || body.email || ""), bucket === "justificatifs" ? "membres" : "comptabilite");
    if (refusFichier) return refusFichier;

    if (op === "url") {
      const { data: s, error } = await supabaseAdmin.storage.from(bucket).createSignedUrl(path, 60 * 10);
      if (error || !s) return json({ ok: false, reason: "Fichier introuvable." }, 404);
      return json({ ok: true, url: s.signedUrl });
    }
    if (op === "delete") {
      const [note] = await mettreALaCorbeille(supabaseAdmin, bucket, [path]);
      if (!note) return json({ ok: false, reason: "Suppression impossible." }, 500);
      return json({ ok: true });
    }
    return json({ ok: false, reason: "Opération inconnue." }, 400);
  }

  // 👕 [ADMIN] Ouvre/ferme les commandes t-shirt et/ou change le prix.
  // Modifie UNIQUEMENT ces deux champs sur la DB fraîche du serveur : une copie
  // admin périmée ne peut pas les écraser, et cette action n'écrase rien d'autre.
  if (action === "admin_set_tshirt") {
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;

    const tshirtJustOpened = d.tshirtOpen !== true && body.open === true;
    if (typeof body.open === "boolean") d.tshirtOpen = body.open;
    // 🏬 Lieu de retrait (texte court) ; "" pour revenir à Intersport
    if (typeof body.lieuRetrait === "string") {
      const l = sanitize(body.lieuRetrait).trim().slice(0, 60);
      if (l) d.tshirtLieuRetrait = l; else delete d.tshirtLieuRetrait;
    }
    // 📅 Date limite (AAAA-MM-JJ) ; null ou "" pour la retirer
    if (body.dateLimite === null || body.dateLimite === "") delete d.tshirtDateLimite;
    else if (typeof body.dateLimite === "string") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(body.dateLimite) || isNaN(Date.parse(body.dateLimite))) return json({ ok: false, reason: "Date limite invalide." }, 400);
      d.tshirtDateLimite = body.dateLimite;
    }
    if (body.price === null) delete d.tshirtPrice;
    else if (typeof body.price === "number" && body.price >= 0) d.tshirtPrice = body.price;
    // 💳 Lien de paiement HelloAsso (facultatif) — null/"" pour le retirer
    if (body.paymentUrl === null || body.paymentUrl === "") delete d.tshirtPaymentUrl;
    else if (typeof body.paymentUrl === "string") {
      const u = body.paymentUrl.trim();
      if (!/^https:\/\/[^\s]+$/.test(u)) return json({ ok: false, reason: "Le lien doit commencer par https://" }, 400);
      d.tshirtPaymentUrl = u.slice(0, 500);
    }
    if (Array.isArray(body.sizes)) {
      const sizes = TSHIRT_SIZES_ALL.filter((s) => (body.sizes as unknown[]).includes(s));
      if (sizes.length === 0) return json({ ok: false, reason: "Choisissez au moins une taille." }, 400);
      d.tshirtSizes = sizes;
    }
    // 👕 Tailles hommes (nouveau champ)
    if (Array.isArray(body.sizesH)) {
      const sizes = TSHIRT_SIZES_ALL.filter((s) => (body.sizesH as unknown[]).includes(s));
      if (sizes.length === 0) return json({ ok: false, reason: "Choisissez au moins une taille pour les hommes." }, 400);
      d.tshirtSizesH = sizes;
    }
    // 👚 Tailles femmes (nouveau champ)
    if (Array.isArray(body.sizesF)) {
      const sizes = TSHIRT_SIZES_ALL.filter((s) => (body.sizesF as unknown[]).includes(s));
      if (sizes.length === 0) return json({ ok: false, reason: "Choisissez au moins une taille pour les femmes." }, 400);
      d.tshirtSizesF = sizes;
    }

    const { error: saveErr } = await saveDB(d);
    if (saveErr) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    // 📧 Email aux adhérents UNIQUEMENT si l'admin l'a confirmé (évite les envois sur fausse manip)
    if (tshirtJustOpened && body.notify === true) notifyTshirtOpen(supabaseAdmin, d);
    return json({
      ok: true,
      open: d.tshirtOpen === true,
      dateLimite: tshirtDateLimiteOf(d),
      price: typeof d.tshirtPrice === "number" ? d.tshirtPrice : null,
      sizes: tshirtSizesOf(d),
      sizesH: tshirtSizesForSexe(d, "H"),
      sizesF: tshirtSizesForSexe(d, "F"),
    });
  }

  if (action === "vote_poll") {
    const email = sanitize(String(body.email || "")).toLowerCase();
    const code = sanitize(String(body.code || ""));
    const membreId = String(body.membreId || "");
    const pollId = sanitize(String(body.pollId || ""));
    const optionIdx = Number(body.optionIdx);

    if (!email || !code || !membreId || !pollId || isNaN(optionIdx)) {
      return json({ ok: false, reason: "Paramètres manquants." }, 400);
    }

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const membres = (d.membres || []) as Record<string, unknown>[];

    // Vérifier auth membre + paiement (messages d'erreur précis pour debug)
    const membre = await findMembreOuAdmin(membres, email, code);
    if (!membre) {
      return json({ ok: false, reason: "Email ou code incorrect. Reconnectez-vous à votre espace adhérent." }, 403);
    }
    if (String(membre.id) !== membreId) {
      return json({ ok: false, reason: "Session périmée. Reconnectez-vous à votre espace adhérent." }, 403);
    }
    if (membre.ok !== true) {
      return json({ ok: false, reason: "Votre adhésion doit être validée pour voter." }, 403);
    }

    const polls = (d.polls || []) as Record<string, unknown>[];
    const poll = polls.find((p) => p.id === pollId);
    if (!poll) return json({ ok: false, reason: "Sondage introuvable." });
    if (poll.closed === true) return json({ ok: false, reason: "Sondage fermé." });

    const options = (poll.options as string[]) || [];
    if (!Number.isInteger(optionIdx) || optionIdx < 0 || optionIdx >= options.length) {
      return json({ ok: false, reason: "Option invalide." }, 400);
    }

    const votes = (poll.votes || []) as { membreId: string; optionIdx: number; date: string }[];
    const multiple = poll.multipleChoice === true;

    if (multiple) {
      // Toggle : si déjà voté pour cette option → retirer, sinon ajouter
      const existingIdx = votes.findIndex((v) => v.membreId === membreId && v.optionIdx === optionIdx);
      if (existingIdx !== -1) votes.splice(existingIdx, 1);
      else votes.push({ membreId, optionIdx, date: new Date().toISOString() });
    } else {
      // Choix unique : supprimer ancien vote du membre s'il existe, puis ajouter
      const filtered = votes.filter((v) => v.membreId !== membreId);
      filtered.push({ membreId, optionIdx, date: new Date().toISOString() });
      poll.votes = filtered;
    }
    if (multiple) poll.votes = votes;

    d.polls = polls;
    const { error: saveErr } = await saveDB(d);
    if (saveErr) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    return json({ ok: true });
  }

  // ─── ACTION: Soumettre une question/idée à l'AG (membre authentifié) ───
  if (action === "submit_ag_item") {
    const email = sanitize(String(body.email || "")).toLowerCase();
    const code = sanitize(String(body.code || ""));
    const membreId = String(body.membreId || "");
    const text = String(body.text || "").slice(0, 2000).replace(/[<>]/g, "");
    const itemType = body.type === "amelioration" ? "amelioration" : "question";
    const anonymous = body.anonymous === true;

    if (!email || !code || !membreId) return json({ ok: false, reason: "Auth requise." }, 401);
    if (!text || text.trim().length < 5) return json({ ok: false, reason: "Texte trop court." }, 400);

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const membres = (d.membres || []) as Record<string, unknown>[];

    const membre = await findMembreOuAdmin(membres, email, code);
    if (!membre) {
      return json({ ok: false, reason: "Email ou code incorrect. Reconnectez-vous à votre espace adhérent." }, 403);
    }
    if (String(membre.id) !== membreId) {
      return json({ ok: false, reason: "Session périmée. Reconnectez-vous à votre espace adhérent." }, 403);
    }
    if (membre.ok !== true) {
      return json({ ok: false, reason: "Votre adhésion doit être validée pour soumettre une question." }, 403);
    }

    const agItems = (d.agItems || []) as Record<string, unknown>[];
    agItems.push({
      id: Date.now().toString(),
      type: itemType,
      text: text.trim(),
      anonymous,
      authorMembreId: anonymous ? null : membreId,
      authorNom: anonymous ? null : String(membre.nom || ""),
      createdAt: new Date().toISOString(),
      saison: `${d.y1}-${d.y2}`,
      resolved: false,
      reponse: null,
    });
    d.agItems = agItems;

    const { error: saveErr } = await saveDB(d);
    if (saveErr) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    // 🔔 Alerte sur le téléphone des admins qui gèrent « Sondages & AG »
    const auteurAG = anonymous ? "Un adhérent (anonyme)" : (extractFirstName(String(membre.nom || "")) || "Un adhérent");
    alerterAdmins(d, "engagement", itemType === "question" ? "🙋 Nouvelle question pour l'AG" : "💡 Nouvelle idée pour l'AG", `${auteurAG} : ${text.trim()}`, "ag", versAdmin("admin-engagement-ag", agItems[agItems.length - 1].id));
    return json({ ok: true });
  }

  // ─── ACTION: Récupérer les votes d'un membre (pour afficher ce qu'il a voté) ───
  if (action === "fetch_my_votes") {
    const email = sanitize(String(body.email || "")).toLowerCase();
    const code = sanitize(String(body.code || ""));
    const membreId = String(body.membreId || "");

    if (!email || !code || !membreId) return json({ ok: false }, 401);

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false }, 500);
    const d = data.data as Record<string, unknown>;
    const membres = (d.membres || []) as Record<string, unknown>[];

    const membre = await findMembreOuAdmin(membres, email, code);
    if (!membre || String(membre.id) !== membreId) return json({ ok: false }, 403);

    const polls = (d.polls || []) as Record<string, unknown>[];
    const myVotes: Record<string, number[]> = {};
    for (const p of polls) {
      const votes = ((p.votes as { membreId: string; optionIdx: number }[]) || []).filter((v) => v.membreId === membreId);
      if (votes.length > 0) {
        myVotes[String(p.id)] = votes.map((v) => v.optionIdx);
      }
    }
    return json({ ok: true, myVotes });
  }

  // ─── ACTION: Envoi d'un email personnalisé aux adhérents (avec pièces jointes) ───
  // ⏰ ANCIENNE ACTION désactivée : envoi programmé des brouillons.
  // Désormais on ne supporte que les brouillons manuels (pas de programmation).
  // Si un éventuel workflow cron externe appelle encore cette action, on répond
  // simplement {ok:true, sent:0} pour ne pas casser. (Le code d'envoi a été retiré le
  // 2026-12-23 : il restait appelable par n'importe qui, sans mot de passe.)
  if (action === "cron_send_scheduled_drafts") {
    return json({ ok: true, sent: 0, disabled: true });
  }

  // 📑 [ADMIN] Crée ou met à jour un document officiel
  if (action === "admin_official_doc_save") {
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;

    const docId = String(body.docId || "");
    const title = String(body.title || "").slice(0, 200).trim();
    const type = String(body.type || "autre");
    const content = String(body.content || "").slice(0, 10000);
    const pdfUrl = String(body.pdfUrl || "");
    const pdfPath = String(body.pdfPath || "");
    const pdfName = String(body.pdfName || "");

    if (!title) return json({ ok: false, reason: "Titre requis." }, 400);
    if (!["rapport_financier", "charte", "rapport_moral", "autre"].includes(type)) {
      return json({ ok: false, reason: "Type de document invalide." }, 400);
    }

    const docs = (d.officialDocs || []) as Record<string, unknown>[];
    const existingIdx = docId ? docs.findIndex((x) => x.id === docId) : -1;
    const doc = {
      id: existingIdx !== -1 ? docId : `doc-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      title,
      type,
      content: content || undefined,
      pdfUrl: pdfUrl || undefined,
      pdfPath: pdfPath || undefined,
      pdfName: pdfName || undefined,
      saison: `${d.y1}-${d.y2}`,
      createdAt: existingIdx !== -1 ? docs[existingIdx].createdAt : new Date().toISOString(),
      order: existingIdx !== -1 ? docs[existingIdx].order : docs.length,
    };
    if (existingIdx !== -1) docs[existingIdx] = doc;
    else docs.push(doc);
    d.officialDocs = docs;
    await saveDB(d);
    return json({ ok: true, docId: doc.id });
  }

  // 📑 [ADMIN] Supprime un document officiel (et son fichier PDF associé si présent)
  if (action === "admin_official_doc_delete") {
    const docId = String(body.docId || "");
    if (!docId) return json({ ok: false, reason: "docId manquant." }, 400);
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;

    const docs = (d.officialDocs || []) as Record<string, unknown>[];
    const target = docs.find((x) => x.id === docId);
    if (target?.pdfPath) await mettreALaCorbeille(supabaseAdmin, "reports", [String(target.pdfPath)]);
    d.officialDocs = docs.filter((x) => x.id !== docId);
    await saveDB(d);
    return json({ ok: true });
  }

  // 📑 [ADMIN] Réordonne les documents officiels (chevrons up/down)
  if (action === "admin_official_doc_reorder") {
    const docId = String(body.docId || "");
    const direction = body.direction === "up" ? -1 : 1;
    if (!docId) return json({ ok: false, reason: "docId manquant." }, 400);
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;

    const docs = ((d.officialDocs || []) as Record<string, unknown>[]).slice()
      .sort((a, b) => ((a.order as number) ?? 999) - ((b.order as number) ?? 999));
    const idx = docs.findIndex((x) => x.id === docId);
    if (idx === -1) return json({ ok: false, reason: "Document introuvable." }, 404);
    const newIdx = idx + direction;
    if (newIdx < 0 || newIdx >= docs.length) return json({ ok: true });
    [docs[idx], docs[newIdx]] = [docs[newIdx], docs[idx]];
    const updated = docs.map((x, i) => ({ ...x, order: i }));
    d.officialDocs = updated;
    await saveDB(d);
    return json({ ok: true });
  }

  // 📝 [ADMIN] Liste les brouillons d'emails (partagés entre tous les admins)
  if (action === "admin_drafts_list") {
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    return json({ ok: true, drafts: d.emailDrafts || [] });
  }

  // 📝 [ADMIN] Crée ou met à jour un brouillon
  if (action === "admin_draft_save") {
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;

    const draftId = String(body.draftId || ""); // vide = création
    const subject = String(body.subject || "").slice(0, 300);
    const draftBody = String(body.body || "").slice(0, 100_000);
    const targetMode = String(body.targetMode || "");
    const customMembreIds = Array.isArray(body.customMembreIds) ? body.customMembreIds.map(String) : [];
    const extraEmails = Array.isArray(body.extraEmails) ? body.extraEmails.map(String) : [];
    const variant = String(body.variant || "default");
    const scheduledAt = body.scheduledAt ? String(body.scheduledAt) : undefined;
    const adminEmailUsed = String(body.adminEmail || body.email || "").toLowerCase().trim();

    const drafts = (d.emailDrafts || []) as Record<string, unknown>[];
    const existingIdx = draftId ? drafts.findIndex((x) => x.id === draftId) : -1;
    const now = new Date().toISOString();

    const draft = {
      id: existingIdx !== -1 ? draftId : `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      subject,
      body: draftBody,
      targetMode,
      customMembreIds,
      extraEmails,
      variant,
      scheduledAt,
      createdAt: existingIdx !== -1 ? drafts[existingIdx].createdAt : now,
      updatedAt: now,
      createdBy: existingIdx !== -1 ? drafts[existingIdx].createdBy : adminEmailUsed,
      updatedBy: adminEmailUsed,
    };

    if (existingIdx !== -1) drafts[existingIdx] = draft;
    else drafts.push(draft);
    d.emailDrafts = drafts;
    await saveDB(d);
    return json({ ok: true, draftId: draft.id });
  }

  // 📝 [ADMIN] Supprime un brouillon
  if (action === "admin_draft_delete") {
    const draftId = String(body.draftId || "");
    if (!draftId) return json({ ok: false, reason: "draftId manquant." }, 400);
    const { data } = await loadDB();
    if (!data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;
    d.emailDrafts = ((d.emailDrafts || []) as { id: string }[]).filter((x) => x.id !== draftId);
    await saveDB(d);
    return json({ ok: true });
  }

  if (action === "admin_send_email") {
    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (!brevoKey) return json({ ok: false, reason: "Service email non configuré." });

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;

    // 🔒 SÉCURITÉ : Auth admin obligatoire
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;

    const subject = String(body.subject || "").slice(0, 300).replace(/[\r\n]/g, " ");
    const htmlBody = String(body.htmlBody || "").slice(0, 100_000);
    const targetMode = String(body.targetMode || "all"); // all | paid | unpaid | news | custom
    const variant = String(body.variant || "default") as "urgent" | "annonce" | "bonne_nouvelle" | "info" | "default";

    // 🎨 Templates visuels selon le type d'email choisi par l'admin
    const variantConfig: Record<string, { headerBg: string; subjectPrefix: string; badge: string | null; intro: string | null }> = {
      urgent: {
        headerBg: "linear-gradient(135deg, #dc2626 0%, #991b1b 100%)",
        subjectPrefix: "📌 Important : ",
        badge: '<div style="display:inline-block;background:#fee2e2;color:#991b1b;padding:6px 14px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;margin-bottom:14px;">⚠️ Annonce importante</div>',
        intro: null,
      },
      annonce: {
        headerBg: "linear-gradient(135deg, #1e3a5f 0%, #2d5a8e 100%)",
        subjectPrefix: "📢 ",
        badge: '<div style="display:inline-block;background:#dbeafe;color:#1e3a5f;padding:6px 14px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;margin-bottom:14px;">📢 Annonce</div>',
        intro: null,
      },
      bonne_nouvelle: {
        headerBg: "linear-gradient(135deg, #059669 0%, #047857 100%)",
        subjectPrefix: "🎉 ",
        badge: '<div style="display:inline-block;background:#d1fae5;color:#065f46;padding:6px 14px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;margin-bottom:14px;">🎉 Bonne nouvelle</div>',
        intro: null,
      },
      info: {
        headerBg: "linear-gradient(135deg, #64748b 0%, #475569 100%)",
        subjectPrefix: "ℹ️ ",
        badge: '<div style="display:inline-block;background:#f1f5f9;color:#475569;padding:6px 14px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:1px;text-transform:uppercase;margin-bottom:14px;">ℹ️ Information</div>',
        intro: null,
      },
      default: {
        headerBg: "#1e3a5f",
        subjectPrefix: "",
        badge: null,
        intro: null,
      },
    };
    const vc = variantConfig[variant] || variantConfig.default;
    const finalSubject = (vc.subjectPrefix + subject.trim()).slice(0, 300);
    const customEmails = Array.isArray(body.customEmails) ? body.customEmails as string[] : [];
    const extraEmails = Array.isArray(body.extraEmails) ? body.extraEmails as string[] : [];
    const attachments = Array.isArray(body.attachments) ? body.attachments as { filename: string; content: string; contentType?: string }[] : [];

    if (!subject.trim() || subject.trim().length < 3) {
      return json({ ok: false, reason: "Le sujet est requis (min. 3 caractères)." }, 400);
    }
    if (!htmlBody.trim() || htmlBody.trim().length < 5) {
      return json({ ok: false, reason: "Le corps de l'email est requis (min. 5 caractères)." }, 400);
    }

    // Calcul des destinataires
    const membres = (d.membres || []) as Record<string, unknown>[];
    let recipientEmails: string[] = [];
    if (targetMode === "all") {
      recipientEmails = membres.map((m) => String(m.email || "")).filter(Boolean);
    } else if (targetMode === "paid") {
      recipientEmails = membres.filter((m) => m.ok === true).map((m) => String(m.email || "")).filter(Boolean);
    } else if (targetMode === "unpaid") {
      recipientEmails = membres.filter((m) => m.ok !== true).map((m) => String(m.email || "")).filter(Boolean);
    } else if (targetMode === "news") {
      recipientEmails = membres.filter((m) => m.ok === true && m.newsOptIn !== false).map((m) => String(m.email || "")).filter(Boolean);
    } else if (targetMode === "custom") {
      recipientEmails = customEmails
        .map((e) => String(e || "").toLowerCase().trim())
        .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
    } else {
      return json({ ok: false, reason: "Mode de destinataires invalide." }, 400);
    }

    // Ajouter les emails externes (validés côté client mais on revérifie)
    const validExtraEmails = extraEmails
      .map((e) => String(e || "").toLowerCase().trim())
      .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e));
    recipientEmails = [...recipientEmails, ...validExtraEmails];

    // Dédoublonner
    recipientEmails = Array.from(new Set(recipientEmails.map((e) => e.toLowerCase().trim()))).filter(Boolean);

    if (recipientEmails.length === 0) {
      return json({ ok: false, reason: "Aucun destinataire correspondant." });
    }

    // 🔒 Validation des pièces jointes (taille totale max ~25 Mo en base64)
    let totalAttachmentSize = 0;
    for (const att of attachments) {
      if (!att.filename || !att.content) continue;
      totalAttachmentSize += att.content.length;
    }
    if (totalAttachmentSize > 35_000_000) {
      return json({ ok: false, reason: "Pièces jointes trop volumineuses (25 Mo max au total)." }, 413);
    }

    // Construction du payload email (avec attachments si présents)
    const emailAttachments = attachments
      .filter((a) => a.filename && a.content)
      .map((a) => ({
        filename: String(a.filename).slice(0, 200).replace(/[^a-zA-Z0-9._-]/g, "_"),
        content: String(a.content), // déjà en base64
      }));

    // Map email → prénom pour personnalisation (uniquement pour les adhérents trouvés en base)
    const emailToPrenom = new Map<string, string>();
    for (const m of membres) {
      const e = String(m.email || "").toLowerCase().trim();
      if (e) emailToPrenom.set(e, extractFirstName(String(m.nom || "")));
    }

    // 📧 Envoi INDIVIDUEL personnalisé (1 email par destinataire)
    let totalSent = 0;
    const errors: string[] = [];
    for (const recipientEmail of recipientEmails) {
      const prenomAdmin = emailToPrenom.get(recipientEmail.toLowerCase()) || "";
      // 🚫 On n'ajoute plus de "Bonjour [Prénom]" automatique ni de signature auto :
      // l'admin écrit le mail complet (introduction + corps + signature) lui-même
      // pour éviter les doublons quand l'admin met déjà Bonjour / Bureau du SACCB.
      void prenomAdmin; // (variable conservée pour usage futur éventuel)
      // Plain text = juste le corps écrit par l'admin + footer minimal (mention asso)
      // 🔕 Envoi à un groupe : ligne « se désabonner » en bas (pas dans un mail écrit à quelques personnes choisies)
      const pied = targetMode !== "custom" && emailToPrenom.has(recipientEmail) ? piedNouvelles("vous") : null;
      const plainTextA = `${texteDepuisHtml(htmlBody.replace(/\r?\n/g, "<br>"))}\n\n--\nSACCB - Sainte-Adresse Club Compétition Badminton\ncontact@saccb.fr · saccb.fr${pied?.texte ?? ""}`;
      const sendRes = await sendBrevo(brevoKey, {
          from: "SACCB <contact@saccb.fr>",
          to: [recipientEmail],
          subject: finalSubject,
          text: plainTextA,
          html: `
            <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
              <div style="background: ${vc.headerBg}; padding: 24px; border-radius: 12px 12px 0 0; display: flex; align-items: center;">
                <img src="https://saccb.fr/logo.png" alt="SACCB" width="56" height="56" style="background: white; border-radius: 12px; padding: 4px; display: block; margin-right: 16px;" />
                <div>
                  <h1 style="color: white; margin: 0; font-size: 24px;">SACCB</h1>
                  <p style="color: rgba(255,255,255,0.7); margin: 4px 0 0;">Sainte-Adresse Club Compétition Badminton</p>
                </div>
              </div>
              <div style="background: #f8fafc; padding: 24px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0;">
                ${vc.badge || ""}
                <!-- Corps du mail tel qu'écrit par l'admin (préserve les retours à la ligne) -->
                <div style="color: #1f2937; line-height: 1.6; white-space: pre-wrap; font-size: 15px;">${htmlBody}</div>
                <!-- Footer minimaliste avec logo : identifie clairement l'expéditeur -->
                <table cellpadding="0" cellspacing="0" border="0" style="margin-top: 24px; padding-top: 14px; border-top: 1px solid #e2e8f0; width: 100%;">
                  <tr>
                    <td style="vertical-align: middle; padding-right: 12px; width: 44px;">
                      <img src="https://saccb.fr/logo.png" alt="SACCB" width="44" height="44" style="display: block; border-radius: 8px;" />
                    </td>
                    <td style="vertical-align: middle;">
                      <p style="margin: 0; color: #1e3a5f; font-weight: 700; font-size: 13px;">SACCB</p>
                      <p style="margin: 0; color: #64748b; font-size: 11px;">Sainte-Adresse Club Compétition Badminton</p>
                      <p style="margin: 4px 0 0; color: #94a3b8; font-size: 11px;"><a href="mailto:contact@saccb.fr" style="color: #1e3a5f; text-decoration: none;">contact@saccb.fr</a> · <a href="https://saccb.fr" style="color: #1e3a5f; text-decoration: none;">saccb.fr</a></p>
                    </td>
                  </tr>
                </table>
                ${pied?.html ?? ""}
              </div>
            </div>
          `,
          ...(emailAttachments.length > 0 ? { attachments: emailAttachments } : {}),
        });
      if (!sendRes.ok) {
        const t = await sendRes.text().catch(() => "");
        errors.push(`${recipientEmail}: ${sendRes.status} ${t.slice(0, 100)}`);
      } else {
        totalSent++;
      }
      await sleep(EMAIL_THROTTLE_MS);
    }

    if (errors.length > 0 && totalSent === 0) {
      return json({ ok: false, reason: "Aucun email envoyé. Erreurs : " + errors.join(" | ") });
    }

    // Enregistrer dans l'historique
    try {
      const adminEmailUsed = String(body.adminEmail || body.email || "").toLowerCase().trim();
      const emailHistory = (d.emailHistory || []) as Record<string, unknown>[];
      emailHistory.push({
        id: Date.now().toString(),
        date: new Date().toISOString(),
        subject: finalSubject,
        body: htmlBody.slice(0, 5000), // limite à 5000 chars pour pas exploser la DB
        recipientCount: recipientEmails.length,
        recipientsPreview: recipientEmails.slice(0, 3),
        targetMode,
        sentBy: adminEmailUsed,
        attachmentNames: emailAttachments.map((a) => a.filename),
        status: errors.length > 0 ? "partial" : "sent",
        sentCount: totalSent,
        totalCount: recipientEmails.length,
        variant, // 🎨 style visuel (urgent, annonce, etc.)
        type: "manual", // 👤 envoyé manuellement par un admin (vs automatique)
      });
      // Garder uniquement les 100 derniers (anti-explosion DB)
      const trimmed = emailHistory.slice(-100);
      d.emailHistory = trimmed;
      // 📝 Si l'envoi vient d'un brouillon, on le supprime maintenant qu'il a servi
      const consumedDraftId = String(body.draftId || "");
      if (consumedDraftId) {
        d.emailDrafts = ((d.emailDrafts || []) as { id: string }[]).filter((x) => x.id !== consumedDraftId);
      }
      noter(d, `✉️ Mail envoyé : ${finalSubject} (${totalSent} personne${totalSent > 1 ? "s" : ""})`);
      await saveDB(d);
    } catch (e) {
      console.warn("[admin_send_email] Failed to log:", e);
    }

    return json({
      ok: true,
      sent: totalSent,
      total: recipientEmails.length,
      errors: errors.length > 0 ? errors : undefined,
    });
  }

  // ─── ACTION: Supprimer une entrée de l'historique d'emails ───
  if (action === "delete_email_log") {
    const logId = String(body.logId || "");
    if (!logId) return json({ ok: false, reason: "logId manquant." }, 400);

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;

    // 🔒 SÉCURITÉ : Auth admin obligatoire
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;

    const emailHistory = (d.emailHistory || []) as Record<string, unknown>[];
    const filtered = emailHistory.filter((l) => l.id !== logId);
    if (filtered.length === emailHistory.length) {
      return json({ ok: false, reason: "Entrée introuvable." });
    }
    d.emailHistory = filtered;
    const { error: saveErr } = await saveDB(d);
    if (saveErr) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    return json({ ok: true });
  }

  // ─── ACTION: Vider tout l'historique d'emails ───
  if (action === "clear_email_history") {
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;

    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;

    d.emailHistory = [];
    const { error: saveErr } = await saveDB(d);
    if (saveErr) return json({ ok: false, reason: "Erreur sauvegarde." }, 500);
    return json({ ok: true });
  }

  // ─── ACTION: Notifier les adhérents qu'un nouveau sondage est disponible ───
  if (action === "notify_new_poll") {
    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (!brevoKey) return json({ ok: false, reason: "Service email non configuré." });

    const pollId = String(body.pollId || "");
    if (!pollId) return json({ ok: false, reason: "pollId manquant." }, 400);

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;

    // 🔒 Auth admin obligatoire
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;

    // Trouver le sondage
    const polls = (d.polls || []) as Record<string, unknown>[];
    const poll = polls.find((p) => p.id === pollId);
    if (!poll) return json({ ok: false, reason: "Sondage introuvable." });

    const membres = (d.membres || []) as Record<string, unknown>[];
    const recipients = membres
      .filter((m) => m.ok === true && m.newsOptIn !== false)
      .map((m) => ({ email: String(m.email || ""), prenom: extractFirstName(String(m.nom || "")) }))
      .filter((r) => r.email);

    if (recipients.length === 0) return json({ ok: false, reason: "Aucun adhérent à notifier." });

    let sentCount = 0;
    const errors: string[] = [];
    const pollQuestion = String(poll.question || "Sondage");
    const optionsList = ((poll.options as string[]) || []).slice(0, 5).map((o) => `• ${o}`).join("\n");

    for (const recipient of recipients) {
      const greeting = recipient.prenom ? `Bonjour ${escapeHtml(recipient.prenom)},` : "Bonjour,";
      const greetingText = recipient.prenom ? `Bonjour ${recipient.prenom},` : "Bonjour,";
      const subject = recipient.prenom
        ? `${recipient.prenom}, ton avis sur « ${pollQuestion} »`
        : `Ton avis sur « ${pollQuestion} »`;
      const plainText = `${greetingText}\n\nLe bureau aimerait avoir ton avis sur cette question :\n\n« ${pollQuestion} »\n${optionsList}\n\nTu peux y répondre en te connectant à ton espace adhérent : https://saccb.fr/?member=1\n\nMerci pour ton retour,\nLe bureau du SACCB${piedNouvelles("tu").texte}`;

      // 📨 Design "mail perso" sobre pour éviter le classement en Promotions
      const optionsHtml = ((poll.options as string[]) || []).slice(0, 5).map((o) => `<p style="margin: 2px 0; padding-left: 18px;">— ${escapeHtml(o)}</p>`).join("");
      const sendRes = await sendBrevo(brevoKey, {
          from: "SACCB <contact@saccb.fr>",
          to: [recipient.email],
          subject,
          text: plainText,
          html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0; padding: 16px; color: #1f2937; line-height: 1.6; font-size: 15px;">
            <p style="margin: 0 0 14px;">${greeting}</p>
            <p style="margin: 0 0 14px;">Le bureau aimerait avoir ton avis sur cette question :</p>
            <p style="margin: 0 0 6px; font-weight: 600;">« ${escapeHtml(pollQuestion)} »</p>
            ${optionsHtml}
            <p style="margin: 14px 0;">Tu peux y répondre en te connectant à ton espace adhérent sur <a href="https://saccb.fr/?member=1" style="color: #1f2937;">saccb.fr</a>.</p>
            <p style="margin: 14px 0 0;">Merci pour ton retour,<br/>Le bureau du SACCB</p>
            <table cellpadding="0" cellspacing="0" border="0" style="margin-top: 22px; padding-top: 14px; border-top: 1px solid #e2e8f0; width: 100%;">
              <tr>
                <td style="vertical-align: middle; padding-right: 12px; width: 44px;">
                  <img src="https://saccb.fr/logo.png" alt="SACCB" width="44" height="44" style="display: block; border-radius: 8px;" />
                </td>
                <td style="vertical-align: middle;">
                  <p style="margin: 0; color: #1e3a5f; font-weight: 700; font-size: 13px;">SACCB</p>
                  <p style="margin: 0; color: #64748b; font-size: 11px;">Sainte-Adresse Club Compétition Badminton</p>
                  <p style="margin: 4px 0 0; color: #94a3b8; font-size: 11px;"><a href="mailto:contact@saccb.fr" style="color: #1e3a5f; text-decoration: none;">contact@saccb.fr</a> · <a href="https://saccb.fr" style="color: #1e3a5f; text-decoration: none;">saccb.fr</a></p>
                </td>
              </tr>
            </table>
            ${piedNouvelles("tu").html}
          </div>`,
        });
      if (sendRes.ok) sentCount++;
      else errors.push(`${recipient.email}: ${sendRes.status}`);
      await sleep(EMAIL_THROTTLE_MS);
    }

    if (sentCount === 0) return json({ ok: false, reason: "Aucun email envoyé. " + errors.slice(0, 3).join(" | ") });
    await mailAuJournal({
      type: "poll_notification",
      subject: `Nouveau sondage : ${pollQuestion}`,
      body: `Notification d'un nouveau sondage envoyée aux adhérents (payés + news)`,
      recipients: recipients.map((r) => r.email),
      sentBy: String(body.adminEmail || "").toLowerCase().trim() || "admin",
      status: sentCount < recipients.length ? "partial" : "sent",
      sentCount,
    });
    return json({ ok: true, sent: sentCount, total: recipients.length });
  }

  // ─── ACTION: Notifier les adhérents que la section Sondages & AG est ouverte ───
  if (action === "notify_engagement_open") {
    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (!brevoKey) return json({ ok: false, reason: "Service email non configuré." });

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;

    // 🔒 Auth admin obligatoire
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;

    const includePolls = body.includePolls === true;
    const includeAG = body.includeAG === true;
    const includeReports = body.includeReports === true;
    if (!includePolls && !includeAG && !includeReports) {
      return json({ ok: false, reason: "Au moins une section (sondages, AG ou comptes-rendus) doit être incluse." }, 400);
    }

    const membres = (d.membres || []) as Record<string, unknown>[];
    const recipients = membres
      .filter((m) => m.ok === true && m.newsOptIn !== false)
      .map((m) => ({ email: String(m.email || ""), prenom: extractFirstName(String(m.nom || "")) }))
      .filter((r) => r.email);

    if (recipients.length === 0) return json({ ok: false, reason: "Aucun adhérent à notifier." });

    // Construction du contenu selon ce qui est ouvert
    const parts: string[] = [];
    if (includePolls) parts.push("sondages");
    if (includeAG) parts.push("préparation AG");
    if (includeReports) parts.push("comptes-rendus");
    const topic =
      parts.length === 3
        ? "Sondages, AG et comptes-rendus"
        : parts.length === 2
        ? parts.map((p) => p[0].toUpperCase() + p.slice(1)).join(" + ")
        : includePolls
        ? "Sondages en cours"
        : includeAG
        ? "Préparation de l'assemblée générale"
        : "Comptes-rendus de réunion";
    const topicEmail =
      includePolls && includeAG && includeReports
        ? "consulter les sondages en cours, préparer la prochaine assemblée générale et lire les derniers comptes-rendus"
        : includePolls && includeAG
        ? "préparer ensemble la prochaine assemblée générale et participer aux sondages en cours"
        : includePolls && includeReports
        ? "participer aux sondages en cours et consulter les derniers comptes-rendus"
        : includeAG && includeReports
        ? "préparer la prochaine assemblée générale et consulter les derniers comptes-rendus"
        : includePolls
        ? "donner ton avis sur les sondages en cours"
        : includeAG
        ? "préparer ensemble la prochaine assemblée générale en posant tes questions et en partageant tes idées"
        : "consulter les comptes-rendus des dernières réunions";

    // Bloc procuration : ajoute uniquement si l'AG est concernee
    const procurationBlockHtml = includeAG ? `
                <div style="margin-top: 22px; padding: 16px; background: #fef3c7; border: 1px solid #fde68a; border-radius: 8px;">
                  <p style="margin: 0 0 10px; color: #92400e; font-weight: 600; font-size: 14px;">📝 Pas disponible le jour de l'AG&nbsp;?</p>
                  <p style="margin: 0 0 12px; color: #92400e; font-size: 13px;">Tu peux générer ta <strong>procuration</strong> directement depuis ton espace adhérent pour te faire représenter par un autre adhérent.</p>
                  <a href="https://saccb.fr/?member=1&procuration=1" style="display: inline-block; background: #b45309; color: white; padding: 10px 20px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 13px;">
                    📝 Générer ma procuration →
                  </a>
                </div>` : "";
    const procurationBlockText = includeAG
      ? `\n\nPas disponible le jour de l'AG ?\nGénère ta procuration en 1 clic depuis ton espace adhérent : https://saccb.fr/?member=1&procuration=1`
      : "";

    let sentCount = 0;
    const errors: string[] = [];
    for (const recipient of recipients) {
      const greeting = recipient.prenom ? `Bonjour ${escapeHtml(recipient.prenom)},` : "Bonjour,";
      const greetingText = recipient.prenom ? `Bonjour ${recipient.prenom},` : "Bonjour,";
      const subject = recipient.prenom
        ? `${recipient.prenom}, ${topic.toLowerCase().replace(/\bag\b/, "AG")} au SACCB`
        : `${topic} au SACCB`;
      // 🎯 Phrase d'incitation adaptée : si SEULEMENT comptes-rendus (lecture seule),
      // on ne dit pas "donne ton avis" car il n'y a rien à voter / commenter.
      const onlyReports = includeReports && !includePolls && !includeAG;
      const callToAction = onlyReports
        ? "Bonne lecture !"
        : "C'est l'occasion de donner ton avis et de contribuer à la vie de l'association.";

      const plainText = `${greetingText}\n\nPetit message pour t'informer qu'une nouvelle section est ouverte sur le site : tu peux maintenant ${topicEmail}.\n\n${callToAction} Tu peux y accéder en te connectant à ton espace adhérent : https://saccb.fr/?member=1${procurationBlockText}\n\nÀ bientôt,\nLe bureau du SACCB${piedNouvelles("tu").texte}`;

      // 📨 Design "mail perso" sobre + logo SACCB en signature
      const sendRes = await sendBrevo(brevoKey, {
          from: "SACCB <contact@saccb.fr>",
          to: [recipient.email],
          subject,
          text: plainText,
          html: `<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0; padding: 16px; color: #1f2937; line-height: 1.6; font-size: 15px;">
            <p style="margin: 0 0 14px;">${greeting}</p>
            <p style="margin: 0 0 14px;">Petit message pour t'informer qu'une nouvelle section est ouverte sur le site : tu peux maintenant ${topicEmail}.</p>
            <p style="margin: 0 0 14px;">${callToAction} Tu peux y accéder en te connectant à ton espace adhérent sur <a href="https://saccb.fr/?member=1" style="color: #1f2937;">saccb.fr</a>.</p>
            ${procurationBlockHtml}
            <p style="margin: 14px 0 0;">À bientôt,<br/>Le bureau du SACCB</p>
            <table cellpadding="0" cellspacing="0" border="0" style="margin-top: 22px; padding-top: 14px; border-top: 1px solid #e2e8f0; width: 100%;">
              <tr>
                <td style="vertical-align: middle; padding-right: 12px; width: 44px;">
                  <img src="https://saccb.fr/logo.png" alt="SACCB" width="44" height="44" style="display: block; border-radius: 8px;" />
                </td>
                <td style="vertical-align: middle;">
                  <p style="margin: 0; color: #1e3a5f; font-weight: 700; font-size: 13px;">SACCB</p>
                  <p style="margin: 0; color: #64748b; font-size: 11px;">Sainte-Adresse Club Compétition Badminton</p>
                  <p style="margin: 4px 0 0; color: #94a3b8; font-size: 11px;"><a href="mailto:contact@saccb.fr" style="color: #1e3a5f; text-decoration: none;">contact@saccb.fr</a> · <a href="https://saccb.fr" style="color: #1e3a5f; text-decoration: none;">saccb.fr</a></p>
                </td>
              </tr>
            </table>
            ${piedNouvelles("tu").html}
          </div>`,
        });
      if (sendRes.ok) sentCount++;
      else errors.push(`${recipient.email}: ${sendRes.status}`);
      await sleep(EMAIL_THROTTLE_MS);
    }

    if (sentCount === 0) {
      return json({ ok: false, reason: "Aucun email envoyé. " + errors.slice(0, 3).join(" | ") });
    }
    await mailAuJournal({
      type: "engagement_notification",
      subject: `${topic} au SACCB`,
      body: `Notification "engagement ouvert" (${parts.join(" + ")}) envoyée aux adhérents`,
      recipients: recipients.map((r) => r.email),
      sentBy: String(body.adminEmail || "").toLowerCase().trim() || "admin",
      status: sentCount < recipients.length ? "partial" : "sent",
      sentCount,
    });
    return json({ ok: true, sent: sentCount, total: recipients.length });
  }

  // ─── ACTION: Envoyer un compte-rendu specifique a tous les adherents — AUTH ADMIN ───
  if (action === "send_report_to_members") {
    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (!brevoKey) return json({ ok: false, reason: "Service email non configuré." });

    const reportId = String(body.reportId || "");
    if (!reportId) return json({ ok: false, reason: "reportId manquant." }, 400);

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;

    // 🔒 Auth admin
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;

    const reports = (d.reunionReports || []) as Record<string, unknown>[];
    const report = reports.find((r) => r.id === reportId);
    if (!report) return json({ ok: false, reason: "Compte-rendu introuvable." });

    const membres = (d.membres || []) as Record<string, unknown>[];
    const recipients = membres
      .filter((m) => m.ok === true && m.newsOptIn !== false)
      .map((m) => ({ email: String(m.email || ""), prenom: extractFirstName(String(m.nom || "")) }))
      .filter((r) => r.email);

    if (recipients.length === 0) return json({ ok: false, reason: "Aucun adhérent à notifier." });

    const reportTitle = String(report.title || "Compte-rendu");
    const reportDate = String(report.date || "");
    const reportDateFormatted = reportDate
      ? dateFr(new Date(reportDate))
      : "";
    const reportContent = String(report.content || "").trim();
    const reportPdfUrl = String(report.pdfUrl || "");
    const reportPdfName = String(report.pdfName || "");
    // Aperçu du texte (premiers 500 caracteres)
    const contentPreview = reportContent.length > 0
      ? reportContent.length > 500
        ? reportContent.slice(0, 500) + "..."
        : reportContent
      : "";

    const pdfBlockHtml = reportPdfUrl
      ? `<div style="margin-top: 18px; padding: 14px; background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px;">
          <p style="margin: 0 0 10px; color: #1e3a5f; font-size: 13px;">📎 Le compte-rendu complet est disponible en PDF&nbsp;:</p>
          <a href="${escapeHtml(reportPdfUrl)}" style="display: inline-block; background: #1e3a5f; color: white; padding: 10px 20px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 13px;">
            📄 Télécharger le PDF${reportPdfName ? ` (${escapeHtml(reportPdfName)})` : ""}
          </a>
        </div>`
      : "";

    let sentCount = 0;
    const errors: string[] = [];
    for (const recipient of recipients) {
      const greeting = recipient.prenom ? `Bonjour ${escapeHtml(recipient.prenom)},` : "Bonjour,";
      const greetingText = recipient.prenom ? `Bonjour ${recipient.prenom},` : "Bonjour,";
      const subject = recipient.prenom
        ? `${recipient.prenom}, compte-rendu : ${reportTitle}`
        : `Compte-rendu : ${reportTitle}`;
      const plainText = `${greetingText}\n\nLe bureau de l'association met à votre disposition le compte-rendu suivant :\n\n${reportTitle}${reportDateFormatted ? ` — ${reportDateFormatted}` : ""}\n\n${contentPreview || "(voir PDF joint)"}${reportPdfUrl ? `\n\nPDF complet : ${reportPdfUrl}` : ""}\n\nVous pouvez aussi retrouver ce compte-rendu et les précédents dans la section Comptes-rendus du site : https://saccb.fr/#engagement\n\n--\nSACCB - Sainte-Adresse Club Compétition Badminton\ncontact@saccb.fr · saccb.fr${piedNouvelles("vous").texte}`;

      const sendRes = await sendBrevo(brevoKey, {
        from: "SACCB <contact@saccb.fr>",
        to: [recipient.email],
        subject,
        text: plainText,
        html: `
          <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
            <div style="background: #1e3a5f; padding: 24px; border-radius: 12px 12px 0 0;">
              <h1 style="color: white; margin: 0; font-size: 22px;">SACCB</h1>
              <p style="color: rgba(255,255,255,0.7); margin: 4px 0 0; font-size: 13px;">Compte-rendu de réunion</p>
            </div>
            <div style="background: #f8fafc; padding: 24px; border-radius: 0 0 12px 12px; border: 1px solid #e2e8f0;">
              <p style="color: #475569; margin: 0 0 16px;">${greeting}</p>
              <h2 style="color: #1e3a5f; margin-top: 0; font-size: 20px;">📋 ${escapeHtml(reportTitle)}</h2>
              ${reportDateFormatted ? `<p style="color: #64748b; font-size: 13px; margin: 0 0 16px;">Réunion du ${reportDateFormatted}</p>` : ""}
              ${contentPreview ? `<div style="white-space: pre-wrap; color: #334155; line-height: 1.6; padding: 16px; background: white; border: 1px solid #e2e8f0; border-radius: 8px;">${escapeHtml(contentPreview)}</div>` : ""}
              ${pdfBlockHtml}
              <p style="color: #64748b; font-size: 12px; margin-top: 18px;">
                Vous pouvez aussi consulter ce compte-rendu et les précédents dans la section "Comptes-rendus" du site.
              </p>
              <a href="https://saccb.fr/#engagement" style="display: inline-block; margin-top: 8px; color: #1e3a5f; text-decoration: underline; font-size: 13px;">
                Voir tous les comptes-rendus →
              </a>
              <table cellpadding="0" cellspacing="0" border="0" style="margin-top: 24px; border-top: 1px solid #e2e8f0; padding-top: 14px; width: 100%;">
                <tr><td>
                  <p style="margin: 0; color: #1e3a5f; font-size: 13px; font-weight: 600;">Bonne lecture !</p>
                  <p style="margin: 4px 0 0; color: #64748b; font-size: 12px;">Le bureau du SACCB 🏸</p>
                </td></tr>
              </table>
              ${piedNouvelles("vous").html}
            </div>
          </div>
        `,
      });
      if (sendRes.ok) sentCount++;
      else errors.push(`${recipient.email}: ${sendRes.status}`);
      await sleep(EMAIL_THROTTLE_MS);
    }

    if (sentCount === 0) {
      return json({ ok: false, reason: "Aucun email envoyé. " + errors.slice(0, 3).join(" | ") });
    }
    await mailAuJournal({
      type: "report_sent",
      subject: `Compte-rendu : ${reportTitle}`,
      body: `Envoi du compte-rendu "${reportTitle}" du ${reportDateFormatted} aux adhérents${reportPdfUrl ? " (avec PDF joint)" : ""}`,
      recipients: recipients.map((r) => r.email),
      sentBy: String(body.adminEmail || "").toLowerCase().trim() || "admin",
      status: sentCount < recipients.length ? "partial" : "sent",
      sentCount,
    });
    return json({ ok: true, sent: sentCount, total: recipients.length });
  }

  // ─── ACTION: Envoyer la sauvegarde complète par email — AUTH ADMIN REQUISE ───
  if (action === "send_backup_email") {
    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (!brevoKey) return json({ ok: false, reason: "Service email non configure." });

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;
    const authError = await checkAdminAuth({ ...body, __ip: ip }, d);
    if (authError) return authError;

    // Determiner l'email de destination
    const backupConfig = d.backupEmailConfig as Record<string, unknown> | undefined;
    const destEmail = (backupConfig?.email as string) || String(body.adminEmail || "").toLowerCase().trim();
    if (!destEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(destEmail)) {
      return json({ ok: false, reason: "Email de destination invalide. Configurez-le dans les parametres de sauvegarde." });
    }

    const sendRes = await envoyerSauvegardeMail(brevoKey, d, destEmail, {
      fichier: "saccb_backup", sujet: `Sauvegarde SACCB — ${dateFr(new Date())}`, titre: "Sauvegarde SACCB",
      intro: `Voici la sauvegarde de la base du site au <strong>${dateFr(new Date())}</strong>.`, note: NOTE_RESTAURER,
    });

    if (!sendRes.ok) {
      const errText = await sendRes.text().catch(() => "");
      return json({ ok: false, reason: `Erreur d'envoi email (${sendRes.status}): ${errText.slice(0, 200)}` });
    }

    // Mettre a jour lastSentAt
    const updatedConfig = {
      ...(backupConfig || {}),
      lastSentAt: new Date().toISOString(),
    };
    d.backupEmailConfig = updatedConfig;
    noter(d, `💾 Sauvegarde de la base envoyée par mail à ${destEmail}`);
    await saveDB(d);

    return json({ ok: true });
  }

  // ─── ACTION: Backup email automatique (appele par cron/keepalive) ───
  if (action === "check_backup_email") {
    // 🔒 Tâche planifiée uniquement (envoie une copie complète de la base par mail)
    const cronOk = Deno.env.get("CRON_SECRET");
    if (!cronOk || !constantTimeEqual(String(body.secret || ""), cronOk)) return json({ ok: false, reason: "Non autorisé." }, 401);
    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;

    const pc = await surveillerSauvegardePC(d, () => saveDB(d), typeof body.heure === "number" ? body.heure : heureParis());

    const backupConfig = d.backupEmailConfig as Record<string, unknown> | undefined;
    if (!backupConfig || backupConfig.enabled !== true || !backupConfig.email) {
      return json({ ok: true, pc, mensuelle: "non activée" });
    }

    // Verifier si le dernier envoi date de plus de 30 jours
    const lastSent = backupConfig.lastSentAt ? new Date(String(backupConfig.lastSentAt)).getTime() : 0;
    const daysSinceLast = (Date.now() - lastSent) / (1000 * 60 * 60 * 24);
    if (daysSinceLast < 28) {
      return json({ ok: true, pc, mensuelle: `dernier envoi il y a ${Math.floor(daysSinceLast)} jours` });
    }

    // Declencher l'envoi (meme logique que send_backup_email mais sans auth)
    const brevoKey = Deno.env.get("BREVO_API_KEY");
    if (!brevoKey) return json({ ok: false, reason: "Service email non configure." });

    const sendRes = await envoyerSauvegardeMail(brevoKey, d, String(backupConfig.email), {
      fichier: "saccb_auto_backup", sujet: `[Auto] Sauvegarde SACCB — ${dateFr(new Date())}`, titre: "Sauvegarde automatique SACCB",
      intro: `Sauvegarde mensuelle automatique du <strong>${dateFr(new Date())}</strong>.`,
      note: `${NOTE_RESTAURER} Ce mail part tout seul chaque mois ; il se désactive au même endroit.`,
    });

    if (!sendRes.ok) return json({ ok: false, reason: "Erreur d'envoi." });

    d.backupEmailConfig = { ...backupConfig, lastSentAt: new Date().toISOString() };
    await saveDB(d);

    return json({ ok: true, pc, mensuelle: "envoyée" });
  }

  // ─── ACTION: Toggle mode présentation (code secret via env var) ───
  if (action === "toggle_presentation") {
    const rawSecret = String(body.secret || "").trim();
    const isRemove = rawSecret.endsWith(":remove");
    const isRestore = rawSecret.endsWith(":restore");
    const secret = rawSecret.replace(/:(remove|restore)$/, "");
    const expected = Deno.env.get("PRESENTATION_SECRET");
    if (!expected) return json({ ok: false, reason: "Code secret non configure sur le serveur." });
    if (isLoginRateLimited(ip)) return json({ ok: false, reason: "Trop de tentatives. Réessayez dans 15 minutes." }, 429); // 🔒 anti-devinette
    if (!constantTimeEqual(secret, String(expected))) return json({ ok: false, reason: "Code incorrect." });

    const { data, error } = await loadDB();
    if (error || !data) return json({ ok: false, reason: "Erreur serveur." }, 500);
    const d = data.data as Record<string, unknown>;

    if (isRemove) {
      // Suppression définitive : désactiver + marquer comme supprimé
      d.presentationMode = false;
      d.presentationModeRemoved = true;
      await saveDB(d);
      return json({ ok: true, presentationMode: false, removed: true });
    }

    if (isRestore) {
      // Restaurer le bouton présentation (annuler le :remove)
      d.presentationModeRemoved = false;
      await saveDB(d);
      return json({ ok: true, restored: true });
    }

    const currentMode = d.presentationMode === true;
    d.presentationMode = !currentMode;

    await saveDB(d);

    return json({ ok: true, presentationMode: !currentMode });
  }

  return json({ error: "Action inconnue" }, 400);
}

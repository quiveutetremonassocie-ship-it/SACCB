// 🎯 Toucher une notification mène au bon endroit de l'admin, même s'il faut se connecter avant (fausses données, rien ne part).
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { RACINE, compiler } from "./outils/compiler.mjs";
import { demarrer, appeler, avancerHorloge, etat } from "./outils/fauxServeur.mjs";
import { ADMIN, baseDeTest, jourParis } from "./outils/donnees.mjs";
import { fauxTelephone, lireMessage } from "./outils/fauxTelephone.mjs";

const lire = (f) => fs.readFileSync(path.join(RACINE, f), "utf8").replace(/\r\n/g, "\n");
const SW = lire("public/sw.js"), SERVEUR = lire("supabase/functions/public-api/index.ts"), PANNEAU = lire("src/components/admin/AdminPanel.tsx");
const ADMINS = fs.readdirSync(path.join(RACINE, "src/components/admin")).map((f) => lire(`src/components/admin/${f}`)).join("\n");
const D = await import(compiler("src/lib/destinationAdmin.ts", "destination-admin.mjs"));
const PROPRIO = "gabin.binay@gmail.com";
const MARIE = { email: "marie.secrete@exemple.fr", code: "CodeMarieXy", membreId: "m-marie" };

// ─── Faux téléphone : la boîte du « post-it », les fenêtres ouvertes ───
let boite, rangement;
beforeEach(() => {
  boite = null; rangement = {};
  globalThis.localStorage = { getItem: (k) => rangement[k] ?? null, setItem: (k, v) => { rangement[k] = String(v); }, removeItem: (k) => { delete rangement[k]; } };
  const caches = {
    has: async () => boite !== null,
    open: async (nom) => {
      assert.equal(nom, D.CACHE_ALERTE);
      boite ??= new Map();
      return { put: async (k, r) => { boite.set(k, await r.text()); }, match: async (k) => (boite.has(k) ? new Response(boite.get(k)) : undefined), delete: async (k) => boite.delete(k) };
    },
  };
  globalThis.caches = caches;
  globalThis.window = { caches };
  if (!("serviceWorker" in globalThis.navigator)) Object.defineProperty(globalThis.navigator, "serviceWorker", { value: {}, configurable: true });
});

/** Touche une notification : renvoie ce que le téléphone a fait */
async function toucher(url, fenetres = [], { openWindow = async () => {} } = {}) {
  const ecoute = {}, faits = [];
  const f = fenetres.map((x) => ({ focused: false, visibilityState: "hidden", ...x, postMessage: (m) => faits.push(["message", x.url, m.type]), focus: async () => { if (x.refuse) throw new Error("refusé"); faits.push(["devant", x.url]); } }));
  const self = { addEventListener: (n, fn) => { ecoute[n] = fn; }, caches: globalThis.caches, clients: { matchAll: async () => f, openWindow: async (u) => { faits.push(["ouvre", u]); await openWindow(u); } }, registration: {}, navigator: {} };
  vm.runInNewContext(SW, { self, URL, Response, Date, JSON, String, Promise });
  let fin;
  ecoute.notificationclick({ notification: { close: () => faits.push(["fermée"]), data: url === undefined ? undefined : { url } }, waitUntil: (p) => { fin = p; } });
  await fin;
  return faits.filter((x) => x[0] !== "fermée");
}
const LIEN = "/admin/#aller=admin-membres&id=m-marie";

test("rien d'ouvert : le lien direct s'ouvre, et le post-it attend la page au cas où le téléphone ouvrirait l'accueil", async () => {
  assert.deepEqual(await toucher(LIEN), [["ouvre", LIEN]]);
  const lu = await D.prendrePostIt();
  assert.equal(lu, LIEN);
  assert.deepEqual(D.lireLien(lu), { page: "admin-membres", id: "m-marie" });
  assert.equal(await D.prendrePostIt(), null, "lu une seule fois");
});

test("admin déjà ouvert : on y va sans recharger (sinon il faudrait se reconnecter), dans la fenêtre affichée", async () => {
  const A = "https://saccb.fr/admin/", B = "https://saccb.fr/admin/#b";
  assert.deepEqual(await toucher(LIEN, [{ url: "https://saccb.fr/" }, { url: A }, { url: B, visibilityState: "visible" }]), [["message", B, "saccb-aller"], ["devant", B]]);
  assert.equal(await D.prendrePostIt(), LIEN);
});

test("iPhone qui refuse de remettre l'appli devant : le lien s'ouvre quand même ; site ouvert ailleurs que dans l'admin : pareil", async () => {
  const A = "https://saccb.fr/admin/";
  assert.deepEqual(await toucher(LIEN, [{ url: A, refuse: true }]), [["message", A, "saccb-aller"], ["ouvre", LIEN]]);
  assert.deepEqual(await toucher(LIEN, [{ url: "https://saccb.fr/faq/" }]), [["ouvre", LIEN]]);
});

test("une notification n'ouvre jamais autre chose que l'admin du club", async () => {
  for (const u of [undefined, "", "https://pirate.exemple/admin/", "//pirate.exemple/admin/", "/administration", "/admin/../autre", "javascript:alert(1)"]) assert.deepEqual(await toucher(u), [["ouvre", "/admin/"]], String(u));
  for (const u of ["/admin/", "/admin/#", "/admin/#aller=", "/admin/#aller=admin-inconnue", "/admin/#aller=constructor", "/admin/#id=3", ""]) assert.equal(D.lireLien(u), null, u);
  assert.deepEqual(D.lireLien("/admin/#aller=admin-membres&id=" + "x".repeat(121)), { page: "admin-membres" }, "identifiant abîmé : la page seule");
});

test("la destination attend 15 minutes (connexion, code reçu par mail), sert une fois, puis s'oublie", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-04T10:00:00Z") });
  const d = { page: "admin-messages", id: "email-1" };
  D.garderDestination(d);
  t.mock.timers.tick(14 * 60_000);
  assert.deepEqual(D.voirDestination(), d, "la page de connexion peut la relire, même rechargée");
  assert.deepEqual(D.prendreDestination(), d);
  assert.equal(D.prendreDestination(), null);
  D.garderDestination(d);
  t.mock.timers.tick(16 * 60_000);
  assert.equal(D.prendreDestination(), null, "trop vieux : tableau de bord, comme d'habitude");
  // Appareil qui refuse de garder quoi que ce soit : la mémoire de la page prend le relais
  globalThis.localStorage = { getItem() { throw new Error("bloqué"); }, setItem() { throw new Error("bloqué"); }, removeItem() { throw new Error("bloqué"); } };
  D.garderDestination(d);
  assert.deepEqual(D.prendreDestination(), d);
  assert.equal(D.prendreDestination(), null);
});

test("post-it trop vieux : la page d'accueil ne le suit pas et l'admin le jette", async () => {
  boite = new Map([[D.ADRESSE_ALERTE, JSON.stringify({ url: LIEN, le: Date.now() - 5 * 60_000 })]]);
  assert.equal(await D.prendrePostIt(60_000), null, "l'accueil ne suit qu'une notification touchée à l'instant");
  assert.equal(await D.prendrePostIt(), LIEN, "l'admin, lui, peut encore s'en servir");
  boite.set(D.ADRESSE_ALERTE, JSON.stringify({ url: LIEN, le: Date.now() - 20 * 60_000 }));
  assert.equal(await D.prendrePostIt(), null);
  assert.equal(boite.size, 0);
});

// ─── Le serveur donne la bonne adresse ───
let tel, recues, serveur;
before(async () => { serveur = await demarrer(); tel = await fauxTelephone("https://fcm.googleapis.com/fcm/send/proprio"); });
function preparer() {
  avancerHorloge(7 * 3_600_000);
  const { endpoint, keys } = tel.abonnement;
  etat.base = { ...baseDeTest(), adminEmails: [ADMIN.email, PROPRIO], agOpen: true, tshirtOpen: true, tshirtPrice: 20 };
  etat.fichiers = { serveur: { "alertes/abonnements.json": new TextEncoder().encode(JSON.stringify([{ email: PROPRIO, endpoint, ...keys, le: "2026-12-09T00:00:00Z" }])) } };
  etat.mailsReussis = true; recues = [];
  etat.externe = async (url, init) => (url.startsWith("https://fcm.googleapis.com/") ? (recues.push(await lireMessage(tel, init)), new Response("", { status: 201 })) : null);
}
/** Où mène la seule notification reçue */
function destination() {
  assert.equal(recues.length, 1, JSON.stringify(recues));
  assert.match(recues[0].url, /^\/admin\/#aller=/);
  assert.ok(!/@|%40/.test(recues[0].url), "jamais d'adresse mail dans le lien");
  const d = D.lireLien(recues[0].url);
  return `${d.page} ${d.id ?? ""}`.trim();
}

test("chaque notification mène à la bonne page et à la bonne ligne", async () => {
  const cas = [
    ["demande d'inscription", { action: "add_membre", conditionsAcceptees: true, nom: "Nina Nouvelle", email: "nina.n@exemple.fr", tel: "0633445566", type: "Adulte", paymentMethod: "online", code: "CodeNina1" }, () => `admin-membres ${etat.base.demandesInscription.at(-1).id}`],
    ["message reçu", { action: "contact", name: "Jean Curieux", email: "jean.curieux@exemple.fr", message: "Bonjour, avez-vous des raquettes à prêter ?" }, () => `admin-messages ${etat.base.contactMessages.at(-1).id}`],
    ["question au bureau", { action: "membre_question_poser", ...MARIE, texte: "Peut-on venir plus tôt ?" }, () => `admin-engagement-questions ${etat.base.questionsBureau.at(-1).id}`],
    ["question FAQ", { action: "faq_ask_question", ...MARIE, question: "Où sont les volants ?" }, () => `admin-faq ${etat.base.faqPending.at(-1).id}`],
    ["question AG", { action: "submit_ag_item", ...MARIE, text: "Quel budget pour les volants ?", type: "question" }, () => `admin-engagement-ag ${etat.base.agItems.at(-1).id}`],
    ["commande de t-shirt", { action: "tshirt_order", ...MARIE, taille: "M", sexe: "H" }, () => `admin-tshirts ${etat.base.tshirtOrders.at(-1).id}`],
    ["coordonnées changées", { action: "member_contact", ...MARIE, newTel: "0699887766" }, () => "admin-membres m-marie"],
    ["inscription à un tournoi", { action: "register_tournoi", ...MARIE, tournoiId: "t1", p1: "Marie Secrète", p2: "Alex Admin" }, () => `admin-inscriptions ${etat.base.inscrits_tournoi.at(-1).id}`],
    ["connexion d'un admin", { action: "verify_membre", email: ADMIN.email, code: ADMIN.code }, () => "admin-journal connexions"],
    ["problème du site", { action: "signaler_probleme", quoi: "rappels", secret: "secret-taches-test" }, () => "admin-journal liste"],
  ];
  for (const [nom, corps, attendu] of cas) {
    preparer();
    etat.base.config_tournois = [{ id: "t1", name: "Tournoi de janvier", date: jourParis(30), type: "Libre", quota: 16 }];
    const r = await appeler(corps);
    assert.equal(r.json?.ok, true, `${nom} : ${r.texte}`);
    await serveur.dernierProbleme;
    await serveur.derniereAlerte;
    assert.equal(destination(), attendu(), nom);
  }
});

// ─── Rien d'oublié ───
test("toutes les pages données par le serveur existent dans l'admin, et toutes les lignes visées aussi", () => {
  const appels = [...SERVEUR.matchAll(/versAdmin\("(admin-[a-z-]+)"(?:, "([a-z]+)")?/g)];
  assert.ok(appels.length >= 35, `${appels.length} destinations`);
  for (const [, page, ligne] of appels) {
    assert.ok(D.lireLien(`/admin/#aller=${page}`), `${page} connue de src/lib/destinationAdmin.ts`);
    assert.ok(PANNEAU.includes(`id: "${page}"`) || PANNEAU.includes(`cible === "${page}"`), `${page} ouverte par AdminPanel`);
    if (ligne) assert.ok([...ADMINS.matchAll(/data-ligne="([^"]+)"/g)].some((m) => m[1].split(" ").includes(ligne)), `ligne « ${ligne} » dans l'admin`);
  }
});

test("aucune notification ne part sans destination", () => {
  const sans = SERVEUR.split("\n").filter((l, i, t) => /\balerter(Proprietaire|Admins)\(/.test(l) && !/function /.test(l) && !/versAdmin\(|options\.vers/.test(l + (t[i + 1] ?? "")));
  assert.deepEqual(sans.map((l) => l.trim().slice(0, 120)), []);
});

test("l'accueil suit le post-it, l'admin garde la destination pendant la connexion, et un texte en cours n'est pas perdu sans prévenir", () => {
  assert.match(lire("src/app/layout.tsx"), /<SuiteNotification \/>/);
  const page = lire("src/app/admin/page.tsx");
  for (const x of ["hashchange", "visibilitychange", '"message"', "garderDestination(d)", "nomDestination(destination)"]) assert.ok(page.includes(x), x);
  assert.match(PANNEAU, /onInput=\{noterSaisie\}/);
  assert.match(PANNEAU, /Tu étais en train d'écrire ici/);
  assert.ok(SW.includes(`"${D.CACHE_ALERTE}"`) && SW.includes(`"${D.ADRESSE_ALERTE}"`), "même boîte des deux côtés");
});

// 🏸 Sondage de la semaine : nouveau tout seul le dimanche à 9 h, dates et heures d'après les horaires du club (fausses données, rien ne part).
import { test, before, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { RACINE } from "./outils/compiler.mjs";
import { demarrer, appeler, etat } from "./outils/fauxServeur.mjs";
import { ADMIN, baseDeTest, chiffrer } from "./outils/donnees.mjs";

const fiche = (p, plus = {}) => ({ id: `m-${p}`, nom: `${p} Essai`, email: `${p.toLowerCase()}@exemple.fr`, code: chiffrer(`Code${p}42`), tel: "0600000000", ok: true, date: "2026-09-02", type: "Adulte", ...plus });
const jetons = {};
/** Tout ce qui suit se passe à cette date (heure de Paris : +01:00 l'hiver, +02:00 l'été) */
const a = async (quand, faire) => { mock.timers.enable({ apis: ["Date"], now: new Date(quand) }); try { return await faire(); } finally { mock.timers.reset(); } };
const LUNDI = "2026-12-28T17:53:00+01:00";
const qui = (p) => ({ email: `${p.toLowerCase()}@exemple.fr`, membreId: `m-${p}`, jeton: jetons[p] });
// (le serveur garde la page des visiteurs 5 secondes en mémoire : on laisse passer 6 secondes)
const visiteur = async () => { mock.timers.tick(6_000); return (await appeler({ action: "fetch_public" })).json.sondageSemaine; };
// Réservé aux personnes connectées : par défaut, on le lit avec Tom (reconnecté si sa session est trop vieille à cette date)
const public_ = async (p = "Tom") => {
  const lire = async () => (await appeler({ action: "fetch_public", ...qui(p) })).json;
  let r = await lire();
  if (r.__vue === "visiteur") { jetons[p] = (await appeler({ action: "verify_membre", email: qui(p).email, code: `Code${p}42` })).json.jeton; r = await lire(); }
  assert.notEqual(r.__vue, "visiteur", `${p} est bien connecté`);
  return r.sondageSemaine;
};
const repondre = async (p, seance, oui = true) => (await appeler({ action: "sondage_repondre", ...qui(p), seance, oui })).json;
const admin = async (op = "voir", plus = {}) => (await appeler({ action: "admin_sondage_semaine", adminEmail: ADMIN.email, adminCode: ADMIN.code, op, ...plus })).json;
const jours = (s) => s?.seances.map((x) => `${x.date} ${x.heure}`);

before(async () => { await demarrer(); });
beforeEach(async () => {
  etat.base = baseDeTest();
  etat.base.membres.push(fiche("Lea"), fiche("Tom"), fiche("Nonpaye", { ok: false }));
  etat.base.sondageSemaine = { actif: true };
  // Connectés huit jours plus tôt : la réponse marche avec la session gardée, sans redonner le mot de passe
  await a("2026-12-20T12:00:00+01:00", async () => { for (const p of ["Lea", "Tom", "Nonpaye"]) jetons[p] = (await appeler({ action: "verify_membre", email: qui(p).email, code: `Code${p}42` })).json.jeton; await visiteur(); }); // (et la page gardée en mémoire n'est plus celle du test d'avant)
  etat.appelsExterieurs = []; etat.externe = null;
});

test("éteint au départ : rien sur le site ; le bureau l'allume et l'éteint, les réponses restent", async () => {
  delete etat.base.sondageSemaine;
  await a(LUNDI, async () => {
    assert.equal(await public_(), null);
    assert.equal((await admin()).actif, false);
    assert.equal((await admin("regler", { actif: true })).actif, true);
    assert.equal((await public_()).seances.length, 3);
    await repondre("Lea", "2026-12-31");
    await admin("regler", { actif: false });
    assert.equal(await public_(), null);
    assert.equal((await repondre("Tom", "2026-12-31")).ok, false, "éteint : on ne répond plus");
    await admin("regler", { actif: true });
    assert.equal((await public_()).seances[1].nb, 1);
  });
  assert.ok(etat.base.adminJournal.some((j) => j.actions.some((x) => x.includes("Sondage de la semaine éteint"))));
  assert.equal(etat.appelsExterieurs.length, 0, "aucun mail");
});

test("la semaine du 28 décembre 2026, comme sur WhatsApp : lundi 28, jeudi 31, samedi 2 janvier", async () => {
  const s = await a(LUNDI, () => public_());
  assert.deepEqual(jours(s), ["2026-12-28 18:30", "2026-12-31 18:30", "2027-01-02 17:30"]);
  assert.match(s.question, /^Des motivés/);
});

test("nouveau sondage le dimanche à 9 h pile, l'été comme l'hiver, et le jour du changement d'heure", async () => {
  for (const [avant, apres, lundi] of [
    ["2027-01-03T08:59:00+01:00", "2027-01-03T09:00:00+01:00", "2027-01-04"],
    ["2027-07-04T08:59:00+02:00", "2027-07-04T09:00:00+02:00", "2027-07-05"],
    ["2027-03-28T08:59:00+02:00", "2027-03-28T09:00:00+02:00", "2027-03-29"], // heure d'été
    ["2027-10-31T08:59:00+01:00", "2027-10-31T09:00:00+01:00", "2027-11-01"], // heure d'hiver
  ]) {
    assert.equal(await a(avant, () => public_()), null, `${avant} : la semaine est finie, les horaires habituels reviennent`);
    assert.equal((await a(apres, () => public_()))?.seances[0].date, lundi, apres);
  }
  // Un an de suite : toujours les trois bons jours, jamais une date en double ni sautée
  const vues = new Set();
  for (let t = Date.parse("2027-01-04T12:00:00Z"); t < Date.parse("2028-01-10T12:00:00Z"); t += 7 * 86_400_000)
    for (const x of (await a(t, () => public_())).seances) { vues.add(x.date); assert.ok([1, 4, 6].includes(new Date(x.date + "T12:00:00Z").getUTCDay())); }
  assert.equal(vues.size, 53 * 3);
});

test("dimanche à 9 h, un adhérent a le nouveau sondage même si rien n'a changé dans la base", async () => {
  await a("2027-01-05T12:00:00+01:00", () => repondre("Lea", "2027-01-07"));
  const lire = async () => (await appeler({ action: "fetch_public", ...qui("Lea") })).json.sondageSemaine;
  await a("2027-01-10T08:59:57+01:00", async () => {
    assert.equal(await lire(), null);
    mock.timers.tick(3_000);
    assert.equal((await lire()).seances[0].date, "2027-01-11");
  });
});

test("les jours et les heures suivent les horaires du club", async () => {
  etat.base.clubConfig = { horaires: [{ jour: "Vendredi", heure: "20h → 22h" }, { jour: "Mardi", heure: "19h15 → Fermeture" }, { jour: "Mardi", heure: "12h00" }, { jour: "Dimanche", heure: "10h" }, { jour: "Vacances", heure: "?" }] };
  await a(LUNDI, async () => {
    const s = await public_();
    assert.deepEqual(jours(s), ["2026-12-27 10:00", "2026-12-29 12:00", "2026-12-29 19:15", "2027-01-01 20:00"]);
    assert.deepEqual(s.seances.map((x) => x.id), ["2026-12-27", "2026-12-29", "2026-12-29-2", "2027-01-01"]);
    assert.equal(s.seances[0].passee, true);
    assert.equal((await repondre("Lea", "2026-12-29-2")).sondage.seances[2].nb, 1);
  });
  await a(LUNDI, () => admin("regler", { jour: 6, heure: 18 })); // réglable : samedi 18 h
  assert.equal((await a("2027-01-02T18:00:00+01:00", () => public_())).seances[0].date, "2027-01-03");
});

test("je viens / je ne viens plus : une seule fois, plusieurs jours possibles, pas un jour passé ni inventé", async () => {
  await a("2026-12-29T10:00:00+01:00", async () => {
    await repondre("Lea", "2026-12-31"); await repondre("Lea", "2026-12-31"); await repondre("Lea", "2027-01-02"); await repondre("Tom", "2026-12-31");
    let s = await public_("Lea");
    assert.deepEqual(s.seances.map((x) => [x.nb, x.moi, x.passee]), [[0, false, true], [2, true, false], [1, true, false]]);
    s = (await repondre("Lea", "2026-12-31", false)).sondage;
    assert.deepEqual(s.seances.map((x) => x.nb), [0, 1, 1]);
    for (const seance of ["2026-12-28", "2026-12-30", "2027-01-04", "", "2026-12-31|m-Tom"]) assert.equal((await repondre("Lea", seance)).ok, false, seance);
  });
  assert.deepEqual(etat.base.votesSemaine.map((v) => v.id).sort(), ["2026-12-31|m-Tom", "2027-01-02|m-Lea"]);
});

test("un visiteur ne reçoit rien ; adhésion pas à jour : les nombres, sans les noms ; ni l'un ni l'autre ne peut répondre", async () => {
  await a(LUNDI, async () => {
    await repondre("Lea", "2026-12-28");
    assert.equal(await visiteur(), null, "pas connecté : le serveur n'envoie rien");
    for (const faux of [{ email: qui("Tom").email }, { email: qui("Tom").email, membreId: "m-Tom", sansJeton: true }, { ...qui("Tom"), jeton: "faux" }, { ...qui("Tom"), jeton: jetons.Lea }]) assert.equal((await appeler({ action: "fetch_public", ...faux })).json.sondageSemaine, null, "se dire adhérent ne suffit pas");
    const nonpaye = await public_("Nonpaye");
    assert.equal(nonpaye.seances[0].nb, 1);
    assert.ok(!JSON.stringify(nonpaye).match(/Lea|m-Lea/), "aucun nom ni identifiant");
    assert.deepEqual((await public_("Tom")).seances[0].noms, ["Lea Essai"]);
    etat.base.presentationMode = true;
    const montre = await visiteur();
    assert.ok(montre.seances.length === 3 && !JSON.stringify(montre).includes("Lea"), "mode présentation : les nombres, pas les noms");
    etat.base.presentationMode = false;
    assert.equal((await appeler({ action: "sondage_repondre", seance: "2026-12-28", oui: true })).status, 401);
    assert.equal((await appeler({ action: "sondage_repondre", ...qui("Tom"), jeton: jetons.Lea, seance: "2026-12-28", oui: true })).status, 401, "pas à la place d'un autre");
    assert.equal((await appeler({ action: "sondage_repondre", ...qui("Nonpaye"), seance: "2026-12-28", oui: true })).status, 403);
    assert.equal((await appeler({ action: "admin_sondage_semaine", adminEmail: ADMIN.email, adminCode: "faux", op: "regler", actif: false })).json.ok, false);
    const brut = (await appeler({ action: "fetch_public" })).texte;
    assert.ok(!brut.includes("votesSemaine") && !brut.includes("presencesSemaine"));
  });
});

test("salle fermée un jour : retiré du sondage, remis ensuite, les réponses sont gardées", async () => {
  await a(LUNDI, async () => {
    await repondre("Lea", "2026-12-31");
    const vue = await admin("regler", { date: "2026-12-31", ferme: true });
    assert.equal(vue.seances[1].fermee, true);
    assert.deepEqual(jours(await public_()), ["2026-12-28 18:30", "2027-01-02 17:30"]);
    assert.equal((await repondre("Tom", "2026-12-31")).ok, false);
    await admin("regler", { date: "2026-12-31", ferme: false });
    assert.equal((await public_()).seances[1].nb, 1);
    for (const date of ["2026-12-28", "2026-12-31", "2027-01-02"]) await admin("regler", { date, ferme: true });
    assert.equal(await public_(), null, "aucune séance : les horaires habituels");
  });
});

test("une séance en plus, juste pour une date : on y répond, on la retire, on la remet, les autres réponses ne bougent pas", async () => {
  await a(LUNDI, async () => {
    await repondre("Lea", "2026-12-31");
    const ajouter = (date, horaire) => admin("ajouter", { date, horaire });
    let vue = await ajouter("2026-12-30", "19:00");
    assert.deepEqual(vue.seances.map((x) => [x.id, x.ajout]), [["2026-12-28", false], ["2026-12-30-a1900", true], ["2026-12-31", false], ["2027-01-02", false]]);
    await ajouter("2026-12-31", "09:30"); // même jour que la séance habituelle, mais avant : la réponse de Léa reste sur la bonne
    assert.deepEqual(jours(await public_()), ["2026-12-28 18:30", "2026-12-30 19:00", "2026-12-31 9:30", "2026-12-31 18:30", "2027-01-02 17:30"]);
    assert.deepEqual((await repondre("Tom", "2026-12-30-a1900")).sondage.seances.map((x) => x.nb), [0, 1, 0, 1, 0]);
    assert.ok(!JSON.stringify(await public_()).includes("ajout"));
    // « Pas de séance » le 31 retire celle de 18 h 30, pas celle qu'on vient d'ajouter : c'est comme ça qu'on déplace une séance
    await admin("regler", { date: "2026-12-31", ferme: true });
    assert.deepEqual(jours(await public_()), ["2026-12-28 18:30", "2026-12-30 19:00", "2026-12-31 9:30", "2027-01-02 17:30"]);
    vue = await admin("enlever", { id: "2026-12-30-a1900" });
    assert.equal(vue.seances.length, 4);
    assert.equal((await repondre("Lea", "2026-12-30-a1900")).ok, false);
    await ajouter("2026-12-30", "19:00");
    assert.equal((await public_()).seances[1].nb, 1, "remise : la réponse de Tom est toujours là");
    // Refusé, avec une phrase claire
    for (const [date, horaire, dit] of [["2026-12-27", "18:00", /passé/], ["2027-05-01", "18:00", /trois mois/], ["2026-12-30", "19:00", /déjà une séance/], ["2027-01-02", "17:30", /déjà une séance/], ["2027-01-11", "18:30", /déjà une séance/], ["2026-12-31", "18:30", /Remettre/], ["2027-02-31", "18:00", /Choisis/], ["", "18:00", /Choisis/], ["2026-12-30", "25:00", /Choisis/], ["2026-12-30", "<b>", /Choisis/]]) {
      const r = await ajouter(date, horaire);
      assert.equal(r.ok, false, `${date} ${horaire}`); assert.match(r.reason, dit);
    }
    assert.equal((await appeler({ action: "admin_sondage_semaine", ...qui("Lea"), op: "ajouter", date: "2026-12-29", horaire: "18:00" })).json.ok, false, "un adhérent ne peut pas");
  });
  assert.ok(etat.base.adminJournal.some((j) => j.actions.some((x) => x.includes("séance ajoutée, mercredi 30 décembre à 19:00"))));
  assert.equal(etat.base.clubConfig?.horaires?.some((h) => /Mercredi/i.test(h.jour)) ?? false, false, "les horaires du club ne changent pas");
  // La semaine d'après, tout revient aux horaires normaux
  assert.deepEqual(jours(await a("2027-01-04T12:00:00+01:00", () => public_())), ["2027-01-04 18:30", "2027-01-07 18:30", "2027-01-09 17:30"]);
});

test("une séance en plus pour plus tard arrive dans sa semaine ; celle du dimanche se voit avant le dimanche", async () => {
  await a(LUNDI, async () => {
    const vue = await admin("ajouter", { date: "2027-01-13", horaire: "20:00" });
    assert.deepEqual(vue.plusTard.map((x) => [x.id, x.heure]), [["2027-01-13-a2000", "20:00"]]);
    assert.equal((await public_()).seances.length, 3);
    await admin("ajouter", { date: "2027-01-03", horaire: "14:00" });
    assert.equal((await repondre("Lea", "2027-01-03-a1400")).ok, true);
    await admin("regler", { question: "Qui vient ?" });
    assert.equal(etat.base.sondageSemaine.ajouts.length, 2, "changer un réglage garde les séances ajoutées");
  });
  for (const quand of ["2027-01-03T08:00:00+01:00", "2027-01-03T10:00:00+01:00"]) assert.equal((await a(quand, () => public_())).seances.find((x) => x.id === "2027-01-03-a1400")?.nb, 1, quand);
  assert.deepEqual(jours(await a("2027-01-11T12:00:00+01:00", () => public_())), ["2027-01-11 18:30", "2027-01-13 20:00", "2027-01-14 18:30", "2027-01-16 17:30"]);
});

test("la question se change ; vide, elle redevient celle d'origine ; jamais de balise", async () => {
  await a(LUNDI, async () => {
    assert.equal((await admin("regler", { question: "Qui joue <b>ce soir</b> ?" })).question, "Qui joue bce soir/b ?");
    assert.match((await admin("regler", { question: "  " })).question, /^Des motivés/);
    assert.equal((await admin("regler", { jour: 9, heure: -1 })).jour, 0);
  });
});

test("après cinq semaines, il ne reste que le nombre de personnes, et rien n'est perdu", async () => {
  await a(LUNDI, async () => { await repondre("Lea", "2026-12-28"); await repondre("Tom", "2026-12-28"); });
  await a("2027-01-19T12:00:00+01:00", async () => { await repondre("Lea", "2027-01-21"); assert.equal(etat.base.votesSemaine.length, 3); });
  await a("2027-02-02T12:00:00+01:00", async () => {
    await repondre("Lea", "2027-02-04");
    assert.deepEqual(etat.base.votesSemaine.map((v) => v.id), ["2027-01-21|m-Lea", "2027-02-04|m-Lea"]);
    assert.equal(etat.base.presencesSemaine["2026-12-28"], 2);
    assert.ok(!JSON.stringify(etat.base.presencesSemaine).includes("m-"), "plus aucun nom dans les vieilles réponses");
    // Les soirs proposés où personne n'a répondu comptent 0 ; une semaine sans aucune réponse n'est pas inventée
    assert.deepEqual((await admin()).passees.map((x) => [x.date, x.nb]), [["2027-01-23", 0], ["2027-01-21", 1], ["2027-01-02", 0], ["2026-12-31", 0], ["2026-12-28", 2]]);
  });
});

test("affluence : un soir annulé ou une séance retirée n'y est pas, même des mois après ; une séance en plus y est", async () => {
  await a(LUNDI, async () => {
    await admin("ajouter", { date: "2026-12-30", horaire: "20:00" }); await admin("ajouter", { date: "2027-01-01", horaire: "10:00" });
    for (const s of ["2026-12-28", "2026-12-31", "2027-01-02", "2026-12-30-a2000", "2027-01-01-a1000"]) await repondre("Lea", s);
    assert.deepEqual((await admin()).passees, [], "rien avant la fin de la première séance");
    await admin("regler", { date: "2026-12-31", ferme: true });
    await admin("enlever", { id: "2027-01-01-a1000" });
  });
  const attendu = [["2027-01-02", 1], ["2026-12-30-a2000", 1], ["2026-12-28", 1]];
  await a("2027-01-03T12:00:00+01:00", async () => assert.deepEqual((await admin()).passees.map((x) => [x.id, x.nb]), attendu));
  await a("2027-06-01T12:00:00+02:00", async () => {
    await repondre("Tom", "2027-06-03"); await admin("regler", { question: "Qui vient ?" }); await admin("ajouter", { date: "2027-06-09", horaire: "20:00" });
    assert.deepEqual((await admin()).passees.map((x) => [x.id, x.nb]), attendu);
    assert.ok(!JSON.stringify((await appeler({ action: "fetch_public" })).json).includes("passees"), "le graphique reste dans l'admin");
  });
});

test("un admin qui enregistre autre chose n'efface pas les réponses arrivées entre-temps", async () => {
  await a(LUNDI, async () => {
    const vue = (await appeler({ action: "admin_fetch", email: ADMIN.email, code: ADMIN.code })).json.data;
    await repondre("Lea", "2026-12-28");
    const r = await appeler({ action: "admin_save", email: ADMIN.email, code: ADMIN.code, base: vue, data: { ...structuredClone(vue), quota: 70, sondageSemaine: { actif: false }, votesSemaine: [] } });
    assert.equal(r.json.ok, true, r.texte);
    assert.equal(etat.base.quota, 70);
    assert.equal((await public_()).seances[0].nb, 1);
  });
});

test("à l'écran : à la place des horaires, et l'interrupteur est dans « Sondages & AG »", () => {
  const lire = (f) => fs.readFileSync(path.join(RACINE, f), "utf8");
  const hero = lire("src/components/AccueilHero.tsx");
  assert.ok(hero.includes("{sondage}") && hero.includes("!sondage && n > 0"));
  const s = lire("src/components/SondageSemaine.tsx");
  assert.ok(s.includes("useState(false)") && s.includes('{noms && s.noms && <p className="qui">'), "les prénoms restent cachés tant qu'on n'a pas cliqué");
  assert.ok(s.includes('"Cacher les prénoms" : "Voir qui vient"'), "un bouton montre qui vient");
  assert.ok(lire("src/components/Site.tsx").includes("sondage={(memberSession || db.presentationMode) && sondage && <SondageSemaine"), "pas connecté : les horaires");
  assert.ok(s.includes('weekday: "long", day: "numeric", month: "long"'), "le mois est écrit à chaque fois");
  assert.ok(lire("src/components/admin/SondageSemaineAdmin.tsx").includes("+ Ajouter une séance"));
  assert.ok(lire("src/components/admin/EngagementAdmin.tsx").includes("<SondageSemaineAdmin"));
  assert.ok(lire("src/app/politique-confidentialite/page.tsx").includes("sondage de la semaine"));
});

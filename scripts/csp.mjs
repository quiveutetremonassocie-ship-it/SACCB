// 🔒 Après la construction du site : chaque page n'autorise que SES petits scripts intégrés (empreinte SHA-256), et aucun autre.
// Un script ajouté par quelqu'un d'autre (texte piégé, faille d'une bibliothèque) n'est donc pas exécuté par le navigateur.
// ('unsafe-inline' reste écrit pour les très vieux navigateurs : tous les autres l'ignorent dès qu'une empreinte est présente.)
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const CSP = /(<meta http-equiv="Content-Security-Policy" content=")([^"]*)(")/;
const SCRIPT_SRC = "script-src 'self'";

/** Scripts écrits dans la page et exécutés par le navigateur (pas les fichiers .js, ni les données application/ld+json) */
export const scriptsIntegres = (html) => [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
  .filter(([, attributs, code]) => code && !/\ssrc=/.test(attributs) && !/type="application\/(ld\+)?json"/.test(attributs))
  .map(([, , code]) => code.replace(/\r\n?/g, "\n")); // (comme le navigateur les lit)

export const empreinte = (code) => `'sha256-${crypto.createHash("sha256").update(code, "utf8").digest("base64")}'`;

export function verrouiller(html) {
  const [entiere, debut, ecrites, fin] = html.match(CSP) ?? [];
  if (!entiere) throw new Error("page sans Content-Security-Policy");
  if (scriptsIntegres(html.slice(0, html.indexOf(entiere))).length) throw new Error("un script passe avant la Content-Security-Policy");
  const regles = ecrites.replace(/&#x27;/g, "'").replace(/ 'sha256-[^']+'/g, "");
  if (!regles.includes(SCRIPT_SRC)) throw new Error("script-src introuvable");
  const empreintes = [...new Set(scriptsIntegres(html).map(empreinte))];
  return html.replace(entiere, () => debut + regles.replace(SCRIPT_SRC, () => [SCRIPT_SRC, ...empreintes].join(" ")) + fin);
}

const pages = (dossier) => fs.readdirSync(dossier, { withFileTypes: true }).flatMap((f) => {
  const p = path.join(dossier, f.name);
  return f.isDirectory() ? (f.name === "_next" ? [] : pages(p)) : f.name.endsWith(".html") ? [p] : [];
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const liste = pages(path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "out"));
  if (liste.length < 10) throw new Error("trop peu de pages dans out/ : " + liste.length);
  for (const p of liste) fs.writeFileSync(p, verrouiller(fs.readFileSync(p, "utf8")));
  console.log(`🔒 ${liste.length} pages : seuls leurs propres scripts sont autorisés`);
}

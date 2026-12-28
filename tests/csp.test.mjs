// 🔒 Pages verrouillées : seuls les petits scripts écrits par le site s'exécutent (scripts/csp.mjs, lancé après la construction).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { empreinte, scriptsIntegres, verrouiller } from "../scripts/csp.mjs";
import { RACINE } from "./outils/compiler.mjs";

const lire = (f) => fs.readFileSync(path.join(RACINE, f), "utf8").replace(/\r\n/g, "\n");
const CSP = `<meta http-equiv="Content-Security-Policy" content="default-src &#x27;self&#x27;; script-src &#x27;self&#x27; &#x27;unsafe-inline&#x27;; object-src &#x27;none&#x27;;"/>`;
const page = (corps, avant = "") => `<!DOCTYPE html><html><head>${avant}${CSP}</head><body>${corps}</body></html>`;

test("chaque script de la page est autorisé par son empreinte, et lui seul", () => {
  const html = page(`<script>a("$&$1");</script><script src="/x.js" async=""></script><script id="_R_">b()\r\nc()</script><script type="application/ld+json">{"x":1}</script><script>a("$&$1");</script>`);
  assert.deepEqual(scriptsIntegres(html), [`a("$&$1");`, "b()\nc()", `a("$&$1");`]);
  const sortie = verrouiller(html);
  const regle = sortie.match(/script-src ([^;]*);/)[1].split(" ");
  assert.deepEqual(regle, ["'self'", empreinte(`a("$&$1");`), empreinte("b()\nc()"), "'unsafe-inline'"]);
  assert.equal(empreinte("alert('Hello, world.');"), "'sha256-qznLcsROx4GACP2dm0UCKCzCG+HiZ1guq6ZZDob/Tng='", "exemple officiel (MDN)");
  assert.equal(sortie.replace(/content="[^"]*"/, ""), html.replace(/content="[^"]*"/, ""), "rien d'autre ne change dans la page");
  assert.equal(verrouiller(sortie), sortie, "relancer ne change rien");
});

test("une page qui échapperait à la règle arrête la mise en ligne", () => {
  assert.throws(() => verrouiller("<html><head></head></html>"), /sans Content-Security-Policy/);
  assert.throws(() => verrouiller(page("", "<script>x()</script>")), /avant la Content-Security-Policy/);
  assert.throws(() => verrouiller(page("").replace("script-src", "autre-src")), /script-src introuvable/);
});

test("le site n'utilise rien que cette règle bloquerait, et elle est bien lancée à chaque construction", () => {
  assert.equal(JSON.parse(lire("package.json")).scripts.postbuild, "node scripts/csp.mjs");
  assert.match(lire(".github/workflows/deploy.yml"), /run: npm run build/);
  const fichiers = (d) => fs.readdirSync(path.join(RACINE, d), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? fichiers(`${d}/${f.name}`) : /\.tsx?$/.test(f.name) ? [`${d}/${f.name}`] : []));
  for (const f of fichiers("src").filter((x) => x !== "src/lib/ficheSite.ts")) assert.ok(!/document\.write\(|createElement\(["']script|new Function\(|\beval\(|["'`]javascript:|\sonclick=|\sonload=/.test(lire(f)), f);
  const layout = lire("src/app/layout.tsx");
  assert.ok(!/(connect|img)-src[^;]*\*\.supabase/.test(layout.replace(/const SERVEUR.*\n/, "")), "seulement notre serveur");
});

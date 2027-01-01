// 📱 L'admin sur téléphone : pas de zone vide en bas de l'écran, et une icône (ou une case à cocher) ne se retrouve jamais seule au-dessus de son texte
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { RACINE } from "./outils/compiler.mjs";

const lire = (f) => fs.readFileSync(path.join(RACINE, f), "utf8");
const fichiers = fs.readdirSync(path.join(RACINE, "src/components/admin"), { recursive: true }).map(String).filter((f) => f.endsWith(".tsx"));

test("l'admin ne glisse jamais vers une zone vide (vu par Gabin le 01/01/2027 en envoyant un mail)", () => {
  const panneau = lire("src/components/admin/AdminPanel.tsx");
  // Sans « relative », les textes cachés (sr-only) de la page agrandissent toute l'admin
  assert.match(panneau, /<main[^>]*className="relative [^"]*overflow-y-auto/);
  // Et si elle glissait quand même, elle revient en place
  assert.match(panneau, /className="admin-shell [^>]*onScroll=\{\(e\) => \{ if \(e\.target === e\.currentTarget && e\.currentTarget\.scrollTop\) e\.currentTarget\.scrollTop = 0; \}\}/);
});

test("admin sur téléphone : une icône ou une case à cocher reste à côté de son texte (flex-nowrap-keep)", () => {
  const css = lire("src/app/globals.css");
  assert.match(css, /\.admin-shell \.flex:not\(\.flex-nowrap-keep\) \{\s*flex-wrap: wrap;/);
  assert.match(css, /\.admin-shell \.flex-nowrap-keep > svg,[^{}]*\{\s*flex-shrink: 0;/);

  const oublis = [];
  let vues = 0;
  for (const f of fichiers) {
    const src = lire("src/components/admin/" + f);
    const sf = ts.createSourceFile(f, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const balise = (e) => (ts.isJsxElement(e) ? e.openingElement : ts.isJsxSelfClosingElement(e) ? e : null);
    const classes = (o) => o.attributes.properties.find((a) => a.name?.getText() === "className")?.initializer?.getText() ?? "";
    // Une icône : un petit carré (w-4 h-4…), un emoji seul ou une case à cocher
    const icone = (e) => {
      const o = balise(e);
      if (o && o.tagName.getText() === "input" && /type="(checkbox|radio)"/.test(o.getText())) return true;
      if (!o || /^(button|a|input|select|img)$/.test(o.tagName.getText())) return false;
      const l = classes(o).match(/\bw-(\d+(?:\.5)?)\b/), h = classes(o).match(/\bh-(\d+(?:\.5)?)\b/);
      if (l && h && +l[1] <= 14 && +h[1] <= 14) return true;
      const t = ts.isJsxElement(e) && /^(span|div)$/.test(o.tagName.getText()) ? e.children.map((x) => x.getText()).join("").trim() : "";
      return t.length > 0 && [...t].length <= 3 && /\p{Extended_Pictographic}/u.test(t);
    };
    (function voir(e) {
      if (ts.isJsxElement(e)) {
        const c = classes(e.openingElement);
        if (/(^|[\s"'`])flex(?=[\s"'`])/.test(c) && !/flex-col|flex-wrap|\bhidden\b/.test(c)) {
          const k = e.children.filter((x) => !(ts.isJsxText(x) && !x.getText().trim()) && !(ts.isJsxExpression(x) && !x.expression));
          const texte = k.slice(1).every((x) => ts.isJsxText(x) || (ts.isJsxExpression(x) && !/<\w/.test(x.getText())));
          if (k.length >= 2 && icone(k[0]) && (k.length === 2 || texte)) {
            vues++;
            if (!/flex-nowrap-keep/.test(c)) oublis.push(`${f}:${sf.getLineAndCharacterOfPosition(e.getStart()).line + 1}`);
          }
        }
      }
      ts.forEachChild(e, voir);
    })(sf);
  }
  assert.ok(vues > 80, `${vues} lignes « icône + texte » trouvées`);
  assert.deepEqual(oublis, [], "ajouter « flex-nowrap-keep » à côté de « flex »");
});

test("admin sur téléphone : aucun bouton n'attend le passage d'une souris pour apparaître", () => {
  for (const f of fichiers) {
    for (const c of lire("src/components/admin/" + f).match(/className="[^"]*(?<![\w:-])opacity-0[^"]*group-hover:opacity-100[^"]*"/g) || []) {
      assert.match(c, /\bhidden lg:flex\b/, `${f} : ${c}`);
    }
  }
});

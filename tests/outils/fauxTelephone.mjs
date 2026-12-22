// 📱 Faux téléphone : reçoit et déchiffre les notifications comme le ferait un vrai (rien ne part)
import assert from "node:assert/strict";

export const b64u = (o) => Buffer.from(o).toString("base64url");
export const deB64u = (s) => new Uint8Array(Buffer.from(s, "base64url"));
const concatO = (...p) => { const o = new Uint8Array(p.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of p) { o.set(x, i); i += x.length; } return o; };

/** Déchiffre comme le ferait le téléphone (RFC 8291, aes128gcm) */
export async function dechiffrerAlerte(corps, uaPrivee, uaPublique, auth) {
  const o = new Uint8Array(corps);
  const sel = o.slice(0, 16);
  const idlen = o[20];
  const asPub = o.slice(21, 21 + idlen);
  const chiffre = o.slice(21 + idlen);
  const hk = async (salt, ikm, info, n) => new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]), n * 8));
  const t = new TextEncoder();
  const asCle = await crypto.subtle.importKey("raw", asPub, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const partage = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: asCle }, uaPrivee, 256));
  const ikm = await hk(auth, partage, concatO(t.encode("WebPush: info\0"), uaPublique, asPub), 32);
  const cek = await hk(sel, ikm, t.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hk(sel, ikm, t.encode("Content-Encoding: nonce\0"), 12);
  const clair = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: nonce }, await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]), chiffre));
  let fin = clair.length - 1;
  while (fin >= 0 && clair[fin] === 0) fin--;
  assert.equal(clair[fin], 2, "délimiteur de fin du dernier bloc");
  return new TextDecoder().decode(clair.slice(0, fin));
}

/** Un faux téléphone : ses clés et son adresse d'envoi */
export async function fauxTelephone(endpoint) {
  const paire = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const publique = new Uint8Array(await crypto.subtle.exportKey("raw", paire.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return { paire, publique, auth, abonnement: { endpoint, expirationTime: null, keys: { p256dh: b64u(publique), auth: b64u(auth) } } };
}
export const lireMessage = (tel, appel) => dechiffrerAlerte(appel.body, tel.paire.privateKey, tel.publique, tel.auth).then(JSON.parse);

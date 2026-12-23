// Sur GitHub, le nom et la cause d'un test en échec s'affichent en clair dans la page de la mise en ligne (sinon il faut fouiller tout le journal).
const net = (s, titre) => {
  const t = String(s ?? "").replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
  return titre ? t.replace(/:/g, "%3A").replace(/,/g, "%2C") : t;
};
export default async function* rapport(source) {
  for await (const e of source) {
    if (e.type !== "test:fail" || !process.env.GITHUB_ACTIONS) continue;
    const erreur = e.data.details?.error;
    if (erreur?.failureType === "subtestsFailed") continue;
    yield `\n::error title=${net(e.data.name, true)}::${net(String(erreur?.cause?.message ?? erreur?.message ?? "échec").slice(0, 600))}\n`;
  }
}

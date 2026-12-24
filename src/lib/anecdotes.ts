// 💡 « Le saviez-vous ? » : seulement des faits sur la ville de Sainte-Adresse, vérifiés un par un.
// Sources : [1] dépliant « Parcours historique » 2024 et [2] dépliant « Parcours belge » 2024 de la mairie (ville-sainte-adresse.fr) ;
// [3] Wikipédia : Sainte-Adresse, Phare de la Hève, Terrasse à Sainte-Adresse. Ne rien ajouter sans source.
export type DessinAnecdote = "blason" | "eglise" | "pain" | "phare" | "estacade" | "plage" | "bateau" | "manoir" | "boite";
export type Anecdote = { titre: string; texte: string; dessin: DessinAnecdote; source: string };

export const ANECDOTES: Anecdote[] = [
  { titre: "Une capitale au bord de la mer", texte: "D'octobre 1914 à novembre 1918, le gouvernement belge s'est installé à Sainte-Adresse. La ville a été la capitale de la Belgique pendant toute la guerre.", dessin: "estacade", source: "[2]" },
  { titre: "Regarde le blason de près", texte: "Au milieu du blason de la ville, il y a les couleurs de la Belgique. C'est un souvenir de la guerre de 14-18.", dessin: "blason", source: "[3]" },
  { titre: "Ici, on est Dionysien", texte: "C'est le nom des habitants de Sainte-Adresse. Il vient de saint Denis : autrefois, la commune s'appelait Saint-Denis-Chef-de-Caux.", dessin: "eglise", source: "[3]" },
  { titre: "Il n'y a pas de sainte dans l'histoire", texte: "Le nom de la ville ne viendrait pas d'une sainte, mais des marins : le cap leur servait de repère, « d'adresse », pour trouver leur route.", dessin: "bateau", source: "[3]" },
  { titre: "Le Pain de Sucre", texte: "Ce drôle de cône blanc date de 1852. La veuve du général Lefebvre-Desnouettes l'a fait construire en souvenir de son mari, mort dans un naufrage. Il sert aussi de repère aux marins.", dessin: "pain", source: "[1]" },
  { titre: "Monet a peint ici", texte: "Claude Monet a longtemps vécu dans la villa de son oncle, à Sainte-Adresse. Sa « Terrasse à Sainte-Adresse », peinte en 1867, est aujourd'hui dans un musée de New York.", dessin: "plage", source: "[1] [3]" },
  { titre: "Un feu allumé par le roi", texte: "En 1364, le roi Charles V a demandé qu'un feu guide les bateaux au cap de la Hève. Le phare d'aujourd'hui date de 1951.", dessin: "phare", source: "[1]" },
  { titre: "Une star dans la ville", texte: "En 1879, la comédienne Sarah Bernhardt, célèbre dans le monde entier, s'est fait construire une villa à Sainte-Adresse.", dessin: "plage", source: "[1]" },
  { titre: "Une poste belge en France", texte: "Pendant la guerre de 14-18, un bureau de poste belge fonctionnait à Sainte-Adresse, avec ses propres timbres. Une grande boîte aux lettres rouge le rappelle encore.", dessin: "boite", source: "[2] [3]" },
  { titre: "Le cap avait deux phares", texte: "Deux tours jumelles ont éclairé le cap de la Hève de 1775 à 1944. En 1863, elles ont été les premiers phares électriques de France.", dessin: "phare", source: "[1] [3]" },
  { titre: "Le roi d'Angleterre est passé par là", texte: "En août 1415, Henri V d'Angleterre a débarqué ici avec son armée. Deux mois plus tard, c'était la bataille d'Azincourt.", dessin: "bateau", source: "[1]" },
  { titre: "L'église a une grande sœur", texte: "L'église Saint-Denis a été reconstruite en 1877. Avant elle, il y en avait une autre dans le vallon, bâtie vers 1370.", dessin: "eglise", source: "[1]" },
  { titre: "Une maison de 600 ans", texte: "Le manoir de Vitanval a été construit vers 1417. C'est une des plus anciennes demeures de la Seine-Maritime.", dessin: "manoir", source: "[1]" },
  { titre: "La chapelle des marins", texte: "La chapelle Notre-Dame-des-Flots est dédiée à la Vierge Marie, protectrice des marins. Sa construction a commencé en 1857.", dessin: "bateau", source: "[1]" },
  { titre: "Le « Nice havrais »", texte: "En 1906, l'homme d'affaires Georges Dufayel achète des terrains près du cap pour y bâtir une cité balnéaire très chic. Son nom : le Nice havrais.", dessin: "plage", source: "[1]" },
  { titre: "Une école pour les marins", texte: "En 1961, l'École nationale de la marine marchande a ouvert ses portes à Sainte-Adresse, dans un long bâtiment qui fait penser à un paquebot.", dessin: "bateau", source: "[1]" },
];

/** Espaces insécables devant « : ; ! ? » : jamais seuls au début d'une ligne */
export const insecable = (t: string) => t.replace(/ ([:;!?»])/g, "\u00a0$1").replace(/« /g, "«\u00a0");

/** Numéro de l'anecdote du jour (heure de Paris) : une différente chaque jour, dans l'ordre de la liste */
export function anecdoteDuJour(maintenant: Date): number {
  let j = Math.floor(maintenant.getTime() / 864e5);
  try {
    const [a, m, d] = maintenant.toLocaleDateString("en-CA", { timeZone: "Europe/Paris" }).split("-").map(Number);
    if (a && m && d) j = Date.UTC(a, m - 1, d) / 864e5;
  } catch { /* vieux navigateur : date UTC */ }
  return j % ANECDOTES.length;
}

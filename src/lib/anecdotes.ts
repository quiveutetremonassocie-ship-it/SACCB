// 💡 « Le saviez-vous ? » : seulement des faits sur la ville de Sainte-Adresse, vérifiés un par un.
// Sources : [1] dépliant « Parcours historique » 2024 et [2] dépliant « Parcours belge » 2024 de la mairie (ville-sainte-adresse.fr) ;
// [3] Wikipédia : Sainte-Adresse, Phare et Cap de la Hève, Terrasse à Sainte-Adresse, Georges Dufayel, Raoul Dufy, Alphonse Karr, Dictée de Mérimée,
// Vincent Collet, Yavé Cahard, Henri de Gaulle ; [4] pages « Histoire et patrimoine » du site de la mairie ; [5] dépliants « Chemin historique »
// et « Chemin impressionniste » 2022 de la mairie. Ne rien ajouter sans source.
// Une par jour, dans l'ordre de la liste : jamais deux fois de suite le même dessin ou le même sujet.
export type DessinAnecdote = "blason" | "eglise" | "pain" | "phare" | "estacade" | "plage" | "bateau" | "manoir" | "boite";
export type Anecdote = { titre: string; texte: string; dessin: DessinAnecdote; source: string };

export const ANECDOTES: Anecdote[] = [
  { titre: "De l'eau pour Le Havre", texte: "En 1517, François Ier a fait construire Le Havre. Une partie des sources de Sainte-Adresse a été canalisée pour donner de l'eau à la nouvelle ville.", dessin: "bateau", source: "[4]" },
  { titre: "Une dictée très célèbre", texte: "« Pour parler sans ambiguïté, ce dîner à Sainte-Adresse… » : ainsi commence la dictée de Mérimée, en 1857. L'empereur Napoléon III y aurait fait plus de 40 fautes !", dessin: "manoir", source: "[3]" },
  { titre: "L'église a une grande sœur", texte: "L'église Saint-Denis a été reconstruite en 1877. Avant elle, il y en avait une autre dans le vallon, bâtie vers 1370.", dessin: "eglise", source: "[1]" },
  { titre: "Bruxelles-sur-Mer", texte: "En octobre 1914, il a suffi de huit jours pour installer le gouvernement belge à Sainte-Adresse. Le quartier du Nice havrais est alors devenu « Bruxelles-sur-Mer ».", dessin: "plage", source: "[2]" },
  { titre: "Une maison de 600 ans", texte: "Le manoir de Vitanval a été construit vers 1417. C'est une des plus anciennes demeures de la Seine-Maritime.", dessin: "manoir", source: "[1]" },
  { titre: "Le dessinateur des terres lointaines", texte: "Charles-Alexandre Lesueur a dessiné les animaux et les plantes des terres australes. Après 20 ans de voyages, il est venu vivre chez sa nièce, à Sainte-Adresse.", dessin: "bateau", source: "[1]" },
  { titre: "Un trésor de nature bien gardé", texte: "Depuis 1992, le cap de la Hève et la plage sont un site classé : 141 hectares protégés, soit près de 200 terrains de football.", dessin: "plage", source: "[3]" },
  { titre: "Une capitale au bord de la mer", texte: "D'octobre 1914 à novembre 1918, le gouvernement belge s'est installé à Sainte-Adresse. La ville a été la capitale de la Belgique pendant toute la guerre.", dessin: "estacade", source: "[2]" },
  { titre: "Monet, déjà à 15 ans", texte: "En 1856, le jeune Claude Monet a dessiné les falaises de Sainte-Adresse. C'est un de ses tout premiers dessins : il avait une quinzaine d'années.", dessin: "pain", source: "[5]" },
  { titre: "Il n'y a pas de sainte dans l'histoire", texte: "Le nom de la ville ne viendrait pas d'une sainte, mais des marins : le cap leur servait de repère, « d'adresse », pour trouver leur route.", dessin: "bateau", source: "[3]" },
  { titre: "Trois quarts de l'église, un seul homme", texte: "Émile Masquelier, un marchand de coton du Havre, a acheté le terrain de l'église Saint-Denis. Il a aussi payé les trois quarts des travaux.", dessin: "eglise", source: "[4]" },
  { titre: "Dufy et l'estacade", texte: "Raoul Dufy a peint l'estacade de Sainte-Adresse en 1902, puis encore pendant une vingtaine d'années. Cette première toile est au musée de Reims.", dessin: "estacade", source: "[5]" },
  { titre: "Une star dans la ville", texte: "En 1879, la comédienne Sarah Bernhardt, célèbre dans le monde entier, s'est fait construire une villa à Sainte-Adresse.", dessin: "plage", source: "[1]" },
  { titre: "Les merci des marins", texte: "Dans la chapelle Notre-Dame-des-Flots, il y a beaucoup d'ex-voto : ce sont des objets laissés par les marins pour dire merci.", dessin: "bateau", source: "[5]" },
  { titre: "Un feu allumé par le roi", texte: "En 1364, le roi Charles V a demandé qu'un feu guide les bateaux au cap de la Hève. Le phare d'aujourd'hui date de 1951.", dessin: "phare", source: "[1]" },
  { titre: "Une ville sœur en Belgique", texte: "Depuis 1999, Sainte-Adresse est jumelée avec La Panne, une ville belge du bord de mer. Les deux villes organisent régulièrement des échanges.", dessin: "estacade", source: "[4]" },
  { titre: "L'ancienne église sur un tableau", texte: "L'église d'avant a été remplacée, mais on peut encore la voir : Claude Monet l'a peinte en 1867 dans « Rue à Sainte-Adresse ».", dessin: "eglise", source: "[4]" },
  { titre: "Le « Nice havrais »", texte: "En 1906, l'homme d'affaires Georges Dufayel achète des terrains près du cap pour y bâtir une cité balnéaire très chic. Son nom : le Nice havrais.", dessin: "plage", source: "[1]" },
  { titre: "Un cap qui veut dire « tête »", texte: "Le nom du cap de la Hève viendrait des Saxons. Leur mot « hêafod » voulait dire tête, ou pointe. En anglais, il a donné le mot « head ».", dessin: "phare", source: "[3]" },
  { titre: "Un tableau à 3 millions", texte: "En 2004, « Fête à Sainte-Adresse », un tableau peint par Raoul Dufy en 1906, a été vendu plus de 3 millions de dollars à New York.", dessin: "estacade", source: "[3]" },
  { titre: "La chapelle des marins", texte: "La chapelle Notre-Dame-des-Flots est dédiée à la Vierge Marie, protectrice des marins. Sa construction a commencé en 1857.", dessin: "bateau", source: "[1]" },
  { titre: "Un champion d'Europe né ici", texte: "Vincent Collet est né à Sainte-Adresse en 1963. En 2013, il a mené l'équipe de France de basket à son premier titre de championne d'Europe.", dessin: "blason", source: "[3]" },
  { titre: "Monet a peint ici", texte: "Claude Monet a longtemps vécu dans la villa de son oncle, à Sainte-Adresse. Sa « Terrasse à Sainte-Adresse », peinte en 1867, est aujourd'hui dans un musée de New York.", dessin: "plage", source: "[1] [3]" },
  { titre: "Un château avant le manoir", texte: "Au XIIe siècle, il y avait un château fort à Vitanval. Le manoir que l'on connaît a été construit plus tard, à l'intérieur de son enceinte.", dessin: "manoir", source: "[5]" },
  { titre: "Un rêve de chevaux", texte: "Georges Dufayel voulait un hippodrome sur le cap, mais l'armée a refusé. Il en reste les « maisons des lads », de style anglais. Les lads s'occupent des chevaux de course.", dessin: "phare", source: "[1]" },
  { titre: "Le Pain de Sucre", texte: "Ce drôle de cône blanc date de 1852. La veuve du général Lefebvre-Desnouettes l'a fait construire en souvenir de son mari, mort dans un naufrage. Il sert aussi de repère aux marins.", dessin: "pain", source: "[1]" },
  { titre: "Notre plage est à Atlanta", texte: "En 1865, le peintre Frédéric Bazille a peint la plage de Sainte-Adresse. Son tableau est aujourd'hui dans un musée d'Atlanta, aux États-Unis.", dessin: "plage", source: "[3] [5]" },
  { titre: "L'hôtel des ambassadeurs", texte: "Pendant la guerre de 14-18, l'hôtel des Régates de Sainte-Adresse logeait des diplomates de nombreux pays, envoyés auprès du gouvernement belge.", dessin: "boite", source: "[2] [4]" },
  { titre: "Les parents du général", texte: "Henri et Jeanne de Gaulle, les parents du général de Gaulle, sont venus vivre leur retraite à Sainte-Adresse, chez leur fille Marie-Agnès.", dessin: "eglise", source: "[3]" },
  { titre: "161 marches à monter", texte: "Pour arriver à la lanterne du phare de la Hève, il faut monter un escalier de 161 marches. Là-haut, on est à plus de 100 mètres au-dessus de la mer.", dessin: "phare", source: "[3]" },
  { titre: "Le roi caché pendant la guerre", texte: "La statue d'Albert Ier, roi des Belges, a été inaugurée en 1938. Mise à l'abri en 1940, elle a retrouvé sa place en 1947.", dessin: "blason", source: "[2] [3]" },
  { titre: "Un monument, et un tombeau", texte: "La veuve du général Lefebvre-Desnouettes a fait construire le Pain de Sucre en souvenir de son mari. Elle y repose elle-même depuis 1880.", dessin: "pain", source: "[4] [5]" },
  { titre: "Le village avalé par la mer", texte: "Au XIVe siècle, une violente tempête a emporté l'ancien village, avec son église et son cimetière. Les habitants se sont alors réfugiés dans le vallon.", dessin: "bateau", source: "[4]" },
  { titre: "On venait ici en tramway", texte: "Une ligne du tramway du Havre a ouvert en 1899 pour desservir Sainte-Adresse. Elle a fonctionné jusqu'à la Seconde Guerre mondiale.", dessin: "plage", source: "[3]" },
  { titre: "Jusqu'où voit-on ?", texte: "Par beau temps, depuis la table d'orientation, on voit l'autre côté de l'estuaire de la Seine, jusqu'à Deauville et Cabourg.", dessin: "estacade", source: "[5]" },
  { titre: "Des noms de la Révolution", texte: "Pendant la Révolution, les noms de saints ne plaisaient plus. La ville s'est appelée un temps Cap-d'Antifer, et aussi Cap-de-la-Hève.", dessin: "phare", source: "[3]" },
  { titre: "Qui était monsieur Dufayel ?", texte: "Le créateur du Nice havrais était un homme d'affaires parisien. Dans ses grands magasins, les clients pouvaient déjà acheter à crédit.", dessin: "plage", source: "[3]" },
  { titre: "Un nom de plus de 500 ans", texte: "« Sainte Adresse en Caux » : ce nom apparaît déjà dans un document de 1476. C'était avant le voyage de Christophe Colomb en Amérique !", dessin: "bateau", source: "[3]" },
  { titre: "La paix signée au manoir", texte: "Le roi Charles IX et sa mère, Catherine de Médicis, ont signé la « paix de Sainte-Adresse » au manoir de Vitanval : les Anglais rendaient Le Havre à la France.", dessin: "manoir", source: "[1]" },
  { titre: "Vingt tableaux en même temps", texte: "Pendant l'été 1867, Claude Monet travaillait sur une vingtaine de toiles à la fois à Sainte-Adresse : la plage, les régates, le jardin de sa famille…", dessin: "plage", source: "[5]" },
  { titre: "Un seul voisin", texte: "Sainte-Adresse est entourée par la mer et par Le Havre, sa seule commune voisine. Toute la ville tient dans un peu plus de 2 km² !", dessin: "blason", source: "[3]" },
  { titre: "Le rendez-vous des oiseaux", texte: "Le cap de la Hève est un des meilleurs endroits de France pour observer les petits oiseaux migrateurs, quand ils repartent après l'été.", dessin: "phare", source: "[3]" },
  { titre: "Une école pour les marins", texte: "En 1961, l'École nationale de la marine marchande a ouvert ses portes à Sainte-Adresse, dans un long bâtiment qui fait penser à un paquebot.", dessin: "bateau", source: "[1]" },
  { titre: "Une avenue comme à Nice", texte: "L'avenue des Régates, au bord de la mer, a été imaginée sur le modèle de la promenade des Anglais, à Nice. Elle est dans le quartier du « Nice havrais », bien sûr !", dessin: "plage", source: "[3]" },
  { titre: "Une poste belge en France", texte: "Pendant la guerre de 14-18, un bureau de poste belge fonctionnait à Sainte-Adresse, avec ses propres timbres. Une grande boîte aux lettres rouge le rappelle encore.", dessin: "boite", source: "[2] [3]" },
  { titre: "Un phare sous la lune", texte: "Le grand peintre anglais Turner a peint les deux anciens phares de la Hève en 1844. C'est une aquarelle, avec la lune qui se lève.", dessin: "phare", source: "[5]" },
  { titre: "Les initiales de Sarah Bernhardt", texte: "L'ancienne maison de la comédienne existe toujours à Sainte-Adresse. On y voit encore ses initiales et des fresques en faïence.", dessin: "manoir", source: "[5]" },
  { titre: "Le roi d'Angleterre est passé par là", texte: "En août 1415, Henri V d'Angleterre a débarqué ici avec son armée. Deux mois plus tard, c'était la bataille d'Azincourt.", dessin: "bateau", source: "[1]" },
  { titre: "Capitale belge, mais ville française", texte: "Même quand elle était la capitale de la Belgique, Sainte-Adresse est toujours restée française. Seuls les bureaux belges et leurs employés avaient un statut spécial.", dessin: "boite", source: "[2]" },
  { titre: "Ici, on est Dionysien", texte: "C'est le nom des habitants de Sainte-Adresse. Il vient de saint Denis : autrefois, la commune s'appelait Saint-Denis-Chef-de-Caux.", dessin: "eglise", source: "[3]" },
  { titre: "Une médaille olympique", texte: "Le cycliste Yavé Cahard est né à Sainte-Adresse en 1957. Il a gagné la médaille d'argent de vitesse aux Jeux olympiques de Moscou, en 1980.", dessin: "blason", source: "[3]" },
  { titre: "2 000 Belges arrivent par la mer", texte: "Le soir du 13 octobre 1914, deux bateaux arrivent au Havre avec 2 000 Belges fatigués à bord. Leur gouvernement va s'installer à Sainte-Adresse.", dessin: "bateau", source: "[2] [4]" },
  { titre: "Le cap avait deux phares", texte: "Deux tours jumelles ont éclairé le cap de la Hève de 1775 à 1944. En 1863, elles ont été les premiers phares électriques de France.", dessin: "phare", source: "[1] [3]" },
  { titre: "Un écrivain au conseil municipal", texte: "Alphonse Karr a rendu Sainte-Adresse célèbre avec ses romans. Il a aussi été conseiller municipal de la ville, de 1843 à 1849.", dessin: "manoir", source: "[3]" },
  { titre: "Regarde le blason de près", texte: "Au milieu du blason de la ville, il y a les couleurs de la Belgique. C'est un souvenir de la guerre de 14-18.", dessin: "blason", source: "[3]" },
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

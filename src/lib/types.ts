export type Membre = {
  id: string;
  nom: string;
  email: string;
  tel?: string;
  type: "Adulte" | "Etudiant";
  ok?: boolean;
  paymentMethod?: "online" | "virement";
  paymentDate?: string;
  // 💶 Montant réellement encaissé (réduction, geste…). Vide = tarif normal du type.
  // Utilisé par la trésorerie, les stats et le reçu. Remis à zéro à chaque nouvelle saison.
  montantPaye?: number;
  // ⏸ Mis de côté par le bureau (inscription d'une personne inconnue, à vérifier…).
  // Affiché à part dans l'admin ; jamais supprimé automatiquement ni relancé.
  enAttente?: boolean;
  // 👫 F = fille/femme, H = garçon/homme — sert à n'envoyer les mails des tournois
  // Femmes / Hommes qu'aux personnes concernées (Mixte / Libre : tout le monde)
  sexe?: "F" | "H";
  // 🎓 Justificatif de scolarité (tarif étudiant) — bucket privé « justificatifs »
  justificatif?: { path: string; name: string; type: string; uploadedAt: string; saison: string };
  code?: string; // code personnel (4+ chiffres) pour l'espace membre
  newsOptIn?: boolean; // accepte de recevoir les infos tournois & rappels
  photoConsent?: boolean; // autorise l'utilisation de photos prises lors des événements
  // ✏️ Changements d'email / téléphone faits par l'adhérent depuis son espace (10 derniers, le plus récent d'abord)
  coordonneesModifiees?: { at: string; champ: "email" | "tel" | "type" | "nom"; avant: string; apres: string }[]; // affiché dans l'admin toute la saison (effacé au changement de saison)
  infosConfirmees?: { saison: string; le: string }; // ✅ l'adhérent a confirmé ses informations au renouvellement
  // 📜 Preuve d'acceptation des CGU, CGV et de la politique de confidentialité — notée par le serveur, jamais modifiable depuis l'admin
  conditionsAcceptees?: { saison: string; le: string; origine: "inscription" | "renouvellement" | "espace"; textes: string; reglement?: string };
  // 💶 Tarif adulte remisé demandé pour une saison (accordé ou refusé par le bureau, à redemander chaque saison)
  remise?: { statut: "demandee" | "acceptee" | "refusee"; saison: string; origine: "inscription" | "renouvellement"; demandeLe: string; decideLe?: string; par?: string };
  // ⚠️ Paiement HelloAsso à vérifier (montant trop faible ou autre formulaire) — noté par le serveur
  paiementAlerte?: { le: string; recu?: number; attendu: number; formulaire?: string; motif: "montant" | "formulaire" };
  vuLe?: string; // 👀 jour de la dernière visite sur l'espace adhérent (AAAA-MM-JJ) — noté par le serveur, visible par le propriétaire seul
  // 🔕 Ids de tournois pour lesquels le membre a explicitement dit "pas intéressé".
  // Le système n'enverra pas le rappel de ces tournois.
  tournoisIgnored?: string[];
  // 🚪 Le membre a indiqué qu'il ne souhaite PAS renouveler son adhésion pour
  // cette saison-là (format "y1-y2", ex: "2024-2025"). Le système n'envoie plus
  // les rappels de cotisation (10 jours et 1 jour avant) pour cette saison.
  // À la saison suivante, la valeur ne matche plus → les rappels reprennent.
  renewalSkippedFor?: string;
  // 💳 Historique des envois du mail « Rappel virement » avec le RIB en PJ.
  // Chaque entrée = date ISO de l'envoi. Permet d'afficher en admin combien
  // de fois et quand on a relancé le membre par virement.
  virementRemindersSent?: string[];
  // 💸 Historique des envois du mail « Rappel paiement » (bouton AlarmClock).
  // Chaque entrée = date ISO de l'envoi. Permet d'éviter d'envoyer plusieurs
  // rappels rapprochés au même adhérent.
  paymentRemindersSent?: string[];
};

export type FactureFile = {
  path: string;
  name: string;
  type: string;
  size: number;
};

export type Facture = {
  id: string;
  date: string;
  desc: string;
  montant: number;
  files?: FactureFile[];
};

// 💶 Autre recette (argent qui entre hors cotisations : cotisation gardée après un remboursement partiel, don, buvette…)
export type Recette = {
  id: string;
  date: string;
  desc: string;
  montant: number;
};

export type Tournoi = {
  id: string;
  name: string;
  date: string;
  dateLimit?: string | null; // date limite d'inscription (format YYYY-MM-DD ou DD/MM/YYYY)
  type?: string | null;
  quota?: number | null;
  description?: string | null; // explication libre, facultative, affichée sur la fiche du tournoi
  saison?: string; // ex: "2024-2025", auto-renseigné à la création
  closed?: boolean; // fermé automatiquement quand la date limite est dépassée
  archiveAuto?: boolean; // false = remis dans la saison par le bureau : plus rangé tout seul 3 jours après sa date
};

/** 🤝 « Je cherche un partenaire » (moi : envoyé aux adhérents ; membreId et le : admin seulement) */
export type CherchePartenaire = { id: string; tournoiId: string; nom: string; contact: string; mot?: string; moi?: boolean; membreId?: string; le?: string };
/** ⏳ Liste d'attente d'un tournoi complet (jusqua : une place est gardée pour ce binôme jusqu'à cette heure) */
export type AttenteTournoi = { id: string; tournoiId: string; joueurs: string; jusqua?: string; moi?: boolean; membreId?: string; le?: string };

export type InscritTournoi = {
  id: string;
  tournoiId: string;
  joueurs: string;
  resultat?: string | null; // ex: "3/25" (3ème sur 25 équipes)
  covoiturage?: {
    seats: number; // nombre de places proposées (0 = ne propose pas)
    depart?: string; // lieu de départ approximatif
    contact?: string; // moyen de contact (tel ou "via WhatsApp")
  } | null;
};

/** 🔒 Un visiteur reçoit les inscriptions SANS les noms. Juste après une connexion, l'espace adhérent s'ouvre avec
 *  cette version le temps de recevoir la complète : un nom absent devient un texte vide (sinon la page plante). */
export const inscritsAvecNoms = (l?: Partial<InscritTournoi>[] | null): InscritTournoi[] =>
  (l ?? []).map((i) => ({ ...i, joueurs: typeof i.joueurs === "string" ? i.joueurs : "" }) as InscritTournoi);

export type ActualiteImage = {
  url: string;
  path?: string; // chemin Supabase Storage (pour suppression)
  // 📸 Ids des adhérents présents sur la photo (admin uniquement, jamais public)
  people?: string[];
  // 🫥 Floutage (admin uniquement, jamais public) : personnes floutées, zones (0..1) et original rangé dans le stockage privé
  floutes?: string[];
  zonesFlou?: ZoneFlou[];
  original?: { path: string };
};

export type ZoneFlou = { x: number; y: number; w: number; h: number; membreId?: string };

export type Actualite = {
  id: string;
  title: string;
  description: string;
  images?: ActualiteImage[]; // galerie complète, [0] = image principale affichée dans le carrousel
  // Champs legacy (compat ascendante pour anciennes actus)
  imageUrl?: string;
  imagePath?: string;
  // Petite étiquette au-dessus du titre (ex. « Boutique », « Assemblée générale »), facultative
  categorie?: string;
  createdAt: string;
  private?: boolean;
  // 🔗 Bouton vers un endroit du site (clé de LIENS_ACTU) et son texte personnalisé (facultatif)
  lien?: string;
  lienTexte?: string;
  // 🙈 Masquée : gardée dans l'admin mais invisible sur le site (ni visiteurs, ni adhérents)
  masquee?: boolean;
};

// Helper pour récupérer la liste normalisée des images d'une actualité
export function actualiteImages(a: Actualite): ActualiteImage[] {
  if (a.images && a.images.length > 0) return a.images;
  if (a.imageUrl) return [{ url: a.imageUrl, path: a.imagePath }];
  return [];
}

// ─── Engagement adhérents : sondages, questions AG, comptes-rendus ───

export type Poll = {
  id: string;
  question: string;
  options: string[]; // ex: ["Oui", "Non", "Peut-être"] ou dates ["20 sept", "27 sept"]
  votes: { membreId: string; optionIdx: number; date: string }[]; // 1 vote par membre
  createdAt: string;
  closed?: boolean;
  multipleChoice?: boolean; // si true, le membre peut voter pour plusieurs options
  saison?: string; // pour archivage
};

/** ❓ Question posée au bureau par un adhérent depuis le site (toute l'année, hors AG) */
export type QuestionBureau = {
  id: string;
  membreId: string;
  auteurNom: string;
  texte: string;
  publique: boolean; // true = « pour tous » (visible par les adhérents, sans le nom, une fois répondue) ; false = perso
  createdAt: string;
  reponse?: string;
  reponseDate?: string;
  reponduPar?: string;
  reponseEnvoyeeLe?: string; // ✉️ réponse envoyée par mail à l'adhérent
  traitee?: boolean; // ✓ traitée (répondue, ou réglée autrement)
};

export type AGItem = {
  id: string;
  type: "question" | "amelioration"; // question à l'AG ou idée d'amélioration
  text: string;
  anonymous: boolean;
  authorMembreId?: string | null;
  authorNom?: string | null;
  createdAt: string;
  saison?: string;
  reponse?: string | null; // réponse du bureau
  reponseDate?: string;
  resolved?: boolean;
};

// 📝 Brouillon d'email partagé entre admins
export type EmailDraft = {
  id: string;
  subject: string;
  body: string;
  targetMode: "all" | "paid" | "unpaid" | "news" | "custom" | "";
  customMembreIds?: string[]; // ids des adhérents sélectionnés si targetMode === "custom"
  extraEmails?: string[];     // emails externes ajoutés
  variant?: "default" | "urgent" | "annonce" | "bonne_nouvelle" | "info";
  // Programmation : si scheduledAt est défini, le brouillon sera envoyé automatiquement
  // par le cron à cette date/heure (ISO timestamp). Sinon c'est juste un brouillon manuel.
  scheduledAt?: string;
  createdAt: string;          // ISO timestamp
  updatedAt: string;          // ISO timestamp
  createdBy?: string;         // email de l'admin créateur
  updatedBy?: string;         // email de l'admin qui a modifié en dernier
};

// 📑 Document officiel partagé avec les adhérents (rapport financier, charte, etc.)
export type OfficialDoc = {
  id: string;
  title: string;
  type: "rapport_financier" | "charte" | "rapport_moral" | "autre";
  content?: string;      // texte libre (résumé / aperçu), optionnel si PDF
  pdfUrl?: string;       // lien public Supabase Storage
  pdfPath?: string;      // chemin Supabase Storage (pour suppression)
  pdfName?: string;      // nom du fichier original
  saison?: string;       // ex: "2025-2026" pour traçabilité
  createdAt: string;
  order?: number;        // pour trier (asc), définit l'ordre d'affichage
};

// ❓ Question/réponse de la FAQ adhérents
export type FaqItem = {
  id: string;
  question: string;
  answer: string;     // texte libre, retours à la ligne préservés
  category?: string;  // ex: "Inscription", "Paiement", "Tournois", "Mon compte"
  order?: number;     // pour trier (asc)
};

// ❓ Question posée par un adhérent, en attente de réponse admin
export type FaqPendingQuestion = {
  id: string;
  question: string;
  membreId: string;
  membreNom: string;   // capturé au moment de la soumission
  membreEmail: string;
  createdAt: string;   // ISO timestamp
};

// 👕 Commande de t-shirt par un adhérent
export type TshirtOrder = {
  id: string;
  membreId?: string;       // si commandé depuis l'espace membre (lien avec l'adhérent)
  nom: string;
  prenom: string;
  taille: string; // une des TSHIRT_SIZES_ALL
  // 👤 Sexe pour le t-shirt (homme ou femme) : les tailles peuvent différer.
  // Pris du membre.sexe si connu, sinon demandé au moment de la commande.
  sexe?: "H" | "F";
  nomFloque?: string;      // nom/surnom à floquer sur le t-shirt (optionnel)
  couleur?: string;        // 🎨 couleur choisie (parmi tshirtColors)
  createdAt: string;       // ISO timestamp
  status?: "pending" | "ordered" | "delivered"; // pour suivi admin
  paid?: boolean;          // 💳 payé (coché par le bureau)
  paidAt?: string;
  relances?: string[];     // dates des relances de paiement envoyées
  paiementRef?: string; // numéro d'achat HelloAsso (le même achat est annoncé deux fois)
  paidVia?: string;        // "helloasso" si marqué payé automatiquement par HelloAsso
  notes?: string;          // note admin libre
  saison?: string;
  arriveeNotifieeLe?: string; // 📦 mail « ton t-shirt est arrivé au magasin » envoyé le (ISO)
  // 🙋 Demande de changement envoyée par l'adhérent (commande payée = plus modifiable par lui)
  demande?: {
    texte: string;
    le: string; // ISO
    statut: "en_attente" | "acceptee" | "refusee";
    reponse?: string; // réponse du bureau, visible par l'adhérent
    reponduLe?: string;
  };
};

// 🖼️ Photo du catalogue t-shirts (en plus du PDF)
export type TshirtPhoto = {
  url: string;
  path: string;
  name: string;
  legende?: string; // légende optionnelle affichée sous la photo
};

export type ReunionReport = {
  id: string;
  title: string;
  // 📑 Types unifiés "Documents officiels" : comptes-rendus + rapports +
  // charte. Tout passe désormais par cette même structure.
  type: "debut_saison" | "fin_saison" | "ag" | "rapport_financier" | "charte" | "rapport_moral" | "autre";
  date: string; // YYYY-MM-DD
  content: string; // texte libre, supporte les retours à la ligne
  pdfUrl?: string; // PDF du compte-rendu (optionnel)
  pdfPath?: string; // chemin Supabase Storage pour suppression
  pdfName?: string; // nom du fichier original
  saison?: string;
  createdAt: string;
  // 👁️ Visibilité côté adhérent. Undefined ou true = visible. False = masqué
  // (le document reste en DB mais n'apparaît pas dans la modale Documents officiels).
  visible?: boolean;
  // 📎 Si true, le PDF de ce document est joint automatiquement au mail de
  // confirmation de paiement / bienvenue (utile pour la charte, le rapport
  // moral, etc. que les nouveaux adhérents doivent connaître dès l'inscription).
  attachToWelcome?: boolean;
};

export type SeasonArchive = {
  y1: number;
  y2: number;
  membresCount: number;
  config_tournois: Tournoi[];
  inscrits_tournoi: InscritTournoi[];
  // Engagement archivé avec la saison
  polls?: Poll[];
  agItems?: AGItem[];
  reunionReports?: ReunionReport[];
  // 💰 Comptabilité de la saison : factures/dépenses archivées au changement
  // de saison pour ne pas polluer la nouvelle saison avec les dépenses passées.
  // Permet de garder un historique consultable saison par saison.
  factures?: Facture[];
  recettes?: Recette[]; // 💶 autres recettes de la saison
  // 🗂️ Photo de la saison au moment du changement (pour refaire plus tard bilan et émargement) — admin seulement
  adherents?: { nom: string; type: "Adulte" | "Etudiant"; ok: boolean; montant?: number; sexe?: "H" | "F"; email?: string; tel?: string; paymentDate?: string; paymentMethod?: "online" | "virement"; conditionsAcceptees?: Membre["conditionsAcceptees"] }[];
  prix?: { Adulte: number; Etudiant: number };
  reportPrecedent?: number;
  // 🗂️ Rangés aussi avec leur saison (2026-12-11) : inter-clubs et événements d'agenda passés, commandes de t-shirts
  interclubs?: InterClub[];
  tshirtOrders?: TshirtOrder[];
  agendaEvents?: AgendaEvent[];
  archiveeLe?: string; // AAAA-MM-JJ : jour du changement de saison
};

// 🏆 Tournoi inter-clubs : chaque club invité reçoit un lien unique (token)
// vers une page dédiée où il inscrit ses binômes, dans la limite de son quota.
export const INTERCLUB_NIVEAUX = ["Débutant", "Intermédiaire", "Confirmé", "Très confirmé"] as const;

export type InterClubBinome = {
  id: string;
  joueur1: string;
  joueur2: string;
  niveau: string;
  createdAt: string;
  membres?: string[]; // 🏠 tournoi interne : ids des 2 adhérents du binôme
  tire?: boolean; // 🎲 binôme formé par le tirage au sort
};

export type InterClubClub = {
  id: string;
  nom: string;
  token: string; // secret du lien d'inscription du club
  code?: string; // code d'accès à donner au club en plus du lien (vide = lien seul)
  quota: number; // nombre maximum de binômes
  contact?: string; // email / téléphone du référent (facultatif)
  binomes: InterClubBinome[];
  updatedAt?: string;
};

export type InterClub = {
  id: string;
  name: string;
  date: string; // YYYY-MM-DD
  type?: string; // Mixte | Hommes | Femmes | Libre
  niveaux: string[];
  dateLimit?: string; // dernier jour d'inscription (YYYY-MM-DD) inclus
  deroulement?: string; // horaires, format, règles…
  salleNom?: string;
  salleAdresse?: string;
  sallePhotoUrl?: string;
  sallePhotoPath?: string;
  closed?: boolean; // inscriptions fermées manuellement
  clubs: InterClubClub[];
  createdAt: string;
  live?: InterClubLive; // 🏁 Gestion du jour J (poules, scores, classements)
  interne?: boolean; // 🏠 tournoi entre adhérents du SACCB (pas de clubs invités)
  visible?: boolean; // 🏠 tournoi interne montré aux adhérents (sinon en préparation)
  aTirer?: { id: string }[]; // 🎲 tournoi interne : adhérents qui attendent le tirage au sort des binômes
  notifieLe?: string; // date du dernier mail « tournoi ouvert » envoyé aux adhérents
  liveAvantReset?: { at: string; live: InterClubLive; origine?: "reset" | "restauration" }; // ♻️ jour J tel qu'il était avant « Arrêter et réinitialiser » ou avant une restauration
  programme?: PhaseProgramme[]; // 📋 Phases prévues à l'avance (brassage, 2ᵉ tour, finale…) : servent au jour J et au règlement
};

// 📋 Une phase prévue dans le programme du tournoi
export type PhaseProgramme = { nom: string; poules: number; format: LiveFormat };

// ─── 🏁 Jour J d'un tournoi inter-clubs ───
// Une équipe = un binôme inscrit (son id). Chaque phase est faite de poules
// où tout le monde se rencontre ; la phase suivante est générée à partir des classements.
export type LiveFormat = {
  sets: 1 | 3; // 1 set sec, ou 2 sets gagnants
  points: number; // 12, 14, 18, 21…
  cassant: boolean; // true = le 1er à N points gagne (pas de 2 points d'écart)
};

export type LiveMatch = {
  id: string;
  a: string; // id équipe
  b: string;
  sa?: number[]; // points de a, set par set
  sb?: number[];
  etat?: "saisi" | "valide"; // saisi par un club → confirmé par l'adversaire ou l'organisation
  par?: string; // id du club qui a saisi, ou "admin"
  forfait?: string; // id de l'équipe déclarée forfait (RGC FFBaD 3.4.2 : défaite 0-21, compte -1)
  corrige?: boolean; // ✏️ l'adversaire a corrigé le score : la 1ʳᵉ équipe doit confirmer ou contester
  conteste?: boolean; // ❓ la 1ʳᵉ équipe conteste la correction → la table de marque vient au terrain
  ancien?: { sa?: number[]; sb?: number[]; par?: string }; // score saisi avant le désaccord
  historique?: { at: string; par: string; action: string; sa?: number[]; sb?: number[] }[]; // 🕘 qui a fait quoi, et quand
  at?: string;
};

export type LivePoule = {
  id: string;
  nom: string; // "Poule A"
  equipes: string[];
  matchs: LiveMatch[];
  retirees?: string[]; // équipes qui ont arrêté : leurs résultats ne comptent plus (RGC FFBaD 3.4.4)
  ordreManuel?: string[]; // ✋ classement ajusté à la main par la table de marque (remplace le calcul)
};

export type LivePhase = {
  id: string;
  nom: string; // "Brassage", "2ᵉ tour", "Finale"…
  mode: "brassage" | "niveau"; // brassage = poules équilibrées ; niveau = poule 1 = les meilleurs
  format: LiveFormat;
  poules: LivePoule[];
  terminee?: boolean;
};

export type InterClubLive = {
  liveToken: string; // lien « écran géant » (lecture seule)
  phases: LivePhase[];
  termine?: boolean;
  startedAt: string;
};

/** 📅 Événement ajouté à la main dans l'agenda du club (soirée, AG, stage…) */
export type AgendaEvent = {
  id: string;
  titre: string;
  date: string; // YYYY-MM-DD
  heureDebut?: string; // HH:MM
  heureFin?: string;
  lieu?: string;
  description?: string;
};

/** 🏛️ Assemblée générale préparée par le bureau. Les réponses et les envois sont tenus par le serveur (supabase/functions/public-api/assemblees.ts) */
export type Assemblee = {
  id: string;
  genre: "ordinaire" | "extraordinaire";
  date: string; // YYYY-MM-DD
  heure: string; // HH:MM
  lieu: string;
  ordre: string[]; // ordre du jour, un point par élément
  mot: string; // mot du bureau, facultatif
  maxPouvoirs: number; // pouvoirs par personne (0 : pas de maximum)
  quorum: number; // présents + pouvoirs qu'il faut (0 : pas de minimum)
  tous: boolean; // convoque aussi ceux qui n'ont pas encore payé la saison
  saison: string;
  creeLe: string;
  annulee?: string;
};

/** 🚪 Demande d'inscription d'une personne que le club ne connaît pas encore (action add_membre) */
export interface DemandeInscription {
  id: string;
  nom: string;
  email: string;
  tel: string;
  type: "Adulte" | "Etudiant";
  paymentMethod?: "online" | "virement";
  demandeLe: string;
  dejaVenu?: string; // saison où cette personne était adhérente
  justificatif?: { path: string; name: string };
  paiement?: { le: string; montant?: number }; // a payé avant la réponse
}

export type DB = {
  membres: Membre[];
  factures: Facture[];
  recettes?: Recette[]; // 💶 autres recettes de la saison (hors cotisations)
  inscrits_tournoi: InscritTournoi[];
  config_tournois: Tournoi[];
  actualites: Actualite[];
  actualitesReservees?: number; // (site public) nombre d'actus réservées aux adhérents
  y1: number;
  y2: number;
  insc_open: boolean;
  quota?: number;
  whatsappLink?: string; // lien d'invitation groupe WhatsApp (admin uniquement — jamais public)
  // ☎️ Numéro d'astreinte, montré en haut de l'espace adhérent (adhérents à jour seulement, jamais public)
  astreinteTel?: string;
  astreinteNote?: string; // qui répond, quand (facultatif)
  whatsappEnabled?: boolean; // public : un groupe WhatsApp existe (le lien est réservé aux adhérents payés)
  // 🚪 Qui peut s'inscrire : une personne inconnue envoie une demande, le bureau répond (false = vérification coupée)
  validationInscriptions?: boolean;
  invitesInscription?: { id: string; nom: string; ajouteLe?: string }[]; // notées d'avance : inscription directe
  demandesInscription?: DemandeInscription[]; // tenu par le serveur
  cherchePartenaire?: CherchePartenaire[]; // 🤝 tenu par le serveur (adhérents à jour seulement)
  attenteTournois?: AttenteTournoi[]; // ⏳ tenu par le serveur, dans l'ordre d'arrivée
  attenteReouverture?: { id: string; email: string; le: string }[]; // « Me prévenir à la réouverture » (tenu par le serveur)
  mailsBloques?: { le: string; liste: { email: string; raison: string; le?: string }[] }; // 📭 adhérents que Brevo bloque (relevé chaque jour)
  sauvegardePC?: string; // 🌙 dernière sauvegarde faite par le PC du propriétaire
  telConfiance?: { id: string; nom: string; depuis: string }; // 📱 téléphone de confiance (propriétaire seul), jamais sa preuve
  clePC?: { creee: boolean; creeLe?: string; utiliseeLe?: string }; // 🔑 clé du PC de sauvegarde : ses dates (propriétaire seul), jamais la clé
  sauvegardeSecours?: { mailLe?: string; mails?: number; alerteLe?: string; alerteA?: string }; // le PC ne répond plus : sauvegardes envoyées par mail
  insc_close_date?: string; // date de fermeture des inscriptions (YYYY-MM-DD) pour les rappels
  archives?: SeasonArchive[]; // historique des saisons précédentes
  adminEmails?: { email: string; readOnly?: boolean; permissions?: string[] }[]; // emails ayant accès au panneau admin via l'espace membre
  adminCredentials?: { email: string; code: string; readOnly?: boolean; permissions?: string[] }[]; // codes admin indépendants des adhérents
  contactEmails?: string[]; // emails recevant les messages du formulaire de contact
  reportPrecedent?: number; // report de trésorerie des saisons précédentes
  // Si true, les rappels de cotisation ne sont PAS envoyés (utile lors d'une
  // réouverture temporaire des inscriptions pour un nouvel adhérent — pas la peine
  // de spammer tous les adhérents avec des rappels qui ne les concernent pas)
  seasonRemindersDisabled?: boolean;
  // Engagement adhérents (saison courante, archivés dans SeasonArchive lors du changement de saison)
  polls?: Poll[];
  agItems?: AGItem[];
  questionsBureau?: QuestionBureau[]; // ❓ questions au bureau (espace adhérent, toute l’année)
  reunionReports?: ReunionReport[];
  // Toggle global (deprecated, gardé pour rétrocompat — équivaut à pollsOpen + agOpen tous les 2)
  engagementOpen?: boolean;
  // Toggles séparés pour activer/désactiver indépendamment chaque sous-section
  pollsOpen?: boolean;   // Sondages visibles côté public
  agOpen?: boolean;      // Section AG (questions + idées) visible côté public
  reportsOpen?: boolean; // Comptes-rendus de réunion visibles côté public (dissocié des sondages)
  // 👕 Commande de t-shirts (membres connectés uniquement)
  tshirtOpen?: boolean; // Section commande t-shirt visible/ouverte dans l'espace membre
  tshirtDateLimite?: string; // 📅 AAAA-MM-JJ : commandes fermées automatiquement le lendemain (heure de Paris)
  tshirtLieuRetrait?: string; // 🏬 Magasin où l'on récupère les t-shirts (Intersport si vide)
  tshirtPrice?: number; // Prix unitaire du t-shirt (€) — optionnel, affiché côté membre
  tshirtPaymentUrl?: string; // 💳 lien HelloAsso pour payer le t-shirt en ligne (facultatif)
  // 📏 Tailles proposées aux adhérents (parmi TSHIRT_SIZES_ALL).
  // tshirtSizes = ancien champ commun H/F. Reste utilisé comme fallback si
  // tshirtSizesH/F pas renseignés (compat ascendante). Les nouveaux réglages
  // utilisent tshirtSizesH (hommes) et tshirtSizesF (femmes) pour proposer
  // les bonnes tailles selon le sexe de l'adhérent.
  tshirtSizes?: string[];
  tshirtSizesH?: string[]; // 👕 Tailles proposées aux hommes
  tshirtSizesF?: string[]; // 👚 Tailles proposées aux femmes
  agendaEvents?: AgendaEvent[]; // 📅 événements ajoutés à la main dans l'agenda
  assemblees?: Assemblee[]; // 🏛️ assemblées générales (Sondages & AG → Assemblée générale)
  reponsesAG?: { id: string; choix: string; a?: string; le: string }[]; // 🏛️ « je viens », « je donne mon pouvoir »… (id : « assemblée|adhérent »)
  envoisAG?: Record<string, { le: string }>; // 🏛️ convocations parties
  agendaMasques?: string[]; // 📅 tournois retirés de l'agenda (ids « t-… » / « ic-… »), le tournoi lui-même reste
  tshirtColors?: string[]; // 🎨 Couleurs proposées (vide = pas de choix de couleur)
  tshirtCatalogue?: { url: string; path: string; name: string }; // 📄 catalogue PDF des couleurs/modèles, visible par les adhérents
  tshirtPhotos?: TshirtPhoto[]; // 🖼️ photos du catalogue (en plus ou à la place du PDF), visibles par les adhérents
  tshirtOrders?: TshirtOrder[]; // Commandes reçues (centralisées dans l'admin)
  interclubs?: InterClub[]; // Tournois inter-clubs (liens d'inscription par club)
  // ❓ FAQ adhérents : visible sur la home + page /faq
  faqOpen?: boolean; // Affiche/cache la section FAQ côté public
  faqItems?: FaqItem[];
  faqPending?: FaqPendingQuestion[]; // Questions soumises par adhérents en attente de réponse admin
  // 📝 Brouillons d'emails partagés entre admins (préparés à l'avance, envoyés plus tard
  // ou programmés à une date/heure précise)
  emailDrafts?: EmailDraft[];
  // ✍️ Signature commune ajoutée automatiquement à la fin de chaque nouveau mail manuel
  // (texte libre, retours à la ligne préservés). Modifiable par l'admin dans Paramètres
  // saison. Pré-remplie dans le formulaire, l'admin peut la modifier ou la retirer.
  emailSignature?: string;
  // 💳 RIB de l'association pour les rappels de paiement par virement.
  // Stocké dans Supabase Storage (bucket REPORTS_BUCKET), joint au mail
  // « Rappel virement » envoyé depuis MembresAdmin.
  ribPdfUrl?: string;
  ribPdfPath?: string;
  ribPdfName?: string;
  // 🏆 URL de l'appli partenaire « Smash » pour gérer les mini-tournois entre
  // adhérents pendant les entraînements. Lien permanent partagé : tout adhérent
  // connecté peut l'ouvrir, créer/consulter/réinitialiser un mini-tournoi.
  // Si vide, le bouton n'apparaît pas dans Mon espace.
  smashUrl?: string;
  // 📑 Documents officiels (rapport financier, charte, rapport moral, etc.) visibles
  // par les adhérents connectés via une modale dans Mon espace. Toggle d'activation
  // global officialDocsOpen pour contrôler la visibilité (typiquement activé après AG).
  officialDocs?: OfficialDoc[];
  officialDocsOpen?: boolean;
  // Règles de l'association (texte libre + PDF optionnel, NON archivé avec les saisons — reste permanent)
  clubRules?: string;
  clubRulesPdfUrl?: string;
  clubRulesPdfPath?: string;
  clubRulesPdfName?: string;
  // Historique des emails envoyés manuellement par l'admin
  emailHistory?: EmailLog[];
  // Messages reçus via le formulaire de contact public (boîte de réception partagée)
  contactMessages?: ContactMessage[];
  // 🚫 Expéditeurs bloqués du formulaire de contact : « nom@domaine.fr » ou « @domaine.fr » (jamais un domaine de messagerie très répandu)
  contactBloques?: string[];
  // Nom du président (utilisé dans les reçus, signatures, etc.)
  presidentName?: string;
  // 👁️ Toggles de visibilité des sections publiques côté site (admin → "Visibilité sections")
  // undefined = visible (comportement par défaut, rétrocompat). false = caché.
  sectionsVisible?: {
    actualites?: boolean;
    tournois?: boolean;
    horaires?: boolean;
    palmares?: boolean;
    rules?: boolean;
    presentation?: boolean;
    inscription?: boolean;
    agenda?: boolean;
    questions?: boolean; // ❓ questions au bureau (espace adhérent)
    classementBwf?: boolean; // 🏸 classement mondial BWF + tournois (accueil)
  };
  // 🏸 Classement mondial BWF et calendrier : relevés chaque jour par le serveur (cron_classement_bwf), jamais saisis à la main
  classementBwf?: import("./classementBwf").ClassementStocke | null;
  // 📊 Analytics : compteurs journaliers (limite 90 jours, plus anciens auto-supprimés)
  analyticsDaily?: AnalyticsDay[];
  // 🔐 Log des connexions admin réussies (50 dernières max)
  adminLoginLog?: { email: string; date: string; ip?: string }[];
  // 🕵️ Journal des actions admin (envoyé par le serveur au seul propriétaire du site)
  adminJournal?: { at: string; email: string; ip?: string; actions: string[]; annulable?: boolean; annule?: string; annulee?: { at: string; par: string } }[]; // annule : cette ligne est l'annulation de l'action faite à cette heure-là
  lastBackupExport?: string; // dernière sauvegarde complète téléchargée
  securiteBlocages?: { ip: string; action: string; motif: string; n: number; debut: string; fin: string }[]; // 🚨 requêtes bloquées par le serveur (propriétaire uniquement)
  // 👔 Membres du bureau (visibles par les adhérents connectés)
  bureauMembers?: BureauMember[];
  // 🔑 Activer la double authentification par email pour les admins
  require2FA?: boolean;
  // 🚨 Verrou d'urgence : tant qu'il est actif, seul le propriétaire accède à l'administration.
  // Posé / retiré uniquement par l'action serveur admin_verrou_admin (réservée au propriétaire).
  verrouAdmin?: { actif: boolean; le: string; par: string };
  checklistRentree?: { saison: string; faits: string[] }; // ✅ liste « début de saison » cochée par le bureau (repart à zéro chaque saison)
  // 🔑 Codes 2FA en attente (purgés auto à l'expiration). Stockés en DB
  // car les Edge Functions sont stateless.
  twoFAPending?: { email: string; codeHash: string; expires: number }[];
  // 💾 Backup email automatique mensuel
  backupEmailConfig?: {
    enabled: boolean;
    email: string; // email de destination
    lastSentAt?: string; // ISO timestamp du dernier envoi
  };
  // 🎤 Mode présentation : toutes les sections visibles pour tout le monde
  presentationMode?: boolean;
  presentationModeRemoved?: boolean;
  // 👋 Anciens membres supprimés (non-payés après date limite)
  formerMembers?: FormerMember[];
  // 🔧 Mode maintenance : bloque l'accès au site public
  maintenanceMode?: boolean;
  // 📝 Bloc-notes partagé entre admins
  adminNotes?: AdminNote[];
  // ⚙️ Configuration dynamique du club (modifiable dans l'admin)
  clubConfig?: ClubConfig;
};

export type ScheduleSlot = {
  jour: string;  // ex: "Lundi", "Jeudi", "Samedi"
  heure: string; // ex: "18h30 → Fermeture"
};

export type ClubConfig = {
  prixAdulte?: number;      // default 50
  prixEtudiant?: number;    // default 30
  prixRemise?: number;      // 💶 tarif adulte remisé (défaut : prix étudiant) — jamais affiché sur le site
  horaires?: ScheduleSlot[];// default: Lundi/Jeudi/Samedi
  salleName?: string;       // default "Salle Paul Vatine"
  salleAdresse?: string;    // default "30bis Rue Georges Boissaye du Bocage, 76310 Sainte-Adresse"
  foundedYear?: number;     // default 2022
  helloassoUrls?: {
    page?: string;     // page principale de l'asso sur HelloAsso
    mixte?: string;
    adulte?: string;
    etudiant?: string;
    remise?: string;   // 💶 lien de paiement du tarif adulte remisé (défaut : lien étudiant)
  };
};

export type FormerMember = {
  nom: string;
  email: string;
  type: "Adulte" | "Etudiant";
  removedAt: string;   // ISO date de suppression
  saison: string;      // ex: "2025-2026"
  // Gardés depuis le 11/12/2026 (fiche complète sauf le code)
  conditionsAcceptees?: Membre["conditionsAcceptees"];
  tel?: string;
  sexe?: "F" | "H";
  newsOptIn?: boolean;
  photoConsent?: boolean;
  paymentMethod?: "online" | "virement";
  justificatif?: { path: string; name: string; type: string; uploadedAt: string; saison: string };
};

export type AdminNote = {
  id: string;
  content: string;
  author: string; // nom ou email de l'admin
  createdAt: string;
  updatedAt?: string;
};

export type BureauMember = {
  id: string;
  prenom: string;
  nom: string;
  role: string; // ex: "Président", "Trésorier", "Secrétaire"
  description?: string; // petit mot / mission de la personne
};

export type AnalyticsDay = {
  date: string; // YYYY-MM-DD
  views: number;
  paths?: Record<string, number>;
  refs?: Record<string, number>;
  devices?: Record<string, number>;
};

export type ContactMessage = {
  id: string;
  name: string;
  email: string;
  message: string;
  createdAt: string; // ISO timestamp
  respondedBy?: string;  // email de l'admin qui a marqué "répondu"
  respondedAt?: string;  // ISO timestamp
  archived?: boolean;    // masqué dans la liste principale
  lienSuspect?: boolean; // 🔗 le message contient un lien (probable hameçonnage) — rien n'est supprimé
  // 📨 Provenance du message : "form" = via formulaire contact du site (défaut),
  // "email_reply" = réponse par email à un mail envoyé par l'admin, captée
  // automatiquement via Brevo Inbound Parsing.
  source?: "form" | "email_reply";
  subject?: string; // utilisé pour les réponses email (sujet du fil)
  threadKey?: string; // permet de regrouper les réponses d'un même fil
};

export type EmailLog = {
  id: string;
  date: string; // ISO timestamp
  subject: string;
  body: string; // corps de l'email (pour ré-utilisation/consultation)
  recipientCount: number;
  recipientsPreview: string[]; // 3 premiers destinataires pour aperçu
  targetMode: string; // all | paid | unpaid | news | custom
  sentBy: string; // email de l'admin qui a envoyé OU "system" si automatique
  attachmentNames?: string[]; // noms des PJ (pas le contenu, pour économiser)
  status: "sent" | "partial" | "failed";
  sentCount?: number;
  totalCount?: number;
  // Type d'email pour le filtrage : manual / welcome / payment_confirmation /
  // payment_reminder / code_reset / code_forgot / contact_form / report_sent /
  // engagement_notification / poll_notification / tournament_notification /
  // season_reminder / tournament_reminder / new_season / cleanup_admin
  type?: string;
  // 🎨 Variante visuelle (urgent / annonce / bonne_nouvelle / info / default)
  variant?: string;
};

export const PRIX = { Adulte: 50, Etudiant: 30 } as const;
export const QUOTA_DEFAULT = 65;

// 🔒 Affichage public discret d'un nom : « Gabin Ranson » → « Gabin R. »
// (le nom complet reste en base et dans l'admin)
export function nomCourt(full: string): string {
  const parts = (full || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] || "";
  return `${parts[0]} ${parts[1].charAt(0).toUpperCase()}.`;
}
// Binôme « Gabin Ranson / Julie Martin » → « Gabin R. / Julie M. » (séparateurs / & , + conservés)
export function joueursCourts(joueurs: string): string {
  return (joueurs || "").split(/(\s*[\/&,+]\s*)/).map((part, i) => (i % 2 === 1 ? part : nomCourt(part))).join("");
}

/**
 * 🙋 Questions et idées d'adhérents pour l'AG pas encore traitées (pas de réponse du bureau, pas de ✓) :
 * pastille rouge sur « Sondages & AG » et ligne dans le tableau de bord de l'admin.
 */
export function questionsAGATraiter(db: { agItems?: AGItem[] }): AGItem[] {
  return (db.agItems ?? []).filter((i) => i.resolved !== true);
}

/** ❓ Questions au bureau à traiter : ni réponse, ni ✓ « traitée » (pastille rouge, tableau de bord, alertes) */
export function questionsBureauATraiter(db: { questionsBureau?: QuestionBureau[] }): QuestionBureau[] {
  return (db.questionsBureau ?? []).filter((q) => !(q.reponse || "").trim() && q.traitee !== true);
}

/** 🔴 Total des pastilles rouges des rubriques que cet admin peut voir (point rouge sur le bouton ☰ du téléphone) */
export function sommePastilles(rubriques: { visible: boolean; badge?: number }[]): number {
  return rubriques.reduce((n, r) => n + (r.visible && r.badge && r.badge > 0 ? r.badge : 0), 0);
}

/**
 * « Prénom N. » pour chaque adhérent, sans confusion possible : si deux personnes donnent le même résultat
 * (Julie Martin / Julie Moreau), on ajoute des lettres du nom jusqu'à les distinguer (Julie Ma. / Julie Mo.).
 * Clé = nom complet (sans espaces autour).
 */
export function nomsCourtsUniques(noms: string[]): Map<string, string> {
  const uniques = [...new Set(noms.map((n) => (n || "").trim()).filter(Boolean))];
  const resultat = new Map(uniques.map((n) => [n, nomCourt(n)]));
  const abrege = (n: string, lettres: number) => {
    const [prenom, ...reste] = n.split(/\s+/);
    const famille = reste.join(" ");
    return famille.length <= lettres ? n : prenom + " " + famille.charAt(0).toUpperCase() + famille.slice(1, lettres).toLowerCase() + ".";
  };
  for (let lettres = 2; lettres <= 30; lettres++) {
    const groupes = new Map<string, string[]>();
    for (const [complet, court] of resultat) groupes.set(court.toLowerCase(), [...(groupes.get(court.toLowerCase()) ?? []), complet]);
    const doublons = [...groupes.values()].filter((g) => g.length > 1);
    if (doublons.length === 0) break;
    for (const g of doublons) for (const n of g) resultat.set(n, abrege(n, lettres));
  }
  return resultat;
}
/** Un binôme « Julie Martin / Paul Petit » affiché « Julie M. / Paul P. », en tenant compte des homonymes du club */
export function binomeCourt(joueurs: string, courts: Map<string, string>): string {
  return (joueurs || "").split(/(\s*[\/&,+]\s*)/).map((part, i) => (i % 2 === 1 ? part : courts.get(part.trim()) ?? nomCourt(part))).join("");
}

/** Équipes d'un tournoi entre adhérents, affichées « Prénom N. » (les pages des clubs invités gardent les noms complets) */
export function equipesCourtes<E extends { joueur1: string; joueur2: string }>(equipes: Record<string, E>): Record<string, E> {
  const courts = nomsCourtsUniques(Object.values(equipes).flatMap((e) => [e.joueur1, e.joueur2]));
  const court = (n: string) => courts.get((n || "").trim()) ?? n;
  return Object.fromEntries(Object.entries(equipes).map(([id, e]) => [id, { ...e, joueur1: court(e.joueur1), joueur2: court(e.joueur2) }]));
}

/** Résultat d'un binôme : « 3/25 » (3e sur 25). Lit aussi « 3e / 25 », « 3 sur 25 »… ; null si ce n'est pas une place */
export function lireResultat(r?: string | null): { rank: number; total: number } | null {
  const m = (r || "").trim().match(/^(\d+)\s*(?:er|ère|ere|e|è|ème|eme|ième)?\s*(?:\/|sur)\s*(\d+)$/i);
  const rank = m ? parseInt(m[1]) : 0, total = m ? parseInt(m[2]) : 0;
  return rank >= 1 && rank <= total ? { rank, total } : null;
}
/** Nom de joueur tapé à la main : un adhérent (à une majuscule, un accent ou un espace près) reprend son nom exact, sinon il ne verrait pas
 *  le tournoi dans son espace et n'aurait pas de rappel. Joueur extérieur : gardé tel quel. complet : un seul mot ne suffit pas → null */
export function nomJoueurSaisi(saisie: string, noms: string[], complet = false): string | null {
  const cle = (n: string) => n.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[\s-]+/g, " ").trim();
  const propre = saisie.replace(/\//g, " ").replace(/\s+/g, " ").trim();
  const adherent = noms.find((n) => n.trim() === propre) ?? noms.find((n) => cle(n) === cle(propre) || cle(n).split(" ").reverse().join(" ") === cle(propre));
  if (adherent) return adherent.trim();
  return complet && !propre.includes(" ") ? null : propre;
}
/** Ajout d'un binôme par le bureau : demande confirmation si l'un des deux est déjà inscrit à ce tournoi */
export function confirmerBinome(inscrits: InscritTournoi[], tournoiId: string, noms: string[]): boolean {
  const cle = (n: string) => n.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const cles = noms.map(cle);
  if (cles[0] === cles[1]) { alert("Choisis deux joueurs différents."); return false; }
  const deja = inscrits.find((i) => i.tournoiId === tournoiId && (i.joueurs || "").split(" / ").some((n) => cles.includes(cle(n))));
  return !deja || confirm(`Déjà inscrit à ce tournoi : ${deja.joueurs}.\n\nAjouter quand même ${noms.join(" / ")} ?`);
}
/** Résultat tapé dans l'admin, toujours enregistré « 3/25 » : vide → null ; illisible → message et undefined (on n'enregistre pas,
 *  sinon le palmarès et les podiums l'ignoreraient sans rien dire) */
export function resultatSaisi(texte: string): string | null | undefined {
  if (!texte.trim()) return null;
  const r = lireResultat(texte);
  if (r) return `${r.rank}/${r.total}`;
  alert("Écris la place, puis le nombre de binômes du tournoi.\n\nExemple : 3/25 pour 3e sur 25.");
  return undefined;
}

// 👕 Tailles de t-shirt : catalogue complet (ordre d'affichage) et tailles proposées par défaut
export const TSHIRT_SIZES_ALL = ["XS", "S", "M", "L", "XL", "XXL", "3XL"] as const;
export const TSHIRT_SIZES_DEFAULT = ["XS", "S", "M", "L", "XL"];
export function getTshirtSizes(db: { tshirtSizes?: string[] }): string[] {
  const s = TSHIRT_SIZES_ALL.filter((x) => (db.tshirtSizes ?? []).includes(x));
  return s.length > 0 ? s : TSHIRT_SIZES_DEFAULT;
}

/** Pourcentages arrondis dont le total fait TOUJOURS 100 (demande du bureau) : la dernière part non vide prend ce qui reste */
export function pourcentages(nombres: number[]): number[] {
  const total = nombres.reduce((s, n) => s + n, 0);
  if (total === 0) return nombres.map(() => 0);
  const p = nombres.map((n) => Math.round((n / total) * 100));
  const dernier = nombres.reduce((d, n, i) => (n > 0 ? i : d), 0);
  p[dernier] += 100 - p.reduce((s, x) => s + x, 0);
  return p;
}

// 👫 Hommes / femmes de la saison (page Statistiques) : inscrits et cotisations payées.
// « sans » = fiches où l'information manque : comptées à part, jamais devinées.
export function repartitionHommesFemmes(membres: Pick<Membre, "sexe" | "ok">[]) {
  const de = (sexe: "H" | "F") => membres.filter((m) => m.sexe === sexe);
  const h = de("H"), f = de("F"), connus = h.length + f.length;
  const [hPct, fPct] = pourcentages([h.length, f.length]);
  return {
    hTotal: h.length, hPayes: h.filter((m) => m.ok).length,
    fTotal: f.length, fPayes: f.filter((m) => m.ok).length,
    connus, sans: membres.length - connus,
    hPct, fPct,
  };
}

/** « Hommes : 30 (57 %)  |  Femmes : 23 (43 %) » pour les PDF ; vide si aucune fiche n'a l'information (vieilles saisons) */
export function texteHommesFemmes(membres: Pick<Membre, "sexe" | "ok">[]): string {
  const r = repartitionHommesFemmes(membres);
  if (r.connus === 0) return "";
  const [h, f, s] = pourcentages([r.hTotal, r.fTotal, r.sans]);
  return [`Hommes : ${r.hTotal} (${h} %)`, `Femmes : ${r.fTotal} (${f} %)`, ...(r.sans > 0 ? [`Non renseigné : ${r.sans} (${s} %)`] : [])].join("  |  ");
}

// 📏 Tailles proposées pour un sexe donné (H = hommes, F = femmes).
// Priorité : tshirtSizesH / tshirtSizesF (nouveau format) → tshirtSizes (ancien) → défaut.
// Si aucun sexe donné : union des deux listes (si l'adhérent n'a pas précisé).
export function getTshirtSizesFor(
  db: { tshirtSizes?: string[]; tshirtSizesH?: string[]; tshirtSizesF?: string[] },
  sexe?: "H" | "F",
): string[] {
  function pick(src?: string[]): string[] {
    const s = TSHIRT_SIZES_ALL.filter((x) => (src ?? []).includes(x));
    return s;
  }
  if (sexe === "H") {
    const s = pick(db.tshirtSizesH);
    if (s.length > 0) return s;
    return getTshirtSizes(db);
  }
  if (sexe === "F") {
    const s = pick(db.tshirtSizesF);
    if (s.length > 0) return s;
    return getTshirtSizes(db);
  }
  // Pas de sexe précisé : union H ∪ F (ou fallback ancien champ)
  const union = new Set<string>();
  pick(db.tshirtSizesH).forEach((s) => union.add(s));
  pick(db.tshirtSizesF).forEach((s) => union.add(s));
  if (union.size === 0) return getTshirtSizes(db);
  return TSHIRT_SIZES_ALL.filter((x) => union.has(x));
}

// Retourne les prix effectifs (DB ou défaut)
export function getEffectivePrix(db: DB): { Adulte: number; Etudiant: number } {
  return {
    Adulte: db.clubConfig?.prixAdulte ?? PRIX.Adulte,
    Etudiant: db.clubConfig?.prixEtudiant ?? PRIX.Etudiant,
  };
}

// 💶 Remise de la saison en cours (une remise d'une saison passée ne compte plus)
export const remiseSaison = (db: DB, m: Membre) => (m.remise && m.remise.saison === `${db.y1}-${db.y2}` ? m.remise : undefined);
export const remiseAcceptee = (db: DB, m: Membre) => remiseSaison(db, m)?.statut === "acceptee";

// 💶 Montant d'adhésion d'un adhérent : le montant réellement payé s'il a été saisi
// (réduction…), sinon le tarif normal de son type.
export function getMontantMembre(db: DB, m: Membre): number {
  if (typeof m.montantPaye === "number" && m.montantPaye >= 0) return m.montantPaye;
  const prix = getEffectivePrix(db);
  if (remiseAcceptee(db, m)) return db.clubConfig?.prixRemise ?? prix.Etudiant;
  return m.type === "Etudiant" ? prix.Etudiant : prix.Adulte;
}

// Retourne les horaires effectifs (DB ou défaut)
export const DEFAULT_HORAIRES: ScheduleSlot[] = [
  { jour: "Lundi", heure: "18h30 → Fermeture" },
  { jour: "Jeudi", heure: "18h30 → Fermeture" },
  { jour: "Samedi", heure: "17h30 → Fermeture" },
];

export function getEffectiveHoraires(db: DB): ScheduleSlot[] {
  const h = db.clubConfig?.horaires;
  return h && h.length > 0 ? h : DEFAULT_HORAIRES;
}

export function getEffectiveConfig(db: DB) {
  return {
    prix: getEffectivePrix(db),
    horaires: getEffectiveHoraires(db),
    creneauxCount: (db.clubConfig?.horaires?.length ?? DEFAULT_HORAIRES.length),
    salleName: db.clubConfig?.salleName || "Salle Paul Vatine",
    salleAdresse: db.clubConfig?.salleAdresse || "30bis Rue Georges Boissaye du Bocage, 76310 Sainte-Adresse",
    foundedYear: db.clubConfig?.foundedYear ?? 2022,
    helloassoUrls: db.clubConfig?.helloassoUrls ?? {},
  };
}

// 🔐 Sections qu'on peut accorder via le système de permissions.
// Chaque clé peut couvrir plusieurs sous-sections de l'admin (voir hint).
export const ADMIN_SECTIONS = [
  { key: "membres",      label: "Adhérents",                       emoji: "👥", hint: "Liste des adhérents, fiches, mots de passe, validation paiement" },
  { key: "comptabilite", label: "Comptabilité",                    emoji: "💰", hint: "Recettes, dépenses, factures, bilan financier" },
  { key: "tournois",     label: "Tournois",                        emoji: "🏸", hint: "Création/édition des tournois (dates, lieux, quotas)" },
  { key: "actualites",   label: "Actualités",                      emoji: "📰", hint: "Publication d'articles + photos sur la page d'accueil" },
  { key: "inscriptions", label: "Inscriptions tournois",           emoji: "📋", hint: "Voir et gérer les binômes inscrits aux tournois" },
  { key: "engagement",   label: "Sondages, AG, Documents, FAQ, T-shirts", emoji: "📣", hint: "Sondages, questions AG, documents officiels, FAQ adhérents, commandes t-shirts" },
  { key: "rules",        label: "Règlement de l'association",      emoji: "📜", hint: "Règles du club + PDF du règlement" },
  { key: "bureau",       label: "Membres du bureau",               emoji: "👔", hint: "Composition du bureau visible par les adhérents connectés" },
  { key: "emailing",     label: "Emails & Messages",               emoji: "📧", hint: "Envoyer des mails, boîte de réception, historique" },
  { key: "saison",       label: "Paramètres saison & Statistiques", emoji: "⚙️", hint: "Saison en cours, quotas, dates, présidents, signature, analytics" },
] as const;

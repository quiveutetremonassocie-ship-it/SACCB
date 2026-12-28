// ❓ Page Aide : les questions du site, tant que le bureau n'en a pas modifié dans l'admin.
// Dès qu'il en ajoute, corrige ou supprime une, toute la liste est enregistrée dans la base et c'est elle qui compte.
// Les réponses viennent du règlement intérieur et du fonctionnement réel du site : ne rien inventer ici.
// L'ordre de la liste est l'ordre d'affichage.
export type QuestionAide = { id: string; category: string; order: number; question: string; answer: string };

export const FAQ_ORIGINE: QuestionAide[] = [
  {
    id: "faq-seed-1",
    category: "Mon compte",
    question: "J'ai oublié mon code de connexion, que faire ?",
    answer: "Pas de panique ! Sur la page de connexion (« Espace adhérent » en haut à droite), clique sur le lien « Code oublié ? » juste sous le formulaire. Tu recevras un email avec un lien valable 1 heure : clique dessus et choisis ton nouveau code. Si tu ne vois rien, regarde dans les spams.",
  },
  {
    id: "faq-seed-2",
    category: "Mon compte",
    question: "Comment changer mon code personnel ?",
    answer: "Connecte-toi à ton espace adhérent, ouvre « Mon compte », puis clique sur « Changer mon code personnel ». Tu devras saisir ton ancien code et choisir le nouveau (8 caractères minimum).",
  },
  {
    id: "faq-compte-coordonnees",
    category: "Mon compte",
    question: "Comment changer mon adresse mail ou mon téléphone ?",
    answer: "Connecte-toi à ton espace adhérent, ouvre « Mon compte », puis touche « Changer mon adresse mail ou mon téléphone ».\n\nTon adresse mail sert aussi à te connecter : la prochaine fois, utilise la nouvelle.",
  },
  {
    id: "faq-compte-deux",
    category: "Mon compte",
    question: "On est deux inscrits avec la même adresse mail, comment ça marche ?",
    answer: "Vous avez chacun votre fiche. Une fois connecté, regarde en haut de l'espace adhérent : à côté de « Tu es : », touche le prénom de la bonne personne.\n\nTout ce que tu fais ensuite (tournois, t-shirt, justificatif…) est pour cette personne. Le mot de passe, lui, est le même pour vous deux.",
  },
  {
    id: "faq-compte-mails",
    category: "Mon compte",
    question: "Je ne reçois pas les mails du club, que faire ?",
    answer: "1. Regarde dans tes spams et dans l'onglet « Promotions ». Si un mail du club y est, déplace-le dans ta boîte principale : les suivants arriveront au bon endroit.\n2. Vérifie ton adresse dans ton espace adhérent, partie « Mon compte ».\n3. Toujours rien ? Écris-nous depuis la page Contact.",
  },
  {
    id: "faq-seed-3",
    category: "Mon compte",
    question: "Comment télécharger mon justificatif d'adhésion ?",
    answer: "Si tu as déjà payé ta cotisation, tu peux télécharger ton justificatif depuis ton espace adhérent. Clique sur le bouton « Mon justificatif d'adhésion », puis sur « Télécharger le PDF ».\n\nC'est pratique pour les impôts ou pour te faire rembourser par ton employeur.",
  },
  {
    id: "faq-seed-4",
    category: "Inscription",
    question: "Comment payer mon adhésion en ligne ?",
    answer: "Sur la page Inscription, choisis « Payer en ligne » : tu seras redirigé vers HelloAsso, notre partenaire qui encaisse les cotisations.\n\n⚠️ Attention : à la fin du paiement, HelloAsso propose une « contribution au fonctionnement » cochée par défaut. Cette contribution leur revient (pas au SACCB). Si tu veux juste payer ton adhésion, pense à mettre cette contribution à 0 €.\n\nLe tarif SACCB est fixe : 50 € pour un adulte, 30 € pour un étudiant.",
  },
  {
    id: "faq-seed-5",
    category: "Inscription",
    question: "Je préfère payer par virement, comment faire ?",
    answer: "Lors de ton inscription, choisis « Virement bancaire ». Le bureau regarde d'abord ton inscription. Une fois acceptée, tu reçois un email avec le RIB de l'association pour faire ton virement.\n\nDès que le virement est reçu, tu reçois un email de confirmation et tu as accès à ton espace adhérent avec le mot de passe choisi à l'inscription.",
  },
  {
    id: "faq-seed-6",
    category: "Inscription",
    question: "Combien coûte l'adhésion ?",
    answer: "Le tarif est fixe :\n• 50 € pour un Adulte\n• 30 € pour un Étudiant\n\nPas un centime de plus. Si tu paies en ligne via HelloAsso, attention à bien mettre leur contribution facultative à 0 € avant de valider.",
  },
  {
    id: "faq-seed-15",
    category: "Inscription",
    question: "Puis-je être remboursé de ma cotisation ?",
    answer: "Non. Une fois payée, la cotisation n'est pas remboursée, y compris en cas de départ volontaire en cours de saison. Cette règle figure dans le règlement intérieur et dans les CGV (article 5).",
  },
  {
    id: "faq-seed-14",
    category: "Inscription",
    question: "Pourquoi dois-je contacter le bureau avant de payer ?",
    answer: "C'est juste une question d'organisation des créneaux : on aime bien faire connaissance avec les nouveaux adhérents et s'assurer qu'on a la place pour t'accueillir avant que tu engages des frais. C'est une étape rapide qui évite les mauvaises surprises.\n\nUtilise la page Contact ou viens nous voir à l'entraînement.",
  },
  {
    id: "faq-saison",
    category: "Inscription",
    question: "Dois-je me réinscrire chaque saison ?",
    answer: "Oui, l'adhésion est valable pour une seule saison.\n\nQuand vient le moment de renouveler, connecte-toi à ton espace adhérent : dans « Adhésion à renouveler », vérifie tes informations, accepte les conditions, puis règle ta cotisation. Pas besoin de créer un nouveau compte.",
  },
  {
    id: "faq-etudiant",
    category: "Inscription",
    question: "Je suis étudiant, quel justificatif dois-je envoyer ?",
    answer: "Un certificat de scolarité ou ta carte étudiante de l'année en cours, en PDF ou en photo (JPG, PNG).\n\nTu peux l'envoyer depuis ton espace adhérent, dans « Justificatif de scolarité ».",
  },
  {
    id: "faq-materiel",
    category: "Entraînements",
    question: "Qu'est-ce que je dois apporter pour jouer ?",
    answer: "• Ta raquette\n• Des chaussures de salle propres\n• Une tenue de sport\n\nLes volants sont fournis par le club.",
  },
  {
    id: "faq-invite",
    category: "Entraînements",
    question: "Est-ce que je peux inviter un ami à jouer ?",
    answer: "Oui, exceptionnellement, s'il y a assez de place. Demande d'abord l'accord d'un membre du bureau.\n\nTon invité doit être en bonne santé et respecter le règlement intérieur : c'est à toi de le prévenir.",
  },
  {
    id: "faq-assurance",
    category: "Entraînements",
    question: "Suis-je assuré si je me blesse ?",
    answer: "L'assurance du club couvre les dommages causés par un joueur à un autre. Elle ne couvre pas tes propres blessures.\n\nPour ça, il faut une assurance personnelle (par exemple une garantie des accidents de la vie). Elle n'est pas obligatoire, mais sans elle, les frais de tes blessures restent à ta charge.\n\nLe contrat du club peut être consulté sur demande auprès du président.",
  },
  {
    id: "faq-seed-7",
    category: "Tournois",
    question: "Comment m'inscrire à un tournoi ?",
    answer: "Très simple, en 3 étapes :\n\n1. Connecte-toi à ton espace adhérent (bouton « Espace adhérent » en haut à droite)\n2. Va sur la page Tournois\n3. Sur le tournoi qui t'intéresse, clique sur « S'inscrire » et choisis ton/ta partenaire dans la liste\n\nTu peux aussi cliquer sur « Ajouter à mon agenda » pour avoir un rappel sur ton téléphone le jour J.\n\n💡 Un empêchement ? Préviens vite un membre du bureau pour qu'il te retire du tournoi. Pour les tournois du club (entre nous), tu peux te désinscrire toi-même dans « Mes tournois ».",
  },
  {
    id: "faq-partenaire",
    category: "Tournois",
    question: "Je n'ai pas de partenaire pour un tournoi, que faire ?",
    answer: "Connecte-toi, va sur la page Tournois et touche « Je cherche un partenaire » sur le tournoi qui t'intéresse. Indique comment te joindre, et un petit mot si tu veux.\n\nSeuls les adhérents voient ton annonce. Elle s'enlève toute seule quand tu es inscrit.",
  },
  {
    id: "faq-attente",
    category: "Tournois",
    question: "Le tournoi est complet, je peux quand même m'inscrire ?",
    answer: "Oui, sur la liste d'attente. Connecte-toi, va sur la page Tournois et choisis ton partenaire comme d'habitude : ton binôme est mis en attente.\n\nSi une place se libère, tu reçois un mail et elle vous est gardée 48 heures au maximum. Pense à la confirmer avec « Prendre la place », sinon elle passe au binôme suivant.",
  },
  {
    id: "faq-seed-8",
    category: "Tournois",
    question: "Je peux changer de binôme après m'être inscrit ?",
    answer: "Oui, avant le tournoi : contacte un membre du bureau, il fait le changement pour toi.\n\nPour les tournois du club (entre nous), tant que les inscriptions sont ouvertes, tu peux te désinscrire puis te réinscrire avec un autre partenaire dans « Mes tournois ».",
  },
  {
    id: "faq-seed-9",
    category: "Tournois",
    question: "Où voir mes résultats et statistiques personnelles ?",
    answer: "Tout est dans ton espace adhérent ! Tu y verras :\n• Tes statistiques perso (nombre de tournois joués, podiums, équipiers différents)\n• L'historique de tes tournois passés avec tes résultats\n• Le classement des binômes de la saison\n\nClique sur « Tournois passés » pour voir le détail de chaque saison.",
  },
  {
    id: "faq-tshirt",
    category: "T-shirts",
    question: "Comment commander un t-shirt du club et le récupérer ?",
    answer: "Quand les commandes sont ouvertes, tout se passe dans ton espace adhérent : tu choisis ta taille, puis tu paies.\n\nQuand ton t-shirt est arrivé, tu reçois un mail avec un bon de retrait. Présente-le au magasin indiqué dessus. Tu retrouves aussi ce bon dans ton espace adhérent.\n\nTu t'es trompé de taille ? Avant de payer, tu peux modifier ta commande. Après, touche « Demander un changement » : le bureau te dira si c'est encore possible.",
  },
  {
    id: "faq-seed-10",
    category: "Application",
    question: "Comment installer le site comme une appli sur mon téléphone ?",
    answer: "Le site SACCB peut s'installer comme une vraie application sur ton téléphone (icône sur l'écran d'accueil, plein écran, etc.) !\n\n🍎 Sur iPhone (Safari) :\n1. Ouvre saccb.fr dans Safari (pas Chrome)\n2. Appuie sur le bouton Partager (carré avec flèche)\n3. Fais défiler et touche « Sur l'écran d'accueil »\n4. Touche « Ajouter » en haut à droite ✅\n\n🤖 Sur Android (Chrome) :\n1. Ouvre saccb.fr dans Chrome\n2. Appuie sur le menu ⋮ (3 points) en haut à droite\n3. Touche « Installer l'application »\n4. Confirme ✅\n\nL'icône SACCB sera sur ton écran d'accueil et l'appli se mettra à jour automatiquement.",
  },
  {
    id: "faq-seed-11",
    category: "Communication",
    question: "Comment voter aux sondages et poser une question pour l'AG ?",
    answer: "Connecte-toi à ton espace adhérent, puis va dans la section « Sondages & AG » sur la page d'accueil ou via ton espace.\n\nTu peux :\n• Voter aux sondages en cours en un clic\n• Poser tes propres questions/idées pour la prochaine assemblée générale\n• Lire les comptes-rendus des réunions précédentes\n• Générer ta procuration si tu ne peux pas être présent(e) à l'AG",
  },
  {
    id: "faq-seed-12",
    category: "Communication",
    question: "J'ai une question ou une idée, comment vous contacter ?",
    answer: "Le plus simple : utilise le formulaire sur la page Contact (lien dans le menu en haut). On reçoit ton message direct et on te répond rapidement.\n\nTu peux aussi parler directement avec un membre du bureau lors d'un entraînement, ou via le groupe WhatsApp si tu en fais partie.",
  },
  {
    id: "faq-seed-13",
    category: "Communication",
    question: "Comment me désinscrire de la newsletter ?",
    answer: "Connecte-toi à ton espace adhérent, ouvre « Mon compte », puis désactive « News de l'association ». Tu peux aussi cliquer sur le lien de désabonnement en bas de nos mails d'information.\n\nTu continueras à recevoir les emails essentiels (confirmation de paiement, rappels de cotisation, etc.) mais plus les communications optionnelles.",
  },
].map((q, order) => ({ ...q, order }));

/** Les questions à montrer : celles du bureau s'il y en a, sinon celles du site */
export function questionsAide(d: Record<string, unknown>): Record<string, unknown>[] {
  return Array.isArray(d.faqItems) && d.faqItems.length > 0 ? d.faqItems : FAQ_ORIGINE.map((q) => ({ ...q }));
}

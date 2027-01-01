import LegalLayout from "@/components/LegalLayout";
import PresidentName from "@/components/PresidentName";

export const metadata = {
  alternates: { canonical: "https://saccb.fr/politique-confidentialite" },
  title: "Politique de confidentialité — SACCB",
};

export default function Page() {
  return (
    <LegalLayout
      title="Politique de confidentialité"
      subtitle="Protection de vos données personnelles — Conforme RGPD"
      majLe="2026-12-30"
    >
      <section>
        <h2>1. Responsable du traitement</h2>
        <p>
          Le responsable du traitement des données personnelles collectées sur le site saccb.fr
          est l&apos;association <strong>Sainte-Adresse Club Compétition Badminton (SACCB)</strong>,
          représentée par <strong><PresidentName /></strong>, Président(e).
        </p>
        <p>
          <strong>Contact :</strong>{" "}
          <a href="mailto:contact@saccb.fr">contact@saccb.fr</a>
        </p>
      </section>

      <section>
        <h2>2. Données collectées</h2>
        <p>Dans le cadre de l'adhésion à l'association, nous collectons les données suivantes :</p>
        <ul>
          <li>Nom et prénom</li>
          <li>Adresse e-mail</li>
          <li>Numéro de téléphone</li>
          <li>Fille ou garçon (pour les tournois femmes / hommes et les tailles de t-shirt)</li>
          <li>Catégorie d'adhésion (adulte / étudiant) et, pour les étudiants, le justificatif de scolarité</li>
          <li>Paiement de la cotisation : montant, date et moyen de paiement (jamais votre numéro de carte, que seul HelloAsso reçoit)</li>
          <li>Vos choix : droit à l&apos;image et réception des nouvelles du club</li>
          <li>Inscriptions et résultats aux tournois, commandes de t-shirts, questions au bureau et votes aux sondages</li>
          <li>Vos réponses au sondage de la semaine (« qui vient jouer ? ») : les adhérents à jour voient votre prénom et l&apos;initiale de votre nom, une personne connectée dont l&apos;adhésion n&apos;est pas à jour voit seulement un nombre, les visiteurs ne voient rien ; après cinq semaines, il ne reste que ce nombre</li>
          <li>Votre réponse à la convocation à l&apos;assemblée générale (présence, absence ou pouvoir donné) : vue par le bureau, et par la personne à qui vous donnez votre pouvoir ; pour choisir cette personne, les adhérents convoqués voient la liste des noms. Votre réponse est gardée avec la feuille de présence de l&apos;assemblée</li>
          <li>Si vous cherchez un partenaire pour un tournoi : le contact et le mot que vous choisissez de donner, visibles par les adhérents à jour ; si vous êtes sur une liste d&apos;attente : les noms du binôme</li>
          <li>Votre adresse e-mail seule, si vous demandez à être prévenu de la réouverture des inscriptions</li>
          <li>Date à laquelle vous avez accepté les CGU, les CGV, le règlement intérieur et la présente politique</li>
          <li>Date (le jour seulement) de votre dernière visite sur l&apos;espace adhérent, pour savoir si l&apos;espace est utilisé ; elle n&apos;est visible que par le responsable du site</li>
        </ul>
        <p>
          Aucune donnée sensible (santé, origine, opinions) n'est collectée via ce site. Un
          certificat médical peut vous être demandé séparément, mais n'est pas stocké
          numériquement sur le site.
        </p>
      </section>

      <section>
        <h2>3. Finalités du traitement</h2>
        <p>Vos données sont collectées et traitées pour les finalités suivantes :</p>
        <ul>
          <li>Gestion administrative des adhérents de l'association</li>
          <li>Communication relative à la vie de l'association (créneaux, tournois, événements)</li>
          <li>Établissement des listes d'émargement et reçus de cotisation</li>
          <li>Inscription aux tournois organisés par l’association</li>
          <li>Tenue de la comptabilité et des obligations légales de l'association</li>
        </ul>
      </section>

      <section>
        <h2>4. Base légale du traitement</h2>
        <p>Le traitement de vos données repose sur :</p>
        <ul>
          <li>
            <strong>L'exécution du contrat d'adhésion</strong> entre vous et l'association (art.
            6.1.b du RGPD) ;
          </li>
          <li>
            <strong>Le respect des obligations légales</strong> pesant sur l'association (art.
            6.1.c du RGPD), notamment comptables ;
          </li>
          <li>
            <strong>Votre accord</strong> (art. 6.1.a du RGPD) pour le droit à l&apos;image et les
            nouvelles du club. Vous pouvez changer d&apos;avis à tout moment ;
          </li>
          <li>
            <strong>L&apos;intérêt légitime de l&apos;association</strong> (art. 6.1.f du RGPD) pour ses vœux :
            deux mails par an, à Noël et au Nouvel An, envoyés à tous les adhérents. Pour ne plus les
            recevoir, il suffit de répondre au mail.
          </li>
        </ul>
      </section>

      <section>
        <h2>5. Durée de conservation</h2>
        <ul>
          <li>
            <strong>Données d'adhésion :</strong> conservées pendant la durée de l'adhésion, puis
            archivées pour une durée de 3 ans après la fin de la saison à des fins de suivi.
          </li>
          <li>
            <strong>Demande d&apos;inscription :</strong> effacée si elle est refusée, ou au bout d&apos;un an sans réponse.
          </li>
          <li>
            <strong>Modifications et suppressions faites par le bureau :</strong> une copie de ce qui a été changé ou supprimé
            est gardée 6 mois, pour pouvoir corriger une erreur, puis effacée automatiquement.
          </li>
          <li>
            <strong>« Me prévenir à la réouverture » :</strong> votre adresse est effacée dès que le mail est parti, au plus
            tard au bout d&apos;un an.
          </li>
          <li>
            <strong>Recherche de partenaire et liste d&apos;attente :</strong> effacées dès que vous êtes inscrit au tournoi,
            quand vous les retirez, ou une fois le tournoi passé.
          </li>
          <li>
            <strong>Données comptables :</strong> conservées 10 ans conformément aux obligations
            légales.
          </li>
          <li>
            <strong>Données de session (adhérent ou admin) :</strong> stockées dans votre navigateur (localStorage)
            et effacées lors de la déconnexion.
          </li>
        </ul>
      </section>

      <section>
        <h2>6. Destinataires des données</h2>
        <p>Vos données sont accessibles uniquement aux personnes suivantes :</p>
        <ul>
          <li>Les membres du bureau de l'association habilités à la gestion des adhérents ;</li>
          <li>
            <strong>Supabase Inc.</strong> en qualité de sous-traitant hébergeant la base de
            données (serveurs situés en Union Européenne) ;
          </li>
          <li>
            <strong>GitHub, Inc.</strong> pour l'hébergement du site statique ;
          </li>
          <li>
            <strong>HelloAsso</strong> pour les paiements par carte (adhésions et t-shirts) ;
          </li>
          <li>
            <strong>Brevo</strong> et <strong>Resend</strong> pour l&apos;envoi des mails du club ;
          </li>
          <li>
            le magasin qui prépare les t-shirts, seulement si vous en commandez un (nom, taille, couleur et flocage).
          </li>
        </ul>
        <p>
          Aucune donnée n'est cédée, vendue ou partagée à des fins commerciales avec des tiers.
        </p>
      </section>

      <section>
        <h2>7. Vos droits</h2>
        <p>
          Conformément au Règlement Général sur la Protection des Données (RGPD) et à la loi
          Informatique et Libertés, vous disposez des droits suivants :
        </p>
        <ul>
          <li>
            <strong>Droit d'accès</strong> à vos données personnelles ;
          </li>
          <li>
            <strong>Droit de rectification</strong> des données inexactes ;
          </li>
          <li>
            <strong>Droit à l'effacement</strong> (« droit à l'oubli ») ;
          </li>
          <li>
            <strong>Droit à la limitation</strong> du traitement ;
          </li>
          <li>
            <strong>Droit à la portabilité</strong> de vos données ;
          </li>
          <li>
            <strong>Droit d'opposition</strong> au traitement ;
          </li>
          <li>
            <strong>Droit de définir des directives</strong> relatives au sort de vos données après
            votre décès.
          </li>
        </ul>
        <p>
          Pour exercer ces droits, adressez votre demande par e-mail à{" "}
          <a href="mailto:contact@saccb.fr">contact@saccb.fr</a>. Une réponse vous sera
          apportée dans un délai maximum d'un mois.
        </p>
        <p>
          En cas de désaccord sur la réponse apportée, vous pouvez introduire une réclamation
          auprès de la <strong>CNIL</strong> (Commission Nationale de l'Informatique et des
          Libertés) :{" "}
          <a href="https://www.cnil.fr" target="_blank" rel="noopener noreferrer">
            www.cnil.fr
          </a>
          .
        </p>
      </section>

      <section>
        <h2>8. Cookies et traceurs</h2>
        <p>
          Le site saccb.fr n'utilise <strong>aucun cookie publicitaire ni traceur tiers</strong>.
          Seul le stockage local du navigateur (localStorage) est utilisé pour maintenir votre session
          (adhérent ou administration) active, ce qui ne nécessite pas de consentement préalable selon les
          lignes directrices de la CNIL.
        </p>
        <p>
          Brevo mesure si les mails du club sont ouverts et si on clique sur leurs liens.
        </p>
      </section>

      <section>
        <h2>9. Sécurité</h2>
        <p>
          L'association met en œuvre des mesures techniques et organisationnelles pour protéger
          vos données contre la perte, l'accès non autorisé ou la divulgation : authentification
          forte pour l'accès administrateur, chiffrement des connexions (HTTPS), hébergement
          sécurisé.
        </p>
      </section>

      <section>
        <h2>10. Modification de la politique</h2>
        <p>
          La présente politique peut être modifiée à tout moment pour s'adapter aux évolutions
          légales ou techniques. La date de dernière mise à jour est indiquée en bas de page.
        </p>
      </section>
    </LegalLayout>
  );
}

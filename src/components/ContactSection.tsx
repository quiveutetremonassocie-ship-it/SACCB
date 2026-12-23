"use client";

import { MapPin, Mail, Clock, MessageCircle, ExternalLink } from "lucide-react";
import ContactForm from "./ContactForm";

export default function ContactSection({ whatsappLink }: { whatsappLink?: string | null }) {
  return (
    <section className="qs-bande clair">
      <div className="qs-w grid lg:grid-cols-[1.15fr_1fr] gap-5 items-start">
        {/* Formulaire */}
        <div className="grid gap-4">
          <ContactForm theme="light" />
          <div className="bg-white rounded-3xl p-6 sm:p-9">
            <h2 className="text-2xl mb-2">Tu veux nous rejoindre ?</h2>
            <p className="text-lg mb-5">
              L&apos;inscription se fait directement en ligne, sur la page d&apos;adhésion.
            </p>
            <a href="/inscription" className="btn-accent">Aller à l&apos;adhésion</a>
          </div>
        </div>

        {/* Infos pratiques */}
        <div className="grid gap-4">
          <InfoCard icon={<MapPin className="w-6 h-6" />} title="Où nous trouver" lines={["Salle Paul Vatine", "Sainte-Adresse (76310)", "Normandie"]} />
          <InfoCard icon={<Mail className="w-6 h-6" />} title="Email" lines={["contact@saccb.fr"]} />
          <InfoCard icon={<Clock className="w-6 h-6" />} title="Créneaux" lines={["Plusieurs créneaux par semaine"]} lien={{ href: "/#horaires", texte: "Voir les horaires" }} />
          {whatsappLink && (
            <a href={whatsappLink} target="_blank" rel="noopener noreferrer" className="flex items-center gap-4 bg-white rounded-3xl p-5 hover:bg-encre hover:text-white transition-colors">
              <MessageCircle className="w-6 h-6 shrink-0" aria-hidden="true" />
              <span><b className="block text-xl">Groupe WhatsApp</b>Rejoins la communauté SACCB</span>
            </a>
          )}

          {/* Carte Google Maps */}
          <div className="bg-white rounded-3xl overflow-hidden">
            <div className="aspect-[4/3] w-full bg-slate-100 relative">
              <iframe
                src="https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d2594.5!2d0.0833!3d49.5083!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x0%3A0x0!2sSainte-Adresse!5e0!3m2!1sfr!2sfr!4v1"
                className="w-full h-full border-0"
                allowFullScreen
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                title="Localisation SACCB - Salle Paul Vatine, Sainte-Adresse"
              />
            </div>
            <a
              href="https://www.google.com/maps/search/Salle+Paul+Vatine+Sainte-Adresse"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-center gap-2 text-lg font-semibold min-h-[56px] hover:bg-encre hover:text-white transition-colors"
            >
              <ExternalLink className="w-5 h-5" aria-hidden="true" />
              Ouvrir dans Google Maps
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

function InfoCard({ icon, title, lines, lien }: { icon: React.ReactNode; title: string; lines: string[]; lien?: { href: string; texte: string } }) {
  return (
    <div className="flex items-center gap-4 bg-white rounded-3xl p-5">
      <div className="w-14 h-14 rounded-full bg-clair text-fort flex items-center justify-center shrink-0" aria-hidden="true">{icon}</div>
      <div>
        <p className="font-bold text-xl leading-tight">{title}</p>
        {lines.map((l, i) => (
          <p key={i} className="text-lg leading-snug">{l}</p>
        ))}
        {lien && <a href={lien.href} className="text-lg font-semibold underline underline-offset-4">{lien.texte}</a>}
      </div>
    </div>
  );
}

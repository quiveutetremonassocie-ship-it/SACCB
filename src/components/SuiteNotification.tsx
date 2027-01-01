"use client";

import { useEffect } from "react";
import { lireLien, prendrePostIt } from "@/lib/destinationAdmin";

/**
 * 🎯 Certains iPhone ouvrent l'accueil (ou la page déjà affichée) quand on touche une notification de l'admin.
 * Cette page-là lit alors le « post-it » laissé par public/sw.js et part au bon endroit.
 * Les visiteurs et les adhérents n'ont jamais de post-it : pour eux, il ne se passe rien.
 */
export default function SuiteNotification() {
  useEffect(() => {
    if (window.location.pathname.startsWith("/admin")) return; // l'admin s'en occupe lui-même
    const attentes: ReturnType<typeof setTimeout>[] = [];
    async function verifier() {
      // (l'onglet de l'admin vient de s'ouvrir à côté : celui-ci n'est plus affiché, il ne bouge pas)
      if (document.visibilityState !== "visible") return;
      const url = await prendrePostIt(60_000);
      if (url && lireLien(url)) window.location.href = url;
    }
    // Laisse d'abord au téléphone le temps d'ouvrir la bonne page tout seul
    const bientot = () => { attentes.splice(0).forEach(clearTimeout); attentes.push(setTimeout(verifier, 1200), setTimeout(verifier, 4000)); };
    bientot();
    document.addEventListener("visibilitychange", bientot);
    return () => { attentes.forEach(clearTimeout); document.removeEventListener("visibilitychange", bientot); };
  }, []);
  return null;
}

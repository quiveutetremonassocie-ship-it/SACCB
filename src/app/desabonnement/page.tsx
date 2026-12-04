import Desabonnement from "@/components/Desabonnement";

// 🔕 Page ouverte depuis le lien « se désabonner » des mails du club (jamais indexée)
export const metadata = {
  title: "Se désabonner — SACCB",
  robots: { index: false, follow: false },
};

export default function Page() {
  return <Desabonnement />;
}

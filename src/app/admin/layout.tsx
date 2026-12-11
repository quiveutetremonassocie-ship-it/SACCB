import type { Metadata } from "next";

// 🔒 L'administration n'a rien à faire dans Google
export const metadata: Metadata = {
  title: "Administration — SACCB",
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return children;
}

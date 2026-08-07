import type { Metadata } from "next";
import { headers } from "next/headers";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const requestHeaders = await headers();
  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3000";
  const protocol = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const metadataBase = new URL(`${protocol}://${host}`);
  const image = new URL("/og.png", metadataBase).toString();
  return {
    metadataBase,
    title: { default: "Complexe 25", template: "%s — Complexe 25" },
    description: "Un jeu d'évasion multijoueur dans un labyrinthe isométrique qui ne pardonne rien.",
    robots: { index: false, follow: false },
    openGraph: {
      title: "Complexe 25 — Survivre. Comprendre. Sortir.",
      description: "Créez une room privée et échappez-vous ensemble du complexe.",
      type: "website",
      locale: "fr_FR",
      images: [{ url: image, width: 1693, height: 961, alt: "Le labyrinthe isométrique sombre de Complexe 25" }],
    },
    twitter: { card: "summary_large_image", images: [image] },
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}

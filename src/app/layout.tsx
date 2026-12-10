import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import "./globals.css";

// Archivo: grotesk suizo con corte display — sustituto del PP Neue Montreal
// del design.md (Neue Haas Grotesk Display / Inter tight / Söhne)
const archivo = Archivo({
  variable: "--font-archivo",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Portal de Automatizaciones",
  description: "Ejecuta tus automatizaciones de n8n desde un solo lugar.",
};

export const viewport: Viewport = {
  themeColor: "#030303",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${archivo.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-obsidian font-sans text-frost">
        {children}
      </body>
    </html>
  );
}

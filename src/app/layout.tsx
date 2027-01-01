import type { Metadata, Viewport } from "next";
import { Nunito, Patrick_Hand, Quicksand } from "next/font/google";
import { Masthead } from "@/components/Masthead";
import { BottomTabBar } from "@/components/BottomTabBar";
import { FallingPetals, StationeryFooter } from "@/components/Kawaii";
import "./globals.css";

// Kawaii stationery type: Nunito (rounded, very readable) for body text,
// Quicksand for card titles and section headers, and Patrick Hand for page
// titles and small handwritten labels only -- never for body text.
const nunito = Nunito({
  variable: "--font-nunito",
  subsets: ["latin"],
});

const quicksand = Quicksand({
  variable: "--font-quicksand",
  subsets: ["latin"],
});

const patrickHand = Patrick_Hand({
  variable: "--font-patrick-hand",
  subsets: ["latin"],
  weight: "400",
});

export const metadata: Metadata = {
  title: "Book Catalog",
  description: "A personal library catalog for physical books, ebooks, and audiobooks.",
};

// viewportFit "cover" lets the phone tab bar (BottomTabBar) sit flush with
// the bottom of the screen and pad itself for the home indicator with
// env(safe-area-inset-bottom). The theme color tints the phone browser's own
// bar the masthead's aqua wash.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#e3f4f2",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${nunito.variable} ${quicksand.variable} ${patrickHand.variable} h-full antialiased`}
    >
      <body className="relative isolate min-h-full flex flex-col bg-background font-sans text-foreground">
        <FallingPetals />
        <Masthead />
        <div className="page-column flex flex-1 flex-col">{children}</div>
        <StationeryFooter />
        <BottomTabBar />
      </body>
    </html>
  );
}

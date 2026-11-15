import type { Metadata, Viewport } from "next";
import { Gaegu, Jost, Literata, Nunito } from "next/font/google";
import "./globals.css";

const display = Literata({ variable: "--font-display", subsets: ["latin"], weight: ["500", "600"] });
const body = Jost({ variable: "--font-body", subsets: ["latin"], weight: ["400", "500", "600", "700"] });
const hand = Gaegu({ variable: "--font-hand", subsets: ["latin"], weight: ["400"] });
const button = Nunito({ variable: "--font-button", subsets: ["latin"], weight: ["600", "700"] });

export const metadata: Metadata = {
  title: { default: "AlumWorks", template: "%s · AlumWorks" },
  description: "The Georgia Tech network: find Jackets by company, city and interest, answer opportunities from alumni, and show up together.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#FDF6E6" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable} ${hand.variable} ${button.variable}`}>
      <body>{children}</body>
    </html>
  );
}

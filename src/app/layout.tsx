import type { Metadata, Viewport } from "next";
import { Josefin_Sans, Work_Sans } from "next/font/google";
import "./globals.css";

const display = Josefin_Sans({ variable: "--font-display", subsets: ["latin"], weight: ["600", "700"] });
const body = Work_Sans({ variable: "--font-body", subsets: ["latin"], weight: ["400", "500", "600", "700"] });

export const metadata: Metadata = {
  title: { default: "Swarm", template: "%s · Swarm" },
  description: "The Georgia Tech network: find Jackets by company, city and interest, answer opportunities from alumni, and show up together.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#EAAA00" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <body>{children}</body>
    </html>
  );
}

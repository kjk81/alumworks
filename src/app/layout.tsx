import type { Metadata, Viewport } from "next";
import { Bricolage_Grotesque, DM_Sans } from "next/font/google";
import "./globals.css";

const fd = Bricolage_Grotesque({ variable: "--font-fd", subsets: ["latin"], weight: ["500", "700"] });
const fb = DM_Sans({ variable: "--font-fb", subsets: ["latin"], weight: ["400", "500", "700"] });

export const metadata: Metadata = {
  title: "Swarm: the alumni network",
  description: "Find your people after graduation. Alumni groups, events on a map, a real directory and instant chats.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${fd.variable} ${fb.variable}`} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}

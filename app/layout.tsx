import "./globals.css";
import { appearanceBootstrap } from "@/lib/appearance";
import type { Metadata } from "next";
import localFont from "next/font/local";
const geist = localFont({
  src: "../node_modules/next/dist/next-devtools/server/font/geist-latin.woff2",
  variable: "--font-geist",
  weight: "100 900",
  display: "swap",
});
export const metadata: Metadata = {
  title: "Campus Connect",
  description: "Your private college community",
  appleWebApp: { capable: true },
  icons: { apple: "/icons/campus-192.png" },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html suppressHydrationWarning lang="en" className={geist.variable}>
      <head><script dangerouslySetInnerHTML={{ __html: appearanceBootstrap }} /></head>
      <body>{children}</body>
    </html>
  );
}

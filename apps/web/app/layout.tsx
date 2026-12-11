import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { AppData } from "@/components/app-data";
import { AppPreferences } from "@/components/app-preferences";
import { SiteFooter } from "@/components/site-footer";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "contatempo", template: "%s · contatempo" },
  description: "A simple time tracker.",
};

// The page reaches under the iPhone's home bar, so the tab bar can sit just above it.
export const viewport: Viewport = { viewportFit: "cover" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // The theme script sets data-color-scheme on <html> before React hydrates.
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <body className="min-h-full flex flex-col">
        <AppPreferences>
          {/* The page fills at least the screen, so the footer sits just below it. */}
          <div className="site-page">
            <AppData>{children}</AppData>
          </div>
          <SiteFooter />
        </AppPreferences>
      </body>
    </html>
  );
}

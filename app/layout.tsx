import type { Metadata, Viewport } from "next";
import { Instrument_Sans } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";
import { siteName } from "@/lib/site";

// Headings and the brand name: Instrument Sans, downloaded once at build time and served by the app itself (no page
// contacts Google). Body text uses each device's own font, which downloads nothing.
const brandFont = Instrument_Sans({ subsets: ["latin"], weight: ["600", "700"], display: "swap", variable: "--font-instrument" });

export const metadata: Metadata = {
  title: siteName,
  // Staff-only system: keep it out of search results.
  robots: { index: false, follow: false },
  icons: { icon: "/brand/logo.svg" },
};

// Draws to the screen edges on phones with curved corners and a home bar, so env(safe-area-inset-*) reports them.
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // Browser extensions add attributes to <html> before the page loads; only this tag ignores them.
    <html lang="en" className={brandFont.variable} suppressHydrationWarning>
      <head>
        <meta name="theme-color" media="(prefers-color-scheme: light)" content="#f5f7fb" />
        <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0a1224" />
        <meta name="apple-mobile-web-app-title" content={siteName} />
      </head>
      {/* theme-auto: the whole app follows the device's light or dark setting (colours in globals.css). */}
      <body className="antialiased theme-auto">
        {children}
        <Toaster position="top-right" richColors />
      </body>
    </html>
  );
}

import type { Metadata, Viewport } from "next";
import { Fraunces, Instrument_Sans } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";
import { pwaBlue, pwaName, siteName } from "@/lib/site";
import { PwaSetup } from "@/components/pwa";
import { earlyThemeScript } from "@/lib/themes";

// Headings and the brand name: Instrument Sans, downloaded once at build time and served by the app itself (no page
// contacts Google). Body text uses each device's own font, which downloads nothing.
const brandFont = Instrument_Sans({ subsets: ["latin"], weight: ["600", "700"], display: "swap", variable: "--font-instrument" });
// Large serif titles (Meta Ads: "Meta Ads", "Sending now", "Checks"), served the same way. One weight, Latin only.
const serifFont = Fraunces({ subsets: ["latin"], weight: ["700"], display: "swap", variable: "--font-fraunces" });

export const metadata: Metadata = {
  title: siteName,
  // Staff-only system: keep it out of search results.
  robots: { index: false, follow: false },
  // The installed app (PWA) is "AREX", with icons from the AREX. wordmark (app/manifest.ts).
  applicationName: pwaName,
  icons: {
    icon: [{ url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" }, { url: "/icons/favicon-48.png", sizes: "48x48", type: "image/png" }],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  // iPhone and iPad: opens in its own window from the home screen, named AREX.
  appleWebApp: { capable: true, title: pwaName, statusBarStyle: "default" },
  formatDetection: { telephone: false },
};

// Draws to the screen edges on phones with curved corners and a home bar, so env(safe-area-inset-*) reports them.
// The browser bar and the installed app's status bar use the logo's blue.
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: pwaBlue };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    // Browser extensions add attributes to <html> before the page loads; only this tag ignores them.
    <html lang="en" className={`${brandFont.variable} ${serifFont.variable}`} suppressHydrationWarning>
      {/* theme-auto: the whole app follows the device's light or dark setting (colours in globals.css). */}
      {/* suppressHydrationWarning: the line below may put the remembered center theme (data-theme) on <body> first. */}
      <body className="antialiased theme-auto" suppressHydrationWarning>
        <script dangerouslySetInnerHTML={{ __html: earlyThemeScript }} />
        {children}
        <Toaster position="top-right" richColors />
        <PwaSetup />
      </body>
    </html>
  );
}

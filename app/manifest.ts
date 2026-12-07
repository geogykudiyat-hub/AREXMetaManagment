import type { MetadataRoute } from "next";
import { pwaBlue, pwaName } from "@/lib/site";

/**
 * Makes the app installable (a PWA) as "AREX": its own window and home-screen icon on phones, tablets and laptops.
 * Icons are made from the AREX. wordmark (design option B: blue on cream); the status bar and Android's opening screen
 * use the logo's blue. Served at /manifest.webmanifest.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: pwaName,
    short_name: pwaName,
    description: "Enquiries, customers and Meta Ads for every center.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: pwaBlue,
    theme_color: pwaBlue,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

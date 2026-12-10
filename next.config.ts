import type { NextConfig } from "next";

// Only this app may load scripts, styles, fonts and data, and no other site may frame it.
const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: contentSecurityPolicy },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

// This build's version: the deployed commit on Vercel, else when it was built. Baked into the screens' code and sent with
// every /api answer, so a screen still running an older build sees that a new one is live (components/app-update.tsx).
// Kept in process.env, so the build's worker processes, which read this file again, get the same value.
process.env.APP_VERSION ||= process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) || `b${Date.now().toString(36)}`;
const appVersion = process.env.APP_VERSION;

const nextConfig: NextConfig = {
  poweredByHeader: false,
  env: { NEXT_PUBLIC_APP_VERSION: appVersion },
  // The security contact file, where researchers expect it (app/(legal)/security.txt).
  async rewrites() {
    return [{ source: "/.well-known/security.txt", destination: "/security.txt" }];
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/api/:path*", headers: [{ key: "X-App-Version", value: appVersion }] },
      // The service worker is checked for updates on every visit, so a new version reaches phones at once.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache, no-store, must-revalidate" }, { key: "Service-Worker-Allowed", value: "/" }] },
    ];
  },
};

export default nextConfig;

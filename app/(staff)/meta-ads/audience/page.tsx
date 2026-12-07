"use client";
import { Suspense } from "react";
import { MetaAdsScreen } from "@/components/meta-ads/meta-ads-screen";

/** Meta ads → Audience (administrators). Who sees what is decided on the server (lib/meta-ads.ts). */
export default function Page() {
  return <Suspense><MetaAdsScreen view="audience" /></Suspense>;
}

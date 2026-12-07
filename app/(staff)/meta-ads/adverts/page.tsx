"use client";
import { Suspense } from "react";
import { MetaAdsScreen } from "@/components/meta-ads/meta-ads-screen";

/** Meta ads → By Advert. Who sees what is decided on the server (lib/meta-ads.ts). */
export default function Page() {
  return <Suspense><MetaAdsScreen view="adverts" /></Suspense>;
}

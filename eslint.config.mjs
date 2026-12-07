import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals, ...nextTs,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts"]),
  // The logo is a small static file (a light and a dark version swapped by CSS), so a plain <img> is the right element.
  { rules: { "@next/next/no-img-element": "off" } },
]);

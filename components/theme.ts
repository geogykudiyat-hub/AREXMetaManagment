"use client";
import { useEffect } from "react";
import { defaultTheme, isTheme, themeStoreKey as storeKey, themes, type ThemeKey } from "@/lib/themes";

/** Puts a center's theme on the whole app (the colours are in globals.css). Navy, the AREX look, sets nothing. */
export function applyTheme(theme: string | null | undefined) {
  const key: ThemeKey = isTheme(theme) ? theme : defaultTheme;
  if (key === defaultTheme) delete document.body.dataset.theme; else document.body.dataset.theme = key;
  try { if (key === defaultTheme) localStorage.removeItem(storeKey); else localStorage.setItem(storeKey, key); } catch { /* private mode */ }
}

/** Keeps the app in this theme while the screen using it is open. */
export function useTheme(theme: string | null | undefined) {
  useEffect(() => { applyTheme(theme); }, [theme]);
}

/**
 * The theme closest to a logo's colours, worked out on this device from the logo it already has (nothing is
 * downloaded again). Mostly black, white or grey logos get Graphite. Null if the picture can't be read.
 */
export async function themeForLogo(src: string): Promise<ThemeKey | null> {
  const image = new Image();
  image.src = src;
  try { await image.decode(); } catch { return null; }
  const size = 48;
  const canvas = document.createElement("canvas");
  canvas.width = size; canvas.height = size;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0, size, size);
  const data = context.getImageData(0, 0, size, size).data;
  let x = 0, y = 0, coloured = 0, solid = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    solid++;
    const [h, s, l] = hsl(data[i], data[i + 1], data[i + 2]);
    if (s < 0.25 || l < 0.12 || l > 0.9) continue;
    // Hues averaged on a circle, stronger colours counting more.
    x += Math.cos(h) * s; y += Math.sin(h) * s; coloured++;
  }
  if (!solid) return null;
  if (coloured < solid * 0.08) return "graphite";
  const hue = Math.atan2(y, x);
  let best: ThemeKey = defaultTheme, bestGap = Infinity;
  for (const t of themes) {
    if (t.key === "graphite") continue;
    const [r, g, b] = [1, 3, 5].map(i => parseInt(t.swatch.slice(i, i + 2), 16));
    const gap = Math.abs(Math.atan2(Math.sin(hue - hsl(r, g, b)[0]), Math.cos(hue - hsl(r, g, b)[0])));
    if (gap < bestGap) { bestGap = gap; best = t.key; }
  }
  return best;
}

/** Hue (radians), saturation and lightness (0 to 1). */
function hsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * Math.PI) / 3, s, l];
}

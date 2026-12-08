"use client";

import { useState } from "react";

/** The AREX icon's own corner curve (about 34px on its 144px picture), so both squares in the lockup match. */
export const SQUARE_RADIUS = "24%";

// Tile colour per logo address, worked out once per page load. The picture comes from the browser's cache, so this
// costs no extra download.
const tileColours = new Map<string, string>();

/**
 * The colour around a logo's edge: the most common colour among its border pixels, read from a 24×24 copy of it.
 * Transparent edges (or a picture the canvas can't read) give white.
 */
function edgeColour(img: HTMLImageElement): string {
  try {
    const n = 24, canvas = document.createElement("canvas");
    canvas.width = canvas.height = n;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return "#ffffff";
    ctx.drawImage(img, 0, 0, n, n);
    const data = ctx.getImageData(0, 0, n, n).data;
    const counts = new Map<string, { count: number; r: number; g: number; b: number }>();
    let clear = 0, total = 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (x !== 0 && y !== 0 && x !== n - 1 && y !== n - 1) continue;
      const i = (y * n + x) * 4;
      total++;
      if (data[i + 3] < 200) { clear++; continue; }
      // Group near-identical colours together (steps of 16) so a soft gradient or JPEG noise still has one winner.
      const key = `${data[i] >> 4},${data[i + 1] >> 4},${data[i + 2] >> 4}`;
      const c = counts.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
      c.count++; c.r += data[i]; c.g += data[i + 1]; c.b += data[i + 2];
      counts.set(key, c);
    }
    if (clear > total / 2 || !counts.size) return "#ffffff";
    const top = [...counts.values()].sort((a, b) => b.count - a.count)[0];
    return `rgb(${Math.round(top.r / top.count)}, ${Math.round(top.g / top.count)}, ${Math.round(top.b / top.count)})`;
  } catch { return "#ffffff"; }
}

/**
 * A center's logo in a square the same size and shape as the AREX icon (design option C). The whole logo always
 * shows, never cropped, centred on a tile coloured like the logo's own background, so a wide or tall logo still reads
 * as filling the square. Transparent logos sit on white.
 */
export function LogoSquare({ src, size, alt = "" }: { src: string; size: number; alt?: string }) {
  const [colour, setColour] = useState<string | undefined>(() => tileColours.get(src));
  const pad = Math.max(2, Math.round(size * 0.1));
  return <span style={{ width: size, height: size, padding: pad, borderRadius: SQUARE_RADIUS, background: colour ?? "#ffffff" }}
    className="flex shrink-0 items-center justify-center overflow-hidden ring-1 ring-black/5 ring-inset">
    <img src={src} alt={alt} className="max-h-full max-w-full object-contain"
      onLoad={e => {
        if (tileColours.has(src)) return;
        const found = edgeColour(e.currentTarget);
        tileColours.set(src, found);
        setColour(found);
      }} />
  </span>;
}

/**
 * The colour themes a center's manager can choose (Center settings → Theme). The colours themselves are in
 * app/globals.css ([data-theme="…"]); `swatch` is the button colour, used for the picker and for "Match my logo".
 * Navy is the AREX look and the default. Fixed presets, so every text colour keeps its 4.5:1 contrast.
 */
export const themes = [
  { key: "navy", label: "Navy", swatch: "#1e3a8a" },
  { key: "teal", label: "Teal", swatch: "#0f766e" },
  { key: "emerald", label: "Emerald", swatch: "#047857" },
  { key: "plum", label: "Plum", swatch: "#6b2c91" },
  { key: "maroon", label: "Maroon", swatch: "#9f1239" },
  { key: "saffron", label: "Saffron", swatch: "#b45309" },
  { key: "graphite", label: "Graphite", swatch: "#334155" },
  { key: "sky", label: "Sky", swatch: "#0369a1" },
] as const;
export type ThemeKey = (typeof themes)[number]["key"];
export const themeKeys = themes.map(t => t.key) as [ThemeKey, ...ThemeKey[]];
export const defaultTheme: ThemeKey = "navy";
export const isTheme = (value: unknown): value is ThemeKey => typeof value === "string" && (themeKeys as string[]).includes(value);

/** Remembered in the browser, so the next visit starts in the center's colours instead of flashing navy first. */
export const themeStoreKey = "arex-theme";
/** Runs before the page is drawn (app/layout.tsx): the theme remembered from last time, if it is one of ours. */
export const earlyThemeScript = `try{var t=localStorage.getItem("${themeStoreKey}");if(${JSON.stringify(themeKeys)}.indexOf(t)>0)document.body.dataset.theme=t}catch(e){}`;

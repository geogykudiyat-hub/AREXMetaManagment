/** The app's name as people see it: the sign-in card, the browser tab, the home-screen title. */
export const siteName = "AREX Meta Management";
/** The installed app's name (home screen, app switcher) and its colour: the logo's blue (app/manifest.ts). */
export const pwaName = "AREX";
export const pwaBlue = "#004aad";

/**
 * Links under the sign-in card (and later in the account menu). Add each page once it exists, e.g.
 * { href: "/privacy", label: "Privacy policy" }. Nothing shows while the list is empty.
 */
export const legalPages: ReadonlyArray<{ href: string; label: string }> = [];

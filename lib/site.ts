/** The app's name as people see it: the sign-in card, the browser tab, the home-screen title. */
export const siteName = "AREX Meta Management";
/** The installed app's name (home screen, app switcher) and its colour: the logo's blue (app/manifest.ts). */
export const pwaName = "AREX";
export const pwaBlue = "#004aad";

/**
 * The legal pages (app/(legal)): linked under the sign-in card, in the laptop sidebar and in the profile sheet.
 * Plain links (not prefetched), so nobody downloads a page they did not open.
 */
export const legalPages: ReadonlyArray<{ href: string; label: string }> = [
  { href: "/privacy", label: "Privacy policy" },
  { href: "/terms", label: "Terms of service" },
  { href: "/security", label: "Security" },
];

/**
 * How to reach the people who run AREX, as the legal pages print it (no company name, by choice). An empty value shows as a highlighted
 * [placeholder] and a "Draft" notice on every legal page until it is filled in.
 */
export const legalDetails = {
  /** Where privacy questions, data requests and security reports go. */
  contactEmail: "georgevivek046@gmail.com",
  /** The contact phone number, as dialled from anywhere. */
  contactPhone: "+91 8921406328",
  /** The grievance officer named under India's DPDP Act 2023. */
  grievanceOfficer: "George Vivek Shaji Kudiyat",
  /** The courts that hear disputes under the Terms. */
  courts: "Kothamangalam, Kerala",
  /** The date the text last changed, shown at the top of each page. */
  updated: "10 December 2026",
};

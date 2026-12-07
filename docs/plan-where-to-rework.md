# Plan: rework "Where to?", center switching, header logo and center themes

Requested 7 Dec 2026. **Built 8 Dec 2026 as design option C (center cards).** Mockup: https://claude.ai/artifact/7Ct1vWZFTuSxq6pVgFmmZB

As built: staff at several centers have no switcher (they see all their centers together, as before); the header and
theme follow the first of their centers that has a logo. Admin home has no alert bell (it sits outside the app frame).

## What changes

### 1. No logo for institutions
- "Where to?" cards and the Institutions Setup list stop showing a tile for the institution (today: a building icon
  on "Where to?", two-letter initials in Setup). The institution shows as its name only.
- Logos stay where they are: on each center (Setup → center → Logo).
- The "Short name" field goes from the institution form and the new-institution wizard. The column stays in the
  database (no data lost, no migration), it is just no longer asked for or shown.

### 2. Admins: an admin-only home, and switching only within the institution
- After signing in, an admin lands on a new **Admin home** (replaces "Where to?"). Only admins can open it; the
  server refuses everyone else.
- Admin home lists every institution with its centers under it (and "All institutions"). Choosing a center opens it.
- It is reached from a new icon **beside the bell** in the header, shown to admins only.
- Inside a center there is **no "change institution"** anymore. The breadcrumb becomes a center switcher that lists
  only the other centers of the same institution (plus "All centers of <institution>"). It is hidden when the
  institution has one center. To go to another institution the admin goes back to Admin home.

### 3. Home = dashboard for managers and sales staff
- `/` stays the dashboard and is the first screen for managers and sales staff.
- It shows only what the person can reach: their center(s) and role at each, their counts, the next call; managers
  also see their team. Sales staff see only their own work.
- The "Your centers" part uses the org data the app already has, so it costs no extra request.

### 4. Header: AREX logo × the center's logo, nothing else
- For managers and sales staff (and admins inside a center) the top of the menu shows
  **[AREX icon] × [center logo]**. No institution name, no short name.
- No center logo uploaded → the AREX logo alone.
- Note: institutions have no logo (point 1), so "the institute logo" here means the logo of the center the person is
  in. Staff who work at several centers see the logo of the center they have open.

### 5. Colour themes per center
- A **Theme** section in the center's settings page, editable by that center's manager and admins.
- 8 ready-made themes (Navy is today's AREX look and the default): Navy, Teal, Emerald, Plum, Maroon, Saffron,
  Graphite, Sky. Each one sets the brand colours the app already uses everywhere (`--brand`, `--brand-strong`,
  `--brand-text`, `--brand-soft`, `--brand-softer`, `--brand-line`, `--plum`), with a dark-mode version, every text
  colour checked to 4.5:1. Fixed presets rather than a free colour picker, so no center can pick unreadable colours.
- Everyone working in that center sees its theme. Admin home always uses the AREX navy.
- Database: one new column `org.centers.theme` (text, default `navy`) — migration `0011_center_theme`.

## Egress (rule 1)
- No new polling. The theme key (a few bytes) travels in the org data the app already loads once.
- The last theme is remembered in the browser, so the screen does not flash navy before the org data arrives.
- Center logos keep their one-year browser cache (the URL carries the logo's hash).
- Admin home reuses the existing `/api/session/view` list, loaded once per page load. Option C below adds per-center
  counts to it: one grouped query, loaded only when Admin home opens.

## API leak check (rule 4)
- `PUT /api/session/view`: admins only; a center switch from inside a center is refused if the center belongs to
  another institution than the one open (the admin must go through Admin home).
- Theme save: only the center's manager or an admin; value must be one of the 8 keys.
- Staff never receive other institutions' or other centers' names, ids, logos or themes.
- Admin home endpoint: 403 for non-admins; no phone numbers, emails or money in it.

## Phones, tablets, laptops (rule 3)
- Phone: switcher and Admin home open as bottom sheets; lockup fits a 320 px screen (logo shrinks, never crops).
- Tablet: switcher as a dropdown under the header; Admin home in two columns.
- Laptop: lockup and switcher at the top of the sidebar; Admin home in three columns.

## Design options (mockup)
- **A — Lobby:** Admin home is a full page; a grid icon beside the bell goes back to it. The center switcher opens
  by tapping the logo lockup. Themes: a grid of swatches with a live preview.
- **B — Bell hub:** Admin home lives in a panel that drops from an icon beside the bell (bottom sheet on phones),
  so the admin never leaves the screen they are on. Center switcher: chips under the header. Themes: preview cards.
- **C — Center cards:** Admin home is a dashboard of center cards (calls today, overdue, sold this week) grouped by
  institution. Switcher in a pill under the lockup. Themes: "Match my logo" suggestion plus swatches.

## Open questions
- Staff at several centers: should they also get the switcher (default "All my centers"), or keep seeing all their
  centers together as today?
- Should the admin's last center be remembered between sign-ins, or always start on Admin home (as today)?

## Build order (after a design is chosen)
1. Remove institution tile and Short name (UI only).
2. Theme column, presets in `globals.css`, Theme section in center settings.
3. Header lockup.
4. Admin home + icon beside the bell; switcher limited to the institution; server check.
5. Dashboard "Your centers" for managers and sales.
6. Test on phone, tablet, laptop as admin, manager and sales test profiles.

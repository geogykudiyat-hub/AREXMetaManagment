# Plan: full institution setup, center logos, delete and deactivate

Status: built 7 Dec 2026 as **design option A (step-by-step wizard)**, migration 0008 applied. Delete = 30-day
Recently deleted. Mockups (3 options):
https://claude.ai/artifact/EA6cxsfEnAZ6qvzP7Ya3Nj

## 1 · Create institution = the whole setup in one go

Changed 7 Dec 2026 after review: **institutions have no logo and no categories.** Logo and categories belong to each
center.

Today "Create institution" saves only the name and contact details; centers and staff are separate buttons
afterwards. New flow (administrators only), in this order:

1. Institution details: name, short name, phone, e-mail, address, GST (optional). Nothing else.
2. First center: name, code, city, phone, address.
3. That center's logo (optional, with a live preview) and its categories (at least one).
4. Its manager: name, e-mail, phone. (More staff can be added later from the center page.)
5. Check and create.

How it works:

- Nothing is saved until the last step. Then **one request** (`action: "institution_setup"`) creates the institution,
  center, center logo, center categories and manager in **one database transaction**: either all of it exists or none
  of it, so there are never half-made institutions.
- What's typed is kept in the browser tab (sessionStorage) while the wizard is open, so a refresh doesn't lose it.
- The result screen shows the manager's temporary password once (as today).
- "Add center" on an existing institution runs steps 2–5, so every center starts with a logo choice, categories and a
  manager. It can copy categories from another center of the same institution in one tap.
- Institution card keeps only "Details" and "Add center". Logo and Categories move to each center's page.

## 2 · Logos and categories move to the center

Data (migration 0008):

- `org.categories`: `institution_id` replaced by `center_id` (unique name per center). No real data exists yet, so no
  copying is needed.
- `org.centers` gains `logo`, `logo_type`, `logo_hash`. `org.institutions` loses `logo`, `logo_type`, `logo_hash`.
- Code that reads categories by institution (Sold sheet, customers, enquiries, setup) reads them by the sale's center.

Logo cut-off. Likely causes (to confirm with your actual logo file when building):

- The list tile is a fixed square with rounded corners and `overflow: hidden`; a logo that reaches its edges loses its
  corners, and a wide logo is squeezed into a square.
- An SVG without its own width/height is measured wrongly by some browsers when it is shrunk to 256 px before upload,
  so part of it falls outside the picture that gets saved.

Fix:

- Shrink by the longest side, reading the SVG's viewBox when it has no size; keep the real shape (square or wide, up to
  3:1).
- Show logos with `object-fit: contain` on a padded white tile, never clipped. Wide logos get a wider tile in the menu.
- The upload screen previews the logo in the menu, the phone header and the list before saving.

Which logo shows where:

- `/api/org/logo?c=<center>` serves a center's logo (checks the person works at or manages that center; cached a
  year by its hash).
- Staff see their center's logo in the menu; with several centers, the one they're working in. A center with no logo
  shows the AREX app logo. Administrators see the AREX app logo.

## 3 · Delete centers and institutions, deactivate staff

Delete (administrators only; type the name to confirm):

- Recommended: **Delete moves it to "Recently deleted" for 30 days** (Restore possible), then the daily job removes it
  for good. Alternative: delete for good at once. *Your choice needed.*
- Deleting a center: its Meta lists are switched off and emptied in Meta first; staff lose access to it; anyone left
  with no center is deactivated. Past sales stay in reports under "Deleted center".
- Deleting an institution deletes all its centers the same way.
- "Closed" stays as it is (hidden from staff for now, nothing deleted).

Deactivate staff:

- "Deactivate" on a person: they're signed out everywhere at once and can't sign in; their enquiries and sales keep
  their name. "Reactivate" brings them back with a new temporary password.
- Administrators can deactivate anyone but themselves. Managers can deactivate sales staff who work only at centers
  they manage (others: "Remove from this center", as today).
- Inactive people are listed under "Inactive" on the center page.

## Project rules

- Egress: one request to create everything; logos ≤ 64 KB, cached for a year by their hash; no new polling.
- Designs: 3 options (mockups above).
- Phones of all sizes, tablets, laptops: every screen in the mockups has a phone and a laptop layout.
- API leaks: every new action checked on the server (admin / manager of that center); the logo route checks access and
  returns no names or e-mails; the temporary password is shown once and never logged.

## Build order

1. Migration 0008 (categories and logo move to centers, `deleted_at` on institutions and centers).
2. Logo fix (shrinking + display), center logos, categories per center.
3. Setup wizard in the chosen design + `institution_setup` action.
4. Delete / restore / Recently deleted, cleanup in the daily job.
5. Deactivate / reactivate staff.

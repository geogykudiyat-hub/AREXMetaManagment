# Plan: an institution is just a name and a GST number

Status: built 8 Dec 2026 (migration 0020), not yet live. Written 8 Dec 2026.

## What was built (after your follow-up)

You then said the GST number belongs to each center, and the institution step should ask only for the name.
So none of the options below was built as drawn:

- **Institution step:** one field, Name. Enter moves straight to step 2.
- **GST number:** an optional field on every center (wizard step 2, the center Edit sheet, the Details tab).
  Letters and digits only, up to 20, saved in capitals.
- **Institutions Setup:** the Details button is now **Rename** and edits only the name.
- **Database (0020):** `org.centers.gst_no` added; any institution GST number is copied to its centers first;
  `short_name`, `phone`, `email`, `address` and `gst_no` dropped from `org.institutions`.

## What you asked for

When setting up an institution, ask only for its **name** and its **GST number (optional)**. Phone, address and
every other detail belong to each center, which already has its own name, code, city, phone and address.

## What the app asks for today

| Where | Fields today | After this change |
|---|---|---|
| Create institution wizard, step 1 "Institution details" | Name, Phone, E-mail, Address (optional), GST number (optional) | Name, GST number (optional) |
| Institutions Setup → institution → "Institution details" sheet | Name, Phone, E-mail, Address, GST number | Name, GST number (optional) |
| Wizard "Check and create" summary | Name · phone · e-mail | Name · GST number |
| Center (wizard step 2 and center Details tab) | Name, Code, City, Phone, Address | Unchanged |

None of the institution's phone, e-mail or address is shown or used anywhere else in the app, so nothing else loses
information. The hidden "short name" field is never filled in or shown either, so it goes too.

## Three designs for the institution step

All three work the same on phones of every size, tablets and laptops: the steps show as a progress bar on top with
the buttons fixed at the bottom on phone and tablet, and as a list of steps on the left on a laptop, as now.

### Option A: a short institution step (recommended)

The step stays where it is, with only two fields. The fewest surprises; the wizard keeps its 5 steps.

```
Step 1 of 5 · Institution
┌────────────────────────────────────┐
│ Institution                        │
│ Its name. Phone, address and logo  │
│ belong to each center, next.       │
│                                    │
│ Name                               │
│ [ AREX Kids                     ]  │
│                                    │
│ GST number  Optional               │
│ [ 32ABCDE1234F1Z5               ]  │
└────────────────────────────────────┘
[            Next: center            ]
```

### Option B: institution and first center on one step

Name and GST sit at the top of the first center's step, so the wizard drops to 4 steps. Faster, but a longer
screen on a phone, and two different "Name" fields on one page.

```
Step 1 of 4 · Institution and first center
┌────────────────────────────────────┐
│ Institution                        │
│ Name  [ AREX Kids               ]  │
│ GST   [ 32ABCDE1234F1Z5         ]  │
│ ────────────────────────────────── │
│ First center                       │
│ Name [ Kochi, MG Road ] Code [KOC] │
│ City [ Kochi ]  Phone [ 98765… ]   │
│ Address [                       ]  │
└────────────────────────────────────┘
[       Next: logo and categories    ]
```

### Option C: one question, GST tucked away

A single large field, "What's the business called?", with "Add GST number" as a link that opens the second field
only when wanted. The lightest-looking step; GST is one tap further away.

```
Step 1 of 5 · Institution
┌────────────────────────────────────┐
│ What's the business called?        │
│ [ AREX Kids                     ]  │
│                                    │
│ + Add GST number                   │
└────────────────────────────────────┘
[            Next: center            ]
```

The "Institution details" sheet in Institutions Setup shows the same two fields in every option: Name, and GST
number (optional).

## GST number

- Still optional.
- Proposed: when filled in, it must look like a real GSTIN: 15 characters (2 digits for the state, 10-character PAN,
  1 entity character, the letter Z, 1 check character), saved in capitals. Today any text up to 20 characters is
  accepted. Say if you'd rather keep it as free text.

## What changes underneath

1. **Database (migration 0020):** remove `phone`, `email`, `address` and `short_name` from `org.institutions`. The
   live database has no institutions yet, so no data is lost. The same migration can also remove the empty `retired`
   tables left by 0019.
2. **Server:** `app/api/org/route.ts` accepts only name and GST number for an institution (anything else sent is
   ignored); `lib/org.ts` saves and returns only those two. Fewer fields sent to the browser.
3. **Screens:** `components/org/setup-wizard.tsx` (the step and the summary), `components/org/setup-screen.tsx`
   (the details sheet), `components/org/shared.ts` (the type), `db/schema.ts`.
4. **Check:** create an institution on a phone, a tablet and a laptop width; edit its name and GST; a wrong GST
   number is refused with a clear message; typecheck and lint.

## Questions for you

- Which option: A, B or C?
- GST: check the format (proposed), or keep it as free text?
- Should a center get its own e-mail field? Today the institution's e-mail is the only e-mail kept for a business,
  and centers have none. Leave it out if nobody uses it.

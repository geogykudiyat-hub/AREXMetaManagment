# Sign-in: design and behaviour

The sign-in module copies the DSA Global staff app's behaviour, recoloured in AREX dark blue (design option A, classic card). The code is in
`components/sign-in-screen.tsx`, `components/use-session.ts`, `components/brand-logo.tsx`, `components/ui/*` and
`app/globals.css`. Keep this file up to date when the screen changes.

## 1. Look

### Page
- **Backdrop** (`.sign-in-backdrop`): one even diagonal wash at 165°.
  - Light: ice blue to white, `#dfe8f8 0% → #edf2fb 38% → #f5f8fc 70% → #ffffff 100%`.
  - Dark: deep navy, `#16264d 0% → #0e1934 45% → #0a1224 100%`.
- The page follows the device's light or dark setting (`theme-auto` on `<body>` and on the screen). There's no switch in
  the app.
- The content sits in the middle of the screen: padding 24 px at the sides and 40 px top and bottom (64 px from 640 px
  wide). Column width is at most **400 px**, with 20 px between the card and the test box.
- The page scrolls normally (it's never locked). Its height is `100dvh`, so the iPhone address bar doesn't push the
  card up.

### Card
- White (`bg-surface`) and **always light**, even in dark mode (`.theme-light`), so the logo always shows on white.
  Its red and amber messages stay light too (globals.css restores the light status colours inside `.theme-light`).
- Corners 24 px (`rounded-3xl`). Padding 24 px (28 px from 640 px wide).
- Shadow: a 1 px navy hairline plus a soft drop:
  `0 0 0 1px rgba(15,37,87,0.08), 0 20px 50px rgba(15,37,87,0.12)`.
- Header: the **logo at 48 px**, 12 px gap, then "Sign in to *App name*" in **Instrument Sans, 22 px, bold, tight
  tracking**, with balanced line breaks. 20 px below the header.

### Type
- **Headings and the brand name:** Instrument Sans 600/700 (`font-display`, `font-brand`). The app downloads it at build
  time and serves it itself.
- **Everything else:** the device's own font (`-apple-system, Segoe UI, Roboto…`), so the page downloads no other font.
- **Sizes:**
  - Card title 22 px.
  - Code-step heading 18 px bold.
  - Labels 14 px medium.
  - Hints 14 px or 12 px in `slate-500`.
- **Fields use 16 px text on phones** (`text-base sm:text-sm`), so iPhone Safari doesn't zoom in when one is tapped.

### Colours (tokens in `app/globals.css`)
| Token | Light | Dark | Use |
|---|---|---|---|
| `--brand` | `#1e3a8a` | `#2f5bd3` | buttons, focus ring, the active code box |
| `--brand-strong` | `#172f6e` | `#274bb0` | hover and pressed |
| `--brand-text` | `#1e3a8a` | `#93b4f5` | small navy text (passes 4.5:1 contrast) |
| `--brand-soft` / `--brand-softer` / `--brand-line` | `#e3ebfa` / `#f1f5fd` / `#c7d6f2` | `#1c2f5c` / `#15213f` / `#2a417a` | selected rows, hover tints, lines |
| `--plum` / `--foreground` | `#0f2557` / `#0b1733` | `#dbe6fb` / `#e8eef9` | text (navy, despite the old name) |
| `--canvas` / `--surface` | `#f5f7fb` / `#ffffff` | `#0a1224` / `#111c35` | page and card |
| `--destructive` | `#c0283d` | same | delete buttons |
| `slate-50…950` | greys tinted towards navy | turned around for dark | hints, borders |

In dark mode the status colours (red, amber, green, emerald and the rest) turn into deep tints of the same hue for
backgrounds and light shades for text. A `bg-amber-50 text-amber-900` notice then reads correctly on a dark page
without extra `dark:` classes. Use the tokens (`bg-brand`, `text-brand-text`, `bg-surface`, `border-brand-line`…),
never raw hex values in screens.

### Controls
- **Fields:** 44 px tall (`h-11`) with a 1 px `--input` border and 6 px corners. On focus they get a brand border and
  a 3 px brand ring at 50%.
- **Password field:** has a 44 px eye button inside the right edge. It shows "Show password" or "Hide password" to
  screen readers and has `aria-pressed`.
- **Main button** ("Continue" / "Sign in"): full width, 44 px tall, 12 px corners (`rounded-xl`), 15 px semibold,
  magenta. While it works the label changes: "Checking…" or "Signing in…". The button is disabled meanwhile, so a
  double click sends once.
- **Code boxes:** six separate 44 px boxes at 18 px, joined as one group, with a blinking caret in the active box.
- **Secondary actions** (code step):
  - "← Back" is a ghost button on the left.
  - "Send a new code" is a magenta link on the right. It counts down ("Send a new code in 27s") and is disabled until
    the 30 s wait ends.
- **Icons** (lucide, 14–16 px):
  - Mail, under the Continue button.
  - Eye / EyeOff in the password field.
  - ArrowLeft on Back.
  - FlaskConical in the test box.

### Messages
- **Problem with what was typed:** a rose box under the fields: `border-rose-200 bg-rose-50 text-rose-800`, 8 px corners,
  `role="alert"`. It shows the server's own sentence ("E-mail or password is incorrect.",
  "That code is not correct. 4 tries left.").
- **Notices before signing in:** amber boxes (`border-amber-300 bg-amber-50 text-amber-900`) at the top of the form.
  - "Your session ended. Sign in again." when the session ended on its own (not after a manual sign-out).
  - "This browser is blocking cookies…" when cookies are off.
- **Toasts** (top right, coloured):
  - "A new code is on its way." after a resend.
  - The server's sentence when a sign-in has ended (410), just before the screen goes back to the password step.
- **Test box:** under the card, only in test mode. Amber, 16 px corners, "Test sign-in details" with the code
  `123456` in mono.
- **Footer:** policy links in 12 px slate, centred under everything, opening in a new tab. Add them in `lib/site.ts`
  once the pages exist. Nothing shows while that list is empty.

## 2. Flow

1. **E-mail and password.** The e-mail field gets focus first. The browser's password manager fills both fields
   (`autocomplete="username"` and `"current-password"`). Under the button: "Next, we send a code to your e-mail."
2. **Continue:**
   - On a **trusted browser** the app opens straight away.
   - Otherwise the card switches to the **code step** in place; the logo and title stay.
3. **Code step.**
   - Heading "Enter the e-mail code". It says where the code went (masked, `a•••@example.com`) and for how long
     (5 minutes), and to check spam.
   - The code boxes get focus. `autocomplete="one-time-code"` lets phones offer the code from the e-mail.
   - **The sixth digit signs in on its own.** No button press is needed.
   - A wrong code clears the boxes and shows the tries left.
   - The trust note: "This device will be trusted for 30 days… If someone else signs in on it, you will need a code
     again."
   - The help line at the bottom, outside test mode: codes can take a minute and may land in spam; then ask an
     administrator to check the e-mail address on the profile.
4. **Back** returns to step 1, keeps the e-mail and clears the password.
5. **Signed in:** the page swaps to the app with no reload (`sessionChanged()` makes every `useSession` check again).

### While loading
Until the session check answers, the page shows only the backdrop: no spinner, and no sign-in card flashing up for
someone who is already signed in.

### Staying signed in and signing out
- The session ends after **12 hours with nobody using the app**.
  - Clicks, key presses, scrolling and taps tell the server at most every 5 minutes, and that moves the end time on.
  - Requests the app makes on its own never extend the session, so an unattended screen still signs out.
- At the end time the page goes back to sign-in by itself, with the "session ended" notice.
- Coming back to the tab checks the session again.
- **Sign out** clears the session at once. It shows no "ended" notice, because the person chose it.
- A **changed password** ends every session and every trusted browser of that person.

## 3. Wording rules (as in the DSA app)
- Plain sentences that say what happened and what to do next: "Wait 15 minutes and try again.", "Enter your e-mail
  and password again."
- No error codes for expected problems. Unexpected server errors end with a short reference such as "E-7K2Q", which
  appears in the Vercel logs too.
- Never say whether an e-mail has an account. Unknown e-mail and wrong password both get the same answer, in the same
  time.
- "e-mail", "sign in" (not "log in"), "code" (not "OTP").

## 4. Accessibility
- One real `<h1>` per step: hidden on step 1 ("Sign in"), visible on the code step.
- Labels wrap their fields. Problems use `role="alert"`, and icons are `aria-hidden`.
- Every button can be reached with the keyboard and shows a focus ring.
- Text passes 4.5:1 contrast. The slate greys are slightly darker than Tailwind's for this reason.
- `prefers-reduced-motion` turns off transitions and animations.

## 5. Recolouring for another brand
1. Put your logo in `public/brand/` as a square image (a normal version and a light version for dark mode), or re-run
   the setup with `--logo` and `--logo-light`.
2. In `app/globals.css`:
   - Change `--brand`, `--brand-strong` (about 10% darker), `--brand-text` (dark enough for 4.5:1 on white) and
     `--brand-soft`, `--brand-softer`, `--brand-line` (light tints).
   - Change the dark-mode `--brand-text`, `--brand-soft`, `--brand-softer`, `--brand-line`, `--canvas` and `--surface`.
   - Change `--plum` / `--foreground` if text should not be plum.
3. In the same file, change both `.sign-in-backdrop` gradients and the two `theme-color` values in `app/layout.tsx`.
4. The card shadow uses the plum `rgba(74,40,84,…)`: swap in your text colour.
5. A different heading font: change `Instrument_Sans` in `app/layout.tsx`.

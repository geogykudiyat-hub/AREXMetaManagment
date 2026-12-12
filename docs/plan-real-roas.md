# Plan: real ROAS from our own enquiries and sales

Status (12 Dec 2026): **built** and tested on localhost with the stand-in Meta: dropdown on the enquiry page (design A),
By Advert as boxes that open a window (box design 2). Migration 0023_real_roas
must be on the live database before this code is deployed. Not yet compared with a real ad account.

**Possible: yes.** When an enquiry is marked sold, the app already saves the sale's value in `sales.purchases`, linked to
the enquiry. By Advert already has every campaign's spend per day. The missing link is which campaign the enquiry came
from: today it only says "Ad".

## 1. How it works

1. Staff add an enquiry, choose **Ad**, then choose the campaign (and the ad, if they know it).
2. The enquiry is worked as usual.
3. It is marked sold with its value, as today. Nothing extra to do.
4. By Advert adds up those sales for each campaign and divides by its spend.

## 2. The calculation

    Real ROAS = sales value of the campaign's enquiries / the campaign's ad spend

Example, 1 to 30 November: Winter sale spent ₹63,000 and brought 120 enquiries. 18 bought, for ₹3,15,000 in all.
ROAS = 3,15,000 / 63,000 = **5.0**. Cost per sale = 63,000 / 18 = ₹3,500.

- **Dates follow the day the enquiry was added**, not the day of the sale. November's spend is compared with what November's
  enquiries bought, even if they paid in December. Otherwise a slow month of ads gets credit for older work.
- **Recent dates are unfinished.** The page shows how many of the enquiries are still open ("31 still open, so this can
  rise").
- **Spend is without GST**, as Meta and most guides do it. The GST and total cost stay beside it.
- **One sale per enquiry.** Walk-ins, uploads and later purchases by the same customer are not counted.
- Reopening a sold enquiry already removes its sale, so it leaves the ROAS too. The app has no refunds or returns, so those
  are not taken off.
- **Meta's purchases are never added to ours.** The app already sends ad sales to Meta, so the same sale can be in both. The
  two are shown apart: "Our sales" and "Matched by Meta".

## 3. Choosing the campaign

- Shown only when **Ad** is chosen. The list is the center's own ad account: active campaigns, then those that spent in the
  last 30 days. Recently used ones come first.
- **"Not sure"** is always there. A guess is worse than no answer.
- The ad is optional. Campaign ROAS uses every enquiry with a campaign; ad ROAS only those where the ad was chosen too.
- **It can be added or corrected later** on the enquiry page, and Create sale asks once if it is still missing. Each change
  is written in the enquiry's history.
- If the center has no ad account, or the list can't load, the question is left out. It never stops an enquiry being saved.
- A transferred enquiry keeps its campaign.
- Later, when WhatsApp goes live, a chat started from an ad can fill this in by itself.

## 4. How far to trust it

The page always shows how many ad enquiries have a campaign: "112 of 120 ad enquiries have a campaign".

| Situation | What the page does |
|---|---|
| Fewer than 8 in 10 ad enquiries have a campaign | Shows ROAS as "at least 5.0" and gives no advice from it |
| Fewer than 10 sales | "Too early" |
| Enough of both | Full ROAS and advice |

## 5. Better advice

With an optional **profit margin** on each ad account, the app knows the break-even point: 1 / margin. A 25% margin
breaks even at ROAS 4.

| Result | Advice |
|---|---|
| Below break-even | Losing money: cut back. Never "raise", even when it is the best of the list |
| Above break-even and clearly better than the others | Raise the budget by about 20% |
| Cheap leads or chats, but few sales | "Brings enquiries, not buyers": check the audience or the follow-up |
| No margin saved | Compared with your own average, as now |

Best campaign becomes the one with the best real ROAS. Until there is enough data, today's rules stay in use.

## 6. Who sees what

- **Sales staff:** campaign and ad names for their own center, only to choose from. No spend, sales totals or ROAS.
- **Managers:** spend, sales and ROAS for the centers they manage.
- **Administrators:** everything.
- **Shared ad accounts:** spend can't be split between centers that share one account, so one center's sales against the
  whole spend would look too low. Managers there see only their own center's sales, with no ROAS. Administrators see the ROAS
  of the whole account. Another center's sales are never sent to a manager.

## 7. How it is built

**Database (one migration, only adds)**
- `enquiries.enquiries`: `ad_campaign_id`, `ad_id` and `ad_name` (the names as they were, so they stay readable if the ad is
  deleted or the ad account is changed), and an index on the campaign.
- `meta_ads.meta_ad_stores`: `margin_percent`, empty to start.

**Server**
- A small "campaigns to choose from" view, names and IDs only. Open to anyone who may add an enquiry at that center.
- Adding or changing an enquiry checks that the campaign and ad belong to that center's ad account. The name is always
  taken from our tables, never from the browser.
- `metaAdverts` gets enquiries, open, sold and sales value per campaign and ad, in the same answer as today.
- Campaign names are refreshed by the daily job and when By Advert is opened, so the list is current even if no manager
  looks. Adding an enquiry never waits for Meta.
- `lib/meta-advice.ts`: the rules in sections 4 and 5, with tests.

**Screens:** New enquiry, the enquiry page, Create sale, By Advert, and the center's Meta Ads settings (margin).

**Numbering:** this migration is 0023 and the unreleased WhatsApp one moved to 0024, so WhatsApp isn't
skipped when it goes live.

**The four project rules**
1. *Egress:* the campaign list is about 1 to 2 KB, asked for only when Ad is chosen and kept for 10 minutes. By Advert makes no
   extra request; it gets a few more numbers per campaign. No extra requests to Meta beyond one name refresh a day.
2. *Designs:* A, B and C in section 8.
3. *Screens:* checked at 320, 375, 430, 768, 1024 and 1440 px.
4. *API leaks:* tested as administrator, manager, manager of another center, sales and signed out, including shared ad
   accounts and a campaign ID from another center.

## 8. Designs

- **A. Dropdown.** "Which campaign?" is a dropdown under Came from; By Advert gets a ROAS column. Smallest change. Long
  names are hard to read on a phone, and the list is easy to skip.
- **B. Tap a campaign (recommended).** The four most used campaigns as big buttons, with More and Not sure. One extra tap.
  By Advert opens with Spend → Enquiries → Sales → ROAS, then the list.
- **C. Ask later.** Nothing changes when adding an enquiry. Create sale asks for the campaign, and managers get a list of
  enquiries to match. Fastest for staff, but people forget, and enquiries that didn't buy never get a campaign, so
  "brings enquiries, not buyers" can't be worked out.

## 9. Questions

1. Which design: A, B or C?
2. Is choosing a campaign (or Not sure) required when Ad is chosen? Suggested: yes.
3. What is the usual profit margin at each center? It can be added later.
4. May managers see sales value and ROAS for their own centers? Suggested: yes, as they already see spend.

## 10. Order of work

1. Migration, campaign list, checks on saving, tests.
2. New enquiry, enquiry page and Create sale in the chosen design.
3. Sales and ROAS in By Advert, the margin setting, new advice rules with tests.
4. Leak, egress and screen-size checks on localhost.
5. With your go-ahead: the migration on live, then push.

ROAS is useful about a month after staff start choosing campaigns. Enquiries added before then have no campaign.

## 11. Decisions and the box design, 12 December 2026

- **ROAS only for Sales and Engagement campaigns** (Meta's own campaign type). Leads, traffic and awareness campaigns show
  cost per result and "ROAS not used"; their spend and sales stay out of the total ROAS.
- **Enquiry page: design A.** Choosing Ad shows a Campaign dropdown, then an optional Ad dropdown grouped by ad set. The ad
  set follows from the ad. All campaign types are listed, so a lead form enquiry isn't put under the wrong campaign.
- Ad set and ad ROAS only count enquiries where the ad was chosen, and show how many that is.
- **By Advert: boxes instead of the table**, on computer and phone. Each box: name, type, status, ROAS with its verdict, ad
  spend, GST, total cost, clicks or chats or leads, cost per result, enquiries, sales, sales value, cost per sale. A campaign
  box opens its ad sets; an ad set box opens its ads. No request is made when a box opens.

How a box opens:
1. **In place:** the ad sets appear inside the campaign's box. Boxes get narrow on a small phone.
2. **A window (recommended):** a window on a computer, the full screen on a phone, with Back. Every box keeps its full width.
3. **Side by side:** campaigns, ad sets and ads in three columns on a computer; one step at a time on a phone.

## 12. As built, 12 December 2026

- Server: `lib/ad-source.ts` (the list to choose from, and the check of what was chosen), `lib/enquiries.ts` (throws away any
  campaign columns a browser sends), `lib/meta-adverts.ts` (sales per campaign and ad, daily name refresh), `lib/meta-advice.ts`
  (ROAS, verdicts and advice). Screens: `components/enquiries/advert-picker.tsx`, `components/meta-ads/adverts.tsx`.
- Choosing a campaign or Not sure is required on a new Ad enquiry when the center has campaigns to choose from.
- Managers see ROAS and the break-even ROAS of their own centers. The margin itself is set by administrators only.
- With fewer than 10 sales the old rules (Meta's results) give the advice, but never "raise" while ROAS is under break-even.
- Other currencies than rupees: no ROAS, as sales are kept in rupees.
- Release order: migration 0023_real_roas on live first, then deploy. Never from the main checkout while WhatsApp is held back.

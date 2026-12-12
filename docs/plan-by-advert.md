# Plan: By Advert, with campaigns, advice and tax

Status (12 Dec 2026): **design C built** and tested on localhost with the stand-in Meta. Migration
0022_by_advert must be on the live database before this code is deployed. Not yet compared with a real ad account.

Answers: managers see spend and GST, only for the centers they manage. The user expects the tax figures to come from Meta:
Meta's documentation gives tax only on monthly invoices (`business_invoices`), so that rate is used when there is an
invoice, and the saved rate (18% to start) otherwise.

## 1. Is it possible?

| You asked for | Possible? | How |
| --- | --- | --- |
| Campaign > ad sets > ads | Yes | Meta gives the figures for every ad with its campaign and ad set. |
| Best campaign, then best ad | Yes | Worked out by the app from cost per result. |
| Advice from the numbers, not Meta's | Yes | Fixed rules in our code. Meta's recommendations are never requested. |
| All campaigns or only active | Yes | Meta gives the status of each campaign, ad set and ad. |
| Spend for chosen dates | Yes | Any dates, up to 37 months back (Meta's limit). |
| Spend and tax breakdown | Yes, as a calculation | Meta's ad account API documents no tax amount or rate. The app adds a rate you set. |

Today's page shows a flat list of ads for 7, 30 or 90 days. It has no status, no custom dates, no comparison and no tax,
and it reads at most 500 ads.

## 2. What the page will have

- **Dates:** Today, Yesterday, 7 days, 30 days, This month, Last month, and Custom (the shared DateField).
- **Status:** Active or All, starting on Active. "Active" means Meta is able to run it now: a live ad inside a paused
  campaign is not active. All also shows campaigns that spent nothing in the dates.
- **Money:** ad spend + GST = total, for the page and for every campaign, ad set and ad. The total always says whether it
  covers active campaigns only or all of them, because paused campaigns may also have spent in those dates.
- **Tree:** campaign, its ad sets, their ads. Each has spend, results, cost per result and its change from the
  period before. Opening an ad also shows clicks and click rate.
- **Best campaign**, **best ad overall**, and the best ad inside each campaign.
- **Advice** with the numbers behind it on every line.

## 3. How "best" is decided

1. Each campaign is judged on one result: purchases, leads or chats. It follows the campaign's objective in Meta; an
   administrator can change it. Campaigns are only compared with others judged on the same result.
2. Lower cost per result is better. For purchases, purchase value for each rupee spent is used instead.
3. An ad or campaign needs **at least 10 results** to win. This stops one lucky sale beating a steady performer.
4. With nothing past that mark, the page says "Not enough results yet" and names no winner.

## 4. Advice rules

"Average" is the account's cost per result for the same result in the same dates. Only active items get advice, the first
matching rule wins, and the limits are starting values to adjust after a few weeks of your real figures (`lib/meta-advice.ts`).

| Advice | When |
| --- | --- |
| **Stop** | Spent at least 3 times the average cost per result and got none |
| **Wait** | Fewer than 10 results, and too little spent to have expected 10 |
| **Refresh the creative** | Click rate fell 25% or more and cost rose 25% or more from the period before |
| **Cut back** | Cost at least 1.5 times the average |
| **Look at the replies** | Chats cost less than average, but few become leads |
| **Raise by 20%** | Cost at least 25% under average and not getting dearer; only where the budget is set |
| **Make more like it** | The same, for a single ad |
| **Keep** | Everything else |

Where one campaign has both a Raise and a Cut back, the page suggests moving budget between them.
The app only advises. It does not pause ads or change budgets in Meta; that could be a later step with a confirmation.

## 5. Spend and tax

- GST = spend x rate. Example at 18%: spend 40,000 + GST 7,200 = total 47,200.
- The rate is saved on each ad account by an administrator, starting at 18%. It is labelled "calculated", not "billed".
- **Check before relying on it:** Meta's documentation does not say whether `spend` includes tax, and published guides
  disagree on how Meta bills GST in India (on the invoice, or paid by you under reverse charge). Compare one real invoice
  with Ads Manager for the same dates. If tax is already inside the spend, the app splits it out instead of adding it.

## 6. How it is built

**Data (one new migration, additive)**
- `meta_ads.ad_days`: one row per ad account, ad and day with spend, impressions, clicks, chats, leads, purchases and value.
- `meta_ads.ad_items`: campaigns, ad sets and ads with name, parent, status and objective.
- `meta_ads.ad_days_read`: which days have been read, and when.
- `tax_percent` and `tax_included` on the ad account. The old `meta_ad_insights` table is no longer used and can go in a later migration.

**Reading Meta**
- Figures are asked for at ad level, one row a day; campaign and ad set totals are added up here.
- Only missing days are fetched. Today and yesterday refresh after 15 minutes; the last 28 days once a day, as Meta can
  credit results late. Older days stay saved.
- Long ranges are read in 30-day pieces. If pieces are missing the page says how many days, never a short total as complete.
- Reach and frequency are left out: daily values cannot be added together correctly.
- Days follow the ad account's own time zone, and the page will name it. Today's page says "India time" without checking.
- Money uses the ad account's currency.

**Files:** `lib/meta-adverts.ts` (reading and saving), `lib/meta-advice.ts` (best and advice, no network, fully tested),
`components/meta-ads/adverts.tsx` (the page, moved out of the 739-line screen file), the `adverts` view in
`app/api/meta-ads/route.ts`, the tax rate in `components/meta-ads/center-meta.tsx`, and more cases in
`scripts/meta-stand-in.mjs`.

**The four project rules**
1. *Egress:* one small answer holds the whole tree, so opening a campaign or switching Active/All makes no request. No ad
   pictures. Meta is asked only for missing or stale days.
2. *Designs:* A, B and C in section 7.
3. *Screens:* checked at 320, 375, 430, 768, 1024 and 1440 px. No sideways scrolling on phones.
4. *API leaks:* the Meta key stays on the server; dates are checked (order, 37 months); managers reach only their own
   centers; sales staff get nothing; Refresh is limited to once a minute per ad account; tests look for keys in answers.

## 7. Designs

- **A. Tree table:** everything on one screen, like Ads Manager. Best on a laptop; on phones rows become two-line cards.
- **B. Step inside:** campaigns, then ad sets, then ads, one level at a time. Easiest on a phone; harder to compare.
- **C. Advice first, tree below (recommended):** money, best campaign and best ad, what to change, then A's tree.

## 8. Questions for you

1. Which design: A, B or C?
2. Does your Meta invoice show 18% GST on top of the Ads Manager spend?
3. May managers see spend and GST? They see spend today, so the plan assumes yes.

Centers sharing one ad account will still see the whole account's campaigns, as today. Assigning campaigns to a center
is possible later.

## 9. Order of work

1. Tables, reading Meta, saved days, stand-in data, tests.
2. Best and advice rules with tests.
3. The page in the chosen design, with dates, status and the tax setting.
4. Checks on every screen size, as administrator, manager and sales staff, plus the leak check.
5. One real ad account compared with Ads Manager for the same dates before relying on the advice.

**Later: real sales per ad.** Meta's purchases are only those it could match. An enquiry here records that it came from an
ad, but not which ad. The WhatsApp work (not live yet) does receive the ad's id, so after it goes live each ad could show
its own enquiries, sales and revenue, and the advice could use those.


## Sources

- Meta: [insights](https://developers.facebook.com/docs/marketing-api/reference/ad-account/insights/),
  [ad account](https://developers.facebook.com/docs/marketing-api/reference/ad-account/),
  [campaign](https://developers.facebook.com/docs/marketing-api/reference/ad-campaign-group/)
- GST guides that disagree: [Tax Garden](https://taxgarden.in/blog/gst-on-advertising-services-google-meta-ads-rcm-india-2026),
  [eChai](https://echai.ventures/d2c/r/india-gst-and-meta-ads-what-d2c-founders-need-to-know--r-india-gst-and-meta-ads-what-d2c-founders)

## Review, 12 December 2026 (bugs, leaks, egress)

- After Meta refuses, it isn't asked again for one minute (`adverts_failed_at`, `adverts_problem` in 0022); saved figures are shown meanwhile. Saving the connection clears it.
- Figures read from an ad account that is changed meanwhile are thrown away, not saved under the new account.
- In Active view, an advert that has ended is never named the best. Sales without a value are judged by how many there were.
- Managers never receive the ad account number, also not inside Meta's error text.
- One database question finds the days to read, for both the dates and the period before.
- Release order: run the migrations first, then deploy. The new code needs the columns of 0022.
- Second pass: two people opening the page at once no longer deadlock on the ad account's row (`for no key update`).

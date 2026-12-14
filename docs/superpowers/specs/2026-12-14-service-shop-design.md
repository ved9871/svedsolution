# Service shop: design

Date: 2026-12-14
Status: approved in conversation, awaiting written-spec review

## Goal

Let UK and US buyers order fixed-price SEO and marketing services on svedsolution.com,
pay by PayPal (paypal.me link or QR code), and track the order by email, while the owner
confirms payments and completes orders from a private page.

## Decisions already made

| Topic | Decision |
|---|---|
| Fulfilment | All work done in-house. FatJoe's list is a catalogue reference only. |
| Pricing | USD only, every price below the average of published US/UK prices (approved list below). |
| Payment | Two manual methods: paypal.me/SNVSolution (link + QR) and bank transfer to the owner's Skydo receiving accounts (US ACH; UK when configured). Customer enters the PayPal transaction ID or the transfer reference. No payment API. |
| Confirmation | Private orders page with buttons; customer emails sent automatically. |
| Build | Inside the existing site: build.py generates pages, Pages Functions handle orders. |
| Product pages | 22 pages, one per product family, with option selectors. |
| Tax | No tax or GST lines (UK and US buyers; CLAUDE.md "no GST / tax details"). |
| Refunds | Generous policy (see Order terms). |
| Recurring work | Monthly retainers stay on the services pages ("Book a call"); not sold in the shop. |

## Catalogue (49 options in 22 families)

One catalogue file is the single source of truth. build.py reads it to generate pages;
the order Function reads it to recalculate every price on the server.

| # | Family (URL `/shop/<slug>/`) | Options and USD price | Delivery | Customer provides |
|---|---|---|---|---|
| 1 | Guest posts `guest-posts` | DR10+ 65, DR20+ 89, DR30+ 99, DR40+ 149, DR50+ 229, DR60+ 349 (per link) | 10–14 working days | Target URL, anchor text, niche |
| 2 | Niche edits `niche-edits` | Same tiers and prices as guest posts | 7–10 working days | Target URL, anchor text, niche |
| 3 | Multilingual outreach `multilingual-outreach` | DA10+ 219, DA20+ 275, DA30+ 385, DA40+ 495, DA50+ 599 | 14–21 working days | Target URL, anchor, language/country |
| 4 | Link building packages `link-building-packages` | Starter 549 (5 links DR30–50), Growth 1,099 (10 links DR30–60), Growth + AI 1,649 (10 links, 2 listicles, 10 Reddit mentions), Authority 2,999 (15 links DR40–60), Authority + AI 3,999 (15 links, 4 listicles, 10 Reddit + 10 forum mentions) | 21–30 working days | Target URLs, anchors, niche |
| 5 | Listicle placements `listicle-placements` | 279 per placement | 14 working days | Brand name, one-line description, URL |
| 6 | Brand review placements `brand-review-placements` | 279 per placement | 14 working days | Brand details, product to review |
| 7 | Reddit mentions `reddit-mentions` | 449 per 10 | 14–21 working days | Brand, topics, subreddits to avoid |
| 8 | Forum mentions `forum-mentions` | 449 per 10 | 14–21 working days | Brand, topics |
| 9 | Reddit + forum mentions `reddit-forum-mentions` | 799 per 10 + 10 | 21 working days | Brand, topics |
| 10 | Press releases `press-releases` | Basic 99, Pro 279, Premium (US national newswire) 899 | Basic/Pro 3–5, Premium 5–7 working days | News, quotes, logo |
| 11 | Content syndication `content-syndication` | 79 per article, 100+ sites | 5 working days | Article or URL |
| 12 | Digital PR campaigns `digital-pr-campaigns` | Starter 3,499 (5+ news links), National 5,999 (10+), Viral 8,999 (20+) | 6–8 weeks | Brand, story angles, spokesperson |
| 13 | Blog posts `blog-posts` | 1,000 words: Standard 79, Expert 149 | 5 / 7 working days | Topic, keyword, audience |
| 14 | Website copy `website-copy` | 1,000 words per page: Standard 89, Expert 169 | 5 / 7 working days | Page purpose, keyword, brand notes |
| 15 | Local citations `local-citations` | 50 for 79, 100 for 119, 300 for 279 | 7–14 working days | Exact name, address, phone, hours |
| 16 | Google Business Profile optimisation `google-business-profile-optimisation` | 249 per location | 5 working days | Manager access to the profile |
| 17 | Location landing pages `location-landing-pages` | 179 per page | 5 working days | Location, services, keyword |
| 18 | SEO audit `seo-audit` | 499 (sites up to 100 pages) | 5 working days | Site URL, Search Console access (optional) |
| 19 | Technical SEO audit `technical-seo-audit` | 1,299 (100–2,000 pages) | 10 working days | Site URL, Search Console access |
| 20 | AI visibility audit `ai-visibility-audit-report` | 349 | 5 working days | Brand, competitors, 10 buyer questions |
| 21 | Keyword research and content plan `keyword-research` | 299 (3-month plan) | 7 working days | Site URL, services, markets |
| 22 | SEO consulting `seo-consulting-hour` | 30 per hour (quantity = hours) | Booked within 3 working days | Questions in advance |

SKUs are `<family-slug>:<option-key>`, e.g. `guest-posts:dr50`.

Slug 20 is `ai-visibility-audit-report` because `/ai-visibility-audit/` is already the
free check.

## Pages

- `/shop/`: every family grouped by category (Link building, Mentions, PR, Content,
  Local, Audits and consulting) with "from $X" prices and Order now buttons. "Shop" is
  added to the main menu and footer.
- `/shop/<slug>/` (22 pages): plain-language description, option selector with price,
  what is included, delivery time, what the customer provides, FAQ, links to the related
  service page. Product schema with one Offer per option (AggregateOffer on the family).
  No ratings or reviews in schema. Order now adds the selected option and quantity.
- `/checkout/`: basket, customer details, order terms tick box, then payment step.
  noindex.
- `/order/received/`: "Order SVD-1042 is in process. You'll receive an email shortly",
  summary, next steps. noindex.
- `/order/pay/`: reopens the payment step from the email link for unpaid orders. noindex.
- `/orders-admin/`: private orders page. noindex, not linked, robots-disallowed.
- Terms: a new "Orders, delivery and refunds" section in `/terms/`, linked from
  checkout.

All pages use the existing v2 theme and build pipeline. Shop pages enter the sitemap;
checkout, order and admin pages do not.

## Checkout flow

1. Basket. Lines come from the product page (stored in the browser, also passed as
   `?add=<sku>&qty=<n>` so a shared link works). Customer can change quantity
   (1–50, consulting 1–20), add another service from a grouped dropdown, or remove a line.
   Unit price, line subtotal and total are shown in USD.
2. Details: name, email, company or project name, website, country (UK, US, Other),
   per-line target page and instructions (optional), overall notes, terms tick box.
   Honeypot field as on the contact form.
3. Place order: POST to the order Function, which recalculates prices from the
   catalogue, ignores any client price, stores the order and returns the order number.
4. Payment step: "Pay $<total> with PayPal" button to
   `https://paypal.me/SNVSolution/<total>USD`, a QR code of the same link (generated in
   the browser by a self-hosted MIT library), the instruction to put the order number in
   the PayPal note, and a transaction ID field. Confirm sends the ID; the page moves to
   `/order/received/`.
5. Bank transfer, shown as a second tab on the same step: the receiving account details
   for the customer's country (US: ACH; UK: UK account; Other: US ACH), the exact
   amount, and the order number as the payment reference. The customer then enters
   their transfer reference instead of a PayPal transaction ID.
6. Leaving before paying keeps the order as Awaiting payment; the confirmation email
   carries both payment methods and a link to `/order/pay/` to enter the ID later.

Bank details are never stored in the repository. The order Function reads them from
two Cloudflare secrets, `BANK_DETAILS_US` and `BANK_DETAILS_UK` (multi-line text: account
holder, method, routing or sort code, account number, bank name, address, currency),
which the owner enters in Cloudflare. A method whose secret is missing is not offered;
if neither is set, only PayPal is shown. The details are returned only on the payment
step of an existing order, never on a public page.

The order number is pushed to the GTM dataLayer as an `order_placed` event with the total.

## Order handling

Order record (Workers KV, key `order:<id>`):
id, key (random, for customer links), created, status, customer {name, email, company,
website, country}, lines [{sku, name, option, qty, unit, subtotal, target, instructions}],
total, currency "USD", payLink, payMethod ("paypal" or "bank"), txnId, history [{at, status, note}].

Order numbers: `SVD-1001` upwards from a KV counter, with an existence check and retry.

Statuses: `awaiting_payment` → `payment_submitted` → `paid` (in progress) → `completed`;
`cancelled` from any state.

Endpoints (Pages Functions):
- `POST /api/order`: create. Validates fields, SKUs and quantities; rate-limited like the
  contact form.
- `POST /api/order/pay`: id + key + method + transaction ID or transfer reference → `payment_submitted`.
- `GET /api/order?id=&k=`: order summary for the received and pay pages (requires key), plus bank details for the customer's country when configured.
- `GET /api/orders`, `POST /api/orders/status`: admin, Bearer `ADMIN_TOKEN` (the existing
  leads token). Status change to paid, completed or cancelled with an optional note.

Each new order and each transaction ID is also sent to the existing Google Sheet webhook
with `type: "order"`, and to the owner's inbox(es) named in the Cloudflare variable
`ORDER_EMAILS` (falls back to `TO_EMAIL`, then hello@svedsolution.com). No personal address
is written into the code.

## Emails (Resend, sender as the contact form)

1. Customer, on order: summary; PayPal pay link and, when configured, bank details if unpaid.
2. Owner, on order and on transaction ID.
3. Customer, on Payment received: "Payment confirmed, work has started", expected
   delivery date from the longest line's delivery time.
4. Customer, on Mark completed: "Your order is complete", with the owner's note.
5. Customer, on Cancel: short notice that the order was cancelled.

A missing RESEND_KEY never fails an order: the order is stored and the page still works,
as with leads.

## Order terms (generous policy)

- Full refund if the customer cancels before work starts.
- After work starts: refund for any item not delivered.
- Money back for a link placed on a site below the ordered DR or DA at delivery.
- Free replacement of a placed link that is removed, for as long as the site exists.
- One free round of edits on written content.
- Delivery times are estimates in working days from payment confirmation.
- No promised rankings or AI mentions (site content rule).

## Error handling

- Unknown SKU, bad quantity, invalid email or missing terms: 400 with a plain message
  shown next to the field.
- Storage unavailable: order is still emailed to the owner and the customer sees the
  order number; logged as on the contact form.
- Wrong or missing key on customer links: "We couldn't find that order" with a contact
  link; no order data shown.
- Transaction ID: trimmed, 6–40 letters and digits; duplicates on another order are
  flagged on the admin page, not rejected.

## Testing

- Functions under Node with an in-memory KV and a blocked sheet URL (existing pattern):
  price recalculation, tampered prices ignored, SKU and quantity validation, counter,
  status transitions, admin auth, email payloads.
- Playwright on the local build: add from a product page, change quantity, add a second
  service, submit, payment step shows the right paypal.me amount and QR, enter ID,
  received page, desktop and phone.
- audit_all.py across every page at both widths.
- Preview deployment, then one real test order by the owner before merging to main.

## Prerequisites for the owner

- Confirm the PayPal handle is `SNVSolution` (the brand is SVED Solution).
- Resend must send to any address from `send.svedsolution.com` (already used for leads).
- Set `ORDER_EMAILS` in Cloudflare (Production and Preview) to the inboxes that should get
  order notifications.
- Paste the Skydo receiving details into the Cloudflare secrets `BANK_DETAILS_US` and
  `BANK_DETAILS_UK` (Production and Preview), then redeploy. Claude does not enter bank
  or routing numbers itself.

## Out of scope

PayPal or Skydo APIs, card payments, recurring billing, discount codes, customer accounts,
multiple currencies, tax lines, stock limits.

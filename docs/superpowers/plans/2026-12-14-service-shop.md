# Service Shop Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let UK and US buyers order 49 fixed-price SEO services on svedsolution.com, pay by paypal.me or bank transfer, and get emailed updates, while the owner confirms payments on a private orders page.

**Architecture:** One catalogue file (`data/shop-catalog.json`) feeds both `build.py` (static shop, product, checkout and order pages) and a generated JS module that Cloudflare Pages Functions use to price orders on the server. Orders live in the existing Workers KV namespace, emails go through Resend, and rows go to the existing Google Sheet webhook. Browser code is plain JavaScript in `assets/`.

**Tech Stack:** Python 3.10+ (build), Cloudflare Pages Functions (ES modules), Workers KV, Resend, vanilla JS, qrcode-generator 1.4.4 (MIT), Node 24 `node:test`, Python `unittest`, Playwright for Python.

**Spec:** `docs/superpowers/specs/2026-12-14-service-shop-design.md`

## Global Constraints

- Prices are whole US dollars, exactly as approved (locked by the test in Task 1). No tax or GST line anywhere.
- PayPal handle is `SNVSolution`; pay links are `https://paypal.me/SNVSolution/<total>USD`.
- Bank details are never written to the repository. They come only from the Cloudflare secrets `BANK_DETAILS_US` and `BANK_DETAILS_UK`. Tests use made-up values.
- Owner notification inboxes are never written to the repository. They come from the Cloudflare variable `ORDER_EMAILS` (comma-separated), falling back to `TO_EMAIL`, then `hello@svedsolution.com`.
- The server recalculates every price from the catalogue; prices sent by the browser are ignored.
- Copy rules (CLAUDE.md): never name clients, no tax details, no promised rankings or guaranteed AI mentions, every claim carries a real number. Plain, jargon-free English.
- Checkout, order and admin pages are `noindex` and disallowed in robots.txt; shop and product pages go in the sitemap.
- Text files use LF line endings (`.gitattributes`). Never commit `dist/`.
- Never commit the owner's unrelated working files (`CLAUDE.md` changes, `APPLY-CMS-FIX.md`, `CMS-ADMIN-STATUS.md`, `cms-settings-fix.patch`, `design-samples*/`, `launch-screens/`). Always `git add` named paths.
- Git has no global identity on this machine. Every `git commit` in this plan must pass `-c user.name=… -c user.email=…` with the same author name and email as the most recent existing commit on the branch, and every message must end with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Work on branch `redesign-preview`. Nothing is merged to `main` until the owner has placed a test order on the preview (Task 9).
- Run commands from the repo root: `C:/Users/Dell/Documents/SEO data/svedsolution-preview`.

## File map

| File | Responsibility |
|---|---|
| `data/shop-catalog.json` | The 22 product families, 49 options, prices, copy and limits. Single source of truth. |
| `shop_catalog.py` | Load and validate the catalogue; write the JS mirror. |
| `functions/_lib/shop-catalog.js` | Generated mirror of the catalogue for Functions. Committed. |
| `functions/_lib/shop.js` | Pure order logic: pricing, validation, ids, KV storage, statuses, auth. |
| `functions/_lib/shop-email.js` | Email bodies, Resend sending, Sheet rows, notification fan-out. |
| `functions/api/order/index.js` | `POST /api/order` (create), `GET /api/order` (customer summary). |
| `functions/api/order/pay.js` | `POST /api/order/pay` (transaction ID / transfer reference). |
| `functions/api/orders/index.js` | `GET /api/orders` (admin list). |
| `functions/api/orders/status.js` | `POST /api/orders/status` (admin status change). |
| `shop_pages.py` | HTML for /shop/, 22 product pages, checkout, order received, pay, orders admin. |
| `build.py` | Wires the shop into the build, menus, sitemap, terms and privacy. |
| `site-v2/index.html`, `site-v2/case-studies/index.html` | Add "Shop" to the v2 menus. |
| `static/robots.txt` | Disallow checkout, order and admin pages. |
| `assets/shop.js` | Product page totals, basket, checkout, payment step, received and pay pages. |
| `assets/shop-admin.js` | Orders admin page. |
| `assets/vendor/qrcode.js` | qrcode-generator 1.4.4 (MIT, Kazuhiko Arase), unmodified. |
| `assets/style.css` | Shop styles appended. |
| `tests/python/test_shop_catalog.py`, `tests/python/test_shop_pages.py` | Python unit tests. |
| `tests/functions/*.test.mjs`, `tests/functions/helpers.mjs` | Node tests for Functions. |
| `tests/e2e/test_shop_flow.py`, `tests/e2e/test_orders_admin.py` | Browser tests against the built site. |

---

### Task 1: Catalogue data and loader

**Files:**
- Create: `data/shop-catalog.json`
- Create: `shop_catalog.py`
- Create: `functions/_lib/shop-catalog.js` (generated)
- Test: `tests/python/test_shop_catalog.py`

**Interfaces:**
- Produces: `shop_catalog.load_catalog(path=CATALOG_PATH) -> dict`, `validate(cat) -> None` (raises `ValueError`), `skus(cat) -> dict[str, int]`, `js_module(cat) -> str`, `write_js_module(cat, path=JS_PATH) -> bool`. Catalogue keys: `currency`, `paypal_handle`, `categories[{key,name}]`, `families[{slug,name,category,unit,summary,included[],provide,delivery,delivery_days,max_qty,related,options[{key,label,price}],faqs[[q,a]]}]`. SKU = `"<slug>:<option key>"`.
- JS module: `functions/_lib/shop-catalog.js` with `export default <catalogue>`.

- [ ] **Step 1: Write the failing test**

`tests/python/test_shop_catalog.py`:

```python
import copy
import io
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)

import shop_catalog  # noqa: E402

APPROVED = {
    "guest-posts:dr10": 65, "guest-posts:dr20": 89, "guest-posts:dr30": 99,
    "guest-posts:dr40": 149, "guest-posts:dr50": 229, "guest-posts:dr60": 349,
    "niche-edits:dr10": 65, "niche-edits:dr20": 89, "niche-edits:dr30": 99,
    "niche-edits:dr40": 149, "niche-edits:dr50": 229, "niche-edits:dr60": 349,
    "multilingual-outreach:da10": 219, "multilingual-outreach:da20": 275,
    "multilingual-outreach:da30": 385, "multilingual-outreach:da40": 495,
    "multilingual-outreach:da50": 599,
    "link-building-packages:starter": 549, "link-building-packages:growth": 1099,
    "link-building-packages:growth-ai": 1649, "link-building-packages:authority": 2999,
    "link-building-packages:authority-ai": 3999,
    "listicle-placements:placement": 279, "brand-review-placements:review": 279,
    "reddit-mentions:pack10": 449, "forum-mentions:pack10": 449,
    "reddit-forum-mentions:pack20": 799,
    "press-releases:basic": 99, "press-releases:pro": 279, "press-releases:premium": 899,
    "content-syndication:article": 79,
    "digital-pr-campaigns:starter": 3499, "digital-pr-campaigns:national": 5999,
    "digital-pr-campaigns:viral": 8999,
    "blog-posts:standard": 79, "blog-posts:expert": 149,
    "website-copy:standard": 89, "website-copy:expert": 169,
    "local-citations:c50": 79, "local-citations:c100": 119, "local-citations:c300": 279,
    "google-business-profile-optimisation:location": 249,
    "location-landing-pages:page": 179,
    "seo-audit:site": 499, "technical-seo-audit:site": 1299,
    "ai-visibility-audit-report:report": 349, "keyword-research:plan": 299,
    "seo-consulting-hour:hour": 30,
}


class CatalogTest(unittest.TestCase):
    def setUp(self):
        self.cat = shop_catalog.load_catalog()

    def test_counts(self):
        self.assertEqual(len(self.cat["families"]), 22)
        self.assertEqual(sum(len(f["options"]) for f in self.cat["families"]), 49)

    def test_every_approved_price(self):
        self.assertEqual(shop_catalog.skus(self.cat), APPROVED)

    def test_handle_and_currency(self):
        self.assertEqual(self.cat["paypal_handle"], "SNVSolution")
        self.assertEqual(self.cat["currency"], "USD")

    def test_validate_rejects_bad_data(self):
        bad = copy.deepcopy(self.cat)
        bad["families"][0]["options"][0]["price"] = 0
        with self.assertRaises(ValueError):
            shop_catalog.validate(bad)
        bad = copy.deepcopy(self.cat)
        bad["families"][1]["slug"] = bad["families"][0]["slug"]
        with self.assertRaises(ValueError):
            shop_catalog.validate(bad)
        bad = copy.deepcopy(self.cat)
        bad["families"][0]["category"] = "nope"
        with self.assertRaises(ValueError):
            shop_catalog.validate(bad)

    def test_js_mirror_is_in_sync(self):
        with io.open(shop_catalog.JS_PATH, encoding="utf-8") as f:
            self.assertEqual(f.read(), shop_catalog.js_module(self.cat),
                             "Run python build.py to regenerate functions/_lib/shop-catalog.js")


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run test to verify it fails**

Run: `python -m unittest discover -s tests/python -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'shop_catalog'`

- [ ] **Step 3: Create the catalogue**

`data/shop-catalog.json`:

```json
{
 "currency": "USD",
 "paypal_handle": "SNVSolution",
 "categories": [
  {"key": "links", "name": "Link building"},
  {"key": "mentions", "name": "Brand and community mentions"},
  {"key": "pr", "name": "PR and press releases"},
  {"key": "content", "name": "Content writing"},
  {"key": "local", "name": "Local SEO"},
  {"key": "audits", "name": "Audits and consulting"}
 ],
 "families": [
  {
   "slug": "guest-posts", "name": "Guest posts", "category": "links", "unit": "per link",
   "summary": "A new article written by our team and published on a real website in your industry, with one link to your page. You choose the minimum DR (Ahrefs Domain Rating) of the site.",
   "included": ["A new article of about 750 words, written by our team", "One do-follow link to the page you choose", "A site at or above the DR you order", "A report with the live link", "Money back if the site is below the ordered DR when the link goes live"],
   "provide": "The page you want linked, the anchor text and your industry.",
   "delivery": "10–14 working days", "delivery_days": 14, "max_qty": 50,
   "related": "/services/link-building-digital-pr/",
   "options": [
    {"key": "dr10", "label": "DR10+", "price": 65}, {"key": "dr20", "label": "DR20+", "price": 89},
    {"key": "dr30", "label": "DR30+", "price": 99}, {"key": "dr40", "label": "DR40+", "price": 149},
    {"key": "dr50", "label": "DR50+", "price": 229}, {"key": "dr60", "label": "DR60+", "price": 349}
   ],
   "faqs": [
    ["What is DR?", "Domain Rating is a score from 0 to 100 that Ahrefs gives each website, based on the links pointing to it. A higher score usually means a more established site. We check the DR on the day your link goes live."],
    ["What if the link is removed later?", "We replace it free of charge for as long as the site exists. If the site is below the DR you ordered when your link goes live, you get your money back for that link."]
   ]
  },
  {
   "slug": "niche-edits", "name": "Niche edits", "category": "links", "unit": "per link",
   "summary": "A link to your page added to an article that is already published, already in Google and already getting visits. Faster than a new guest post, because the page already exists.",
   "included": ["One do-follow link added to a relevant, existing article", "A short passage written to place the link naturally", "A site at or above the DR you order", "A report with the live link", "Free replacement if the link is removed"],
   "provide": "The page you want linked, the anchor text and your industry.",
   "delivery": "7–10 working days", "delivery_days": 10, "max_qty": 50,
   "related": "/services/link-building-digital-pr/",
   "options": [
    {"key": "dr10", "label": "DR10+", "price": 65}, {"key": "dr20", "label": "DR20+", "price": 89},
    {"key": "dr30", "label": "DR30+", "price": 99}, {"key": "dr40", "label": "DR40+", "price": 149},
    {"key": "dr50", "label": "DR50+", "price": 229}, {"key": "dr60", "label": "DR60+", "price": 349}
   ],
   "faqs": [
    ["How is a niche edit different from a guest post?", "A guest post is a new article. A niche edit adds your link to an article that already exists, so the page already has age and visits. Many link plans use both."],
    ["Which sites do you use?", "Sites in or close to your industry, with real visitors, at or above the DR you order. We send you the live link when it is placed."]
   ]
  },
  {
   "slug": "multilingual-outreach", "name": "Multilingual outreach", "category": "links", "unit": "per link",
   "summary": "Guest posts on websites in other languages and countries, for brands that sell outside the UK and US. Each article is written in the site's own language.",
   "included": ["A new article written in the site's language", "One do-follow link to your page", "A site in your target country at or above the DA you order", "A report with the live link"],
   "provide": "Your page, the anchor text and the language or country you want.",
   "delivery": "14–21 working days", "delivery_days": 21, "max_qty": 30,
   "related": "/services/international-seo/",
   "options": [
    {"key": "da10", "label": "DA10+", "price": 219}, {"key": "da20", "label": "DA20+", "price": 275},
    {"key": "da30", "label": "DA30+", "price": 385}, {"key": "da40", "label": "DA40+", "price": 495},
    {"key": "da50", "label": "DA50+", "price": 599}
   ],
   "faqs": [
    ["Which languages do you cover?", "Tell us the country or language when you order. If we cannot place a link there, we tell you before any work starts and refund that line in full."],
    ["Why DA and not DR?", "Many sites outside the UK and US are measured by Moz Domain Authority (DA) rather than Ahrefs DR, so we price these placements by DA."]
   ]
  },
  {
   "slug": "link-building-packages", "name": "Link building packages", "category": "links", "unit": "per package",
   "summary": "A done-for-you mix of links, planned around your pages and placed over a few weeks. A package costs less than buying the same links one by one.",
   "included": ["A link plan: which pages to point to and which anchor text to use", "Guest posts and niche edits in the DR range shown for each package", "AI packages add listicle placements and Reddit or forum mentions", "A report with every live link"],
   "provide": "Your main pages, preferred anchor text and your industry.",
   "delivery": "21–30 working days", "delivery_days": 30, "max_qty": 10,
   "related": "/services/link-building-digital-pr/",
   "options": [
    {"key": "starter", "label": "Starter: 5 links, DR30–50", "price": 549},
    {"key": "growth", "label": "Growth: 10 links, DR30–60", "price": 1099},
    {"key": "growth-ai", "label": "Growth + AI: 10 links, 2 listicles, 10 Reddit mentions", "price": 1649},
    {"key": "authority", "label": "Authority: 15 links, DR40–60", "price": 2999},
    {"key": "authority-ai", "label": "Authority + AI: 15 links, 4 listicles, 10 Reddit and 10 forum mentions", "price": 3999}
   ],
   "faqs": [
    ["Why buy a package instead of single links?", "A package costs less than the same links bought one by one, and we plan the pages and anchor text for you so the links look natural."],
    ["What do the AI packages add?", "Mentions in places AI tools often read: \"best of\" lists, Reddit and forums. They help AI tools such as ChatGPT recognise your brand. No one can guarantee an AI tool will mention you."]
   ]
  },
  {
   "slug": "listicle-placements", "name": "Listicle placements", "category": "mentions", "unit": "per placement",
   "summary": "Your brand added to a \"best of\" list article on a relevant website, for example \"best CRM tools for small businesses\". AI tools often read these lists when they recommend brands.",
   "included": ["Your brand added to a relevant list article", "A short description of your brand, written by us and approved by you", "A link to your site where the publisher allows it", "A report with the live page"],
   "provide": "Your brand name, a one-line description and the page to link to.",
   "delivery": "14 working days", "delivery_days": 14, "max_qty": 20,
   "related": "/services/ai-citation-entity-building/",
   "options": [{"key": "placement", "label": "One placement", "price": 279}],
   "faqs": [
    ["Will this make ChatGPT recommend us?", "It can help, because AI tools often read list articles. No one can guarantee an AI tool will mention your brand."],
    ["Do we approve the wording?", "Yes. We send the description for your approval before it is published."]
   ]
  },
  {
   "slug": "brand-review-placements", "name": "Brand review placements", "category": "mentions", "unit": "per placement",
   "summary": "A review of your product or service published on a relevant website, written by our team in a fair, factual tone.",
   "included": ["A review article of about 600 words", "A link to your site", "You check the facts before it is published", "A report with the live page"],
   "provide": "Product details, the key facts and the page to link to.",
   "delivery": "14 working days", "delivery_days": 14, "max_qty": 20,
   "related": "/services/ai-citation-entity-building/",
   "options": [{"key": "review", "label": "One review", "price": 279}],
   "faqs": [
    ["Is the review honest?", "It describes your product as it is, using the facts you give us. It does not invent customer quotes or ratings."],
    ["Can we approve it first?", "Yes. You check the facts before it goes live."]
   ]
  },
  {
   "slug": "reddit-mentions", "name": "Reddit mentions", "category": "mentions", "unit": "per 10 mentions",
   "summary": "Ten helpful comments in relevant Reddit threads that mention your brand where it genuinely answers the question. AI tools and Google both read Reddit.",
   "included": ["10 comments in relevant threads", "Posted from established accounts", "Written to help the reader first", "A report with a link to every comment"],
   "provide": "Your brand name, what you sell and any subreddits to avoid.",
   "delivery": "14–21 working days", "delivery_days": 21, "max_qty": 10,
   "related": "/services/ai-citation-entity-building/",
   "options": [{"key": "pack10", "label": "10 mentions", "price": 449}],
   "faqs": [
    ["Is this allowed on Reddit?", "We only comment where your product genuinely answers the question, and we follow each subreddit's rules. Comments that read as adverts get removed, so we do not write them."],
    ["Do comments include links?", "Only where the subreddit allows links. Most mentions are your brand name without a link."]
   ]
  },
  {
   "slug": "forum-mentions", "name": "Forum mentions", "category": "mentions", "unit": "per 10 mentions",
   "summary": "Ten helpful replies on industry forums and question-and-answer sites that mention your brand where it fits the question.",
   "included": ["10 replies on relevant forums and Q&A sites", "Written to answer the question first", "A report with a link to every reply"],
   "provide": "Your brand name, what you sell and the topics you want covered.",
   "delivery": "14–21 working days", "delivery_days": 21, "max_qty": 10,
   "related": "/services/ai-citation-entity-building/",
   "options": [{"key": "pack10", "label": "10 mentions", "price": 449}],
   "faqs": [
    ["Which forums do you use?", "Forums and Q&A sites that are active in your industry. We send the list with the report."],
    ["Do replies include links?", "Only where the forum allows them."]
   ]
  },
  {
   "slug": "reddit-forum-mentions", "name": "Reddit and forum mentions", "category": "mentions", "unit": "per pack",
   "summary": "Ten Reddit comments and ten forum replies in one order, for less than buying them separately.",
   "included": ["10 Reddit comments in relevant threads", "10 replies on industry forums or Q&A sites", "A report with a link to every mention"],
   "provide": "Your brand name, what you sell, and any threads or subreddits to use or avoid.",
   "delivery": "21 working days", "delivery_days": 21, "max_qty": 10,
   "related": "/services/ai-citation-entity-building/",
   "options": [{"key": "pack20", "label": "10 Reddit + 10 forum mentions", "price": 799}],
   "faqs": [
    ["Why combine them?", "AI tools read both Reddit and forums. Buying both together costs $799 instead of $898."],
    ["Can we choose the threads?", "Yes. Send threads or subreddits to use or avoid. Otherwise we choose them and send the list with the report."]
   ]
  },
  {
   "slug": "press-releases", "name": "Press releases", "category": "pr", "unit": "per release",
   "summary": "A press release written by our team and published through online news distribution. You choose how wide the distribution goes.",
   "included": ["A release of up to 400 words, written by us and approved by you", "Distribution at the level you choose", "A report with the pages where it was published"],
   "provide": "Your news, a quote from a spokesperson and your logo.",
   "delivery": "3–7 working days", "delivery_days": 7, "max_qty": 10,
   "related": "/services/link-building-digital-pr/",
   "options": [
    {"key": "basic", "label": "Basic: writing and online distribution", "price": 99},
    {"key": "pro", "label": "Pro: wider news syndication", "price": 279},
    {"key": "premium", "label": "Premium: US national newswire", "price": 899}
   ],
   "faqs": [
    ["Will a press release get us news coverage?", "Distribution publishes the release on news and business sites. Journalists writing their own story about it is not guaranteed at any level."],
    ["Can you send a release we have written?", "Yes. We edit it for length and clarity, then distribute it."]
   ]
  },
  {
   "slug": "content-syndication", "name": "Content syndication", "category": "pr", "unit": "per article",
   "summary": "An article you have already published, republished on 100 or more websites, with a link back to your original.",
   "included": ["Republishing on 100 or more websites", "A link back to your original article where the site allows it", "A report listing every page"],
   "provide": "The article, or the address of the page it is on.",
   "delivery": "5 working days", "delivery_days": 5, "max_qty": 20,
   "related": "/services/link-building-digital-pr/",
   "options": [{"key": "article", "label": "One article", "price": 79}],
   "faqs": [
    ["Will republishing hurt our original page?", "Copies link back to your original, which helps search engines see where the article came from."],
    ["Can we syndicate a press release?", "Yes, once it is published on your own site."]
   ]
  },
  {
   "slug": "digital-pr-campaigns", "name": "Digital PR campaigns", "category": "pr", "unit": "per campaign",
   "summary": "A news story built around your brand, such as a survey, data study or expert comment, pitched to journalists to earn links from news sites.",
   "included": ["A story idea agreed with you", "The research or data behind the story", "Pitching to journalists in your market", "A report with every piece of coverage and link"],
   "provide": "Your brand, any data you can share and a spokesperson.",
   "delivery": "6–8 weeks", "delivery_days": 40, "max_qty": 3,
   "related": "/services/link-building-digital-pr/",
   "options": [
    {"key": "starter", "label": "Starter: 5+ news links", "price": 3499},
    {"key": "national", "label": "National: 10+ news links", "price": 5999},
    {"key": "viral", "label": "Viral: 20+ news links", "price": 8999}
   ],
   "faqs": [
    ["What if the campaign earns fewer links than the package says?", "You are refunded for the links not delivered, as our order terms set out."],
    ["Which news sites?", "Sites that cover your industry and your market. We agree the target publications with you at the start."]
   ]
  },
  {
   "slug": "blog-posts", "name": "Blog posts", "category": "content", "unit": "per post",
   "summary": "A 1,000-word blog post written for your readers and for search, ready to publish.",
   "included": ["1,000 words on the topic and keyword you choose", "Headings, a meta title and a meta description", "Standard: written by an SEO writer. Expert: written by a specialist in your field, with sources", "One free round of edits"],
   "provide": "The topic, the main keyword and who the post is for.",
   "delivery": "5–7 working days", "delivery_days": 7, "max_qty": 50,
   "related": "/services/content-strategy/",
   "options": [
    {"key": "standard", "label": "Standard", "price": 79},
    {"key": "expert", "label": "Expert", "price": 149}
   ],
   "faqs": [
    ["Is the writing done by AI?", "We use AI tools for research and first drafts. Every post is edited and checked by a person before you get it."],
    ["Can we ask for changes?", "Yes. One round of edits is included."]
   ]
  },
  {
   "slug": "website-copy", "name": "Website copy", "category": "content", "unit": "per page",
   "summary": "Copy for one page of your website, up to 1,000 words, written to explain what you offer and turn visitors into enquiries.",
   "included": ["Up to 1,000 words for one page", "Headings, a meta title and a meta description", "Written around one main keyword", "One free round of edits"],
   "provide": "What the page is for, the main keyword and notes on your brand.",
   "delivery": "5–7 working days", "delivery_days": 7, "max_qty": 30,
   "related": "/services/content-strategy/",
   "options": [
    {"key": "standard", "label": "Standard", "price": 89},
    {"key": "expert", "label": "Expert", "price": 169}
   ],
   "faqs": [
    ["Which pages can you write?", "Home, service, product, about and landing pages. One order line is one page."],
    ["Do you upload the copy?", "We send it as a document. Uploading is not included."]
   ]
  },
  {
   "slug": "local-citations", "name": "Local citations", "category": "local", "unit": "per pack",
   "summary": "Your business name, address and phone number listed on local directories, written the same way on every one. Google uses these listings to confirm where you are.",
   "included": ["Listings on the number of directories you choose", "Name, address, phone and hours entered exactly as you give them", "A report with every live listing"],
   "provide": "Your exact business name, address, phone number, opening hours and website.",
   "delivery": "7–14 working days", "delivery_days": 14, "max_qty": 10,
   "related": "/services/local-seo/",
   "options": [
    {"key": "c50", "label": "50 citations", "price": 79},
    {"key": "c100", "label": "100 citations", "price": 119},
    {"key": "c300", "label": "300 citations", "price": 279}
   ],
   "faqs": [
    ["Which countries?", "UK and US directories. Tell us the country when you order."],
    ["How long do listings take to appear?", "Most go live within 14 working days. Some directories review listings before they publish them."]
   ]
  },
  {
   "slug": "google-business-profile-optimisation", "name": "Google Business Profile optimisation", "category": "local", "unit": "per location",
   "summary": "We complete and tidy up your Google Business Profile so it shows the right information in Google Search and Maps.",
   "included": ["Categories, services, description and hours set up correctly", "Photos and business details checked", "5 posts written for your profile", "A short list of next steps for getting reviews"],
   "provide": "Manager access to your profile.",
   "delivery": "5 working days", "delivery_days": 5, "max_qty": 10,
   "related": "/services/local-seo/",
   "options": [{"key": "location", "label": "One location", "price": 249}],
   "faqs": [
    ["Do you need our login?", "No. You add us as a manager of the profile, and you can remove us at any time."],
    ["Can you get us into the map results?", "Setting the profile up properly helps. Map positions also depend on distance and reviews, so no one can promise a position."]
   ]
  },
  {
   "slug": "location-landing-pages", "name": "Location landing pages", "category": "local", "unit": "per page",
   "summary": "A page for one town, city or area you serve, written so local customers and Google can see you work there.",
   "included": ["Up to 800 words for one location", "Meta title, meta description and local business markup", "One free round of edits"],
   "provide": "The location, the services you offer there and the main keyword.",
   "delivery": "5 working days", "delivery_days": 5, "max_qty": 30,
   "related": "/services/local-seo/",
   "options": [{"key": "page", "label": "One page", "price": 179}],
   "faqs": [
    ["Can we order pages for many cities?", "Yes. Each page is written for its own location, so they are not copies of each other."],
    ["Do you publish the page?", "We send the copy and the markup. Publishing is not included."]
   ]
  },
  {
   "slug": "seo-audit", "name": "SEO audit", "category": "audits", "unit": "per site",
   "summary": "A review of your website's technical health, content and search basics, with a list of fixes in order of importance. For sites of up to 100 pages.",
   "included": ["Technical, on-page and content review", "A check of how easily AI tools can read your site", "Fixes listed in order of importance, in plain English", "A 30-minute call to walk through it"],
   "provide": "Your website address, and Search Console access if you have it.",
   "delivery": "5 working days", "delivery_days": 5, "max_qty": 5,
   "related": "/services/technical-seo/",
   "options": [{"key": "site", "label": "Sites up to 100 pages", "price": 499}],
   "faqs": [
    ["What if our site has more than 100 pages?", "Choose the technical SEO audit, which covers sites of 100 to 2,000 pages."],
    ["Do you fix the problems too?", "The audit lists the fixes. We can make them for you as a separate order or as monthly work."]
   ]
  },
  {
   "slug": "technical-seo-audit", "name": "Technical SEO audit", "category": "audits", "unit": "per site",
   "summary": "A detailed technical review for larger sites: crawling, indexing, speed, site structure and markup, with a fix list your developers can work from.",
   "included": ["A full crawl of up to 2,000 pages", "Indexing, speed, structure and markup checks", "A fix list in order of importance, with examples", "A 45-minute call with your team"],
   "provide": "Your website address and Search Console access.",
   "delivery": "10 working days", "delivery_days": 10, "max_qty": 5,
   "related": "/services/technical-seo/",
   "options": [{"key": "site", "label": "Sites of 100 to 2,000 pages", "price": 1299}],
   "faqs": [
    ["Our site has more than 2,000 pages. Can you audit it?", "Yes, but it needs a custom quote. Book a call or email us."],
    ["Can you work with our developers?", "Yes. The fix list is written for developers, and the call is a good time for their questions."]
   ]
  },
  {
   "slug": "ai-visibility-audit-report", "name": "AI visibility audit", "category": "audits", "unit": "per brand",
   "summary": "We ask ChatGPT, Perplexity and Gemini the questions your buyers ask, record which brands they name, and show what to change so yours is named more often.",
   "included": ["Answers to 10 buyer questions, tested on ChatGPT, Perplexity and Gemini", "Which brands and sources the answers use", "A check of how easily AI tools can read your site", "A list of changes in order of importance"],
   "provide": "Your brand, up to 3 competitors and 10 questions your buyers ask.",
   "delivery": "5 working days", "delivery_days": 5, "max_qty": 5,
   "related": "/ai-visibility-audit/",
   "options": [{"key": "report", "label": "One brand", "price": 349}],
   "faqs": [
    ["How is this different from the free check?", "The free check tests your website in about a minute. This audit tests what AI tools actually say about your brand and your competitors."],
    ["Can you guarantee AI tools will mention us afterwards?", "No. No one controls what AI tools say. The audit shows what affects it and what to do next."]
   ]
  },
  {
   "slug": "keyword-research", "name": "Keyword research and content plan", "category": "audits", "unit": "per site",
   "summary": "A list of the searches worth targeting for your business, grouped by topic, and a 3-month plan of pages and posts to write.",
   "included": ["A keyword list with monthly searches and difficulty", "Keywords grouped into topics and matched to pages", "A 3-month content plan with titles", "One market: UK or US"],
   "provide": "Your website address, your main services and your market.",
   "delivery": "7 working days", "delivery_days": 7, "max_qty": 5,
   "related": "/services/semantic-on-page-seo/",
   "options": [{"key": "plan", "label": "3-month plan", "price": 299}],
   "faqs": [
    ["Which tools do you use?", "Semrush and Google Search Console, plus Ahrefs where needed."],
    ["Can you write the content too?", "Yes. Order blog posts or website copy, or ask us about monthly content work."]
   ]
  },
  {
   "slug": "seo-consulting-hour", "name": "SEO consulting", "category": "audits", "unit": "per hour",
   "summary": "Time with an experienced SEO strategist for a site review, a second opinion or training for your team. Buy the number of hours you need.",
   "included": ["A video call at a time that suits you", "A recording and a written summary of actions", "Answers to follow-up questions by email"],
   "provide": "Your questions and your website address before the call.",
   "delivery": "Booked within 3 working days", "delivery_days": 3, "max_qty": 20,
   "related": "/services/seo-consulting/",
   "options": [{"key": "hour", "label": "One hour", "price": 30}],
   "faqs": [
    ["How do we book the time?", "After we confirm your payment, we email you a booking link."],
    ["What can we cover in an hour?", "One problem looked at properly, such as why a page is not ranking or whether a plan will work. Send your questions first so the hour goes on answers."]
   ]
  }
 ]
}
```

- [ ] **Step 4: Write the loader**

`shop_catalog.py`:

```python
"""The shop catalogue.

data/shop-catalog.json is the single source of truth for products and prices.
build.py renders the shop pages from it and mirrors it as
functions/_lib/shop-catalog.js, which the Pages Functions use to price every
order on the server.
"""
import io
import json
import os
import re

ROOT = os.path.dirname(os.path.abspath(__file__))
CATALOG_PATH = os.path.join(ROOT, "data", "shop-catalog.json")
JS_PATH = os.path.join(ROOT, "functions", "_lib", "shop-catalog.js")
REQUIRED = ("slug", "name", "category", "unit", "summary", "included", "provide",
            "delivery", "delivery_days", "max_qty", "related", "options", "faqs")


def load_catalog(path=CATALOG_PATH):
    with io.open(path, encoding="utf-8") as f:
        cat = json.load(f)
    validate(cat)
    return cat


def _positive_int(v):
    return isinstance(v, int) and not isinstance(v, bool) and v > 0


def validate(cat):
    if cat.get("currency") != "USD":
        raise ValueError("currency must be USD")
    if not re.fullmatch(r"[A-Za-z0-9]+", str(cat.get("paypal_handle", ""))):
        raise ValueError("paypal_handle must be letters and numbers only")
    cats = {c["key"] for c in cat["categories"]}
    slugs = set()
    for f in cat["families"]:
        name = f.get("slug", "?")
        for k in REQUIRED:
            if k not in f:
                raise ValueError(f"{name}: missing {k}")
        if not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", f["slug"]):
            raise ValueError(f"{name}: slug must be lowercase words joined by hyphens")
        if f["slug"] in slugs:
            raise ValueError(f"{name}: duplicate slug")
        slugs.add(f["slug"])
        if f["category"] not in cats:
            raise ValueError(f"{name}: unknown category {f['category']}")
        if not (_positive_int(f["delivery_days"]) and _positive_int(f["max_qty"])):
            raise ValueError(f"{name}: delivery_days and max_qty must be positive whole numbers")
        if not (f["related"].startswith("/") and f["related"].endswith("/")):
            raise ValueError(f"{name}: related must be a site path such as /services/local-seo/")
        if not f["options"]:
            raise ValueError(f"{name}: needs at least one option")
        keys = set()
        for o in f["options"]:
            key = str(o.get("key", ""))
            if not re.fullmatch(r"[a-z0-9-]+", key) or key in keys:
                raise ValueError(f"{name}: option keys must be unique lowercase words")
            keys.add(key)
            if not _positive_int(o.get("price")):
                raise ValueError(f"{name}:{key}: price must be a positive whole number of dollars")
            if not o.get("label"):
                raise ValueError(f"{name}:{key}: missing label")
        for qa in f["faqs"]:
            if len(qa) != 2:
                raise ValueError(f"{name}: each FAQ is [question, answer]")


def skus(cat):
    """{"<slug>:<option key>": price} for every option."""
    return {f"{f['slug']}:{o['key']}": o["price"] for f in cat["families"] for o in f["options"]}


def js_module(cat):
    return ("// Generated by build.py from data/shop-catalog.json. Do not edit by hand.\n"
            "export default " + json.dumps(cat, ensure_ascii=False, indent=1) + ";\n")


def write_js_module(cat, path=JS_PATH):
    """Write the JS mirror. Returns True when the file changed."""
    text = js_module(cat)
    try:
        with io.open(path, encoding="utf-8") as f:
            if f.read() == text:
                return False
    except FileNotFoundError:
        pass
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with io.open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(text)
    return True
```

- [ ] **Step 5: Generate the JS mirror**

Run: `python -c "import shop_catalog as s; print(s.write_js_module(s.load_catalog()))"`
Expected: `True`, and `functions/_lib/shop-catalog.js` starts with `// Generated by build.py`.

- [ ] **Step 6: Run the tests to verify they pass**

Run: `python -m unittest discover -s tests/python -v`
Expected: 5 tests, all `ok`.

- [ ] **Step 7: Commit**

```bash
git add data/shop-catalog.json shop_catalog.py functions/_lib/shop-catalog.js tests/python/test_shop_catalog.py
git commit -m "Shop: catalogue of 22 product families and 49 approved prices

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
(With the author identity flags from Global Constraints.)

---

### Task 2: Order logic library

**Files:**
- Create: `functions/_lib/shop.js`
- Create: `tests/functions/helpers.mjs`
- Test: `tests/functions/shop-lib.test.mjs`

**Interfaces:**
- Consumes: `functions/_lib/shop-catalog.js` (default export, Task 1).
- Produces (all named exports of `functions/_lib/shop.js`):
  - `class ShopError extends Error` (`status = 400`)
  - `json(obj, status=200) -> Response`, `esc(s) -> string`, `money(n) -> "$1,099"`, `clip(v, n) -> string`
  - `STATUS_LABELS: {awaiting_payment, payment_submitted, paid, completed, cancelled}`
  - `canTransition(from, to) -> boolean`
  - `findSku(sku) -> {family, option} | null`
  - `priceLines(rawLines) -> {lines: [{sku,name,option,qty,unit,subtotal,target,instructions,delivery_days}], total}`
  - `validateCustomer(d) -> {name,email,company,website,country,notes}`
  - `payLink(total) -> string`, `cleanTxnId(v) -> string` (`''` when invalid)
  - `bankDetailsFor(country, env) -> {region:'US'|'UK', lines:string[]} | null`
  - `addWorkingDays(date, days) -> Date`
  - `getKv(env)`, `rateLimit(kv, request, bucket, max) -> Promise<boolean>`
  - `createOrder(kv|null, {customer, lines, total, ipCountry}) -> Promise<order & {stored:boolean}>`
  - `loadOrder(kv, id)`, `saveOrder(kv, order)`, `loadForCustomer(kv, id, key) -> order|null`
  - `publicOrder(order) -> object` (no email, key or instructions)
  - `safeEqual(a, b)`, `isAdmin(request, env) -> boolean`
- Order record: `{id, key, created, status, customer, lines, total, currency:'USD', ipCountry, payLink, payMethod:'', txnId:'', expected:'', history:[{at,status,note}]}` stored at KV key `order:<id>`; counter at `order:seq`.
- Test helpers (`tests/functions/helpers.mjs`): `fakeKV()`, `captureFetch() -> {calls, restore()}`, `post(path, body, headers)`, `get(path, headers)`, `BANK_US`.

- [ ] **Step 1: Write the test helpers**

`tests/functions/helpers.mjs`:

```js
// Stand-ins for the Cloudflare runtime, so Functions run under plain Node.

/** In-memory Workers KV. */
export function fakeKV() {
  const store = new Map();
  return {
    store,
    async get(k) { return store.has(k) ? store.get(k) : null; },
    async put(k, v) { store.set(k, String(v)); },
    async delete(k) { store.delete(k); },
    async list({ prefix = '' } = {}) {
      const keys = [...store.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name }));
      return { keys, list_complete: true };
    }
  };
}

/** Replace global fetch so no test reaches Resend or the Google Sheet. */
export function captureFetch() {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), body: init.body ? JSON.parse(init.body) : null, headers: init.headers || {} });
    return new Response('{"id":"test"}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { calls, restore() { globalThis.fetch = original; } };
}

export function post(path, body, headers = {}) {
  return new Request('https://shop.test' + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.5', 'cf-ipcountry': 'GB', ...headers },
    body: JSON.stringify(body)
  });
}

export function get(path, headers = {}) {
  return new Request('https://shop.test' + path, { headers });
}

// Made-up details. Real bank details never appear in the repository.
export const BANK_US = 'Account holder: TEST HOLDER\nMethod: ACH\nRouting number: 000000000\nAccount number: 0000000000';
```

- [ ] **Step 2: Write the failing test**

`tests/functions/shop-lib.test.mjs`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  priceLines, validateCustomer, payLink, cleanTxnId, canTransition, bankDetailsFor,
  addWorkingDays, createOrder, loadForCustomer, publicOrder, ShopError, money, safeEqual
} from '../../functions/_lib/shop.js';
import { fakeKV, BANK_US } from './helpers.mjs';

const customer = { name: 'Asha', email: 'asha@example.com', country: 'US', company: '', website: '', notes: '' };

test('priceLines uses catalogue prices and ignores prices sent by the browser', () => {
  const { lines, total } = priceLines([
    { sku: 'guest-posts:dr50', qty: 2, price: 1, unit: 1 },
    { sku: 'blog-posts:standard', qty: 1, subtotal: 0 }
  ]);
  assert.equal(lines[0].unit, 229);
  assert.equal(lines[0].subtotal, 458);
  assert.equal(lines[0].option, 'DR50+');
  assert.equal(lines[0].name, 'Guest posts');
  assert.equal(lines[0].delivery_days, 14);
  assert.equal(lines[1].unit, 79);
  assert.equal(total, 537);
});

test('priceLines rejects empty baskets, unknown services and bad quantities', () => {
  assert.throws(() => priceLines([]), ShopError);
  assert.throws(() => priceLines('nope'), ShopError);
  assert.throws(() => priceLines([{ sku: 'guest-posts:dr99', qty: 1 }]), /no longer available/);
  assert.throws(() => priceLines([{ sku: 'guest-posts:dr10', qty: 0 }]), /between 1 and 50/);
  assert.throws(() => priceLines([{ sku: 'guest-posts:dr10', qty: 1.5 }]), ShopError);
  assert.throws(() => priceLines([{ sku: 'seo-consulting-hour:hour', qty: 21 }]), /between 1 and 20/);
});

test('priceLines keeps optional target and instructions, trimmed and capped', () => {
  const { lines } = priceLines([{ sku: 'niche-edits:dr30', qty: 1, target: '  https://a.example/p  ', instructions: 'x'.repeat(5000) }]);
  assert.equal(lines[0].target, 'https://a.example/p');
  assert.equal(lines[0].instructions.length, 2000);
});

test('validateCustomer requires name, email, country and ticked terms', () => {
  const ok = { name: ' Asha ', email: 'Asha@Example.com', country: 'UK', terms: true, website: 'example.com' };
  const c = validateCustomer(ok);
  assert.equal(c.name, 'Asha');
  assert.equal(c.email, 'asha@example.com');
  assert.equal(c.country, 'UK');
  assert.throws(() => validateCustomer({ ...ok, name: ' ' }), /name/);
  assert.throws(() => validateCustomer({ ...ok, email: 'nope' }), /email/);
  assert.throws(() => validateCustomer({ ...ok, country: 'FR' }), /country/);
  assert.throws(() => validateCustomer({ ...ok, terms: 'yes' }), /order terms/);
});

test('payLink pre-fills the total for the PayPal handle', () => {
  assert.equal(payLink(537), 'https://paypal.me/SNVSolution/537USD');
});

test('money formats whole dollars', () => {
  assert.equal(money(1099), '$1,099');
  assert.equal(money(30), '$30');
});

test('cleanTxnId normalises the ID and rejects junk', () => {
  assert.equal(cleanTxnId(' 5ty05013 rg002845m '), '5TY05013RG002845M');
  assert.equal(cleanTxnId('abc'), '');
  assert.equal(cleanTxnId('<script>alert(1)</script>'), '');
  assert.equal(cleanTxnId('A'.repeat(41)), '');
});

test('status transitions follow the order lifecycle', () => {
  assert.ok(canTransition('awaiting_payment', 'payment_submitted'));
  assert.ok(canTransition('awaiting_payment', 'paid'));
  assert.ok(canTransition('payment_submitted', 'paid'));
  assert.ok(canTransition('paid', 'completed'));
  assert.ok(canTransition('paid', 'cancelled'));
  assert.ok(!canTransition('awaiting_payment', 'completed'));
  assert.ok(!canTransition('completed', 'paid'));
  assert.ok(!canTransition('cancelled', 'paid'));
  assert.ok(!canTransition('paid', 'nonsense'));
});

test('bankDetailsFor picks the customer region, falls back, or returns null', () => {
  const env = { BANK_DETAILS_US: BANK_US };
  assert.equal(bankDetailsFor('US', env).region, 'US');
  assert.equal(bankDetailsFor('US', env).lines.length, 4);
  assert.equal(bankDetailsFor('UK', env).region, 'US');
  assert.equal(bankDetailsFor('UK', { ...env, BANK_DETAILS_UK: 'Sort code: 00-00-00' }).region, 'UK');
  assert.equal(bankDetailsFor('Other', { BANK_DETAILS_UK: 'Sort code: 00-00-00' }).region, 'UK');
  assert.equal(bankDetailsFor('US', {}), null);
});

test('addWorkingDays skips weekends', () => {
  assert.equal(addWorkingDays(new Date('2026-12-18T10:00:00Z'), 1).toISOString().slice(0, 10), '2026-12-21');
  assert.equal(addWorkingDays(new Date('2026-12-14T10:00:00Z'), 5).toISOString().slice(0, 10), '2026-12-21');
});

test('createOrder numbers orders from SVD-1001 and stores them', async () => {
  const kv = fakeKV();
  const a = await createOrder(kv, { customer, lines: [], total: 99, ipCountry: 'US' });
  const b = await createOrder(kv, { customer, lines: [], total: 99, ipCountry: 'US' });
  assert.equal(a.id, 'SVD-1001');
  assert.equal(b.id, 'SVD-1002');
  assert.equal(a.status, 'awaiting_payment');
  assert.equal(a.payLink, 'https://paypal.me/SNVSolution/99USD');
  assert.equal(a.stored, true);
  assert.match(a.key, /^[a-f0-9]{32}$/);
  const saved = JSON.parse(kv.store.get('order:SVD-1001'));
  assert.equal(saved.customer.email, 'asha@example.com');
  assert.ok(!('stored' in saved));
  assert.equal(saved.history[0].status, 'awaiting_payment');
});

test('createOrder without storage still returns an order number', async () => {
  const o = await createOrder(null, { customer, lines: [], total: 5, ipCountry: '' });
  assert.match(o.id, /^SVD-T\d+$/);
  assert.equal(o.stored, false);
});

test('loadForCustomer needs the right key and a well-formed id', async () => {
  const kv = fakeKV();
  const o = await createOrder(kv, { customer, lines: [], total: 1, ipCountry: '' });
  assert.equal((await loadForCustomer(kv, o.id, o.key)).id, o.id);
  assert.equal(await loadForCustomer(kv, o.id, 'wrong'), null);
  assert.equal(await loadForCustomer(kv, '../order:seq', o.key), null);
  assert.equal(await loadForCustomer(null, o.id, o.key), null);
});

test('publicOrder leaves out the email, key and instructions', async () => {
  const kv = fakeKV();
  const { lines, total } = priceLines([{ sku: 'seo-audit:site', qty: 1, instructions: 'secret notes' }]);
  const o = await createOrder(kv, { customer, lines, total, ipCountry: '' });
  const p = publicOrder(o);
  const text = JSON.stringify(p);
  assert.equal(p.id, o.id);
  assert.equal(p.statusLabel, 'Awaiting payment');
  assert.ok(!text.includes('asha@example.com'));
  assert.ok(!text.includes(o.key));
  assert.ok(!text.includes('secret notes'));
});

test('safeEqual compares strings of equal length only', () => {
  assert.ok(safeEqual('abc', 'abc'));
  assert.ok(!safeEqual('abc', 'abd'));
  assert.ok(!safeEqual('abc', 'abcd'));
  assert.ok(!safeEqual(undefined, 'abc'));
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `node --test "tests/functions/*.test.mjs"`
Expected: FAIL with `Cannot find module '.../functions/_lib/shop.js'`

- [ ] **Step 4: Write the library**

`functions/_lib/shop.js`:

```js
/**
 * Order logic shared by the shop Functions. No request handling here, so it
 * can be tested under plain Node.
 *
 * Prices always come from the catalogue (generated from data/shop-catalog.json);
 * anything the browser sends about prices is ignored.
 */
import CATALOG from './shop-catalog.js';

export class ShopError extends Error {
  constructor(message) { super(message); this.status = 400; }
}

export const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
});

export const esc = s => String(s == null ? '' : s)
  .replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const money = n => '$' + Number(n).toLocaleString('en-US');

export const clip = (v, n) => String(v == null ? '' : v).trim().slice(0, n);

export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

export const STATUS_LABELS = {
  awaiting_payment: 'Awaiting payment',
  payment_submitted: 'Payment ID submitted',
  paid: 'Paid, in progress',
  completed: 'Completed',
  cancelled: 'Cancelled'
};

const NEXT = {
  awaiting_payment: ['payment_submitted', 'paid', 'cancelled'],
  payment_submitted: ['paid', 'cancelled'],
  paid: ['completed', 'cancelled'],
  completed: [],
  cancelled: []
};

export function canTransition(from, to) {
  return (NEXT[from] || []).includes(to);
}

export function findSku(sku) {
  const [slug, key] = String(sku || '').split(':');
  const family = CATALOG.families.find(f => f.slug === slug);
  const option = family && family.options.find(o => o.key === key);
  return option ? { family, option } : null;
}

export function priceLines(rawLines) {
  if (!Array.isArray(rawLines) || rawLines.length === 0) throw new ShopError('Your basket is empty.');
  if (rawLines.length > 30) throw new ShopError('Please split this into orders of 30 lines or fewer.');
  const lines = rawLines.map(raw => {
    const hit = findSku(raw && raw.sku);
    if (!hit) throw new ShopError('One of the services in your basket is no longer available. Please remove it and try again.');
    const { family, option } = hit;
    const qty = Number(raw.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > family.max_qty) {
      throw new ShopError(`Quantity for ${family.name} must be between 1 and ${family.max_qty}.`);
    }
    return {
      sku: `${family.slug}:${option.key}`,
      name: family.name,
      option: option.label,
      qty,
      unit: option.price,
      subtotal: option.price * qty,
      target: clip(raw.target, 500),
      instructions: clip(raw.instructions, 2000),
      delivery_days: family.delivery_days
    };
  });
  return { lines, total: lines.reduce((sum, l) => sum + l.subtotal, 0) };
}

export function validateCustomer(d) {
  const c = {
    name: clip(d.name, 120),
    email: clip(d.email, 200).toLowerCase(),
    company: clip(d.company, 160),
    website: clip(d.website, 300),
    country: ['UK', 'US', 'Other'].includes(d.country) ? d.country : '',
    notes: clip(d.notes, 4000)
  };
  if (!c.name) throw new ShopError('Please enter your name.');
  if (!EMAIL_RE.test(c.email)) throw new ShopError('Please enter a valid email address.');
  if (!c.country) throw new ShopError('Please choose your country.');
  if (d.terms !== true) throw new ShopError('Please accept the order terms.');
  return c;
}

export function payLink(total) {
  return `https://paypal.me/${CATALOG.paypal_handle}/${total}USD`;
}

/** PayPal transaction IDs and bank references: letters, numbers and hyphens. */
export function cleanTxnId(v) {
  const t = String(v == null ? '' : v).replace(/\s+/g, '').toUpperCase();
  return /^[A-Z0-9-]{6,40}$/.test(t) ? t : '';
}

/**
 * Receiving bank details come only from Cloudflare secrets, never the repo.
 * UK customers get the UK account when one is set; everyone else the US one.
 */
export function bankDetailsFor(country, env) {
  const read = name => {
    const text = String((env && env[name]) || '').trim();
    return text ? text.split(/\r?\n/).map(s => s.trim()).filter(Boolean) : null;
  };
  const us = read('BANK_DETAILS_US');
  const uk = read('BANK_DETAILS_UK');
  if (country === 'UK' && uk) return { region: 'UK', lines: uk };
  if (us) return { region: 'US', lines: us };
  if (uk) return { region: 'UK', lines: uk };
  return null;
}

export function addWorkingDays(date, days) {
  const d = new Date(date);
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const w = d.getUTCDay();
    if (w !== 0 && w !== 6) left -= 1;
  }
  return d;
}

export const getKv = env => (env && (env.LEADS_KV || env.AUDIT_KV)) || null;

export async function rateLimit(kv, request, bucket, max) {
  const ip = request.headers.get('cf-connecting-ip') || 'anon';
  const key = `rl:${bucket}:${ip}`;
  const hits = parseInt(await kv.get(key) || '0', 10);
  if (hits >= max) return false;
  await kv.put(key, String(hits + 1), { expirationTtl: 3600 });
  return true;
}

const randomKey = () => crypto.randomUUID().replace(/-/g, '');
const ID_RE = /^SVD-\d{4,7}$/;

async function nextOrderId(kv) {
  let n = parseInt(await kv.get('order:seq') || '1000', 10);
  for (let i = 0; i < 50; i++) {
    n += 1;
    const id = `SVD-${n}`;
    if (!(await kv.get(`order:${id}`))) {
      await kv.put('order:seq', String(n));
      return id;
    }
  }
  throw new Error('Could not allocate an order number.');
}

export async function createOrder(kv, { customer, lines, total, ipCountry }) {
  const now = new Date().toISOString();
  const base = {
    key: randomKey(), created: now, status: 'awaiting_payment', customer, lines, total,
    currency: 'USD', ipCountry: ipCountry || '', payLink: payLink(total), payMethod: '', txnId: '',
    expected: '', history: [{ at: now, status: 'awaiting_payment', note: '' }]
  };
  if (!kv) return { id: `SVD-T${Date.now().toString().slice(-7)}`, ...base, stored: false };
  // KV has no transactions. Write, read back, and take a new number if a
  // simultaneous order claimed the same one.
  for (let attempt = 0; attempt < 5; attempt++) {
    const order = { id: await nextOrderId(kv), ...base };
    await kv.put(`order:${order.id}`, JSON.stringify(order));
    const check = JSON.parse(await kv.get(`order:${order.id}`) || 'null');
    if (check && check.key === order.key) return { ...order, stored: true };
  }
  throw new Error('Could not store the order.');
}

export async function loadOrder(kv, id) {
  if (!kv || !ID_RE.test(String(id || ''))) return null;
  try { return JSON.parse(await kv.get(`order:${id}`) || 'null'); } catch { return null; }
}

export async function saveOrder(kv, order) {
  const { stored, ...record } = order;
  await kv.put(`order:${record.id}`, JSON.stringify(record));
}

export async function loadForCustomer(kv, id, key) {
  const order = await loadOrder(kv, id);
  return order && safeEqual(String(key || ''), order.key) ? order : null;
}

export function publicOrder(o) {
  return {
    id: o.id,
    status: o.status,
    statusLabel: STATUS_LABELS[o.status] || o.status,
    created: o.created,
    name: o.customer.name,
    country: o.customer.country,
    lines: o.lines.map(l => ({ name: l.name, option: l.option, qty: l.qty, unit: l.unit, subtotal: l.subtotal })),
    total: o.total,
    payLink: o.payLink,
    payMethod: o.payMethod,
    txnSubmitted: Boolean(o.txnId),
    expected: o.expected || ''
  };
}

/** Length-safe, non-short-circuiting comparison so timing does not leak secrets. */
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Admin calls send the existing ADMIN_TOKEN as a Bearer header (never in the URL). */
export function isAdmin(request, env) {
  const supplied = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  return Boolean(env.ADMIN_TOKEN) && safeEqual(supplied, env.ADMIN_TOKEN);
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `node --test "tests/functions/*.test.mjs"`
Expected: `# pass 15`, `# fail 0`.

- [ ] **Step 6: Commit**

```bash
git add functions/_lib/shop.js tests/functions/helpers.mjs tests/functions/shop-lib.test.mjs
git commit -m "Shop: order pricing, validation, numbering and storage logic

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
(With the author identity flags from Global Constraints.)

---

### Task 3: Emails and Sheet rows

**Files:**
- Create: `functions/_lib/shop-email.js`
- Test: `tests/functions/shop-email.test.mjs`

**Interfaces:**
- Consumes: `esc`, `money`, `STATUS_LABELS` from `functions/_lib/shop.js`.
- Produces (named exports):
  - `ownerRecipients(env) -> string[]` (from `ORDER_EMAILS`, else `TO_EMAIL`, else `hello@svedsolution.com`; plus `CC_EMAIL`; lower-cased, de-duplicated)
  - `customerOrderEmail(order, {bank, origin}) -> {to, subject, html, text, reply_to}`
  - `ownerOrderEmail(order, to) -> {...}`, `ownerPaymentEmail(order, to) -> {...}`
  - `paymentConfirmedEmail(order)`, `completedEmail(order, note)`, `cancelledEmail(order, note)`
  - `sendEmail(env, msg) -> Promise<boolean>`
  - `sheetRow(order, event) -> object`, `postToSheet(env, row) -> Promise<boolean>`
  - `notifyNewOrder(env, order, bank, origin)`, `notifyPaymentSubmitted(env, order)`, `notifyStatus(env, order, status, note) -> Promise<boolean>`

- [ ] **Step 1: Write the failing test**

`tests/functions/shop-email.test.mjs`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  customerOrderEmail, paymentConfirmedEmail, completedEmail, cancelledEmail, sendEmail,
  notifyNewOrder, notifyPaymentSubmitted, notifyStatus, ownerRecipients
} from '../../functions/_lib/shop-email.js';
import { captureFetch } from './helpers.mjs';

const order = {
  id: 'SVD-1001', key: 'k'.repeat(32), status: 'awaiting_payment', total: 537,
  payLink: 'https://paypal.me/SNVSolution/537USD', payMethod: '', txnId: '', expected: '',
  customer: { name: 'Asha <b>', email: 'asha@example.com', company: 'Acme', website: 'acme.example', country: 'US', notes: '' },
  lines: [
    { name: 'Guest posts', option: 'DR50+', qty: 2, unit: 229, subtotal: 458, target: 'https://acme.example/a', instructions: 'anchor: acme', delivery_days: 14 },
    { name: 'Blog posts', option: 'Standard', qty: 1, unit: 79, subtotal: 79, target: '', instructions: '', delivery_days: 7 }
  ],
  history: []
};
const ENV = { RESEND_KEY: 're_test', SHEET_WEBHOOK_URL: 'https://sheet.test/hook', ORDER_EMAILS: 'orders@shop.test' };

test('order email has the summary, both payment methods and escaped text', () => {
  const m = customerOrderEmail(order, { bank: { region: 'US', lines: ['Method: ACH'] }, origin: 'https://svedsolution.com' });
  assert.deepEqual(m.to, ['asha@example.com']);
  assert.equal(m.subject, 'Order SVD-1001 received: $537');
  assert.match(m.html, /paypal\.me\/SNVSolution\/537USD/);
  assert.match(m.html, /Method: ACH/);
  assert.match(m.html, /\/order\/pay\/\?id=SVD-1001&amp;k=k{32}/);
  assert.match(m.html, /2 × Guest posts \(DR50\+\)/);
  assert.ok(!m.html.includes('<b>'));
  assert.match(m.text, /Total: \$537/);
});

test('order email without bank details offers PayPal only', () => {
  const m = customerOrderEmail(order, { bank: null, origin: 'https://svedsolution.com' });
  assert.ok(!m.html.includes('bank transfer'));
});

test('payment confirmed email gives the expected date and no payment instructions', () => {
  const m = paymentConfirmedEmail({ ...order, status: 'paid', expected: '2027-01-05' });
  assert.equal(m.subject, 'Payment confirmed for SVD-1001: work has started');
  assert.match(m.html, /5 January 2027/);
  assert.ok(!m.html.includes('paypal.me'));
});

test('completed and cancelled emails carry the note', () => {
  assert.match(completedEmail(order, 'Links: https://x.example').html, /https:\/\/x\.example/);
  assert.match(cancelledEmail(order, 'As requested').html, /As requested/);
});

test('ownerRecipients comes from settings, never from code', () => {
  assert.deepEqual(ownerRecipients({ ORDER_EMAILS: ' A@Shop.test, b@shop.test ', CC_EMAIL: 'b@shop.test' }), ['a@shop.test', 'b@shop.test']);
  assert.deepEqual(ownerRecipients({ TO_EMAIL: 'to@shop.test' }), ['to@shop.test']);
  assert.deepEqual(ownerRecipients({}), ['hello@svedsolution.com']);
});

test('sendEmail is skipped without RESEND_KEY and posts to Resend with it', async () => {
  const cap = captureFetch();
  try {
    assert.equal(await sendEmail({}, { to: ['a@b.co'], subject: 'x', html: '', text: '' }), false);
    assert.equal(cap.calls.length, 0);
    assert.equal(await sendEmail({ RESEND_KEY: 're_test' }, { to: ['a@b.co'], subject: 'x', html: '<p>x</p>', text: 'x' }), true);
    assert.equal(cap.calls[0].url, 'https://api.resend.com/emails');
    assert.equal(cap.calls[0].body.from, 'SVED Solution <noreply@send.svedsolution.com>');
  } finally { cap.restore(); }
});

test('notifyNewOrder emails customer and owner and posts a Sheet row', async () => {
  const cap = captureFetch();
  try {
    await notifyNewOrder(ENV, order, null, 'https://svedsolution.com');
    const resend = cap.calls.filter(c => c.url === 'https://api.resend.com/emails');
    assert.equal(resend.length, 2);
    assert.ok(resend.some(c => c.body.to.includes('asha@example.com')));
    assert.ok(resend.some(c => c.body.to.includes('orders@shop.test')));
    const sheet = cap.calls.find(c => c.url === 'https://sheet.test/hook');
    assert.equal(sheet.body.type, 'order');
    assert.equal(sheet.body.event, 'order_placed');
    assert.equal(sheet.body.id, 'SVD-1001');
    assert.equal(sheet.body.lines, '2 × Guest posts (DR50+) $458; 1 × Blog posts (Standard) $79');
  } finally { cap.restore(); }
});

test('notifyPaymentSubmitted emails the owner only', async () => {
  const cap = captureFetch();
  try {
    await notifyPaymentSubmitted(ENV, { ...order, status: 'payment_submitted', payMethod: 'paypal', txnId: '5TY05013RG002845M' });
    const resend = cap.calls.filter(c => c.url === 'https://api.resend.com/emails');
    assert.equal(resend.length, 1);
    assert.deepEqual(resend[0].body.to, ['orders@shop.test']);
    assert.match(resend[0].body.subject, /5TY05013RG002845M/);
  } finally { cap.restore(); }
});

test('notifyStatus emails the customer for paid, completed and cancelled', async () => {
  const cap = captureFetch();
  try {
    assert.equal(await notifyStatus(ENV, { ...order, status: 'paid', expected: '2027-01-05' }, 'paid', ''), true);
    assert.equal(await notifyStatus(ENV, order, 'completed', 'Done'), true);
    assert.equal(await notifyStatus(ENV, order, 'cancelled', ''), true);
    assert.equal(await notifyStatus(ENV, order, 'payment_submitted', ''), false);
    const subjects = cap.calls.filter(c => c.url.includes('resend')).map(c => c.body.subject);
    assert.deepEqual(subjects, [
      'Payment confirmed for SVD-1001: work has started',
      'Order SVD-1001 is complete',
      'Order SVD-1001 has been cancelled'
    ]);
  } finally { cap.restore(); }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test "tests/functions/*.test.mjs"`
Expected: FAIL with `Cannot find module '.../functions/_lib/shop-email.js'`

- [ ] **Step 3: Write the email module**

`functions/_lib/shop-email.js`:

```js
/**
 * Order emails (via Resend) and Google Sheet rows. A missing RESEND_KEY or a
 * failing Sheet never fails an order: the order is already stored.
 *
 * Owner inboxes come from the ORDER_EMAILS setting (comma-separated), so no
 * personal address is kept in the code.
 */
import { esc, money, STATUS_LABELS } from './shop.js';

// Same Apps Script Web App as functions/api/contact.js. Override with SHEET_WEBHOOK_URL.
export const SHEET_WEBHOOK_DEFAULT =
  'https://script.google.com/macros/s/AKfycbz1mhzRzL40O8IaD1kH7YaoZTCpArh3uRkbgFWC-bHFncOgFjqg-0mQ2bi4JOgfH9nD5g/exec';
const FROM = 'SVED Solution <noreply@send.svedsolution.com>';
const REPLY_TO = 'hello@svedsolution.com';

export function ownerRecipients(env) {
  const main = String(env.ORDER_EMAILS || env.TO_EMAIL || REPLY_TO).split(',');
  return [...new Set([...main, env.CC_EMAIL || ''].map(a => a.trim().toLowerCase()).filter(Boolean))];
}

const lineText = l => `${l.qty} × ${l.name} (${l.option}) ${money(l.subtotal)}`;
const linesText = order => order.lines.map(lineText).join('; ');

function longDate(iso) {
  if (!iso) return '';
  return new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function linesTable(order) {
  const rows = order.lines.map(l =>
    `<tr><td style="padding:6px 0;border-bottom:1px solid #e5e7eb">${esc(`${l.qty} × ${l.name} (${l.option})`)}</td>`
    + `<td style="padding:6px 0;border-bottom:1px solid #e5e7eb;text-align:right">${money(l.subtotal)}</td></tr>`).join('');
  return `<table style="width:100%;border-collapse:collapse;font-size:14px">${rows}`
    + `<tr><td style="padding:10px 0;font-weight:bold">Total</td><td style="padding:10px 0;text-align:right;font-weight:bold">${money(order.total)}</td></tr></table>`;
}

function wrap(title, inner) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;color:#0B1219;line-height:1.5">`
    + `<h2 style="font-size:20px;margin:0 0 16px">${esc(title)}</h2>${inner}`
    + `<p style="color:#5b6875;font-size:13px;margin-top:28px">SVED Solution · hello@svedsolution.com · svedsolution.com</p></div>`;
}

function bankBlock(bank, order) {
  if (!bank) return '';
  const rows = bank.lines.map(l => `<div>${esc(l)}</div>`).join('');
  return `<h3 style="font-size:16px;margin:20px 0 8px">Or pay by bank transfer (${esc(bank.region)})</h3>`
    + `<div style="font-family:monospace;font-size:13px;background:#f3f4f6;padding:12px;border-radius:6px">${rows}</div>`
    + `<p>Amount: <strong>${money(order.total)} USD</strong>. Payment reference: <strong>${esc(order.id)}</strong>.</p>`;
}

export function customerOrderEmail(order, { bank, origin }) {
  const payUrl = `${origin}/order/pay/?id=${encodeURIComponent(order.id)}&k=${order.key}`;
  const unpaid = order.status === 'awaiting_payment';
  const pay = unpaid
    ? `<h3 style="font-size:16px;margin:24px 0 8px">How to pay</h3>`
      + `<p><a href="${esc(order.payLink)}" style="background:#00FFB2;color:#0B1219;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:bold">Pay ${money(order.total)} with PayPal</a></p>`
      + `<p>Please write <strong>${esc(order.id)}</strong> in the PayPal note.</p>`
      + bankBlock(bank, order)
      + `<p>When you have paid, <a href="${esc(payUrl)}">enter your transaction ID or transfer reference here</a> so we can match your payment.</p>`
    : `<p>We have your payment details and are checking them now.</p>`;
  const html = wrap(`Thank you, we have your order ${order.id}`,
    `<p>Hi ${esc(order.customer.name)},</p><p>Your order is in process. Here is what you ordered:</p>`
    + linesTable(order) + pay
    + `<p>Work starts as soon as we confirm your payment. Questions? Reply to this email.</p>`);
  const text = [`Order ${order.id}`, ...order.lines.map(lineText), `Total: ${money(order.total)}`,
    unpaid ? `Pay with PayPal: ${order.payLink} (write ${order.id} in the note)` : '',
    unpaid && bank ? `Bank transfer (${bank.region}):\n${bank.lines.join('\n')}\nReference: ${order.id}` : '',
    unpaid ? `Then enter your transaction ID here: ${payUrl}` : ''].filter(Boolean).join('\n');
  return { to: [order.customer.email], subject: `Order ${order.id} received: ${money(order.total)}`, html, text, reply_to: REPLY_TO };
}

export function ownerOrderEmail(order, to) {
  const c = order.customer;
  const details = order.lines.map(l => `<li>${esc(lineText(l))}${l.target ? `<br>Target: ${esc(l.target)}` : ''}${l.instructions ? `<br>Notes: ${esc(l.instructions)}` : ''}</li>`).join('');
  const html = wrap(`New order ${order.id}: ${money(order.total)}`,
    `<p><strong>${esc(c.name)}</strong> &lt;${esc(c.email)}&gt;<br>${esc(c.company)} · ${esc(c.website)} · ${esc(c.country)}</p>`
    + `<ul>${details}</ul>${c.notes ? `<p>Notes: ${esc(c.notes)}</p>` : ''}<p>Status: ${esc(STATUS_LABELS[order.status])}</p>`);
  return { to, subject: `New order ${order.id}: ${money(order.total)} from ${c.name}`, html, text: `${order.id}\n${linesText(order)}`, reply_to: c.email };
}

export function ownerPaymentEmail(order, to) {
  const html = wrap(`Payment ID for ${order.id}`,
    `<p>${esc(order.customer.name)} says they paid ${money(order.total)} by ${order.payMethod === 'bank' ? 'bank transfer' : 'PayPal'}.</p>`
    + `<p>Transaction ID or reference: <strong>${esc(order.txnId)}</strong></p>`
    + `<p>Check it, then mark the order as paid on the orders page.</p>`);
  return { to, subject: `Payment ID for ${order.id}: ${order.payMethod} ${order.txnId}`, html, text: `${order.id} ${order.payMethod} ${order.txnId}`, reply_to: order.customer.email };
}

export function paymentConfirmedEmail(order) {
  const when = longDate(order.expected);
  const html = wrap(`Payment confirmed for ${order.id}`,
    `<p>Hi ${esc(order.customer.name)},</p><p>We have received your payment and work has started.</p>`
    + linesTable(order)
    + (when ? `<p>Expected delivery: <strong>${esc(when)}</strong>.</p>` : '')
    + `<p>If we need anything from you, we will email you.</p>`);
  return { to: [order.customer.email], subject: `Payment confirmed for ${order.id}: work has started`, html, text: `Payment confirmed for ${order.id}. ${when ? 'Expected delivery: ' + when : ''}`, reply_to: REPLY_TO };
}

export function completedEmail(order, note) {
  const html = wrap(`Order ${order.id} is complete`,
    `<p>Hi ${esc(order.customer.name)},</p><p>Your order is complete.</p>`
    + (note ? `<p style="white-space:pre-line">${esc(note)}</p>` : '')
    + `<p>Thank you for ordering from SVED Solution.</p>`);
  return { to: [order.customer.email], subject: `Order ${order.id} is complete`, html, text: `Order ${order.id} is complete.\n${note || ''}`, reply_to: REPLY_TO };
}

export function cancelledEmail(order, note) {
  const html = wrap(`Order ${order.id} has been cancelled`,
    `<p>Hi ${esc(order.customer.name)},</p><p>Your order has been cancelled.</p>`
    + (note ? `<p style="white-space:pre-line">${esc(note)}</p>` : '')
    + `<p>If you paid, any refund goes back by the method you used. Questions? Reply to this email.</p>`);
  return { to: [order.customer.email], subject: `Order ${order.id} has been cancelled`, html, text: `Order ${order.id} has been cancelled.\n${note || ''}`, reply_to: REPLY_TO };
}

export async function sendEmail(env, msg) {
  if (!env.RESEND_KEY) {
    console.log('EMAIL NOT SENT (no RESEND_KEY):', msg.subject);
    return false;
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: env.FROM_EMAIL || FROM, to: msg.to, reply_to: msg.reply_to, subject: msg.subject, html: msg.html, text: msg.text })
    });
    if (!res.ok) console.log('Resend returned', res.status);
    return res.ok;
  } catch (e) {
    console.log('Resend failed', e.message);
    return false;
  }
}

export function sheetRow(order, event) {
  const c = order.customer;
  return {
    type: 'order', event, received: new Date().toISOString(), id: order.id, status: order.status,
    name: c.name, email: c.email, company: c.company, website: c.website, country: c.country,
    total: order.total, lines: linesText(order), method: order.payMethod, txnId: order.txnId
  };
}

export async function postToSheet(env, row) {
  try {
    const res = await fetch(env.SHEET_WEBHOOK_URL || SHEET_WEBHOOK_DEFAULT, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(row), redirect: 'follow'
    });
    return res.ok;
  } catch (e) {
    console.log('Sheet webhook failed', e.message);
    return false;
  }
}

export async function notifyNewOrder(env, order, bank, origin) {
  await Promise.all([
    sendEmail(env, customerOrderEmail(order, { bank, origin })),
    sendEmail(env, ownerOrderEmail(order, ownerRecipients(env))),
    postToSheet(env, sheetRow(order, 'order_placed'))
  ]);
}

export async function notifyPaymentSubmitted(env, order) {
  await Promise.all([
    sendEmail(env, ownerPaymentEmail(order, ownerRecipients(env))),
    postToSheet(env, sheetRow(order, 'payment_submitted'))
  ]);
}

/** Customer email for paid, completed and cancelled. Returns whether one was sent. */
export async function notifyStatus(env, order, status, note) {
  const build = { paid: () => paymentConfirmedEmail(order), completed: () => completedEmail(order, note), cancelled: () => cancelledEmail(order, note) }[status];
  if (!build) return false;
  const [sent] = await Promise.all([sendEmail(env, build()), postToSheet(env, sheetRow(order, status))]);
  return sent;
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --test "tests/functions/*.test.mjs"`
Expected: `# fail 0`.

- [ ] **Step 5: Commit**

```bash
git add functions/_lib/shop-email.js tests/functions/shop-email.test.mjs
git commit -m "Shop: order emails and Google Sheet rows

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
(With the author identity flags from Global Constraints.)

---

### Task 4: Customer order API

**Files:**
- Create: `functions/api/order/index.js`
- Create: `functions/api/order/pay.js`
- Test: `tests/functions/order-api.test.mjs`

**Interfaces:**
- Consumes: Task 2 library, Task 3 `notifyNewOrder`, `notifyPaymentSubmitted`.
- Produces HTTP contract used by `assets/shop.js` (Task 7):
  - `POST /api/order` body `{lines:[{sku,qty,target,instructions}], name, email, company, website, country, notes, terms:true, company_website:''}` → `200 {ok:true, id, key, total, payLink, bank:{region,lines}|null}`; `400 {error}`; `429 {error}`; `500 {error}`.
  - `GET /api/order?id=&k=` → `200 {ok:true, order: publicOrder, bank}` (bank only while awaiting payment); `404 {error}`.
  - `POST /api/order/pay` body `{id, k, method:'paypal'|'bank', txnId}` → `200 {ok:true, status}`; `400`/`404 {error}`.

- [ ] **Step 1: Write the failing test**

`tests/functions/order-api.test.mjs`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as orderApi from '../../functions/api/order/index.js';
import * as payApi from '../../functions/api/order/pay.js';
import { fakeKV, captureFetch, post, get, BANK_US } from './helpers.mjs';

const valid = {
  lines: [{ sku: 'guest-posts:dr50', qty: 2, target: 'https://acme.example/a', instructions: '' }, { sku: 'blog-posts:standard', qty: 1 }],
  name: 'Asha', email: 'asha@example.com', company: 'Acme', website: 'acme.example', country: 'US', notes: '', terms: true
};
const envFor = (kv, extra = {}) => ({ LEADS_KV: kv, SHEET_WEBHOOK_URL: 'https://sheet.test/hook', BANK_DETAILS_US: BANK_US, ...extra });

async function place(kv, body = valid, env = envFor(kv), ip) {
  const res = await orderApi.onRequestPost({ request: post('/api/order', body, ip ? { 'cf-connecting-ip': ip } : {}), env });
  return { res, body: await res.json() };
}

test('POST /api/order stores the order with server-side prices', async () => {
  const kv = fakeKV(); const cap = captureFetch();
  try {
    const { res, body } = await place(kv, { ...valid, lines: [{ sku: 'guest-posts:dr50', qty: 2, price: 1 }] });
    assert.equal(res.status, 200);
    assert.equal(body.id, 'SVD-1001');
    assert.equal(body.total, 458);
    assert.equal(body.payLink, 'https://paypal.me/SNVSolution/458USD');
    assert.equal(body.bank.region, 'US');
    assert.match(body.key, /^[a-f0-9]{32}$/);
    const saved = JSON.parse(kv.store.get('order:SVD-1001'));
    assert.equal(saved.lines[0].unit, 229);
    assert.equal(saved.ipCountry, 'GB');
  } finally { cap.restore(); }
});

test('POST /api/order explains bad input in plain words', async () => {
  const kv = fakeKV(); const cap = captureFetch();
  try {
    let r = await place(kv, { ...valid, terms: false });
    assert.equal(r.res.status, 400); assert.match(r.body.error, /order terms/);
    r = await place(kv, { ...valid, lines: [{ sku: 'nope:x', qty: 1 }] });
    assert.equal(r.res.status, 400); assert.match(r.body.error, /no longer available/);
    const bad = await orderApi.onRequestPost({ request: new Request('https://shop.test/api/order', { method: 'POST', body: 'not json' }), env: envFor(kv) });
    assert.equal(bad.status, 400);
    assert.equal(kv.store.has('order:SVD-1001'), false);
  } finally { cap.restore(); }
});

test('POST /api/order treats a filled honeypot as success without storing', async () => {
  const kv = fakeKV(); const cap = captureFetch();
  try {
    const r = await place(kv, { ...valid, company_website: 'spam' });
    assert.equal(r.res.status, 200);
    assert.equal(kv.store.has('order:SVD-1001'), false);
    assert.equal(cap.calls.length, 0);
  } finally { cap.restore(); }
});

test('POST /api/order allows 10 orders an hour per connection', async () => {
  const kv = fakeKV(); const cap = captureFetch();
  try {
    for (let i = 0; i < 10; i++) assert.equal((await place(kv, valid, envFor(kv), '198.51.100.9')).res.status, 200);
    const r = await place(kv, valid, envFor(kv), '198.51.100.9');
    assert.equal(r.res.status, 429);
  } finally { cap.restore(); }
});

test('GET /api/order returns the summary only with the right key', async () => {
  const kv = fakeKV(); const cap = captureFetch();
  try {
    const { body } = await place(kv);
    const ok = await orderApi.onRequestGet({ request: get(`/api/order?id=${body.id}&k=${body.key}`), env: envFor(kv) });
    const j = await ok.json();
    assert.equal(ok.status, 200);
    assert.equal(j.order.total, 537);
    assert.equal(j.bank.region, 'US');
    assert.ok(!JSON.stringify(j).includes('asha@example.com'));
    const bad = await orderApi.onRequestGet({ request: get(`/api/order?id=${body.id}&k=wrong`), env: envFor(kv) });
    assert.equal(bad.status, 404);
  } finally { cap.restore(); }
});

test('POST /api/order/pay records the reference and notifies the owner', async () => {
  const kv = fakeKV(); const cap = captureFetch();
  try {
    const { body } = await place(kv);
    const before = cap.calls.length;
    const res = await payApi.onRequestPost({ request: post('/api/order/pay', { id: body.id, k: body.key, method: 'bank', txnId: ' abc 123 xyz ' }), env: { ...envFor(kv), RESEND_KEY: 're_test' } });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).status, 'payment_submitted');
    const saved = JSON.parse(kv.store.get(`order:${body.id}`));
    assert.equal(saved.txnId, 'ABC123XYZ');
    assert.equal(saved.payMethod, 'bank');
    assert.equal(saved.history.at(-1).status, 'payment_submitted');
    assert.ok(cap.calls.slice(before).some(c => c.url === 'https://api.resend.com/emails'));
  } finally { cap.restore(); }
});

test('POST /api/order/pay rejects bad references, wrong keys and paid orders', async () => {
  const kv = fakeKV(); const cap = captureFetch();
  try {
    const { body } = await place(kv);
    let res = await payApi.onRequestPost({ request: post('/api/order/pay', { id: body.id, k: body.key, txnId: 'x' }), env: envFor(kv) });
    assert.equal(res.status, 400);
    res = await payApi.onRequestPost({ request: post('/api/order/pay', { id: body.id, k: 'wrong', txnId: 'ABC123XYZ' }), env: envFor(kv) });
    assert.equal(res.status, 404);
    const saved = JSON.parse(kv.store.get(`order:${body.id}`));
    kv.store.set(`order:${body.id}`, JSON.stringify({ ...saved, status: 'paid' }));
    res = await payApi.onRequestPost({ request: post('/api/order/pay', { id: body.id, k: body.key, txnId: 'NEWREF999' }), env: envFor(kv) });
    assert.equal((await res.json()).status, 'paid');
    assert.equal(JSON.parse(kv.store.get(`order:${body.id}`)).txnId, '');
  } finally { cap.restore(); }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test "tests/functions/*.test.mjs"`
Expected: FAIL with `Cannot find module '.../functions/api/order/index.js'`

- [ ] **Step 3: Write the create and summary endpoint**

`functions/api/order/index.js`:

```js
/**
 * POST /api/order   create an order (prices recalculated here)
 * GET  /api/order?id=SVD-1001&k=<key>   order summary for the customer's pages
 *
 * Bindings: LEADS_KV (or AUDIT_KV), RESEND_KEY, ORDER_EMAILS, SHEET_WEBHOOK_URL,
 *           BANK_DETAILS_US, BANK_DETAILS_UK (secrets; optional).
 */
import {
  json, ShopError, priceLines, validateCustomer, createOrder, getKv, rateLimit,
  bankDetailsFor, loadForCustomer, publicOrder
} from '../../_lib/shop.js';
import { notifyNewOrder } from '../../_lib/shop-email.js';

export async function onRequestPost({ request, env }) {
  let d;
  try { d = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }
  if (!d || typeof d !== 'object') return json({ error: 'Invalid request.' }, 400);

  // Honeypot: bots fill hidden fields. Answer as if it worked, store nothing.
  if (d.company_website) return json({ ok: true, id: 'SVD-0000', key: '', total: 0, payLink: '', bank: null });

  const kv = getKv(env);
  try {
    const { lines, total } = priceLines(d.lines);
    const customer = validateCustomer(d);
    if (kv && !(await rateLimit(kv, request, 'order', 10))) {
      return json({ error: 'Too many orders from this connection. Please email hello@svedsolution.com.' }, 429);
    }
    const order = await createOrder(kv, { customer, lines, total, ipCountry: request.headers.get('cf-ipcountry') || '' });
    const bank = bankDetailsFor(customer.country, env);
    await notifyNewOrder(env, order, bank, new URL(request.url).origin);
    return json({ ok: true, id: order.id, key: order.key, total: order.total, payLink: order.payLink, bank });
  } catch (e) {
    if (e instanceof ShopError) return json({ error: e.message }, 400);
    console.log('Order failed', e.stack || e.message);
    return json({ error: 'Something went wrong placing your order. Please email hello@svedsolution.com.' }, 500);
  }
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const order = await loadForCustomer(getKv(env), url.searchParams.get('id'), url.searchParams.get('k'));
  if (!order) return json({ error: "We couldn't find that order." }, 404);
  const bank = order.status === 'awaiting_payment' ? bankDetailsFor(order.customer.country, env) : null;
  return json({ ok: true, order: publicOrder(order), bank });
}
```

- [ ] **Step 4: Write the payment endpoint**

`functions/api/order/pay.js`:

```js
/**
 * POST /api/order/pay  {id, k, method: 'paypal'|'bank', txnId}
 * Records the PayPal transaction ID or bank transfer reference for the owner to check.
 */
import { json, getKv, loadForCustomer, saveOrder, cleanTxnId } from '../../_lib/shop.js';
import { notifyPaymentSubmitted } from '../../_lib/shop-email.js';

export async function onRequestPost({ request, env }) {
  let d;
  try { d = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }
  const kv = getKv(env);
  const order = await loadForCustomer(kv, d && d.id, d && d.k);
  if (!order) return json({ error: "We couldn't find that order." }, 404);

  // Once paid, completed or cancelled, the payment details are settled.
  if (!['awaiting_payment', 'payment_submitted'].includes(order.status)) return json({ ok: true, status: order.status });

  const txn = cleanTxnId(d.txnId);
  if (!txn) return json({ error: 'Please enter the transaction ID or transfer reference exactly as shown: 6 to 40 letters and numbers.' }, 400);

  order.status = 'payment_submitted';
  order.payMethod = d.method === 'bank' ? 'bank' : 'paypal';
  order.txnId = txn;
  order.history.push({ at: new Date().toISOString(), status: 'payment_submitted', note: `${order.payMethod}: ${txn}` });
  await saveOrder(kv, order);
  await notifyPaymentSubmitted(env, order);
  return json({ ok: true, status: order.status });
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `node --test "tests/functions/*.test.mjs"`
Expected: `# fail 0`.

- [ ] **Step 6: Commit**

```bash
git add functions/api/order/index.js functions/api/order/pay.js tests/functions/order-api.test.mjs
git commit -m "Shop: order and payment-reference endpoints

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
(With the author identity flags from Global Constraints.)

---

### Task 5: Admin order API

**Files:**
- Create: `functions/api/orders/index.js`
- Create: `functions/api/orders/status.js`
- Test: `tests/functions/orders-admin-api.test.mjs`

**Interfaces:**
- Consumes: Task 2 library, Task 3 `notifyStatus`.
- Produces HTTP contract used by `assets/shop-admin.js` (Task 8), all with `Authorization: Bearer <ADMIN_TOKEN>`:
  - `GET /api/orders?status=<optional>` → `200 {ok:true, orders:[full order records, newest first], duplicates:{<txnId>: count}}`; `401`; `503`.
  - `POST /api/orders/status` body `{id, status:'paid'|'completed'|'cancelled', note}` → `200 {ok:true, order, emailed}`; `404`; `409 {error}`.

- [ ] **Step 1: Write the failing test**

`tests/functions/orders-admin-api.test.mjs`:

```js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as listApi from '../../functions/api/orders/index.js';
import * as statusApi from '../../functions/api/orders/status.js';
import { createOrder, priceLines } from '../../functions/_lib/shop.js';
import { fakeKV, captureFetch, post, get } from './helpers.mjs';

const ADMIN = { authorization: 'Bearer test-token' };
const customer = { name: 'Ben', email: 'ben@example.com', country: 'UK', company: '', website: '', notes: '' };

async function seed(kv) {
  const { lines, total } = priceLines([{ sku: 'guest-posts:dr30', qty: 1 }, { sku: 'technical-seo-audit:site', qty: 1 }]);
  const a = await createOrder(kv, { customer, lines, total, ipCountry: 'GB' });
  const b = await createOrder(kv, { customer, lines, total, ipCountry: 'GB' });
  for (const o of [a, b]) {
    const rec = JSON.parse(kv.store.get(`order:${o.id}`));
    kv.store.set(`order:${o.id}`, JSON.stringify({ ...rec, status: 'payment_submitted', payMethod: 'paypal', txnId: 'DUP123456' }));
  }
  return [a, b];
}

test('admin list needs ADMIN_TOKEN set and supplied', async () => {
  const kv = fakeKV();
  assert.equal((await listApi.onRequestGet({ request: get('/api/orders', ADMIN), env: { LEADS_KV: kv } })).status, 503);
  assert.equal((await listApi.onRequestGet({ request: get('/api/orders'), env: { LEADS_KV: kv, ADMIN_TOKEN: 'test-token' } })).status, 401);
  assert.equal((await listApi.onRequestGet({ request: get('/api/orders?token=test-token'), env: { LEADS_KV: kv, ADMIN_TOKEN: 'test-token' } })).status, 401);
});

test('admin list is newest first, filters by status and flags duplicate references', async () => {
  const kv = fakeKV();
  await seed(kv);
  const env = { LEADS_KV: kv, ADMIN_TOKEN: 'test-token' };
  const j = await (await listApi.onRequestGet({ request: get('/api/orders', ADMIN), env })).json();
  assert.deepEqual(j.orders.map(o => o.id), ['SVD-1002', 'SVD-1001']);
  assert.deepEqual(j.duplicates, { DUP123456: 2 });
  const none = await (await listApi.onRequestGet({ request: get('/api/orders?status=paid', ADMIN), env })).json();
  assert.equal(none.orders.length, 0);
});

test('marking paid sets the expected date and emails the customer', async () => {
  const kv = fakeKV(); const cap = captureFetch();
  try {
    await seed(kv);
    const env = { LEADS_KV: kv, ADMIN_TOKEN: 'test-token', RESEND_KEY: 're_test', SHEET_WEBHOOK_URL: 'https://sheet.test/hook' };
    const res = await statusApi.onRequestPost({ request: post('/api/orders/status', { id: 'SVD-1001', status: 'paid', note: 'checked' }, ADMIN), env });
    const j = await res.json();
    assert.equal(res.status, 200);
    assert.equal(j.emailed, true);
    assert.equal(j.order.status, 'paid');
    assert.match(j.order.expected, /^\d{4}-\d{2}-\d{2}$/);
    const saved = JSON.parse(kv.store.get('order:SVD-1001'));
    assert.equal(saved.history.at(-1).note, 'checked');
    const mail = cap.calls.find(c => c.url === 'https://api.resend.com/emails');
    assert.deepEqual(mail.body.to, ['ben@example.com']);
  } finally { cap.restore(); }
});

test('invalid status changes are refused', async () => {
  const kv = fakeKV(); const cap = captureFetch();
  try {
    await seed(kv);
    const env = { LEADS_KV: kv, ADMIN_TOKEN: 'test-token' };
    let res = await statusApi.onRequestPost({ request: post('/api/orders/status', { id: 'SVD-1001', status: 'completed' }, ADMIN), env });
    assert.equal(res.status, 409);
    res = await statusApi.onRequestPost({ request: post('/api/orders/status', { id: 'SVD-9999', status: 'paid' }, ADMIN), env });
    assert.equal(res.status, 404);
    res = await statusApi.onRequestPost({ request: post('/api/orders/status', { id: 'SVD-1001', status: 'paid' }), env });
    assert.equal(res.status, 401);
  } finally { cap.restore(); }
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test "tests/functions/*.test.mjs"`
Expected: FAIL with `Cannot find module '.../functions/api/orders/index.js'`

- [ ] **Step 3: Write the list endpoint**

`functions/api/orders/index.js`:

```js
/**
 * GET /api/orders?status=<optional>  every order, newest first (admin only).
 * Auth: Authorization: Bearer <ADMIN_TOKEN>, the same secret as /api/leads.
 */
import { json, getKv, isAdmin, STATUS_LABELS } from '../../_lib/shop.js';

export async function onRequestGet({ request, env }) {
  if (!env.ADMIN_TOKEN) return json({ error: 'ADMIN_TOKEN is not set. Add it under Settings > Variables and Secrets, then redeploy.' }, 503);
  if (!isAdmin(request, env)) return json({ error: 'Unauthorised.' }, 401);
  const kv = getKv(env);
  if (!kv) return json({ error: 'No KV namespace bound. Bind LEADS_KV to store orders.' }, 503);

  const want = new URL(request.url).searchParams.get('status') || '';
  const orders = [];
  let cursor;
  do {
    const page = await kv.list({ prefix: 'order:SVD-', cursor });
    for (const k of page.keys) {
      try {
        const o = JSON.parse(await kv.get(k.name) || 'null');
        if (o) orders.push(o);
      } catch { /* skip a damaged record */ }
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);

  const counts = {};
  for (const o of orders) if (o.txnId) counts[o.txnId] = (counts[o.txnId] || 0) + 1;
  const duplicates = Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 1));
  const list = orders
    .filter(o => !want || (o.status === want && STATUS_LABELS[want]))
    .sort((a, b) => Number(b.id.slice(4)) - Number(a.id.slice(4)));
  return json({ ok: true, orders: list, duplicates });
}
```

- [ ] **Step 4: Write the status endpoint**

`functions/api/orders/status.js`:

```js
/**
 * POST /api/orders/status  {id, status, note}  (admin only)
 * Paid, completed and cancelled each email the customer.
 */
import { json, getKv, isAdmin, loadOrder, saveOrder, canTransition, addWorkingDays, clip, STATUS_LABELS } from '../../_lib/shop.js';
import { notifyStatus } from '../../_lib/shop-email.js';

export async function onRequestPost({ request, env }) {
  if (!env.ADMIN_TOKEN) return json({ error: 'ADMIN_TOKEN is not set.' }, 503);
  if (!isAdmin(request, env)) return json({ error: 'Unauthorised.' }, 401);
  const kv = getKv(env);
  if (!kv) return json({ error: 'No KV namespace bound.' }, 503);

  let d;
  try { d = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }
  const order = await loadOrder(kv, d && d.id);
  if (!order) return json({ error: 'Order not found.' }, 404);

  const to = String(d.status || '');
  if (!canTransition(order.status, to)) {
    return json({ error: `An order that is "${STATUS_LABELS[order.status]}" cannot be changed to "${STATUS_LABELS[to] || to}".` }, 409);
  }
  const note = clip(d.note, 2000);
  const now = new Date();
  order.status = to;
  order.history.push({ at: now.toISOString(), status: to, note });
  if (to === 'paid') {
    const days = Math.max(...order.lines.map(l => l.delivery_days || 5), 1);
    order.expected = addWorkingDays(now, days).toISOString().slice(0, 10);
  }
  await saveOrder(kv, order);
  const emailed = await notifyStatus(env, order, to, note);
  return json({ ok: true, order, emailed });
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `node --test "tests/functions/*.test.mjs"`
Expected: `# fail 0`.

- [ ] **Step 6: Commit**

```bash
git add functions/api/orders/index.js functions/api/orders/status.js tests/functions/orders-admin-api.test.mjs
git commit -m "Shop: admin order list and status endpoints

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
(With the author identity flags from Global Constraints.)

---

### Task 6: Shop pages and site wiring

**Files:**
- Create: `shop_pages.py`
- Modify: `build.py` (imports, `NAV`, `FOOTER`, `sitemap_page`, `build()`, `TERMS_SECTIONS`, `PRIVACY_SECTIONS`, `LEGAL_UPDATED`)
- Modify: `site-v2/index.html`, `site-v2/case-studies/index.html` (menus)
- Modify: `static/robots.txt`
- Test: `tests/python/test_shop_pages.py`

**Interfaces:**
- Consumes: `shop_catalog.load_catalog`, `write_js_module` (Task 1); `build.py` helpers `phero(crumbs, eyebrow, h1, sub)`, `cta(title, sub, primary=..., secondary=...)`, `faq(items)`, `render(title, desc, slug, body, schema=None, keywords=None)`, `write(rel, html)`, `bundle(*objs)`, `breadcrumb_schema(trail)`, `faq_schema(faqs)`.
- Produces: `shop_pages.all_pages(cat, h) -> list[dict]`, each `{rel, slug, title, desc, body, schema_parts: list[str], crumbs: list[(name, path)], faqs: list[(q, a)], noindex: bool}`. `h` is `{"phero": ..., "cta": ..., "faq": ...}`.
- DOM contract for Tasks 7 and 8:
  - Product page: `form.shop-buy[action="/checkout/"][method=get][data-unit][data-price]`, `select.shop-option[name=add]` (options carry `data-price`) or `input[type=hidden][name=add]`, `input.shop-qty[name=qty]`, `.shop-price`, `.shop-total`.
  - Checkout: `#shop-app`, `script#shop-data` (JSON `{handle, categories, order:[sku], items:{sku:{family,slug,option,price,max,unit,category}}}`), `form#checkout-form`, `#basket-rows`, `#basket-empty`, `select#add-sku`, inputs `name`/`email`/`company`/`website`/`notes`, `select[name=country]`, `#terms`, `input[name=company_website]`, `#summary-lines`, `#order-total`, `#place-order`, `#checkout-error`, `section#pay-step[hidden]`.
  - Received: `#order-received`. Pay: `#shop-pay-app` containing `#pay-loading` and `section#pay-step[hidden]`. Admin: `#orders-admin`, `form#admin-login`, `#admin-token`, `#admin-orders[hidden]`, `#admin-filter`, `#admin-refresh`, `#admin-logout`, `#admin-error`, `#admin-list`.

- [ ] **Step 1: Write the failing test**

`tests/python/test_shop_pages.py`:

```python
import copy
import html
import json
import os
import re
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)

import shop_catalog  # noqa: E402
import shop_pages  # noqa: E402

H = {
    "phero": lambda crumbs, eyebrow, h1, sub: f"<nav>{crumbs}</nav><h1>{h1}</h1><p>{sub}</p>",
    "cta": lambda *a, **k: "<div>cta</div>",
    "faq": lambda items: "<faq>" + "".join(f"<q>{q}</q><a>{a}</a>" for q, a in items) + "</faq>",
}
NOINDEX = {"checkout/", "order/received/", "order/pay/", "orders-admin/"}


class ShopPagesTest(unittest.TestCase):
    def setUp(self):
        self.cat = shop_catalog.load_catalog()
        self.pages = shop_pages.all_pages(self.cat, H)
        self.by = {p["slug"]: p for p in self.pages}

    def test_page_set(self):
        products = [p for p in self.pages if p["slug"].startswith("shop/") and p["slug"] != "shop/"]
        self.assertEqual(len(products), 22)
        for slug in ["shop/"] + sorted(NOINDEX):
            self.assertIn(slug, self.by)
        for p in self.pages:
            self.assertEqual(p["rel"], p["slug"] + "index.html")

    def test_noindex_only_on_private_pages(self):
        for p in self.pages:
            self.assertEqual(p["noindex"], p["slug"] in NOINDEX, p["slug"])

    def test_product_form_works_without_javascript(self):
        body = self.by["shop/guest-posts/"]["body"]
        self.assertIn('action="/checkout/" method="get"', body)
        self.assertEqual(body.count('<option value="guest-posts:'), 6)
        self.assertIn('data-price="229"', body)
        self.assertIn('name="qty"', body)
        self.assertIn("$229", body)
        self.assertIn('href="/services/link-building-digital-pr/"', body)
        self.assertIn('href="/terms/#orders"', body)

    def test_single_option_uses_a_hidden_field(self):
        body = self.by["shop/seo-audit/"]["body"]
        self.assertIn('<input type="hidden" name="add" value="seo-audit:site">', body)
        self.assertNotIn("shop-option", body)

    def test_product_schema(self):
        d = json.loads(self.by["shop/guest-posts/"]["schema_parts"][0])
        self.assertEqual(d["@type"], "Product")
        self.assertEqual(d["offers"]["@type"], "AggregateOffer")
        self.assertEqual(d["offers"]["lowPrice"], "65")
        self.assertEqual(d["offers"]["highPrice"], "349")
        self.assertEqual(d["offers"]["offerCount"], 6)
        self.assertEqual(d["offers"]["priceCurrency"], "USD")
        self.assertNotIn("aggregateRating", d)
        self.assertNotIn("review", d)

    def test_titles_and_descriptions_fit_search_results(self):
        for p in self.pages:
            self.assertLessEqual(len(html.unescape(p["title"])), 60, p["title"])
            self.assertTrue(50 <= len(html.unescape(p["desc"])) <= 160, (p["slug"], len(p["desc"])))

    def test_shop_index_lists_every_family_with_from_price(self):
        body = self.by["shop/"]["body"]
        for f in self.cat["families"]:
            self.assertIn(f'href="/shop/{f["slug"]}/"', body)
        self.assertIn("From <strong>$65</strong>", body)
        self.assertIn('href="/checkout/?add=guest-posts:dr10&amp;qty=1"', body)

    def test_checkout_embeds_catalogue_and_scripts(self):
        body = self.by["checkout/"]["body"]
        m = re.search(r'<script type="application/json" id="shop-data">(.*?)</script>', body, re.S)
        data = json.loads(m.group(1))
        self.assertEqual(len(data["items"]), 49)
        self.assertEqual(data["items"]["guest-posts:dr50"], {
            "family": "Guest posts", "slug": "guest-posts", "option": "DR50+", "price": 229,
            "max": 50, "unit": "per link", "category": "links"})
        self.assertEqual(len(data["order"]), 49)
        self.assertEqual(data["handle"], "SNVSolution")
        for needle in ('id="checkout-form"', 'id="basket-rows"', 'id="add-sku"', 'id="terms"',
                       'name="company_website"', 'id="pay-step" hidden', '/assets/vendor/qrcode.js',
                       '/assets/shop.js', 'href="/terms/#orders"'):
            self.assertIn(needle, body)
        self.assertLess(body.index("/assets/vendor/qrcode.js"), body.index("/assets/shop.js"))

    def test_order_and_admin_pages(self):
        self.assertIn('id="order-received"', self.by["order/received/"]["body"])
        pay = self.by["order/pay/"]["body"]
        self.assertIn('id="shop-pay-app"', pay)
        self.assertIn('id="pay-step" hidden', pay)
        admin = self.by["orders-admin/"]["body"]
        for needle in ('id="admin-login"', 'id="admin-token"', 'id="admin-orders" hidden', '/assets/shop-admin.js'):
            self.assertIn(needle, admin)

    def test_catalogue_text_is_escaped(self):
        cat = copy.deepcopy(self.cat)
        cat["families"][0]["name"] = "<b>Bold</b>"
        cat["families"][0]["faqs"][0][0] = "<i>q</i>"
        pages = {p["slug"]: p for p in shop_pages.all_pages(cat, H)}
        body = pages["shop/guest-posts/"]["body"]
        self.assertNotIn("<b>Bold</b>", body)
        self.assertNotIn("<i>q</i>", body)
        self.assertIn("&lt;b&gt;Bold&lt;/b&gt;", body)


if __name__ == "__main__":
    unittest.main()
```

- [ ] **Step 2: Run test to verify it fails**

Run: `python -m unittest discover -s tests/python -v`
Expected: FAIL with `ModuleNotFoundError: No module named 'shop_pages'`

- [ ] **Step 3: Write the page builder**

`shop_pages.py`:

```python
"""HTML for the shop: /shop/, one page per product family, checkout, the
order received and pay pages, and the private orders page.

Pure functions of the catalogue. build.py passes in its page helpers
(phero, cta, faq) and renders each page into the site shell.
"""
import html
import json

SCRIPT_SHOP = '<script src="/assets/shop.js" defer></script>'
SCRIPT_QR = '<script src="/assets/vendor/qrcode.js" defer></script>'
SCRIPT_ADMIN = '<script src="/assets/shop-admin.js" defer></script>'
BRAND = " | SVED Solution"


def esc(s):
    return html.escape(str(s), quote=True)


def money(n):
    return f"${n:,}"


def sku(f, o):
    return f'{f["slug"]}:{o["key"]}'


def from_price(f):
    return min(o["price"] for o in f["options"])


def title_for(name):
    full = name + BRAND
    return full if len(full) <= 60 else name


def clip_desc(text, limit=158):
    text = " ".join(text.split())
    if len(text) <= limit:
        return text
    cut = text[:limit].rsplit(" ", 1)[0].rstrip(",;:")
    return cut + "."


def client_catalog(cat):
    """The subset the browser needs. Prices here are for display only."""
    items, order = {}, []
    for f in cat["families"]:
        for o in f["options"]:
            items[sku(f, o)] = {"family": f["name"], "slug": f["slug"], "option": o["label"],
                                "price": o["price"], "max": f["max_qty"], "unit": f["unit"],
                                "category": f["category"]}
            order.append(sku(f, o))
    return {"handle": cat["paypal_handle"], "categories": cat["categories"], "order": order, "items": items}


def shop_data_script(cat):
    data = json.dumps(client_catalog(cat), ensure_ascii=False).replace("</", "<\\/")
    return f'<script type="application/json" id="shop-data">{data}</script>'


def page(slug, title, desc, body, crumbs, schema_parts=(), faqs=(), noindex=False):
    return {"rel": slug + "index.html", "slug": slug, "title": title, "desc": desc, "body": body,
            "crumbs": list(crumbs), "schema_parts": list(schema_parts), "faqs": list(faqs),
            "noindex": noindex}


def shop_index(cat, h):
    sections = []
    for n, c in enumerate(cat["categories"]):
        cards = []
        for f in (f for f in cat["families"] if f["category"] == c["key"]):
            first = sku(f, f["options"][0])
            cards.append(f'''<div class="card shop-card">
        <h3><a href="/shop/{f["slug"]}/">{esc(f["name"])}</a></h3>
        <p>{esc(f["summary"])}</p>
        <p class="shop-from">From <strong>{money(from_price(f))}</strong> <span>{esc(f["unit"])}</span></p>
        <div class="btn-row">
          <a class="btn btn-primary btn-sm" href="/checkout/?add={esc(first)}&amp;qty=1">Order now</a>
          <a class="btn btn-ghost btn-sm" href="/shop/{f["slug"]}/">Details</a>
        </div>
      </div>''')
        band = " band-alt" if n % 2 else ""
        sections.append(f'''<section class="sec{band}" id="{c["key"]}">
  <div class="wrap">
    <div class="sec-head"><h2>{esc(c["name"])}</h2></div>
    <div class="grid g3">{"".join(cards)}</div>
  </div>
</section>''')
    body = (h["phero"]('<a href="/">Home</a> / Shop', "Shop",
                       "Order SEO services online.",
                       "Fixed prices in US dollars. Choose a service, pay by PayPal or bank transfer, "
                       "and we email you at every step. Work starts as soon as we confirm your payment.")
            + "\n".join(sections)
            + h["cta"]("Not sure what to order?",
                       "Run the free AI visibility check, or book a 15-minute call and we will suggest where to start.",
                       primary=("Run the free check", "/ai-visibility-audit/"),
                       secondary=("Book a call", "/contact/")))
    return page("shop/", "SEO Services Shop: Links, PR, Content" + BRAND,
                "Order link building, brand mentions, press releases, content, local SEO and audits online. "
                "Clear prices in US dollars. Pay by PayPal or bank transfer.",
                body, [("Home", ""), ("Shop", "shop/")])


def product_schema(f):
    url = f"https://svedsolution.com/shop/{f['slug']}/"
    prices = [o["price"] for o in f["options"]]
    data = {
        "@context": "https://schema.org", "@type": "Product", "name": f["name"],
        "description": f["summary"], "url": url,
        "brand": {"@type": "Brand", "name": "SVED Solution"},
        "offers": {
            "@type": "AggregateOffer", "priceCurrency": "USD",
            "lowPrice": str(min(prices)), "highPrice": str(max(prices)), "offerCount": len(prices),
            "offers": [{"@type": "Offer", "name": o["label"], "price": str(o["price"]),
                        "priceCurrency": "USD", "availability": "https://schema.org/InStock", "url": url}
                       for o in f["options"]],
        },
    }
    return json.dumps(data, ensure_ascii=False)


def product_page(cat, f, h):
    first = f["options"][0]
    unit = esc(f["unit"])
    if len(f["options"]) == 1:
        selector = f'<input type="hidden" name="add" value="{esc(sku(f, first))}">'
    else:
        opts = "".join(f'<option value="{esc(sku(f, o))}" data-price="{o["price"]}">'
                       f'{esc(o["label"])}: {money(o["price"])}</option>' for o in f["options"])
        selector = f'<label class="shop-field">Choose an option<select name="add" class="shop-option">{opts}</select></label>'
    buy = f'''<form class="card shop-buy" action="/checkout/" method="get" data-unit="{unit}" data-price="{first["price"]}">
      <h3>Order {esc(f["name"].lower())}</h3>
      {selector}
      <p class="shop-price">{money(first["price"])} <span>{unit}</span></p>
      <label class="shop-field">Quantity<input type="number" name="qty" value="1" min="1" max="{f["max_qty"]}" inputmode="numeric" class="shop-qty"></label>
      <p class="shop-total" aria-live="polite"></p>
      <button class="btn btn-primary" type="submit" style="width:100%;justify-content:center">Order now</button>
      <p class="faint" style="font-size:.8rem;margin-top:10px">Pay by PayPal or bank transfer at checkout. Prices in US dollars.</p>
    </form>'''
    included = "".join(f"<li>{esc(x)}</li>" for x in f["included"])
    rows = "".join(f'<tr><td>{esc(o["label"])}</td><td>{money(o["price"])}</td></tr>' for o in f["options"])
    faqs = [(esc(q), esc(a)) for q, a in f["faqs"]]
    crumbs_html = f'<a href="/">Home</a> / <a href="/shop/">Shop</a> / {esc(f["name"])}'
    body = f'''{h["phero"](crumbs_html, f'From {money(from_price(f))} {unit}', esc(f["name"]), esc(f["summary"]))}
<section class="sec">
  <div class="wrap">
    <div class="grid g2 shop-product">
      <div class="prose">
        <h2 style="margin-top:0">What you get</h2>
        <ul>{included}</ul>
        <h2>Prices</h2>
        <div class="tbl-wrap"><table><tr><th>Option</th><th>Price ({unit})</th></tr>{rows}</table></div>
        <h2>Delivery</h2>
        <p>{esc(f["delivery"])} from when we confirm your payment.</p>
        <h2>What we need from you</h2>
        <p>{esc(f["provide"])} You can add this at checkout.</p>
        <p><a href="{esc(f["related"])}">More about this service</a> &middot; <a href="/terms/#orders">Order terms and refunds</a></p>
      </div>
      <aside class="shop-aside">{buy}</aside>
    </div>
  </div>
</section>
{h["faq"](faqs)}
{SCRIPT_SHOP}'''
    low = money(from_price(f))
    first_sentence = f["summary"].split(". ")[0].rstrip(".")
    desc = clip_desc(f"{first_sentence}. From {low} {f['unit']}. Order online and pay by PayPal or bank transfer.")
    return page(f'shop/{f["slug"]}/', title_for(f'{f["name"]} from {low}'), desc, body,
                [("Home", ""), ("Shop", "shop/"), (f["name"], f'shop/{f["slug"]}/')],
                [product_schema(f)], f["faqs"])


def checkout_page(cat, h):
    body = f'''{h["phero"]('<a href="/">Home</a> / <a href="/shop/">Shop</a> / Checkout', "Checkout",
                          "Your order", "Check your services, add your details, then pay on the next step.")}
<section class="sec">
  <div class="wrap">
    <div id="shop-app" class="shop-checkout">
      <noscript><p class="card">Checkout needs JavaScript. Please turn it on, or email hello@svedsolution.com with the services you want.</p></noscript>
      <form id="checkout-form" class="shop-checkout-grid" novalidate>
        <div>
          <div class="card">
            <h2 class="shop-h">1. Your order</h2>
            <div class="tbl-wrap"><table class="basket"><thead><tr><th>Service</th><th>Qty</th><th>Price</th><th><span class="sr-only">Remove</span></th></tr></thead><tbody id="basket-rows"></tbody></table></div>
            <p id="basket-empty" class="faint" hidden>Your basket is empty. <a href="/shop/">Browse the shop</a>.</p>
            <label class="shop-field">Add another service<select id="add-sku"><option value="">Choose a service</option></select></label>
          </div>
          <div class="card" style="margin-top:20px">
            <h2 class="shop-h">2. Your details</h2>
            <label class="shop-field">Your name<input name="name" type="text" autocomplete="name" maxlength="120" required></label>
            <label class="shop-field">Email<input name="email" type="email" autocomplete="email" maxlength="200" required></label>
            <label class="shop-field">Company or project name (optional)<input name="company" type="text" autocomplete="organization" maxlength="160"></label>
            <label class="shop-field">Website (optional)<input name="website" type="text" inputmode="url" maxlength="300" placeholder="example.com"></label>
            <label class="shop-field">Country<select name="country" required><option value="">Choose your country</option><option value="UK">United Kingdom</option><option value="US">United States</option><option value="Other">Other</option></select></label>
            <label class="shop-field">Anything else we should know? (optional)<textarea name="notes" rows="3" maxlength="4000"></textarea></label>
          </div>
        </div>
        <aside class="card shop-summary">
          <h2 class="shop-h">Order total</h2>
          <div id="summary-lines"></div>
          <p class="shop-grand">Total <strong id="order-total">$0</strong></p>
          <label class="shop-check"><input type="checkbox" id="terms"> <span>I agree to the <a href="/terms/#orders" target="_blank" rel="noopener">order terms and refund policy</a>.</span></label>
          <input type="text" name="company_website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
          <button class="btn btn-primary btn-lg" type="submit" id="place-order" style="width:100%;justify-content:center">Place order</button>
          <p class="form-error" id="checkout-error" role="alert"></p>
          <p class="faint" style="font-size:.8rem">You pay on the next step, by PayPal or bank transfer. Prices in US dollars. No tax is added.</p>
        </aside>
      </form>
      <section id="pay-step" hidden></section>
    </div>
  </div>
</section>
{shop_data_script(cat)}
{SCRIPT_QR}
{SCRIPT_SHOP}'''
    return page("checkout/", "Checkout" + BRAND,
                "Check your order, add your details and pay by PayPal or bank transfer. Prices in US dollars.",
                body, [("Home", ""), ("Shop", "shop/"), ("Checkout", "checkout/")], noindex=True)


def received_page(h):
    body = f'''{h["phero"]('<a href="/">Home</a> / <a href="/shop/">Shop</a> / Order received', "Order received",
                          "Thank you for your order.", "You will receive an email shortly with the details.")}
<section class="sec">
  <div class="wrap wrap-narrow">
    <div id="order-received" class="card" aria-live="polite"><p>Loading your order&hellip;</p></div>
  </div>
</section>
{SCRIPT_SHOP}'''
    return page("order/received/", "Order received" + BRAND,
                "Your SVED Solution order is in process. You will receive an email shortly with the details.",
                body, [("Home", ""), ("Shop", "shop/"), ("Order received", "order/received/")], noindex=True)


def pay_page(h):
    body = f'''{h["phero"]('<a href="/">Home</a> / <a href="/shop/">Shop</a> / Pay', "Payment",
                          "Pay for your order", "Pay by PayPal or bank transfer, then enter your transaction ID or transfer reference.")}
<section class="sec">
  <div class="wrap">
    <div id="shop-pay-app" class="shop-checkout"><p id="pay-loading">Loading your order&hellip;</p><section id="pay-step" hidden></section></div>
  </div>
</section>
{SCRIPT_QR}
{SCRIPT_SHOP}'''
    return page("order/pay/", "Pay for your order" + BRAND,
                "Pay for your SVED Solution order by PayPal or bank transfer and enter your payment reference.",
                body, [("Home", ""), ("Shop", "shop/"), ("Pay", "order/pay/")], noindex=True)


def admin_page(h):
    body = f'''{h["phero"]('Orders', "Private", "Orders", "Check payments, then mark orders as paid, completed or cancelled. Customers are emailed automatically.")}
<section class="sec">
  <div class="wrap" id="orders-admin">
    <form id="admin-login" class="card" style="max-width:440px">
      <label class="shop-field">Admin password<input type="password" id="admin-token" autocomplete="current-password" required></label>
      <button class="btn btn-primary" type="submit">Open orders</button>
      <p class="form-error" role="alert"></p>
    </form>
    <div id="admin-orders" hidden>
      <div class="btn-row" style="margin-bottom:16px">
        <label class="shop-field" style="margin:0">Show <select id="admin-filter">
          <option value="">All orders</option><option value="awaiting_payment">Awaiting payment</option>
          <option value="payment_submitted">Payment ID submitted</option><option value="paid">Paid, in progress</option>
          <option value="completed">Completed</option><option value="cancelled">Cancelled</option></select></label>
        <button type="button" class="btn btn-ghost btn-sm" id="admin-refresh">Refresh</button>
        <button type="button" class="btn btn-ghost btn-sm" id="admin-logout">Sign out</button>
      </div>
      <p class="form-error" id="admin-error" role="alert"></p>
      <div id="admin-list"></div>
    </div>
  </div>
</section>
{SCRIPT_ADMIN}'''
    return page("orders-admin/", "Orders" + BRAND,
                "Private orders page for SVED Solution staff. Not for customers; there is nothing to see here.",
                body, [("Home", ""), ("Orders", "orders-admin/")], noindex=True)


def all_pages(cat, h):
    pages = [shop_index(cat, h)]
    pages += [product_page(cat, f, h) for f in cat["families"]]
    pages += [checkout_page(cat, h), received_page(h), pay_page(h), admin_page(h)]
    return pages
```

- [ ] **Step 4: Run the page tests to verify they pass**

Run: `python -m unittest discover -s tests/python -v`
Expected: all tests `ok` (catalogue and pages).

- [ ] **Step 5: Wire the shop into `build.py`**

1. Under the existing imports at the top of `build.py`, add:

```python
import shop_catalog
import shop_pages
```

2. Add these constants just above `def render(`:

```python
ROBOTS_INDEX = '<meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1">'
ROBOTS_NOINDEX = '<meta name="robots" content="noindex, nofollow">'
```

3. In `NAV`, replace
`  <a href="case-studies.html" data-nav="case-studies">Case Studies</a>`
with
```
  <a href="case-studies.html" data-nav="case-studies">Case Studies</a>
  <a href="/shop/" data-nav="shop">Shop</a>
```

4. In `FOOTER`, replace
`          <li><a href="case-studies.html">Case Studies</a></li>`
with
```
          <li><a href="case-studies.html">Case Studies</a></li>
          <li><a href="/shop/">Shop</a></li>
```

5. Change `def sitemap_page(posts):` to `def sitemap_page(posts, catalog):`, and inside its returned HTML, directly after the closing `</div>` of the `MAIN PAGES` card, add a Shop card:

```python
      <div class="card">
        <span class="card-num">SHOP</span>
        <ul class="sitemap-list">{links([("Shop", "/shop/")] + [(f["name"], f'/shop/{f["slug"]}/') for f in catalog["families"]])}</ul>
      </div>
```

6. In `build()`, directly after `posts = load_posts()`, add:

```python
    catalog = shop_catalog.load_catalog()
    if shop_catalog.write_js_module(catalog):
        print("functions/_lib/shop-catalog.js regenerated from data/shop-catalog.json - commit it")
```

7. In `build()`, change the sitemap page call from `sitemap_page(posts)` to `sitemap_page(posts, catalog)`.

8. In `build()`, directly before the `# Without a 404.html` comment, add:

```python
    # Shop: listing, product pages, checkout and order pages.
    shop_slugs = []
    for p in shop_pages.all_pages(catalog, dict(phero=phero, cta=cta, faq=faq)):
        schema = bundle(*p["schema_parts"], breadcrumb_schema(p["crumbs"]), faq_schema(p["faqs"]))
        html = render(p["title"], p["desc"], p["slug"], p["body"], schema=schema)
        if p["noindex"]:
            assert html.count(ROBOTS_INDEX) == 1, p["slug"]
            html = html.replace(ROBOTS_INDEX, ROBOTS_NOINDEX)
        else:
            shop_slugs.append(p["slug"])
        written.append((p["rel"], write(p["rel"], html)))
```

9. In the sitemap section of `build()`, directly after the `for i in INDUSTRIES:` add-loop, add:

```python
    for slug in shop_slugs:
        add(f"https://svedsolution.com/{slug}", "0.9" if slug == "shop/" else "0.8",
            "weekly" if slug == "shop/" else "monthly")
```

10. Add a section to the end of `TERMS_SECTIONS` (after the `("contact", 14, ...)` entry, before the closing `]`):

```python
 ("orders", 15, "Shop orders, delivery and refunds",
  "<p>These terms apply to services bought through the <a href=\"/shop/\">shop</a>. Prices are in US dollars and no tax is added. Work starts when we confirm your payment, and the delivery time on each product page is an estimate in working days from that point.</p>"
  "<ul>"
  "<li><strong>Before work starts:</strong> cancel for a full refund.</li>"
  "<li><strong>After work starts:</strong> you are refunded for any item we do not deliver.</li>"
  "<li><strong>Link quality:</strong> if a link we place is on a site below the DR or DA you ordered on the day the link goes live, you get your money back for that link.</li>"
  "<li><strong>Removed links:</strong> if a link we placed is removed, we replace it free of charge for as long as the site exists.</li>"
  "<li><strong>Written content:</strong> one round of edits is included.</li>"
  "</ul>"
  "<p>Refunds go back by the method you paid with. We do not promise rankings, traffic or mentions in AI answers; see section 6. To cancel or ask for a refund, email <a href=\"mailto:hello@svedsolution.com\">hello@svedsolution.com</a> with your order number.</p>"),
```

11. In `PRIVACY_SECTIONS`, replace
`"<p><strong>When you submit a form.</strong> Your name, email address, website, phone number if you give it, and whatever you write in the message field. Nothing more.</p>"`
with that same string followed by
`"<p><strong>When you place an order.</strong> Your name, email address, company or project name, website, country, the services you order with any instructions, and the PayPal transaction ID or bank transfer reference you give us. We never see your card details or bank login.</p>"`
and replace
`Analytics follows Google's retention setting.</p>"`
with
`Analytics follows Google's retention setting. Order records are kept for as long as accounting law requires.</p>"`

12. Change `LEGAL_UPDATED = "17 November 2026"` to `LEGAL_UPDATED = "14 December 2026"`.

- [ ] **Step 6: Add Shop to the v2 menus and robots.txt**

In both `site-v2/index.html` and `site-v2/case-studies/index.html`:
- replace `<li><a class="m-link-2" href="/case-studies/">Case studies</a></li>` with
  `<li><a class="m-link-2" href="/case-studies/">Case studies</a></li><li><a class="m-link-2" href="/shop/">Shop</a></li>`
- replace `<li><a href="/case-studies/">Case studies<span class="m-dot" aria-hidden="true"></span></a></li>` with
  `<li><a href="/case-studies/">Case studies<span class="m-dot" aria-hidden="true"></span></a></li><li><a href="/shop/">Shop<span class="m-dot" aria-hidden="true"></span></a></li>`

Each string occurs exactly once per file; check with `grep -c` before (1) and after (`href="/shop/"` count 2 per file).

In `static/robots.txt`, replace the first `Disallow: /api/` (under `User-agent: *`) with:
```
Disallow: /api/
Disallow: /checkout/
Disallow: /order/
Disallow: /orders-admin/
```

- [ ] **Step 7: Build and check the output**

Run: `python build.py`
Expected: ends with the summary line and no `SystemExit` from `verify_canonicals`.

Run:
```bash
python - <<'EOF'
import io, os
d = "dist"
need = ["shop/index.html", "checkout/index.html", "order/received/index.html", "order/pay/index.html", "orders-admin/index.html"]
need += [f"shop/{s}/index.html" for s in ("guest-posts", "seo-consulting-hour", "ai-visibility-audit-report")]
for p in need:
    assert os.path.isfile(os.path.join(d, p)), p
def read(p): return io.open(os.path.join(d, p), encoding="utf-8").read()
assert 'content="noindex, nofollow"' in read("checkout/index.html")
assert 'content="noindex, nofollow"' not in read("shop/guest-posts/index.html")
assert 'href="/shop/"' in read("index.html") and 'href="/shop/"' in read("about/index.html")
sm = read("sitemap.xml")
assert sm.count("/shop/") == 23 and "/checkout/" not in sm
assert 'id="orders"' in read("terms/index.html")
print("build output ok")
EOF
```
Expected: `build output ok`

- [ ] **Step 8: Commit**

```bash
git add shop_pages.py build.py site-v2/index.html site-v2/case-studies/index.html static/robots.txt tests/python/test_shop_pages.py
git commit -m "Shop: shop, product, checkout and order pages; menus, sitemap, terms and privacy

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
(With the author identity flags from Global Constraints.)

---

### Task 7: Customer-facing browser code

**Files:**
- Create: `assets/vendor/qrcode.js` (downloaded, unmodified; download only with the owner's go-ahead)
- Create: `assets/shop.js`
- Modify: `assets/style.css` (append shop styles)
- Test: `tests/e2e/test_shop_flow.py`

**Interfaces:**
- Consumes: DOM contract from Task 6, HTTP contract from Task 4, global `qrcode(typeNumber, ecLevel)` from qrcode-generator (`addData`, `make`, `createDataURL(cellSize, margin)`).
- Produces: browser storage key `sved_basket_v1` (array of `{sku, qty, target, instructions}`); GTM event `{event:'order_placed', order_id, value, currency:'USD'}`. `tests/e2e/test_shop_flow.py` exports `BASE`, `DIST`, `check`, `serve` for Task 8.

- [ ] **Step 1: Write the failing browser test**

`tests/e2e/test_shop_flow.py`:

```python
"""Browser test of the shop with the order API mocked.

Run after `python build.py`:  python tests/e2e/test_shop_flow.py
"""
import json
import os
import re
import subprocess
import sys
import time
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DIST = os.path.join(ROOT, "dist")
PORT = 8794
BASE = f"http://127.0.0.1:{PORT}"
KEY = "k" * 32
ORDER = {"ok": True, "id": "SVD-1001", "key": KEY, "total": 537,
         "payLink": "https://paypal.me/SNVSolution/537USD",
         "bank": {"region": "US", "lines": ["Account holder: TEST HOLDER", "Method: ACH"]}}
SUMMARY = {"ok": True, "bank": None, "order": {
    "id": "SVD-1001", "status": "payment_submitted", "statusLabel": "Payment ID submitted",
    "created": "2026-12-14T10:00:00Z", "name": "Asha", "country": "US", "total": 537,
    "lines": [{"name": "Guest posts", "option": "DR50+", "qty": 2, "unit": 229, "subtotal": 458},
              {"name": "Blog posts", "option": "Standard", "qty": 1, "unit": 79, "subtotal": 79}],
    "payLink": ORDER["payLink"], "payMethod": "bank", "txnSubmitted": True, "expected": ""}}


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)
    print("ok  ", msg)


def serve():
    proc = subprocess.Popen([sys.executable, "-m", "http.server", str(PORT), "--bind", "127.0.0.1",
                             "--directory", DIST], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(100):
        try:
            urllib.request.urlopen(BASE + "/shop/", timeout=1)
            return proc
        except Exception:
            time.sleep(0.1)
    proc.kill()
    raise SystemExit("local server did not start")


def flow(browser, width, height, label):
    page = browser.new_page(viewport={"width": width, "height": height})
    errors, sent = [], {}
    page.on("pageerror", lambda e: errors.append(str(e)))

    def on_order(route):
        if route.request.method == "POST":
            sent["order"] = json.loads(route.request.post_data)
            route.fulfill(status=200, content_type="application/json", body=json.dumps(ORDER))
        else:
            route.fulfill(status=200, content_type="application/json", body=json.dumps(SUMMARY))

    def on_pay(route):
        sent["pay"] = json.loads(route.request.post_data)
        route.fulfill(status=200, content_type="application/json", body='{"ok":true,"status":"payment_submitted"}')

    page.route(re.compile(r".*/api/order(\?.*)?$"), on_order)
    page.route(re.compile(r".*/api/order/pay$"), on_pay)

    page.goto(BASE + "/shop/guest-posts/")
    page.evaluate("localStorage.clear()")
    page.select_option(".shop-option", "guest-posts:dr50")
    page.fill(".shop-qty", "2")
    check("$229" in page.inner_text(".shop-price"), f"[{label}] price follows the option")
    check("2 × $229 = $458" in page.inner_text(".shop-total"), f"[{label}] product page shows the line total")

    page.click(".shop-buy button[type=submit]")
    page.wait_for_selector("#basket-rows tr")
    check(page.url.endswith("/checkout/"), f"[{label}] add-to-basket parameters are cleaned from the URL")
    rows = page.inner_text("#basket-rows")
    check("Guest posts" in rows and "$458" in rows, f"[{label}] basket has the chosen option and quantity")

    page.select_option("#add-sku", "blog-posts:standard")
    check(page.inner_text("#order-total") == "$537", f"[{label}] total updates when a service is added")

    page.click("#place-order")
    check("name" in page.inner_text("#checkout-error").lower(), f"[{label}] missing name is reported")
    check("order" not in sent, f"[{label}] nothing is sent while the form is invalid")

    page.fill("input[name=name]", "Asha")
    page.fill("input[name=email]", "asha@example.com")
    page.select_option("select[name=country]", "US")
    page.locator(".line-target").first.fill("https://acme.example/page")
    page.click("#place-order")
    check("terms" in page.inner_text("#checkout-error").lower(), f"[{label}] unticked terms are reported")
    page.check("#terms")
    page.click("#place-order")
    page.wait_for_selector("#pay-step:not([hidden])")

    check(sent["order"]["lines"][0] == {"sku": "guest-posts:dr50", "qty": 2,
                                         "target": "https://acme.example/page", "instructions": ""},
          f"[{label}] the order sends services and quantities, never prices")
    check(sent["order"]["terms"] is True and sent["order"]["country"] == "US", f"[{label}] details are sent")
    check(page.get_attribute("#pay-step a.pay-paypal", "href") == ORDER["payLink"], f"[{label}] PayPal button has the amount")
    check(page.locator("#pay-qr img").count() == 1, f"[{label}] QR code is drawn")
    check("SVD-1001" in page.inner_text("#pay-step"), f"[{label}] order number shown")
    page.click("[data-tab=bank]")
    check("TEST HOLDER" in page.inner_text("#pay-bank"), f"[{label}] bank details shown on the bank tab")
    check(page.evaluate("localStorage.getItem('sved_basket_v1')") == "[]", f"[{label}] basket emptied after ordering")

    page.fill("#pay-form input[name=txn]", "abc123xyz")
    page.click("#pay-form button[type=submit]")
    page.wait_for_url(re.compile(r".*/order/received/\?id=SVD-1001&k=k+$"))
    check(sent["pay"] == {"id": "SVD-1001", "k": KEY, "method": "bank", "txnId": "abc123xyz"},
          f"[{label}] payment reference sent with the method")
    page.wait_for_selector("#order-received h2")
    text = page.inner_text("#order-received")
    check("in process" in text and "SVD-1001" in text and "$537" in text, f"[{label}] received page shows the order")
    check(not page.evaluate("document.documentElement.scrollWidth > innerWidth + 1"), f"[{label}] no sideways scroll")
    check(not errors, f"[{label}] no script errors {errors}")
    page.close()


def main():
    assert os.path.isfile(os.path.join(DIST, "shop", "index.html")), "run python build.py first"
    proc = serve()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            flow(browser, 1440, 900, "desktop")
            flow(browser, 390, 844, "phone")
            browser.close()
    finally:
        proc.kill()
    print("shop flow passed")


if __name__ == "__main__":
    main()
```

- [ ] **Step 2: Run test to verify it fails**

Run: `python build.py >/dev/null && python tests/e2e/test_shop_flow.py`
Expected: FAIL at `price follows the option` or the product-total check (no `assets/shop.js` yet).

- [ ] **Step 3: Add the QR library (owner go-ahead required)**

Run:
```bash
mkdir -p assets/vendor
curl -fsSL https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.js -o assets/vendor/qrcode.js
head -c 600 assets/vendor/qrcode.js
grep -c "createDataURL" assets/vendor/qrcode.js
```
Expected: the header names Kazuhiko Arase and the MIT licence; the grep count is at least 1. Read the whole file once before committing it. Do not edit it.

- [ ] **Step 4: Write the browser code**

`assets/shop.js`:

```js
/* SVED Solution shop: product totals, basket, checkout, payment and order pages.
   Prices shown here are for display; the server prices every order itself. */
(function () {
  'use strict';

  var KEY = 'sved_basket_v1';
  var dataEl = document.getElementById('shop-data');
  var DATA = dataEl ? JSON.parse(dataEl.textContent) : null;
  var memory = [];

  function money(n) { return '$' + Number(n).toLocaleString('en-US'); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function clampQty(q, max) { q = parseInt(q, 10); if (!(q >= 1)) q = 1; return Math.min(q, max || 50); }
  function readBasket() {
    try { var b = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(b) ? b : []; }
    catch (e) { return memory.slice(); }
  }
  function writeBasket(b) { memory = b.slice(); try { localStorage.setItem(KEY, JSON.stringify(b)); } catch (e) { /* private mode */ } }
  function addToBasket(basket, sku, qty) {
    var item = DATA && DATA.items[sku];
    if (!item) return basket;
    var found = basket.filter(function (l) { return l.sku === sku; })[0];
    if (found) found.qty = clampQty(found.qty + qty, item.max);
    else basket.push({ sku: sku, qty: clampQty(qty, item.max), target: '', instructions: '' });
    return basket;
  }
  function postJSON(url, body) {
    return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (!r.ok || !j.ok) throw new Error(j.error || 'Something went wrong. Please try again or email hello@svedsolution.com.');
          return j;
        });
      });
  }
  function getJSON(url) {
    return fetch(url).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok || !j.ok) throw new Error(j.error || 'Not found');
        return j;
      });
    });
  }

  /* ---------- Product page ---------- */
  function initProduct(form) {
    var sel = form.querySelector('.shop-option');
    var qty = form.querySelector('.shop-qty');
    var price = form.querySelector('.shop-price');
    var total = form.querySelector('.shop-total');
    var unit = form.getAttribute('data-unit');
    function update() {
      var p = sel ? Number(sel.options[sel.selectedIndex].getAttribute('data-price')) : Number(form.getAttribute('data-price'));
      var q = clampQty(qty.value, Number(qty.max));
      price.innerHTML = esc(money(p)) + ' <span>' + esc(unit) + '</span>';
      total.textContent = q > 1 ? q + ' × ' + money(p) + ' = ' + money(p * q) : '';
    }
    if (sel) sel.addEventListener('change', update);
    qty.addEventListener('input', update);
    update();
  }

  /* ---------- Payment step (checkout and /order/pay/) ---------- */
  function showPay(host, o) {
    var step = host.querySelector('#pay-step');
    var bank = o.bank ? '<div class="pay-panel" id="pay-bank" hidden>'
      + '<h3>Bank transfer (' + esc(o.bank.region) + ')</h3><dl class="bank-lines">'
      + o.bank.lines.map(function (l) {
        var i = l.indexOf(':');
        return i > 0 ? '<div><dt>' + esc(l.slice(0, i)) + '</dt><dd>' + esc(l.slice(i + 1).trim()) + '</dd></div>'
          : '<div><dd>' + esc(l) + '</dd></div>';
      }).join('')
      + '</dl><p>Amount: <strong>' + money(o.total) + ' USD</strong>. Payment reference: <strong>' + esc(o.id) + '</strong>.</p></div>' : '';
    step.innerHTML = '<div class="card pay-card">'
      + '<p class="eyebrow">Order ' + esc(o.id) + '</p><h2>Pay ' + money(o.total) + '</h2>'
      + (o.bank ? '<div class="pay-tabs" role="tablist">'
        + '<button type="button" role="tab" aria-selected="true" data-tab="paypal">PayPal</button>'
        + '<button type="button" role="tab" aria-selected="false" data-tab="bank">Bank transfer</button></div>' : '')
      + '<div class="pay-panel" id="pay-paypal">'
      + '<a class="btn btn-primary btn-lg pay-paypal" href="' + esc(o.payLink) + '" target="_blank" rel="noopener">Pay ' + money(o.total) + ' with PayPal</a>'
      + '<p>Or scan with your phone:</p><div class="pay-qr" id="pay-qr"></div>'
      + '<p class="faint">Please write <strong>' + esc(o.id) + '</strong> in the PayPal note so we can match your payment.</p></div>'
      + bank
      + '<form id="pay-form" class="pay-confirm" novalidate>'
      + '<label class="shop-field">Transaction ID or transfer reference<input name="txn" required maxlength="40" autocomplete="off" placeholder="For example 5TY05013RG002845M"></label>'
      + '<button class="btn btn-primary" type="submit">Confirm payment</button><p class="form-error" role="alert"></p>'
      + '<p class="faint">Paying later? We have emailed you a link back to this step.</p></form></div>';
    step.hidden = false;

    if (window.qrcode) {
      try {
        var qr = window.qrcode(0, 'M'); qr.addData(o.payLink); qr.make();
        var img = new Image(); img.src = qr.createDataURL(5, 2); img.alt = 'QR code for ' + o.payLink;
        img.width = 200; img.height = 200;
        step.querySelector('#pay-qr').appendChild(img);
      } catch (e) { /* the button still works */ }
    }

    var method = 'paypal';
    Array.prototype.forEach.call(step.querySelectorAll('[data-tab]'), function (tab) {
      tab.addEventListener('click', function () {
        method = tab.getAttribute('data-tab');
        Array.prototype.forEach.call(step.querySelectorAll('[data-tab]'), function (t) {
          t.setAttribute('aria-selected', String(t === tab));
        });
        step.querySelector('#pay-paypal').hidden = method !== 'paypal';
        var b = step.querySelector('#pay-bank'); if (b) b.hidden = method !== 'bank';
      });
    });

    var form = step.querySelector('#pay-form');
    var err = form.querySelector('.form-error');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var txn = form.elements.txn.value.trim();
      if (txn.replace(/\s+/g, '').length < 6) { err.textContent = 'Please enter the transaction ID or transfer reference.'; return; }
      var btn = form.querySelector('button'); btn.disabled = true; err.textContent = '';
      postJSON('/api/order/pay', { id: o.id, k: o.key, method: method, txnId: txn })
        .then(function () {
          location.href = '/order/received/?id=' + encodeURIComponent(o.id) + '&k=' + encodeURIComponent(o.key);
        })
        .catch(function (x) { err.textContent = x.message; btn.disabled = false; });
    });
    window.scrollTo(0, Math.max(0, step.getBoundingClientRect().top + window.pageYOffset - 90));
  }

  /* ---------- Checkout ---------- */
  function initCheckout(app) {
    var basket = readBasket();
    var params = new URLSearchParams(location.search);
    if (params.get('add')) {
      basket = addToBasket(basket, params.get('add'), clampQty(params.get('qty') || 1));
      writeBasket(basket);
      history.replaceState(null, '', location.pathname);
    }
    var form = app.querySelector('#checkout-form');
    var rows = app.querySelector('#basket-rows');
    var empty = app.querySelector('#basket-empty');
    var summary = app.querySelector('#summary-lines');
    var totalEl = app.querySelector('#order-total');
    var err = app.querySelector('#checkout-error');
    var btn = app.querySelector('#place-order');
    var addSel = app.querySelector('#add-sku');

    DATA.categories.forEach(function (c) {
      var g = document.createElement('optgroup'); g.label = c.name;
      DATA.order.forEach(function (sku) {
        var it = DATA.items[sku];
        if (it.category !== c.key) return;
        var o = document.createElement('option'); o.value = sku;
        o.textContent = it.family + ': ' + it.option + ' (' + money(it.price) + ')';
        g.appendChild(o);
      });
      addSel.appendChild(g);
    });

    function lineTotal(l) { return DATA.items[l.sku].price * l.qty; }
    function totals() {
      var t = basket.reduce(function (s, l) { return s + lineTotal(l); }, 0);
      totalEl.textContent = money(t);
      summary.innerHTML = basket.map(function (l) {
        var it = DATA.items[l.sku];
        return '<div class="crow"><span class="lbl">' + l.qty + ' × ' + esc(it.family) + '</span><span class="val">' + money(lineTotal(l)) + '</span></div>';
      }).join('');
      btn.disabled = basket.length === 0;
    }
    function render() {
      basket = basket.filter(function (l) { return DATA.items[l.sku]; });
      rows.innerHTML = basket.map(function (l, i) {
        var it = DATA.items[l.sku];
        return '<tr data-i="' + i + '"><td><strong>' + esc(it.family) + '</strong><br>'
          + '<span class="faint">' + esc(it.option) + ' · ' + money(it.price) + ' ' + esc(it.unit) + '</span>'
          + '<input class="line-target" type="text" placeholder="Target page URL (optional)" maxlength="500" value="' + esc(l.target) + '" aria-label="Target page for ' + esc(it.family) + '">'
          + '<textarea class="line-notes" rows="2" placeholder="Instructions, such as anchor text (optional)" maxlength="2000" aria-label="Instructions for ' + esc(it.family) + '">' + esc(l.instructions) + '</textarea></td>'
          + '<td><input class="line-qty" type="number" min="1" max="' + it.max + '" value="' + l.qty + '" aria-label="Quantity of ' + esc(it.family) + '"></td>'
          + '<td class="line-sub">' + money(lineTotal(l)) + '</td>'
          + '<td><button type="button" class="line-remove" aria-label="Remove ' + esc(it.family) + '">&times;</button></td></tr>';
      }).join('');
      empty.hidden = basket.length > 0;
      writeBasket(basket);
      totals();
    }
    function rowIndex(el) { var tr = el.closest('tr'); return tr ? Number(tr.getAttribute('data-i')) : -1; }

    rows.addEventListener('input', function (e) {
      var i = rowIndex(e.target); if (i < 0) return;
      var l = basket[i];
      if (e.target.classList.contains('line-qty')) {
        l.qty = clampQty(e.target.value, DATA.items[l.sku].max);
        e.target.closest('tr').querySelector('.line-sub').textContent = money(lineTotal(l));
        totals();
      } else if (e.target.classList.contains('line-target')) {
        l.target = e.target.value;
      } else if (e.target.classList.contains('line-notes')) {
        l.instructions = e.target.value;
      }
      writeBasket(basket);
    });
    rows.addEventListener('click', function (e) {
      if (!e.target.classList.contains('line-remove')) return;
      basket.splice(rowIndex(e.target), 1);
      render();
    });
    addSel.addEventListener('change', function () {
      if (!addSel.value) return;
      basket = addToBasket(basket, addSel.value, 1);
      addSel.value = '';
      render();
    });

    form.addEventListener('submit', function (e) {
      e.preventDefault();
      err.textContent = '';
      var f = form.elements;
      var payload = {
        lines: basket.map(function (l) { return { sku: l.sku, qty: l.qty, target: l.target, instructions: l.instructions }; }),
        name: f.name.value.trim(), email: f.email.value.trim(), company: f.company.value.trim(),
        website: f.website.value.trim(), country: f.country.value, notes: f.notes.value.trim(),
        terms: app.querySelector('#terms').checked, company_website: f.company_website.value
      };
      var problem = !payload.lines.length ? 'Your basket is empty.'
        : !payload.name ? 'Please enter your name.'
          : !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(payload.email) ? 'Please enter a valid email address.'
            : !payload.country ? 'Please choose your country.'
              : !payload.terms ? 'Please accept the order terms.' : '';
      if (problem) { err.textContent = problem; return; }
      btn.disabled = true; btn.textContent = 'Placing order…';
      postJSON('/api/order', payload)
        .then(function (j) {
          basket = []; writeBasket(basket);
          (window.dataLayer = window.dataLayer || []).push({ event: 'order_placed', order_id: j.id, value: j.total, currency: 'USD' });
          form.hidden = true;
          showPay(app, { id: j.id, key: j.key, total: j.total, payLink: j.payLink, bank: j.bank });
        })
        .catch(function (x) { err.textContent = x.message; btn.disabled = false; btn.textContent = 'Place order'; });
    });

    render();
  }

  /* ---------- Order received ---------- */
  function initReceived(el) {
    var p = new URLSearchParams(location.search);
    var id = p.get('id') || '', k = p.get('k') || '';
    getJSON('/api/order?id=' + encodeURIComponent(id) + '&k=' + encodeURIComponent(k))
      .then(function (j) {
        var o = j.order;
        var lines = o.lines.map(function (l) {
          return '<div class="crow"><span class="lbl">' + l.qty + ' × ' + esc(l.name) + ' (' + esc(l.option) + ')</span><span class="val">' + money(l.subtotal) + '</span></div>';
        }).join('');
        var next = o.status === 'awaiting_payment'
          ? '<p><a class="btn btn-primary" href="/order/pay/?id=' + encodeURIComponent(o.id) + '&k=' + encodeURIComponent(k) + '">Pay now</a></p>'
          : '<p>We will check your payment and email you when work starts.</p>';
        el.innerHTML = '<p class="eyebrow">Order ' + esc(o.id) + '</p>'
          + '<h2>Your order is in process.</h2>'
          + '<p>You will receive an email shortly. Status: <strong>' + esc(o.statusLabel) + '</strong>.</p>'
          + lines + '<p class="shop-grand">Total <strong>' + money(o.total) + '</strong></p>' + next
          + '<p class="faint">Questions? Email <a href="mailto:hello@svedsolution.com">hello@svedsolution.com</a> with your order number.</p>';
      })
      .catch(function () {
        el.innerHTML = '<h2>We couldn’t find that order.</h2><p>Check the link in your email, or contact <a href="mailto:hello@svedsolution.com">hello@svedsolution.com</a>.</p>';
      });
  }

  /* ---------- Pay later (/order/pay/) ---------- */
  function initPayLater(app) {
    var p = new URLSearchParams(location.search);
    var id = p.get('id') || '', k = p.get('k') || '';
    var loading = app.querySelector('#pay-loading');
    getJSON('/api/order?id=' + encodeURIComponent(id) + '&k=' + encodeURIComponent(k))
      .then(function (j) {
        var o = j.order;
        if (o.status !== 'awaiting_payment' && o.status !== 'payment_submitted') {
          location.href = '/order/received/?id=' + encodeURIComponent(o.id) + '&k=' + encodeURIComponent(k);
          return;
        }
        loading.hidden = true;
        showPay(app, { id: o.id, key: k, total: o.total, payLink: o.payLink, bank: j.bank });
      })
      .catch(function () {
        loading.innerHTML = 'We couldn’t find that order. Check the link in your email, or contact <a href="mailto:hello@svedsolution.com">hello@svedsolution.com</a>.';
      });
  }

  var buy = document.querySelector('form.shop-buy');
  if (buy) initProduct(buy);
  var app = document.getElementById('shop-app');
  if (app && DATA) initCheckout(app);
  var received = document.getElementById('order-received');
  if (received) initReceived(received);
  var later = document.getElementById('shop-pay-app');
  if (later) initPayLater(later);
})();
```

- [ ] **Step 5: Append the shop styles**

Append to the end of `assets/style.css`:

```css
/* ---------- Shop ---------- */
.shop-card h3 a{ color:inherit; text-decoration:none; }
.shop-from{ margin:14px 0 16px; font-size:.95rem; }
.shop-from strong{ font-size:1.3rem; }
.shop-from span, .shop-price span{ color:var(--text-faint); font-size:.85rem; font-weight:400; }
.shop-product{ gap:48px; align-items:start; }
.shop-aside, .shop-summary{ position:sticky; top:96px; }
.shop-price{ font-size:2rem; font-weight:700; margin:12px 0; }
.shop-field{ display:block; margin:12px 0; font-size:.85rem; font-weight:600; }
.shop-field input, .shop-field select, .shop-field textarea{ display:block; width:100%; margin-top:6px; }
.shop-total{ min-height:1.3em; font-size:.9rem; color:var(--text-faint); }
.shop-checkout-grid{ display:grid; gap:28px; align-items:start; grid-template-columns:minmax(0,1.6fr) minmax(0,1fr); }
.shop-h{ font-size:1.2rem; margin-bottom:14px; }
.basket td{ vertical-align:top; }
.basket .line-target, .basket .line-notes{ display:block; width:100%; margin-top:8px; font-size:.85rem; }
.basket .line-qty{ width:72px; }
.line-remove{ background:none; border:0; font-size:1.4rem; line-height:1; cursor:pointer; color:var(--text-faint); }
.shop-grand{ display:flex; justify-content:space-between; font-size:1.1rem; padding-top:12px; border-top:1px solid var(--line); margin-top:12px; }
.shop-check{ display:flex; gap:10px; align-items:flex-start; font-size:.88rem; margin:16px 0; }
.shop-check input{ margin-top:3px; }
.form-error{ color:#B42318; font-size:.88rem; min-height:1em; margin-top:10px; }
.hp{ position:absolute; left:-9999px; }
.sr-only{ position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); }
.pay-card{ max-width:680px; margin:0 auto; }
.pay-tabs{ display:flex; gap:8px; margin:16px 0; }
.pay-tabs button{ padding:9px 16px; border-radius:999px; border:1px solid var(--line); background:transparent; cursor:pointer; font:inherit; }
.pay-tabs button[aria-selected="true"]{ background:var(--accent,#00FFB2); border-color:var(--accent,#00FFB2); color:#0B1219; }
.pay-qr img{ display:block; width:200px; height:200px; image-rendering:pixelated; background:#fff; padding:8px; border-radius:8px; }
.bank-lines div{ display:flex; gap:12px; padding:6px 0; border-bottom:1px dashed var(--line); }
.bank-lines dt{ min-width:150px; color:var(--text-faint); }
.bank-lines dd{ margin:0; font-family:var(--font-mono,monospace); word-break:break-all; }
.pay-confirm{ margin-top:24px; padding-top:20px; border-top:1px solid var(--line); }
.order-badge{ display:inline-block; padding:3px 10px; border-radius:999px; font-size:.75rem; font-weight:600; background:#EEF2F6; color:#0B1219; }
.order-badge.payment_submitted{ background:#FEF0C7; }
.order-badge.paid{ background:#D1FADF; }
.order-badge.completed{ background:#D1E9FF; }
.order-badge.cancelled{ background:#FEE4E2; }
.admin-table td{ vertical-align:top; font-size:.86rem; }
.admin-dup{ color:#B42318; font-weight:600; }
.shop-checkout [hidden], #orders-admin [hidden]{ display:none !important; }
@media (max-width:900px){
  .shop-checkout-grid{ grid-template-columns:1fr; }
  .shop-aside, .shop-summary{ position:static; }
  .bank-lines div{ flex-direction:column; gap:2px; }
}
```

- [ ] **Step 6: Run the browser test to verify it passes**

Run: `python build.py >/dev/null && python tests/e2e/test_shop_flow.py`
Expected: every line starts with `ok`, ending `shop flow passed`.

- [ ] **Step 7: Commit**

```bash
git add assets/shop.js assets/vendor/qrcode.js assets/style.css tests/e2e/test_shop_flow.py
git commit -m "Shop: basket, checkout, payment step and order pages in the browser

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
(With the author identity flags from Global Constraints.)

---

### Task 8: Orders admin page

**Files:**
- Create: `assets/shop-admin.js`
- Test: `tests/e2e/test_orders_admin.py`

**Interfaces:**
- Consumes: admin DOM contract (Task 6), admin HTTP contract (Task 5), CSS classes `.order-badge`, `.admin-table`, `.admin-dup` (Task 7), `BASE`, `DIST`, `check`, `serve` from `tests/e2e/test_shop_flow.py`.
- Produces: browser storage key `sved_admin_token` (sessionStorage only); `window.__lastAdminAction = "<id>:<status>"` after each successful change (used by the test).

- [ ] **Step 1: Write the failing browser test**

`tests/e2e/test_orders_admin.py`:

```python
"""Browser test of the private orders page with the admin API mocked.

Run after `python build.py`:  python tests/e2e/test_orders_admin.py
"""
import json
import os
import re
import sys

from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_shop_flow import BASE, DIST, check, serve  # noqa: E402

CUSTOMER = {"name": "Ben", "email": "ben@example.com", "company": "", "website": "b.example", "country": "UK", "notes": ""}
LINE = {"sku": "guest-posts:dr30", "name": "Guest posts", "option": "DR30+", "qty": 1, "unit": 99, "subtotal": 99,
        "target": "https://b.example/x", "instructions": "anchor: b", "delivery_days": 14}
ORDERS = {"ok": True, "duplicates": {"DUP123456": 2}, "orders": [
    {"id": "SVD-1002", "status": "payment_submitted", "created": "2026-12-14T11:00:00Z", "customer": CUSTOMER,
     "lines": [LINE], "total": 99, "payMethod": "paypal", "txnId": "DUP123456", "expected": "", "history": []},
    {"id": "SVD-1001", "status": "paid", "created": "2026-12-14T10:00:00Z", "customer": CUSTOMER,
     "lines": [LINE], "total": 99, "payMethod": "bank", "txnId": "DUP123456", "expected": "2027-01-05", "history": []}]}


def main():
    assert os.path.isfile(os.path.join(DIST, "orders-admin", "index.html")), "run python build.py first"
    proc = serve()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            page = browser.new_page(viewport={"width": 1440, "height": 900})
            errors, posted = [], []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("dialog", lambda d: d.accept())

            def on_list(route):
                if route.request.headers.get("authorization") != "Bearer good":
                    route.fulfill(status=401, content_type="application/json", body='{"error":"Unauthorised."}')
                else:
                    route.fulfill(status=200, content_type="application/json", body=json.dumps(ORDERS))

            def on_status(route):
                posted.append(json.loads(route.request.post_data))
                route.fulfill(status=200, content_type="application/json", body='{"ok":true,"emailed":true}')

            page.route(re.compile(r".*/api/orders(\?.*)?$"), on_list)
            page.route(re.compile(r".*/api/orders/status$"), on_status)
            page.goto(BASE + "/orders-admin/")
            check('content="noindex, nofollow"' in page.content(), "admin page is noindex")

            page.fill("#admin-token", "bad")
            page.click("#admin-login button")
            page.wait_for_function("document.querySelector('#admin-login .form-error').textContent.length > 0")
            check("Unauthorised" in page.inner_text("#admin-login .form-error"), "wrong password is refused")

            page.fill("#admin-token", "good")
            page.click("#admin-login button")
            page.wait_for_selector("#admin-list tr[data-id]")
            check(page.locator("#admin-list tr[data-id]").count() == 2, "both orders listed")
            check(page.locator(".admin-dup").count() == 2, "duplicate transaction IDs are flagged")
            row = page.locator('tr[data-id="SVD-1002"]')
            check("https://b.example/x" in row.inner_text(), "line target shown")
            check(row.locator("button[data-status=completed]").count() == 0, "no Completed button before payment")

            row.locator("textarea").fill("PayPal checked")
            row.locator("button[data-status=paid]").click()
            page.wait_for_function("window.__lastAdminAction === 'SVD-1002:paid'")
            check(posted[-1] == {"id": "SVD-1002", "status": "paid", "note": "PayPal checked"}, "status change sent with note")

            page.locator('tr[data-id="SVD-1001"] button[data-status=cancelled]').click()
            page.wait_for_function("window.__lastAdminAction === 'SVD-1001:cancelled'")
            check(posted[-1]["status"] == "cancelled", "cancel asks for confirmation, then sends")

            page.click("#admin-logout")
            check(page.is_visible("#admin-login") and not page.is_visible("#admin-orders"), "sign out hides orders")
            check(not errors, f"no script errors {errors}")
            browser.close()
    finally:
        proc.kill()
    print("orders admin passed")


if __name__ == "__main__":
    main()
```

- [ ] **Step 2: Run test to verify it fails**

Run: `python tests/e2e/test_orders_admin.py`
Expected: FAIL waiting for the login error text (no `assets/shop-admin.js` yet).

- [ ] **Step 3: Write the admin code**

`assets/shop-admin.js`:

```js
/* SVED Solution private orders page. The token is the existing ADMIN_TOKEN,
   kept in sessionStorage for this tab only and sent as a Bearer header. */
(function () {
  'use strict';
  var root = document.getElementById('orders-admin');
  if (!root) return;

  var TOKEN_KEY = 'sved_admin_token';
  var LABELS = { awaiting_payment: 'Awaiting payment', payment_submitted: 'Payment ID submitted', paid: 'Paid, in progress', completed: 'Completed', cancelled: 'Cancelled' };
  var ACTIONS = {
    awaiting_payment: [['paid', 'Payment received'], ['cancelled', 'Cancel']],
    payment_submitted: [['paid', 'Payment received'], ['cancelled', 'Cancel']],
    paid: [['completed', 'Mark completed'], ['cancelled', 'Cancel']],
    completed: [], cancelled: []
  };
  var login = root.querySelector('#admin-login');
  var loginErr = login.querySelector('.form-error');
  var panel = root.querySelector('#admin-orders');
  var list = root.querySelector('#admin-list');
  var filter = root.querySelector('#admin-filter');
  var err = root.querySelector('#admin-error');
  var memoryToken = '';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) { return '$' + Number(n).toLocaleString('en-US'); }
  function token() { try { return sessionStorage.getItem(TOKEN_KEY) || memoryToken; } catch (e) { return memoryToken; } }
  function setToken(t) { memoryToken = t; try { if (t) sessionStorage.setItem(TOKEN_KEY, t); else sessionStorage.removeItem(TOKEN_KEY); } catch (e) { /* ignore */ } }
  function api(path, body) {
    return fetch(path, {
      method: body ? 'POST' : 'GET',
      headers: { authorization: 'Bearer ' + token(), 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error(j.error || ('Error ' + r.status)); e.status = r.status; throw e; }
        return j;
      });
    });
  }
  function when(iso) { return iso ? new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''; }

  function render(orders, dups) {
    if (!orders.length) { list.innerHTML = '<p class="faint">No orders here yet.</p>'; return; }
    list.innerHTML = '<div class="tbl-wrap"><table class="admin-table"><thead><tr><th>Order</th><th>Customer</th><th>Services</th><th>Payment</th><th>Actions</th></tr></thead><tbody>'
      + orders.map(function (o) {
        var c = o.customer;
        var lines = o.lines.map(function (l) {
          return '<div>' + l.qty + ' × ' + esc(l.name) + ' (' + esc(l.option) + ') ' + money(l.subtotal)
            + (l.target ? '<br><span class="faint">' + esc(l.target) + '</span>' : '')
            + (l.instructions ? '<br><span class="faint">' + esc(l.instructions) + '</span>' : '') + '</div>';
        }).join('');
        var pay = o.txnId ? esc(o.payMethod === 'bank' ? 'Bank' : 'PayPal') + ': <strong>' + esc(o.txnId) + '</strong>'
          + (dups[o.txnId] ? '<br><span class="admin-dup">Used on ' + dups[o.txnId] + ' orders</span>' : '') : '<span class="faint">None yet</span>';
        var buttons = (ACTIONS[o.status] || []).map(function (a) {
          return '<button type="button" class="btn btn-sm ' + (a[0] === 'cancelled' ? 'btn-ghost' : 'btn-primary') + '" data-status="' + a[0] + '">' + a[1] + '</button>';
        }).join(' ');
        return '<tr data-id="' + esc(o.id) + '"><td><strong>' + esc(o.id) + '</strong><br><span class="order-badge ' + esc(o.status) + '">' + esc(LABELS[o.status] || o.status) + '</span><br><span class="faint">' + esc(when(o.created)) + '</span>'
          + (o.expected ? '<br><span class="faint">Due ' + esc(o.expected) + '</span>' : '') + '</td>'
          + '<td>' + esc(c.name) + '<br><a href="mailto:' + esc(c.email) + '">' + esc(c.email) + '</a><br>' + esc(c.company) + ' ' + esc(c.website) + '<br>' + esc(c.country)
          + (c.notes ? '<br><span class="faint">' + esc(c.notes) + '</span>' : '') + '</td>'
          + '<td>' + lines + '<strong>Total ' + money(o.total) + '</strong></td>'
          + '<td>' + pay + '</td>'
          + '<td>' + (buttons ? '<textarea rows="2" placeholder="Note for the customer email (optional)" maxlength="2000"></textarea><div class="btn-row" style="margin-top:8px">' + buttons + '</div>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  function load() {
    err.textContent = '';
    return api('/api/orders' + (filter.value ? '?status=' + encodeURIComponent(filter.value) : ''))
      .then(function (j) { login.hidden = true; panel.hidden = false; render(j.orders || [], j.duplicates || {}); })
      .catch(function (e) {
        if (e.status === 401) { setToken(''); panel.hidden = true; login.hidden = false; loginErr.textContent = 'Unauthorised. Check the password.'; }
        else { err.textContent = e.message; }
      });
  }

  login.addEventListener('submit', function (e) {
    e.preventDefault();
    loginErr.textContent = '';
    setToken(root.querySelector('#admin-token').value.trim());
    load();
  });
  root.querySelector('#admin-refresh').addEventListener('click', load);
  root.querySelector('#admin-logout').addEventListener('click', function () {
    setToken(''); panel.hidden = true; login.hidden = false; list.innerHTML = '';
  });
  filter.addEventListener('change', load);
  list.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-status]');
    if (!b) return;
    var tr = b.closest('tr');
    var id = tr.getAttribute('data-id');
    var status = b.getAttribute('data-status');
    if (status === 'cancelled' && !window.confirm('Cancel order ' + id + '? The customer will be emailed.')) return;
    var note = (tr.querySelector('textarea') || { value: '' }).value.trim();
    b.disabled = true;
    api('/api/orders/status', { id: id, status: status, note: note })
      .then(function () { window.__lastAdminAction = id + ':' + status; return load(); })
      .catch(function (x) { err.textContent = x.message; b.disabled = false; });
  });

  if (token()) load();
})();
```

- [ ] **Step 4: Run the browser tests to verify they pass**

Run: `python build.py >/dev/null && python tests/e2e/test_orders_admin.py && python tests/e2e/test_shop_flow.py`
Expected: `orders admin passed` and `shop flow passed`.

- [ ] **Step 5: Commit**

```bash
git add assets/shop-admin.js tests/e2e/test_orders_admin.py
git commit -m "Shop: private orders page

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```
(With the author identity flags from Global Constraints.)

---

### Task 9: Full verification, preview and launch

**Files:**
- No new files. Verification and deployment only.

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Run every test**

```bash
python -m unittest discover -s tests/python -v
node --test "tests/functions/*.test.mjs"
python build.py
python tests/e2e/test_shop_flow.py
python tests/e2e/test_orders_admin.py
git status --short
```
Expected: all pass; `git status` shows no change to `functions/_lib/shop-catalog.js` (the committed mirror matches the JSON) and only the owner's untracked files.

- [ ] **Step 2: Check every built page still loads cleanly**

```bash
python - <<'EOF'
import os, subprocess, sys, time
from playwright.sync_api import sync_playwright
d, port = "dist", 8795
pages = sorted("/" + os.path.relpath(os.path.join(r, f), d).replace(os.sep, "/")[:-len("index.html")]
               for r, _, fs in os.walk(d) for f in fs if f == "index.html" and not r.startswith(os.path.join(d, "admin")))
srv = subprocess.Popen([sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1", "--directory", d],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1.5)
bad = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        for w, h in ((1440, 900), (390, 844)):
            pg = b.new_page(viewport={"width": w, "height": h})
            errs = []
            pg.on("pageerror", lambda e: errs.append(str(e)))
            for u in pages:
                errs.clear()
                pg.goto(f"http://127.0.0.1:{port}{u}", wait_until="load")
                wide = pg.evaluate("document.documentElement.scrollWidth > innerWidth + 1")
                broken = pg.evaluate("[...document.images].filter(i => i.complete && i.naturalWidth === 0 && !i.src.startsWith('data:')).length")
                if wide or broken or errs:
                    bad.append((w, u, wide, broken, errs[:1]))
            pg.close()
        b.close()
finally:
    srv.kill()
print(len(pages), "pages checked;", "problems:", bad or "none")
EOF
```
Expected: about 110 pages checked; `problems: none`. (The order pages call `/api/order`, which the static server does not have; their "couldn't find that order" message is expected and is not a script error.)

- [ ] **Step 3: Push the preview and confirm the Functions compile**

```bash
git push origin redesign-preview
SHA=$(git rev-parse HEAD); until [ "$(gh api repos/ved9871/svedsolution/commits/$SHA/check-runs --jq '.check_runs[0].status')" = "completed" ]; do sleep 10; done; gh api repos/ved9871/svedsolution/commits/$SHA/check-runs --jq '.check_runs[] | "\(.name) \(.conclusion)"'
```
Expected: `Cloudflare Pages success`.

```bash
B=https://redesign-preview.svedsolution.pages.dev
for p in /shop/ /shop/guest-posts/ /shop/seo-consulting-hour/ /checkout/ /order/received/ /order/pay/ /orders-admin/ /terms/; do echo "$(curl -s -o /dev/null -w '%{http_code}' $B$p) $p"; done
curl -s -X POST $B/api/order -H 'content-type: application/json' -d '{"lines":[]}'
curl -s -o /dev/null -w '%{http_code}\n' $B/api/orders
curl -s $B/robots.txt | grep -c "Disallow: /checkout/"
```
Expected: every page `200`; the order call returns `{"error":"Your basket is empty."}` (proves the Functions and the generated catalogue compiled); `/api/orders` returns `401` or `503`; robots count `1`.

- [ ] **Step 4: Owner setup and test order (owner does this, then confirms)**

Ask the owner to:
1. In Cloudflare Pages → svedsolution → Settings → Variables and Secrets, for **both Production and Preview**:
   - add `ORDER_EMAILS`: the inbox(es) that should receive order notifications, comma-separated;
   - add `BANK_DETAILS_US` and, if wanted, `BANK_DETAILS_UK` as secrets, one detail per line (`Account holder: ...`, `Method: ACH`, `Routing number: ...`, `Account number: ...`, `Bank name: ...`, `Address: ...`, `Currency: USD`);
   - check `LEADS_KV`, `RESEND_KEY` and `ADMIN_TOKEN` are set for Preview too;
   then Deployments → Retry the latest preview deployment.
2. On the preview, order 1 hour of SEO consulting ($30) with their own email, choose Bank transfer, and enter any 10-character reference.
3. Confirm: the customer email arrived (with PayPal link and bank details), the owner email arrived, the Google Sheet has an `order` row, and `/orders-admin/` (with the admin password) lists the order with the reference.
4. Click **Payment received**, confirm the "work has started" email, then **Cancel** to tidy up.

Do not continue until the owner confirms all four.

- [ ] **Step 5: Launch on main (after the owner confirms)**

Merge in a temporary worktree so the owner's uncommitted files are untouched (the merge commit uses the author identity flags from Global Constraints):

```bash
WT="C:/Users/Dell/Documents/SEO data/sved-launch-merge"
git fetch -q origin && git worktree add -q --detach "$WT" origin/main
cd "$WT"
git merge --no-ff -q origin/redesign-preview -m "Launch the service shop

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
python build.py | tail -2
git push origin HEAD:main
SHA=$(git rev-parse HEAD); cd -
until [ "$(gh api repos/ved9871/svedsolution/commits/$SHA/check-runs --jq '.check_runs[0].status')" = "completed" ]; do sleep 10; done
gh api repos/ved9871/svedsolution/commits/$SHA/check-runs --jq '.check_runs[] | "\(.name) \(.conclusion)"'
git worktree remove --force "$WT"
for p in /shop/ /shop/guest-posts/ /checkout/ /terms/; do echo "$(curl -s -o /dev/null -w '%{http_code}' https://svedsolution.com$p) $p"; done
curl -s -X POST https://svedsolution.com/api/order -H 'content-type: application/json' -d '{"lines":[]}'
```
Expected: `Cloudflare Pages success`; pages `200`; the order call returns `{"error":"Your basket is empty."}`.

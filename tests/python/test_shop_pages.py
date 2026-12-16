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

    def test_title_and_description_are_safe_inside_attributes(self):
        for p in self.pages:
            for field in ("title", "desc"):
                self.assertNotIn('"', p[field], (p["slug"], field))
                self.assertNotIn("<", p[field], (p["slug"], field))
                self.assertNotRegex(p[field], r"&(?!(amp|quot|lt|gt|#\d+|#x[0-9a-f]+);)", (p["slug"], field))
        self.assertIn("&quot;best of&quot;", self.by["shop/listicle-placements/"]["desc"])

    def test_shop_index_checkout_links_are_nofollow(self):
        body = self.by["shop/"]["body"]
        links = re.findall(r'<a [^>]*href="/checkout/\?add=[^>]*>', body)
        self.assertTrue(links)
        for a in links:
            self.assertIn('rel="nofollow"', a)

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
        self.assertEqual(len(data["items"]), 48)
        self.assertEqual(data["items"]["guest-posts:dr50"], {
            "family": "Guest posts", "slug": "guest-posts", "option": "DR50+", "price": 229,
            "max": 50, "unit": "per link", "category": "links"})
        self.assertEqual(len(data["order"]), 48)
        self.assertEqual(data["handle"], "SNVSolution")
        for needle in ('id="checkout-form"', 'id="basket-rows"', 'id="add-sku"', 'id="terms"',
                       'name="hp_field"', 'id="pay-step" hidden', '/assets/vendor/qrcode.js',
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

    def test_no_page_mentions_bank_transfer(self):
        for slug, p in self.by.items():
            text = (p["body"] + p.get("title", "") + p.get("desc", "")).lower()
            for word in ("bank", "routing number", "account number", "transfer reference"):
                self.assertNotIn(word, text, f"{slug} mentions {word!r}")
        self.assertIn("by paypal.", self.by["checkout/"]["body"].lower())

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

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
        self.assertEqual(sum(len(f["options"]) for f in self.cat["families"]), 48)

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

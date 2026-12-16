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
         "payLink": "https://paypal.me/SNVSolution/537USD"}
SUMMARY = {"ok": True, "order": {
    "id": "SVD-1001", "status": "payment_submitted", "statusLabel": "Payment ID submitted",
    "created": "2026-12-14T10:00:00Z", "name": "Asha", "country": "US", "total": 537,
    "lines": [{"name": "Guest posts", "option": "DR50+", "qty": 2, "unit": 229, "subtotal": 458},
              {"name": "Blog posts", "option": "Standard", "qty": 1, "unit": 79, "subtotal": 79}],
    "payLink": ORDER["payLink"], "payMethod": "paypal", "txnSubmitted": True, "expected": ""}}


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
    check(page.locator("#pay-step [data-tab], #pay-step #pay-bank, #pay-step .pay-tabs").count() == 0,
          f"[{label}] payment step has no tabs and no bank panel")
    check("bank" not in page.inner_text("#pay-step").lower(), f"[{label}] payment step never says bank")
    check("PayPal transaction ID" in page.inner_text("#pay-step"), f"[{label}] asks for the PayPal transaction ID")
    check(page.evaluate("localStorage.getItem('sved_basket_v1')") == "[]", f"[{label}] basket emptied after ordering")

    page.fill("#pay-form input[name=txn]", "abc123xyz")
    page.click("#pay-form button[type=submit]")
    page.wait_for_url(re.compile(r".*/order/received/\?id=SVD-1001&k=k+$"))
    check(sent["pay"] == {"id": "SVD-1001", "k": KEY, "txnId": "abc123xyz"},
          f"[{label}] only the PayPal transaction ID is sent")
    page.wait_for_selector("#order-received h2")
    text = page.inner_text("#order-received")
    check("in process" in text and "SVD-1001" in text and "$537" in text, f"[{label}] received page shows the order")
    check(not page.evaluate("document.documentElement.scrollWidth > innerWidth + 1"), f"[{label}] no sideways scroll")
    check(not errors, f"[{label}] no script errors {errors}")
    page.close()


def check_analytics():
    def html(*parts):
        with open(os.path.join(DIST, *parts), encoding="utf-8") as f:
            return f.read()
    for rel in ("order/received", "order/pay"):
        page_html = html(*rel.split("/"), "index.html")
        check("GTM-M94D8W4K" not in page_html, f"{rel} page carries no analytics tag")
        check('<meta name="referrer" content="no-referrer">' in page_html, f"{rel} page sends no referrer")
    admin_html = html("orders-admin", "index.html")
    check("GTM-M94D8W4K" not in admin_html, "orders-admin page carries no analytics tag")
    check('<meta name="referrer" content="no-referrer">' in admin_html, "orders-admin page sends no referrer")
    check("GTM-M94D8W4K" in html("checkout", "index.html"), "checkout page keeps the analytics tag")


def main():
    assert os.path.isfile(os.path.join(DIST, "shop", "index.html")), "run python build.py first"
    check_analytics()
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

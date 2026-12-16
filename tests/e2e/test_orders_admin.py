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
XSS = '<img src=x onerror="window.__xss=1">'
EVIL = dict(CUSTOMER, name=XSS, notes=XSS)
ORDERS = {"ok": True, "duplicates": {"DUP123456": 2}, "orders": [
    {"id": "SVD-1003", "status": "payment_submitted", "created": "2026-12-14T12:00:00Z", "customer": EVIL,
     "lines": [LINE], "total": 99, "payMethod": "paypal", "txnId": XSS, "expected": "", "history": []},
    {"id": "SVD-1002", "status": "payment_submitted", "created": "2026-12-14T11:00:00Z", "customer": CUSTOMER,
     "lines": [LINE], "total": 99, "payMethod": "paypal", "txnId": "DUP123456", "expected": "", "history": []},
    {"id": "SVD-1001", "status": "paid", "created": "2026-12-14T10:00:00Z", "customer": CUSTOMER,
     "lines": [LINE], "total": 99, "payMethod": "paypal", "txnId": "DUP123456", "expected": "2027-01-05", "history": []}]}


def main():
    assert os.path.isfile(os.path.join(DIST, "orders-admin", "index.html")), "run python build.py first"
    proc = serve()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            page = browser.new_page(viewport={"width": 1440, "height": 900})
            errors, posted = [], []
            page.on("pageerror", lambda e: errors.append(str(e)))
            dialogs, urls = [], []
            decision = {"accept": True}

            def on_dialog(d):
                dialogs.append(d.message)
                d.accept() if decision["accept"] else d.dismiss()

            page.on("dialog", on_dialog)
            page.on("request", lambda r: urls.append(r.url))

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
            check(page.locator("#admin-list tr[data-id]").count() == 3, "all orders listed")
            check(page.locator(".admin-dup").count() == 2, "duplicate transaction IDs are flagged")
            check(page.evaluate("window.__xss") is None, "hostile markup is not executed")
            check(XSS in page.inner_text("#admin-list"), "hostile markup shown as literal text")
            row = page.locator('tr[data-id="SVD-1002"]')
            check("https://b.example/x" in row.inner_text(), "line target shown")
            check(row.locator("button[data-status=completed]").count() == 0, "no Completed button before payment")

            n = len(posted)
            decision["accept"] = False
            row.locator("button[data-status=paid]").click()
            page.wait_for_timeout(300)
            check(len(posted) == n and dialogs and "SVD-1002" in dialogs[-1], "dismissed confirmation sends nothing")
            decision["accept"] = True
            row.locator("textarea").fill("PayPal checked")
            row.locator("button[data-status=paid]").click()
            page.wait_for_function("window.__lastAdminAction === 'SVD-1002:paid'")
            check(posted[-1] == {"id": "SVD-1002", "status": "paid", "note": "PayPal checked"}, "status change sent with note")
            check("Payment received" in dialogs[-1] and "emailed" in dialogs[-1], "Payment received asks for confirmation")

            page.locator('tr[data-id="SVD-1001"] button[data-status=cancelled]').click()
            page.wait_for_function("window.__lastAdminAction === 'SVD-1001:cancelled'")
            check(posted[-1]["status"] == "cancelled", "cancel asks for confirmation, then sends")
            check("Cancel order SVD-1001" in dialogs[-1], "cancel confirmation names the order")
            check(not any("good" in u for u in urls), "token never appears in a URL")

            page.click("#admin-logout")
            check(page.is_visible("#admin-login") and not page.is_visible("#admin-orders"), "sign out hides orders")
            check(not errors, f"no script errors {errors}")
            browser.close()
    finally:
        proc.kill()
    print("orders admin passed")


if __name__ == "__main__":
    main()

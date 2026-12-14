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
    # title and desc go straight into HTML attributes, so escape them here.
    return {"rel": slug + "index.html", "slug": slug, "title": esc(title), "desc": esc(desc), "body": body,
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
          <a class="btn btn-primary btn-sm" href="/checkout/?add={esc(first)}&amp;qty=1" rel="nofollow">Order now</a>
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
          <input type="text" name="hp_field" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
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

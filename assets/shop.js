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
        terms: app.querySelector('#terms').checked, hp_field: f.hp_field.value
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
          // No key means the order was not stored (for example a filled hidden field). Keep the basket.
          if (!j || !j.key) throw new Error('Something went wrong placing your order. Please email hello@svedsolution.com.');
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
          : o.status === 'payment_submitted' ? '<p>We will check your payment and email you when work starts.</p>' : '';
        var heads = { paid: 'Payment received. Work is under way.', completed: 'Your order is complete.', cancelled: 'This order was cancelled.' };
        var head = heads[o.status] || 'Your order is in process.';
        var intro = heads[o.status] ? '' : 'You will receive an email shortly. ';
        el.innerHTML = '<p class="eyebrow">Order ' + esc(o.id) + '</p>'
          + '<h2>' + esc(head) + '</h2>'
          + '<p>' + intro + 'Status: <strong>' + esc(o.statusLabel) + '</strong>.</p>'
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

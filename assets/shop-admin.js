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
        if (!login.hidden) { setToken(''); loginErr.textContent = e.status === 401 ? 'Unauthorised. Check the password.' : 'Could not sign in: ' + e.message; }
        else if (e.status === 401) { setToken(''); panel.hidden = true; login.hidden = false; loginErr.textContent = 'Unauthorised. Check the password.'; }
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
    var what = b.textContent.trim();
    if (!window.confirm((status === 'cancelled' ? 'Cancel order ' + id : 'Mark ' + id + ' as ' + what) + '? The customer will be emailed.')) return;
    var note = (tr.querySelector('textarea') || { value: '' }).value.trim();
    b.disabled = true;
    api('/api/orders/status', { id: id, status: status, note: note })
      .then(function () { window.__lastAdminAction = id + ':' + status; return load(); })
      .catch(function (x) { err.textContent = x.message; b.disabled = false; });
  });

  if (token()) load();
})();

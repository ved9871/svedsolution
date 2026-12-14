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

  // Honeypot: bots fill hidden fields. Store nothing. The key is empty, which the
  // checkout page treats as a failure, so a real customer whose browser autofilled
  // the field is told to email us instead of losing the order silently.
  if (d.hp_field) {
    console.log('Honeypot hit');
    return json({ ok: true, id: 'SVD-0000', key: '', total: 0, payLink: '', bank: null });
  }

  const kv = getKv(env);
  try {
    const { lines, total } = priceLines(d.lines);
    const customer = validateCustomer(d);
    let useKv = kv;
    if (useKv) {
      try {
        if (!(await rateLimit(useKv, request, 'order', 10))) {
          return json({ error: 'Too many orders from this connection. Please email hello@svedsolution.com.' }, 429);
        }
      } catch (e) {
        console.log('Order storage failed', e.stack || e.message);
        useKv = null;
      }
    }
    const info = { customer, lines, total, ipCountry: request.headers.get('cf-ipcountry') || '' };
    let order;
    try {
      order = await createOrder(useKv, info);
    } catch (e) {
      // Storage failed: still email the owner, as when no KV is bound.
      console.log('Order storage failed', e.stack || e.message);
      order = await createOrder(null, info);
    }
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

/**
 * POST /api/order/pay  {id, k, txnId}
 * Records the PayPal transaction ID for the owner to check. The method is always PayPal.
 */
import { json, getKv, rateLimit, loadForCustomer, saveOrder, cleanTxnId } from '../../_lib/shop.js';
import { notifyPaymentSubmitted } from '../../_lib/shop-email.js';

export async function onRequestPost({ request, env }) {
  let d;
  try { d = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }
  const kv = getKv(env);
  if (kv && !(await rateLimit(kv, request, 'pay', 10))) {
    return json({ error: 'Too many attempts from this connection. Please email hello@svedsolution.com.' }, 429);
  }
  const order = await loadForCustomer(kv, d && d.id, d && d.k);
  if (!order) return json({ error: "We couldn't find that order." }, 404);

  // Once paid, completed or cancelled, the payment details are settled.
  if (!['awaiting_payment', 'payment_submitted'].includes(order.status)) return json({ ok: true, status: order.status });

  const txn = cleanTxnId(d.txnId);
  if (!txn) return json({ error: 'Please enter the PayPal transaction ID exactly as shown: 6 to 40 letters and numbers.' }, 400);

  const method = 'paypal';
  // Same details again (a double click or a replay): nothing to save or send.
  if (order.status === 'payment_submitted' && order.txnId === txn && order.payMethod === method) {
    return json({ ok: true, status: order.status });
  }

  order.status = 'payment_submitted';
  order.payMethod = method;
  order.txnId = txn;
  order.history.push({ at: new Date().toISOString(), status: 'payment_submitted', note: `${order.payMethod}: ${txn}` });
  await saveOrder(kv, order);
  await notifyPaymentSubmitted(env, order);
  return json({ ok: true, status: order.status });
}

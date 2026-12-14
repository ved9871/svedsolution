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

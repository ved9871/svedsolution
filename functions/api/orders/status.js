/**
 * POST /api/orders/status  {id, status, note}  (admin only)
 * Paid, completed and cancelled each email the customer.
 */
import { json, getKv, isAdmin, loadOrder, saveOrder, canTransition, addWorkingDays, clip, STATUS_LABELS } from '../../_lib/shop.js';
import { notifyStatus } from '../../_lib/shop-email.js';

export async function onRequestPost({ request, env }) {
  if (!env.ADMIN_TOKEN) return json({ error: 'ADMIN_TOKEN is not set.' }, 503);
  if (!isAdmin(request, env)) return json({ error: 'Unauthorised.' }, 401);
  const kv = getKv(env);
  if (!kv) return json({ error: 'No KV namespace bound.' }, 503);

  let d;
  try { d = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }
  const order = await loadOrder(kv, d && d.id);
  if (!order) return json({ error: 'Order not found.' }, 404);

  const to = String(d.status || '');
  if (!canTransition(order.status, to)) {
    return json({ error: `An order that is "${STATUS_LABELS[order.status]}" cannot be changed to "${STATUS_LABELS[to] || to}".` }, 409);
  }
  const note = clip(d.note, 2000);
  const now = new Date();
  order.status = to;
  order.history.push({ at: now.toISOString(), status: to, note });
  if (to === 'paid') {
    const days = Math.max(...order.lines.map(l => l.delivery_days || 5), 1);
    order.expected = addWorkingDays(now, days).toISOString().slice(0, 10);
  }
  await saveOrder(kv, order);
  const emailed = await notifyStatus(env, order, to, note);
  return json({ ok: true, order, emailed });
}

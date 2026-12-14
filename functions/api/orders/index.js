/**
 * GET /api/orders?status=<optional>  every order, newest first (admin only).
 * Auth: Authorization: Bearer <ADMIN_TOKEN>, the same secret as /api/leads.
 */
import { json, getKv, isAdmin, STATUS_LABELS } from '../../_lib/shop.js';

export async function onRequestGet({ request, env }) {
  if (!env.ADMIN_TOKEN) return json({ error: 'ADMIN_TOKEN is not set. Add it under Settings > Variables and Secrets, then redeploy.' }, 503);
  if (!isAdmin(request, env)) return json({ error: 'Unauthorised.' }, 401);
  const kv = getKv(env);
  if (!kv) return json({ error: 'No KV namespace bound. Bind LEADS_KV to store orders.' }, 503);

  const want = new URL(request.url).searchParams.get('status') || '';
  const orders = [];
  let cursor;
  do {
    const page = await kv.list({ prefix: 'order:SVD-', cursor });
    for (const k of page.keys) {
      try {
        const o = JSON.parse(await kv.get(k.name) || 'null');
        if (o) orders.push(o);
      } catch { /* skip a damaged record */ }
    }
    cursor = page.list_complete ? null : page.cursor;
  } while (cursor);

  const counts = {};
  for (const o of orders) if (o.txnId) counts[o.txnId] = (counts[o.txnId] || 0) + 1;
  const duplicates = Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 1));
  const list = orders
    .filter(o => !want || (o.status === want && STATUS_LABELS[want]))
    .sort((a, b) => Number(b.id.slice(4)) - Number(a.id.slice(4)));
  return json({ ok: true, orders: list, duplicates });
}

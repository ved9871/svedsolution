import test from 'node:test';
import assert from 'node:assert/strict';
import * as listApi from '../../functions/api/orders/index.js';
import * as statusApi from '../../functions/api/orders/status.js';
import { createOrder, priceLines } from '../../functions/_lib/shop.js';
import { fakeKV, captureFetch, post, get } from './helpers.mjs';

const ADMIN = { authorization: 'Bearer test-token' };
const customer = { name: 'Ben', email: 'ben@example.com', country: 'UK', company: '', website: '', notes: '' };

async function seed(kv) {
  const { lines, total } = priceLines([{ sku: 'guest-posts:dr30', qty: 1 }, { sku: 'technical-seo-audit:site', qty: 1 }]);
  const a = await createOrder(kv, { customer, lines, total, ipCountry: 'GB' });
  const b = await createOrder(kv, { customer, lines, total, ipCountry: 'GB' });
  for (const o of [a, b]) {
    const rec = JSON.parse(kv.store.get(`order:${o.id}`));
    kv.store.set(`order:${o.id}`, JSON.stringify({ ...rec, status: 'payment_submitted', payMethod: 'paypal', txnId: 'DUP123456' }));
  }
  return [a, b];
}

test('admin list needs ADMIN_TOKEN set and supplied', async () => {
  const kv = fakeKV();
  assert.equal((await listApi.onRequestGet({ request: get('/api/orders', ADMIN), env: { LEADS_KV: kv } })).status, 503);
  assert.equal((await listApi.onRequestGet({ request: get('/api/orders'), env: { LEADS_KV: kv, ADMIN_TOKEN: 'test-token' } })).status, 401);
  assert.equal((await listApi.onRequestGet({ request: get('/api/orders?token=test-token'), env: { LEADS_KV: kv, ADMIN_TOKEN: 'test-token' } })).status, 401);
});

test('admin list is newest first, filters by status and flags duplicate references', async () => {
  const kv = fakeKV();
  await seed(kv);
  const env = { LEADS_KV: kv, ADMIN_TOKEN: 'test-token' };
  const j = await (await listApi.onRequestGet({ request: get('/api/orders', ADMIN), env })).json();
  assert.deepEqual(j.orders.map(o => o.id), ['SVD-1002', 'SVD-1001']);
  assert.deepEqual(j.duplicates, { DUP123456: 2 });
  const none = await (await listApi.onRequestGet({ request: get('/api/orders?status=paid', ADMIN), env })).json();
  assert.equal(none.orders.length, 0);
});

test('marking paid sets the expected date and emails the customer', async () => {
  const kv = fakeKV(); const cap = captureFetch();
  try {
    await seed(kv);
    const env = { LEADS_KV: kv, ADMIN_TOKEN: 'test-token', RESEND_KEY: 're_test', SHEET_WEBHOOK_URL: 'https://sheet.test/hook' };
    const res = await statusApi.onRequestPost({ request: post('/api/orders/status', { id: 'SVD-1001', status: 'paid', note: 'checked' }, ADMIN), env });
    const j = await res.json();
    assert.equal(res.status, 200);
    assert.equal(j.emailed, true);
    assert.equal(j.order.status, 'paid');
    assert.match(j.order.expected, /^\d{4}-\d{2}-\d{2}$/);
    const saved = JSON.parse(kv.store.get('order:SVD-1001'));
    assert.equal(saved.history.at(-1).note, 'checked');
    const mail = cap.calls.find(c => c.url === 'https://api.resend.com/emails');
    assert.deepEqual(mail.body.to, ['ben@example.com']);
  } finally { cap.restore(); }
});

test('invalid status changes are refused', async () => {
  const kv = fakeKV(); const cap = captureFetch();
  try {
    await seed(kv);
    const env = { LEADS_KV: kv, ADMIN_TOKEN: 'test-token' };
    let res = await statusApi.onRequestPost({ request: post('/api/orders/status', { id: 'SVD-1001', status: 'completed' }, ADMIN), env });
    assert.equal(res.status, 409);
    res = await statusApi.onRequestPost({ request: post('/api/orders/status', { id: 'SVD-9999', status: 'paid' }, ADMIN), env });
    assert.equal(res.status, 404);
    res = await statusApi.onRequestPost({ request: post('/api/orders/status', { id: 'SVD-1001', status: 'paid' }), env });
    assert.equal(res.status, 401);
  } finally { cap.restore(); }
});

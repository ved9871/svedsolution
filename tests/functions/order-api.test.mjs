import test from 'node:test';
import assert from 'node:assert/strict';
import * as orderApi from '../../functions/api/order/index.js';
import * as payApi from '../../functions/api/order/pay.js';
import { fakeKV, captureFetch, post, get } from './helpers.mjs';

const valid = {
  lines: [{ sku: 'guest-posts:dr50', qty: 2, target: 'https://acme.example/a', instructions: '' }, { sku: 'blog-posts:standard', qty: 1 }],
  name: 'Asha', email: 'asha@example.com', company: 'Acme', website: 'acme.example', country: 'US', notes: '', terms: true
};
const envFor = (kv, extra = {}) => ({ LEADS_KV: kv, SHEET_WEBHOOK_URL: 'https://sheet.test/hook', ...extra });

async function place(kv, body = valid, env = envFor(kv), ip) {
  const res = await orderApi.onRequestPost({ request: post('/api/order', body, ip ? { 'cf-connecting-ip': ip } : {}), env });
  return { res, body: await res.json() };
}

test('POST /api/order stores the order with server-side prices', async () => {
  const kv = fakeKV(); const cap = captureFetch();
  try {
    const { res, body } = await place(kv, { ...valid, lines: [{ sku: 'guest-posts:dr50', qty: 2, price: 1 }] });
    assert.equal(res.status, 200);
    assert.equal(body.id, 'SVD-1001');
    assert.equal(body.total, 458);
    assert.equal(body.payLink, 'https://paypal.me/SNVSolution/458USD');
    assert.ok(!('bank' in body), 'no bank field in the order response');
    assert.match(body.key, /^[a-f0-9]{32}$/);
    const saved = JSON.parse(kv.store.get('order:SVD-1001'));
    assert.equal(saved.lines[0].unit, 229);
    assert.equal(saved.ipCountry, 'GB');
  } finally { cap.restore(); }
});

test('POST /api/order explains bad input in plain words', async () => {
  const kv = fakeKV(); const cap = captureFetch();
  try {
    let r = await place(kv, { ...valid, terms: false });
    assert.equal(r.res.status, 400); assert.match(r.body.error, /order terms/);
    r = await place(kv, { ...valid, lines: [{ sku: 'nope:x', qty: 1 }] });
    assert.equal(r.res.status, 400); assert.match(r.body.error, /no longer available/);
    const bad = await orderApi.onRequestPost({ request: new Request('https://shop.test/api/order', { method: 'POST', body: 'not json' }), env: envFor(kv) });
    assert.equal(bad.status, 400);
    assert.equal(kv.store.has('order:SVD-1001'), false);
  } finally { cap.restore(); }
});

test('POST /api/order treats a filled honeypot as success without storing', async () => {
  const kv = fakeKV(); const cap = captureFetch();
  try {
    const r = await place(kv, { ...valid, hp_field: 'spam' });
    assert.equal(r.res.status, 200);
    assert.equal(kv.store.has('order:SVD-1001'), false);
    assert.equal(cap.calls.length, 0);
  } finally { cap.restore(); }
});

test('POST /api/order allows 10 orders an hour per connection', async () => {
  const kv = fakeKV(); const cap = captureFetch();
  try {
    for (let i = 0; i < 10; i++) assert.equal((await place(kv, valid, envFor(kv), '198.51.100.9')).res.status, 200);
    const r = await place(kv, valid, envFor(kv), '198.51.100.9');
    assert.equal(r.res.status, 429);
  } finally { cap.restore(); }
});

test('GET /api/order returns the summary only with the right key', async () => {
  const kv = fakeKV(); const cap = captureFetch();
  try {
    const { body } = await place(kv);
    const ok = await orderApi.onRequestGet({ request: get(`/api/order?id=${body.id}&k=${body.key}`), env: envFor(kv) });
    const j = await ok.json();
    assert.equal(ok.status, 200);
    assert.equal(j.order.total, 537);
    assert.ok(!('bank' in j), 'no bank field in the order summary');
    assert.ok(!/bank|routing|account number/i.test(JSON.stringify(j)));
    assert.ok(!JSON.stringify(j).includes('asha@example.com'));
    const bad = await orderApi.onRequestGet({ request: get(`/api/order?id=${body.id}&k=wrong`), env: envFor(kv) });
    assert.equal(bad.status, 404);
  } finally { cap.restore(); }
});

test('POST /api/order/pay records the PayPal ID and notifies the owner', async () => {
  const kv = fakeKV(); const cap = captureFetch();
  try {
    const { body } = await place(kv);
    const before = cap.calls.length;
    const res = await payApi.onRequestPost({ request: post('/api/order/pay', { id: body.id, k: body.key, method: 'bank', txnId: ' abc 123 xyz ' }), env: { ...envFor(kv), RESEND_KEY: 're_test' } });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).status, 'payment_submitted');
    const saved = JSON.parse(kv.store.get(`order:${body.id}`));
    assert.equal(saved.txnId, 'ABC123XYZ');
    assert.equal(saved.payMethod, 'paypal', 'any submitted method is stored as paypal');
    assert.equal(saved.history.at(-1).status, 'payment_submitted');
    assert.ok(cap.calls.slice(before).some(c => c.url === 'https://api.resend.com/emails'));
  } finally { cap.restore(); }
});

test('POST /api/order/pay rejects bad references, wrong keys and paid orders', async () => {
  const kv = fakeKV(); const cap = captureFetch();
  try {
    const { body } = await place(kv);
    let res = await payApi.onRequestPost({ request: post('/api/order/pay', { id: body.id, k: body.key, txnId: 'x' }), env: envFor(kv) });
    assert.equal(res.status, 400);
    res = await payApi.onRequestPost({ request: post('/api/order/pay', { id: body.id, k: 'wrong', txnId: 'ABC123XYZ' }), env: envFor(kv) });
    assert.equal(res.status, 404);
    const saved = JSON.parse(kv.store.get(`order:${body.id}`));
    kv.store.set(`order:${body.id}`, JSON.stringify({ ...saved, status: 'paid' }));
    res = await payApi.onRequestPost({ request: post('/api/order/pay', { id: body.id, k: body.key, txnId: 'NEWREF999' }), env: envFor(kv) });
    assert.equal((await res.json()).status, 'paid');
    assert.equal(JSON.parse(kv.store.get(`order:${body.id}`)).txnId, '');
  } finally { cap.restore(); }
});

test('POST /api/order still emails the owner when storage fails', async () => {
  const kv = fakeKV(); kv.put = async () => { throw new Error('KV down'); };
  const cap = captureFetch();
  try {
    const { res, body } = await place(kv, valid, envFor(kv, { RESEND_KEY: 're_test' }));
    assert.equal(res.status, 200);
    assert.match(body.key, /^[a-f0-9]{32}$/);
    assert.ok(cap.calls.some(c => c.url === 'https://api.resend.com/emails'), 'owner email was sent');
  } finally { cap.restore(); }
});

test('POST /api/order/pay allows 10 submissions an hour per connection', async () => {
  const kv = fakeKV(); const cap = captureFetch();
  try {
    const { body: o } = await place(kv);
    const submit = () => payApi.onRequestPost({
      request: post('/api/order/pay', { id: o.id, k: o.key, method: 'paypal', txnId: 'ABC123XYZ' }, { 'cf-connecting-ip': '198.51.100.77' }),
      env: envFor(kv)
    });
    for (let i = 0; i < 10; i++) assert.equal((await submit()).status, 200);
    assert.equal((await submit()).status, 429);
  } finally { cap.restore(); }
});

test('POST /api/order/pay with the same details again saves and emails nothing', async () => {
  const kv = fakeKV(); const cap = captureFetch();
  try {
    const { body: o } = await place(kv);
    const submit = () => payApi.onRequestPost({ request: post('/api/order/pay', { id: o.id, k: o.key, method: 'paypal', txnId: 'ABC123XYZ' }), env: envFor(kv, { RESEND_KEY: 're_test' }) });
    assert.equal((await submit()).status, 200);
    assert.ok(cap.calls.some(c => c.url === 'https://api.resend.com/emails'), 'first submission emails the owner');
    const before = cap.calls.length;
    const historyLen = JSON.parse(kv.store.get(`order:${o.id}`)).history.length;
    const again = await submit();
    assert.equal(again.status, 200);
    assert.equal((await again.json()).status, 'payment_submitted');
    assert.equal(cap.calls.length, before);
    assert.equal(JSON.parse(kv.store.get(`order:${o.id}`)).history.length, historyLen);
  } finally { cap.restore(); }
});

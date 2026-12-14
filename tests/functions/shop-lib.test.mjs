import test from 'node:test';
import assert from 'node:assert/strict';
import {
  priceLines, validateCustomer, payLink, cleanTxnId, canTransition, bankDetailsFor,
  addWorkingDays, createOrder, loadForCustomer, publicOrder, ShopError, money, safeEqual
} from '../../functions/_lib/shop.js';
import { fakeKV, BANK_US } from './helpers.mjs';

const customer = { name: 'Asha', email: 'asha@example.com', country: 'US', company: '', website: '', notes: '' };

test('priceLines uses catalogue prices and ignores prices sent by the browser', () => {
  const { lines, total } = priceLines([
    { sku: 'guest-posts:dr50', qty: 2, price: 1, unit: 1 },
    { sku: 'blog-posts:standard', qty: 1, subtotal: 0 }
  ]);
  assert.equal(lines[0].unit, 229);
  assert.equal(lines[0].subtotal, 458);
  assert.equal(lines[0].option, 'DR50+');
  assert.equal(lines[0].name, 'Guest posts');
  assert.equal(lines[0].delivery_days, 14);
  assert.equal(lines[1].unit, 79);
  assert.equal(total, 537);
});

test('priceLines rejects empty baskets, unknown services and bad quantities', () => {
  assert.throws(() => priceLines([]), ShopError);
  assert.throws(() => priceLines('nope'), ShopError);
  assert.throws(() => priceLines([{ sku: 'guest-posts:dr99', qty: 1 }]), /no longer available/);
  assert.throws(() => priceLines([{ sku: 'guest-posts:dr10', qty: 0 }]), /between 1 and 50/);
  assert.throws(() => priceLines([{ sku: 'guest-posts:dr10', qty: 1.5 }]), ShopError);
  assert.throws(() => priceLines([{ sku: 'seo-consulting-hour:hour', qty: 21 }]), /between 1 and 20/);
});

test('priceLines keeps optional target and instructions, trimmed and capped', () => {
  const { lines } = priceLines([{ sku: 'niche-edits:dr30', qty: 1, target: '  https://a.example/p  ', instructions: 'x'.repeat(5000) }]);
  assert.equal(lines[0].target, 'https://a.example/p');
  assert.equal(lines[0].instructions.length, 2000);
});

test('validateCustomer requires name, email, country and ticked terms', () => {
  const ok = { name: ' Asha ', email: 'Asha@Example.com', country: 'UK', terms: true, website: 'example.com' };
  const c = validateCustomer(ok);
  assert.equal(c.name, 'Asha');
  assert.equal(c.email, 'asha@example.com');
  assert.equal(c.country, 'UK');
  assert.throws(() => validateCustomer({ ...ok, name: ' ' }), /name/);
  assert.throws(() => validateCustomer({ ...ok, email: 'nope' }), /email/);
  assert.throws(() => validateCustomer({ ...ok, country: 'FR' }), /country/);
  assert.throws(() => validateCustomer({ ...ok, terms: 'yes' }), /order terms/);
});

test('payLink pre-fills the total for the PayPal handle', () => {
  assert.equal(payLink(537), 'https://paypal.me/SNVSolution/537USD');
});

test('money formats whole dollars', () => {
  assert.equal(money(1099), '$1,099');
  assert.equal(money(30), '$30');
});

test('cleanTxnId normalises the ID and rejects junk', () => {
  assert.equal(cleanTxnId(' 5ty05013 rg002845m '), '5TY05013RG002845M');
  assert.equal(cleanTxnId('abc'), '');
  assert.equal(cleanTxnId('<script>alert(1)</script>'), '');
  assert.equal(cleanTxnId('A'.repeat(41)), '');
});

test('status transitions follow the order lifecycle', () => {
  assert.ok(canTransition('awaiting_payment', 'payment_submitted'));
  assert.ok(canTransition('awaiting_payment', 'paid'));
  assert.ok(canTransition('payment_submitted', 'paid'));
  assert.ok(canTransition('paid', 'completed'));
  assert.ok(canTransition('paid', 'cancelled'));
  assert.ok(!canTransition('awaiting_payment', 'completed'));
  assert.ok(!canTransition('completed', 'paid'));
  assert.ok(!canTransition('cancelled', 'paid'));
  assert.ok(!canTransition('paid', 'nonsense'));
});

test('bankDetailsFor picks the customer region, falls back, or returns null', () => {
  const env = { BANK_DETAILS_US: BANK_US };
  assert.equal(bankDetailsFor('US', env).region, 'US');
  assert.equal(bankDetailsFor('US', env).lines.length, 4);
  assert.equal(bankDetailsFor('UK', env).region, 'US');
  assert.equal(bankDetailsFor('UK', { ...env, BANK_DETAILS_UK: 'Sort code: 00-00-00' }).region, 'UK');
  assert.equal(bankDetailsFor('Other', { BANK_DETAILS_UK: 'Sort code: 00-00-00' }).region, 'UK');
  assert.equal(bankDetailsFor('US', {}), null);
});

test('addWorkingDays skips weekends', () => {
  assert.equal(addWorkingDays(new Date('2026-12-18T10:00:00Z'), 1).toISOString().slice(0, 10), '2026-12-21');
  assert.equal(addWorkingDays(new Date('2026-12-14T10:00:00Z'), 5).toISOString().slice(0, 10), '2026-12-21');
});

test('createOrder numbers orders from SVD-1001 and stores them', async () => {
  const kv = fakeKV();
  const a = await createOrder(kv, { customer, lines: [], total: 99, ipCountry: 'US' });
  const b = await createOrder(kv, { customer, lines: [], total: 99, ipCountry: 'US' });
  assert.equal(a.id, 'SVD-1001');
  assert.equal(b.id, 'SVD-1002');
  assert.equal(a.status, 'awaiting_payment');
  assert.equal(a.payLink, 'https://paypal.me/SNVSolution/99USD');
  assert.equal(a.stored, true);
  assert.match(a.key, /^[a-f0-9]{32}$/);
  const saved = JSON.parse(kv.store.get('order:SVD-1001'));
  assert.equal(saved.customer.email, 'asha@example.com');
  assert.ok(!('stored' in saved));
  assert.equal(saved.history[0].status, 'awaiting_payment');
});

test('createOrder without storage still returns an order number', async () => {
  const o = await createOrder(null, { customer, lines: [], total: 5, ipCountry: '' });
  assert.match(o.id, /^SVD-T\d+$/);
  assert.equal(o.stored, false);
});

test('loadForCustomer needs the right key and a well-formed id', async () => {
  const kv = fakeKV();
  const o = await createOrder(kv, { customer, lines: [], total: 1, ipCountry: '' });
  assert.equal((await loadForCustomer(kv, o.id, o.key)).id, o.id);
  assert.equal(await loadForCustomer(kv, o.id, 'wrong'), null);
  assert.equal(await loadForCustomer(kv, '../order:seq', o.key), null);
  assert.equal(await loadForCustomer(null, o.id, o.key), null);
});

test('publicOrder leaves out the email, key and instructions', async () => {
  const kv = fakeKV();
  const { lines, total } = priceLines([{ sku: 'seo-audit:site', qty: 1, instructions: 'secret notes' }]);
  const o = await createOrder(kv, { customer, lines, total, ipCountry: '' });
  const p = publicOrder(o);
  const text = JSON.stringify(p);
  assert.equal(p.id, o.id);
  assert.equal(p.statusLabel, 'Awaiting payment');
  assert.ok(!text.includes('asha@example.com'));
  assert.ok(!text.includes(o.key));
  assert.ok(!text.includes('secret notes'));
});

test('safeEqual compares strings of equal length only', () => {
  assert.ok(safeEqual('abc', 'abc'));
  assert.ok(!safeEqual('abc', 'abd'));
  assert.ok(!safeEqual('abc', 'abcd'));
  assert.ok(!safeEqual(undefined, 'abc'));
});

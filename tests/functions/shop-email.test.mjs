import test from 'node:test';
import assert from 'node:assert/strict';
import {
  customerOrderEmail, paymentConfirmedEmail, completedEmail, cancelledEmail, sendEmail,
  notifyNewOrder, notifyPaymentSubmitted, notifyStatus, ownerRecipients, sheetRow
} from '../../functions/_lib/shop-email.js';
import { captureFetch } from './helpers.mjs';

const order = {
  id: 'SVD-1001', key: 'k'.repeat(32), status: 'awaiting_payment', total: 537,
  payLink: 'https://paypal.me/SNVSolution/537USD', payMethod: '', txnId: '', expected: '',
  customer: { name: 'Asha <b>', email: 'asha@example.com', company: 'Acme', website: 'acme.example', country: 'US', notes: '' },
  lines: [
    { name: 'Guest posts', option: 'DR50+', qty: 2, unit: 229, subtotal: 458, target: 'https://acme.example/a', instructions: 'anchor: acme', delivery_days: 14 },
    { name: 'Blog posts', option: 'Standard', qty: 1, unit: 79, subtotal: 79, target: '', instructions: '', delivery_days: 7 }
  ],
  history: []
};
const ENV = { RESEND_KEY: 're_test', SHEET_WEBHOOK_URL: 'https://sheet.test/hook', ORDER_EMAILS: 'orders@shop.test' };

test('order email has the summary, both payment methods and escaped text', () => {
  const m = customerOrderEmail(order, { bank: { region: 'US', lines: ['Method: ACH'] }, origin: 'https://svedsolution.com' });
  assert.deepEqual(m.to, ['asha@example.com']);
  assert.equal(m.subject, 'Order SVD-1001 received: $537');
  assert.match(m.html, /paypal\.me\/SNVSolution\/537USD/);
  assert.match(m.html, /Method: ACH/);
  assert.match(m.html, /\/order\/pay\/\?id=SVD-1001&amp;k=k{32}/);
  assert.match(m.html, /2 × Guest posts \(DR50\+\)/);
  assert.ok(!m.html.includes('<b>'));
  assert.ok(m.html.includes('Asha &lt;b&gt;'));
  assert.match(m.text, /Total: \$537/);
});

test('order email without bank details offers PayPal only', () => {
  const m = customerOrderEmail(order, { bank: null, origin: 'https://svedsolution.com' });
  assert.ok(!m.html.includes('bank transfer'));
});

test('payment confirmed email gives the expected date and no payment instructions', () => {
  const m = paymentConfirmedEmail({ ...order, status: 'paid', expected: '2027-01-05' });
  assert.equal(m.subject, 'Payment confirmed for SVD-1001: work has started');
  assert.match(m.html, /5 January 2027/);
  assert.ok(!m.html.includes('paypal.me'));
});

test('completed and cancelled emails carry the note', () => {
  assert.match(completedEmail(order, 'Links: https://x.example').html, /https:\/\/x\.example/);
  assert.match(cancelledEmail(order, 'As requested').html, /As requested/);
});

test('ownerRecipients comes from settings, never from code', () => {
  assert.deepEqual(ownerRecipients({ ORDER_EMAILS: ' A@Shop.test, b@shop.test ', CC_EMAIL: 'b@shop.test' }), ['a@shop.test', 'b@shop.test']);
  assert.deepEqual(ownerRecipients({ TO_EMAIL: 'to@shop.test' }), ['to@shop.test']);
  assert.deepEqual(ownerRecipients({}), ['hello@svedsolution.com']);
});

test('sendEmail is skipped without RESEND_KEY and posts to Resend with it', async () => {
  const cap = captureFetch();
  try {
    assert.equal(await sendEmail({}, { to: ['a@b.co'], subject: 'x', html: '', text: '' }), false);
    assert.equal(cap.calls.length, 0);
    assert.equal(await sendEmail({ RESEND_KEY: 're_test' }, { to: ['a@b.co'], subject: 'x', html: '<p>x</p>', text: 'x' }), true);
    assert.equal(cap.calls[0].url, 'https://api.resend.com/emails');
    assert.equal(cap.calls[0].body.from, 'SVED Solution <noreply@send.svedsolution.com>');
  } finally { cap.restore(); }
});

test('notifyNewOrder emails customer and owner and posts a Sheet row', async () => {
  const cap = captureFetch();
  try {
    await notifyNewOrder(ENV, order, null, 'https://svedsolution.com');
    const resend = cap.calls.filter(c => c.url === 'https://api.resend.com/emails');
    assert.equal(resend.length, 2);
    assert.ok(resend.some(c => c.body.to.includes('asha@example.com')));
    assert.ok(resend.some(c => c.body.to.includes('orders@shop.test')));
    const sheet = cap.calls.find(c => c.url === 'https://sheet.test/hook');
    assert.equal(sheet.body.type, 'order');
    assert.equal(sheet.body.event, 'order_placed');
    assert.equal(sheet.body.id, 'SVD-1001');
    assert.equal(sheet.body.lines, '2 × Guest posts (DR50+) $458; 1 × Blog posts (Standard) $79');
  } finally { cap.restore(); }
});

test('notifyPaymentSubmitted emails the owner only', async () => {
  const cap = captureFetch();
  try {
    await notifyPaymentSubmitted(ENV, { ...order, status: 'payment_submitted', payMethod: 'paypal', txnId: '5TY05013RG002845M' });
    const resend = cap.calls.filter(c => c.url === 'https://api.resend.com/emails');
    assert.equal(resend.length, 1);
    assert.deepEqual(resend[0].body.to, ['orders@shop.test']);
    assert.match(resend[0].body.subject, /5TY05013RG002845M/);
  } finally { cap.restore(); }
});

test('notifyStatus emails the customer for paid, completed and cancelled', async () => {
  const cap = captureFetch();
  try {
    assert.equal(await notifyStatus(ENV, { ...order, status: 'paid', expected: '2027-01-05' }, 'paid', ''), true);
    assert.equal(await notifyStatus(ENV, order, 'completed', 'Done'), true);
    assert.equal(await notifyStatus(ENV, order, 'cancelled', ''), true);
    assert.equal(await notifyStatus(ENV, order, 'payment_submitted', ''), false);
    const subjects = cap.calls.filter(c => c.url.includes('resend')).map(c => c.body.subject);
    assert.deepEqual(subjects, [
      'Payment confirmed for SVD-1001: work has started',
      'Order SVD-1001 is complete',
      'Order SVD-1001 has been cancelled'
    ]);
  } finally { cap.restore(); }
});

test('sheet rows neutralise cells that would run as formulas', () => {
  const evil = { ...order, customer: { ...order.customer, name: '=HYPERLINK("x")' } };
  assert.equal(sheetRow(evil, 'order_placed').name, `'=HYPERLINK("x")`);
  assert.equal(sheetRow(order, 'order_placed').name, 'Asha <b>');
  assert.equal(sheetRow(order, 'order_placed').total, 537);
});

test('notify functions resolve on a malformed order and never throw', async () => {
  const cap = captureFetch();
  try {
    const bad = { id: 'SVD-1' };
    await notifyNewOrder(ENV, bad, null, 'https://svedsolution.com');
    await notifyPaymentSubmitted(ENV, bad);
    assert.equal(await notifyStatus(ENV, bad, 'paid', ''), false);
  } finally { cap.restore(); }
});

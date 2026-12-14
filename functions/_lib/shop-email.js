/**
 * Order emails (via Resend) and Google Sheet rows. A missing RESEND_KEY or a
 * failing Sheet never fails an order: the order is already stored.
 *
 * Owner inboxes come from the ORDER_EMAILS setting (comma-separated), so no
 * personal address is kept in the code.
 */
import { esc, money, STATUS_LABELS } from './shop.js';

// Same Apps Script Web App as functions/api/contact.js. Override with SHEET_WEBHOOK_URL.
export const SHEET_WEBHOOK_DEFAULT =
  'https://script.google.com/macros/s/AKfycbz1mhzRzL40O8IaD1kH7YaoZTCpArh3uRkbgFWC-bHFncOgFjqg-0mQ2bi4JOgfH9nD5g/exec';
const FROM = 'SVED Solution <noreply@send.svedsolution.com>';
const REPLY_TO = 'hello@svedsolution.com';

export function ownerRecipients(env) {
  const main = String(env.ORDER_EMAILS || env.TO_EMAIL || REPLY_TO).split(',');
  return [...new Set([...main, env.CC_EMAIL || ''].map(a => a.trim().toLowerCase()).filter(Boolean))];
}

const lineText = l => `${l.qty} × ${l.name} (${l.option}) ${money(l.subtotal)}`;
const linesText = order => order.lines.map(lineText).join('; ');

function longDate(iso) {
  if (!iso) return '';
  return new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function linesTable(order) {
  const rows = order.lines.map(l =>
    `<tr><td style="padding:6px 0;border-bottom:1px solid #e5e7eb">${esc(`${l.qty} × ${l.name} (${l.option})`)}</td>`
    + `<td style="padding:6px 0;border-bottom:1px solid #e5e7eb;text-align:right">${money(l.subtotal)}</td></tr>`).join('');
  return `<table style="width:100%;border-collapse:collapse;font-size:14px">${rows}`
    + `<tr><td style="padding:10px 0;font-weight:bold">Total</td><td style="padding:10px 0;text-align:right;font-weight:bold">${money(order.total)}</td></tr></table>`;
}

function wrap(title, inner) {
  return `<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;color:#0B1219;line-height:1.5">`
    + `<h2 style="font-size:20px;margin:0 0 16px">${esc(title)}</h2>${inner}`
    + `<p style="color:#5b6875;font-size:13px;margin-top:28px">SVED Solution · hello@svedsolution.com · svedsolution.com</p></div>`;
}

function bankBlock(bank, order) {
  if (!bank) return '';
  const rows = bank.lines.map(l => `<div>${esc(l)}</div>`).join('');
  return `<h3 style="font-size:16px;margin:20px 0 8px">Or pay by bank transfer (${esc(bank.region)})</h3>`
    + `<div style="font-family:monospace;font-size:13px;background:#f3f4f6;padding:12px;border-radius:6px">${rows}</div>`
    + `<p>Amount: <strong>${money(order.total)} USD</strong>. Payment reference: <strong>${esc(order.id)}</strong>.</p>`;
}

export function customerOrderEmail(order, { bank, origin }) {
  const payUrl = `${origin}/order/pay/?id=${encodeURIComponent(order.id)}&k=${order.key}`;
  const unpaid = order.status === 'awaiting_payment';
  const pay = unpaid
    ? `<h3 style="font-size:16px;margin:24px 0 8px">How to pay</h3>`
      + `<p><a href="${esc(order.payLink)}" style="background:#00FFB2;color:#0B1219;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:bold">Pay ${money(order.total)} with PayPal</a></p>`
      + `<p>Please write <strong>${esc(order.id)}</strong> in the PayPal note.</p>`
      + bankBlock(bank, order)
      + `<p>When you have paid, <a href="${esc(payUrl)}">enter your transaction ID or transfer reference here</a> so we can match your payment.</p>`
    : `<p>We have your payment details and are checking them now.</p>`;
  const html = wrap(`Thank you, we have your order ${order.id}`,
    `<p>Hi ${esc(order.customer.name)},</p><p>Your order is in process. Here is what you ordered:</p>`
    + linesTable(order) + pay
    + `<p>Work starts as soon as we confirm your payment. Questions? Reply to this email.</p>`);
  const text = [`Order ${order.id}`, ...order.lines.map(lineText), `Total: ${money(order.total)}`,
    unpaid ? `Pay with PayPal: ${order.payLink} (write ${order.id} in the note)` : '',
    unpaid && bank ? `Bank transfer (${bank.region}):\n${bank.lines.join('\n')}\nReference: ${order.id}` : '',
    unpaid ? `Then enter your transaction ID here: ${payUrl}` : ''].filter(Boolean).join('\n');
  return { to: [order.customer.email], subject: `Order ${order.id} received: ${money(order.total)}`, html, text, reply_to: REPLY_TO };
}

export function ownerOrderEmail(order, to) {
  const c = order.customer;
  const details = order.lines.map(l => `<li>${esc(lineText(l))}${l.target ? `<br>Target: ${esc(l.target)}` : ''}${l.instructions ? `<br>Notes: ${esc(l.instructions)}` : ''}</li>`).join('');
  const html = wrap(`New order ${order.id}: ${money(order.total)}`,
    `<p><strong>${esc(c.name)}</strong> &lt;${esc(c.email)}&gt;<br>${esc(c.company)} · ${esc(c.website)} · ${esc(c.country)}</p>`
    + `<ul>${details}</ul>${c.notes ? `<p>Notes: ${esc(c.notes)}</p>` : ''}<p>Status: ${esc(STATUS_LABELS[order.status])}</p>`);
  return { to, subject: `New order ${order.id}: ${money(order.total)} from ${c.name}`, html, text: `${order.id}\n${linesText(order)}`, reply_to: c.email };
}

export function ownerPaymentEmail(order, to) {
  const html = wrap(`Payment ID for ${order.id}`,
    `<p>${esc(order.customer.name)} says they paid ${money(order.total)} by ${order.payMethod === 'bank' ? 'bank transfer' : 'PayPal'}.</p>`
    + `<p>Transaction ID or reference: <strong>${esc(order.txnId)}</strong></p>`
    + `<p>Check it, then mark the order as paid on the orders page.</p>`);
  return { to, subject: `Payment ID for ${order.id}: ${order.payMethod} ${order.txnId}`, html, text: `${order.id} ${order.payMethod} ${order.txnId}`, reply_to: order.customer.email };
}

export function paymentConfirmedEmail(order) {
  const when = longDate(order.expected);
  const html = wrap(`Payment confirmed for ${order.id}`,
    `<p>Hi ${esc(order.customer.name)},</p><p>We have received your payment and work has started.</p>`
    + linesTable(order)
    + (when ? `<p>Expected delivery: <strong>${esc(when)}</strong>.</p>` : '')
    + `<p>If we need anything from you, we will email you.</p>`);
  return { to: [order.customer.email], subject: `Payment confirmed for ${order.id}: work has started`, html, text: `Payment confirmed for ${order.id}. ${when ? 'Expected delivery: ' + when : ''}`, reply_to: REPLY_TO };
}

export function completedEmail(order, note) {
  const html = wrap(`Order ${order.id} is complete`,
    `<p>Hi ${esc(order.customer.name)},</p><p>Your order is complete.</p>`
    + (note ? `<p style="white-space:pre-line">${esc(note)}</p>` : '')
    + `<p>Thank you for ordering from SVED Solution.</p>`);
  return { to: [order.customer.email], subject: `Order ${order.id} is complete`, html, text: `Order ${order.id} is complete.\n${note || ''}`, reply_to: REPLY_TO };
}

export function cancelledEmail(order, note) {
  const html = wrap(`Order ${order.id} has been cancelled`,
    `<p>Hi ${esc(order.customer.name)},</p><p>Your order has been cancelled.</p>`
    + (note ? `<p style="white-space:pre-line">${esc(note)}</p>` : '')
    + `<p>If you paid, any refund goes back by the method you used. Questions? Reply to this email.</p>`);
  return { to: [order.customer.email], subject: `Order ${order.id} has been cancelled`, html, text: `Order ${order.id} has been cancelled.\n${note || ''}`, reply_to: REPLY_TO };
}

export async function sendEmail(env, msg) {
  if (!env.RESEND_KEY) {
    console.log('EMAIL NOT SENT (no RESEND_KEY):', msg.subject);
    return false;
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env.RESEND_KEY}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: env.FROM_EMAIL || FROM, to: msg.to, reply_to: msg.reply_to, subject: msg.subject, html: msg.html, text: msg.text })
    });
    if (!res.ok) console.log('Resend returned', res.status);
    return res.ok;
  } catch (e) {
    console.log('Resend failed', e.message);
    return false;
  }
}

/** Stops a Sheet cell being read as a formula (=, +, -, @, tab, CR). Numbers pass through. */
const safeCell = v => (typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? "'" + v : v);

export function sheetRow(order, event) {
  const c = order.customer;
  const row = {
    type: 'order', event, received: new Date().toISOString(), id: order.id, status: order.status,
    name: c.name, email: c.email, company: c.company, website: c.website, country: c.country,
    total: order.total, lines: linesText(order), method: order.payMethod, txnId: order.txnId
  };
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, safeCell(v)]));
}

export async function postToSheet(env, row) {
  try {
    const res = await fetch(env.SHEET_WEBHOOK_URL || SHEET_WEBHOOK_DEFAULT, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(row), redirect: 'follow'
    });
    return res.ok;
  } catch (e) {
    console.log('Sheet webhook failed', e.message);
    return false;
  }
}

export async function notifyNewOrder(env, order, bank, origin) {
  try {
    await Promise.all([
      sendEmail(env, customerOrderEmail(order, { bank, origin })),
      sendEmail(env, ownerOrderEmail(order, ownerRecipients(env))),
      postToSheet(env, sheetRow(order, 'order_placed'))
    ]);
  } catch (e) {
    console.log('Notify failed', e.message);
  }
}

export async function notifyPaymentSubmitted(env, order) {
  try {
    await Promise.all([
      sendEmail(env, ownerPaymentEmail(order, ownerRecipients(env))),
      postToSheet(env, sheetRow(order, 'payment_submitted'))
    ]);
  } catch (e) {
    console.log('Notify failed', e.message);
  }
}

/** Customer email for paid, completed and cancelled. Returns whether one was sent. */
export async function notifyStatus(env, order, status, note) {
  try {
    const build = { paid: () => paymentConfirmedEmail(order), completed: () => completedEmail(order, note), cancelled: () => cancelledEmail(order, note) }[status];
    if (!build) return false;
    const [sent] = await Promise.all([sendEmail(env, build()), postToSheet(env, sheetRow(order, status))]);
    return sent;
  } catch (e) {
    console.log('Notify failed', e.message);
    return false;
  }
}

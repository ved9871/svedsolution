/**
 * Order logic shared by the shop Functions. No request handling here, so it
 * can be tested under plain Node.
 *
 * Prices always come from the catalogue (generated from data/shop-catalog.json);
 * anything the browser sends about prices is ignored.
 */
import CATALOG from './shop-catalog.js';

export class ShopError extends Error {
  constructor(message) { super(message); this.status = 400; }
}

export const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
});

export const esc = s => String(s == null ? '' : s)
  .replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const money = n => '$' + Number(n).toLocaleString('en-US');

export const clip = (v, n) => String(v == null ? '' : v).trim().slice(0, n);

export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

export const STATUS_LABELS = {
  awaiting_payment: 'Awaiting payment',
  payment_submitted: 'Payment ID submitted',
  paid: 'Paid, in progress',
  completed: 'Completed',
  cancelled: 'Cancelled'
};

const NEXT = {
  awaiting_payment: ['payment_submitted', 'paid', 'cancelled'],
  payment_submitted: ['paid', 'cancelled'],
  paid: ['completed', 'cancelled'],
  completed: [],
  cancelled: []
};

export function canTransition(from, to) {
  return (NEXT[from] || []).includes(to);
}

export function findSku(sku) {
  const [slug, key] = String(sku || '').split(':');
  const family = CATALOG.families.find(f => f.slug === slug);
  const option = family && family.options.find(o => o.key === key);
  return option ? { family, option } : null;
}

export function priceLines(rawLines) {
  if (!Array.isArray(rawLines) || rawLines.length === 0) throw new ShopError('Your basket is empty.');
  if (rawLines.length > 30) throw new ShopError('Please split this into orders of 30 lines or fewer.');
  const lines = rawLines.map(raw => {
    const hit = findSku(raw && raw.sku);
    if (!hit) throw new ShopError('One of the services in your basket is no longer available. Please remove it and try again.');
    const { family, option } = hit;
    const qty = Number(raw.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > family.max_qty) {
      throw new ShopError(`Quantity for ${family.name} must be between 1 and ${family.max_qty}.`);
    }
    return {
      sku: `${family.slug}:${option.key}`,
      name: family.name,
      option: option.label,
      qty,
      unit: option.price,
      subtotal: option.price * qty,
      target: clip(raw.target, 500),
      instructions: clip(raw.instructions, 2000),
      delivery_days: family.delivery_days
    };
  });
  return { lines, total: lines.reduce((sum, l) => sum + l.subtotal, 0) };
}

export function validateCustomer(d) {
  const c = {
    name: clip(d.name, 120),
    email: clip(d.email, 200).toLowerCase(),
    company: clip(d.company, 160),
    website: clip(d.website, 300),
    country: ['UK', 'US', 'Other'].includes(d.country) ? d.country : '',
    notes: clip(d.notes, 4000)
  };
  if (!c.name) throw new ShopError('Please enter your name.');
  if (!EMAIL_RE.test(c.email)) throw new ShopError('Please enter a valid email address.');
  if (!c.country) throw new ShopError('Please choose your country.');
  if (d.terms !== true) throw new ShopError('Please accept the order terms.');
  return c;
}

export function payLink(total) {
  return `https://paypal.me/${CATALOG.paypal_handle}/${total}USD`;
}

/** PayPal transaction IDs and bank references: letters, numbers and hyphens. */
export function cleanTxnId(v) {
  const t = String(v == null ? '' : v).replace(/\s+/g, '').toUpperCase();
  return /^[A-Z0-9-]{6,40}$/.test(t) ? t : '';
}

/**
 * Receiving bank details come only from Cloudflare secrets, never the repo.
 * UK customers get the UK account when one is set; everyone else the US one.
 */
export function bankDetailsFor(country, env) {
  const read = name => {
    const text = String((env && env[name]) || '').trim();
    return text ? text.split(/\r?\n/).map(s => s.trim()).filter(Boolean) : null;
  };
  const us = read('BANK_DETAILS_US');
  const uk = read('BANK_DETAILS_UK');
  if (country === 'UK' && uk) return { region: 'UK', lines: uk };
  if (us) return { region: 'US', lines: us };
  if (uk) return { region: 'UK', lines: uk };
  return null;
}

export function addWorkingDays(date, days) {
  const d = new Date(date);
  let left = days;
  while (left > 0) {
    d.setUTCDate(d.getUTCDate() + 1);
    const w = d.getUTCDay();
    if (w !== 0 && w !== 6) left -= 1;
  }
  return d;
}

export const getKv = env => (env && (env.LEADS_KV || env.AUDIT_KV)) || null;

export async function rateLimit(kv, request, bucket, max) {
  const ip = request.headers.get('cf-connecting-ip') || 'anon';
  const key = `rl:${bucket}:${ip}`;
  const hits = parseInt(await kv.get(key) || '0', 10);
  if (hits >= max) return false;
  await kv.put(key, String(hits + 1), { expirationTtl: 3600 });
  return true;
}

const randomKey = () => crypto.randomUUID().replace(/-/g, '');
const ID_RE = /^SVD-\d{4,7}$/;

async function nextOrderId(kv) {
  let n = parseInt(await kv.get('order:seq') || '1000', 10);
  for (let i = 0; i < 50; i++) {
    n += 1;
    const id = `SVD-${n}`;
    if (!(await kv.get(`order:${id}`))) {
      await kv.put('order:seq', String(n));
      return id;
    }
  }
  throw new Error('Could not allocate an order number.');
}

export async function createOrder(kv, { customer, lines, total, ipCountry }) {
  const now = new Date().toISOString();
  const base = {
    key: randomKey(), created: now, status: 'awaiting_payment', customer, lines, total,
    currency: 'USD', ipCountry: ipCountry || '', payLink: payLink(total), payMethod: '', txnId: '',
    expected: '', history: [{ at: now, status: 'awaiting_payment', note: '' }]
  };
  if (!kv) return { id: `SVD-T${Date.now().toString().slice(-7)}`, ...base, stored: false };
  // KV has no transactions. Write, read back, and take a new number if a
  // simultaneous order claimed the same one.
  for (let attempt = 0; attempt < 5; attempt++) {
    const order = { id: await nextOrderId(kv), ...base };
    await kv.put(`order:${order.id}`, JSON.stringify(order));
    const check = JSON.parse(await kv.get(`order:${order.id}`) || 'null');
    if (check && check.key === order.key) return { ...order, stored: true };
  }
  throw new Error('Could not store the order.');
}

export async function loadOrder(kv, id) {
  if (!kv || !ID_RE.test(String(id || ''))) return null;
  try { return JSON.parse(await kv.get(`order:${id}`) || 'null'); } catch { return null; }
}

export async function saveOrder(kv, order) {
  const { stored, ...record } = order;
  await kv.put(`order:${record.id}`, JSON.stringify(record));
}

export async function loadForCustomer(kv, id, key) {
  const order = await loadOrder(kv, id);
  return order && safeEqual(String(key || ''), order.key) ? order : null;
}

export function publicOrder(o) {
  return {
    id: o.id,
    status: o.status,
    statusLabel: STATUS_LABELS[o.status] || o.status,
    created: o.created,
    name: o.customer.name,
    country: o.customer.country,
    lines: o.lines.map(l => ({ name: l.name, option: l.option, qty: l.qty, unit: l.unit, subtotal: l.subtotal })),
    total: o.total,
    payLink: o.payLink,
    payMethod: o.payMethod,
    txnSubmitted: Boolean(o.txnId),
    expected: o.expected || ''
  };
}

/** Length-safe, non-short-circuiting comparison so timing does not leak secrets. */
export function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Admin calls send the existing ADMIN_TOKEN as a Bearer header (never in the URL). */
export function isAdmin(request, env) {
  const supplied = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  return Boolean(env.ADMIN_TOKEN) && safeEqual(supplied, env.ADMIN_TOKEN);
}

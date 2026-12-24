// Checks how the free audit reads robots.txt rules for AI crawlers.
// Run: node --test tests/audit-robots.test.mjs
//
// Runs the real endpoint with only the network replaced. This file sits outside
// functions/ because Cloudflare turns every file in there into a live address.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onRequestPost } from '../functions/api/audit.js';

const PAGE = '<!doctype html><html lang="en"><head><title>Example shop</title></head>' +
  '<body><h1>Example shop</h1><p>' + 'Plain words about the shop. '.repeat(80) + '</p></body></html>';

async function audit(robotsTxt) {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const { pathname, hostname } = new URL(typeof input === 'string' ? input : input.url);
    if (hostname !== 'example.com') return new Response('', { status: 503 });
    if (pathname === '/') return new Response(PAGE, { headers: { 'content-type': 'text/html' } });
    if (pathname === '/robots.txt') return new Response(robotsTxt, { headers: { 'content-type': 'text/plain' } });
    return new Response('', { status: 404 });
  };
  try {
    const res = await onRequestPost({
      request: new Request('https://svedsolution.com/api/audit', {
        method: 'POST', body: JSON.stringify({ url: 'https://example.com' })
      }),
      env: {}
    });
    const result = await res.json();
    assert.equal(res.status, 200, JSON.stringify(result));
    const checks = result.checks || result.groups.flatMap(g => g.checks);
    return { score: result.score, check: checks.find(c => c.label === 'AI assistants are allowed in') };
  } finally {
    globalThis.fetch = realFetch;
  }
}

const block = (...bots) => bots.map(b => `User-agent: ${b}\nDisallow: /\n`).join('\n');
const OPEN = 'User-agent: *\nAllow: /\n';

test('nothing blocked passes with no advice', async () => {
  const { check } = await audit(OPEN);
  assert.equal(check.state, 'ok');
  assert.match(check.detail, /does not block any/);
});

for (const bot of ['ChatGPT-User', 'Perplexity-User']) {
  test(`blocking only ${bot} costs no points and is explained`, async () => {
    const open = await audit(OPEN);
    const { score, check } = await audit(block(bot));
    assert.equal(check.state, 'ok');
    assert.equal(score, open.score);
    assert.match(check.detail, new RegExp(bot));
    assert.match(check.detail, /may ignore robots\.txt/);
    assert.doesNotMatch(check.detail, /does not block any/);
  });
}

for (const bot of ['OAI-SearchBot', 'PerplexityBot', 'Claude-SearchBot']) {
  test(`blocking only ${bot} is a problem`, async () => {
    const open = await audit(OPEN);
    const { score, check } = await audit(block(bot));
    assert.equal(check.state, 'bad');
    assert.ok(score < open.score);
    assert.match(check.detail, new RegExp(`blocks ${bot}\\.`));
    assert.ok(check.fix);
  });
}

test('blocking only Claude-User needs work, because Claude obeys the rule', async () => {
  const { check } = await audit(block('Claude-User'));
  assert.equal(check.state, 'warn');
  assert.match(check.detail, /Claude-User/);
  assert.ok(check.fix);
});

test('blocking only training crawlers still passes', async () => {
  const { check } = await audit(block('GPTBot', 'CCBot'));
  assert.equal(check.state, 'ok');
  assert.match(check.detail, /GPTBot, CCBot/);
});

test('blocking everything names only the search crawlers as the problem', async () => {
  const { check } = await audit('User-agent: *\nDisallow: /\n');
  assert.equal(check.state, 'bad');
  assert.match(check.detail, /blocks OAI-SearchBot, PerplexityBot, Claude-SearchBot\./);
  assert.match(check.detail, /ChatGPT-User, Perplexity-User/);
});

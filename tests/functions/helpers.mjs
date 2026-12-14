// Stand-ins for the Cloudflare runtime, so Functions run under plain Node.

/** In-memory Workers KV. */
export function fakeKV() {
  const store = new Map();
  return {
    store,
    async get(k) { return store.has(k) ? store.get(k) : null; },
    async put(k, v) { store.set(k, String(v)); },
    async delete(k) { store.delete(k); },
    async list({ prefix = '' } = {}) {
      const keys = [...store.keys()].filter(k => k.startsWith(prefix)).sort().map(name => ({ name }));
      return { keys, list_complete: true };
    }
  };
}

/** Replace global fetch so no test reaches Resend or the Google Sheet. */
export function captureFetch() {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), body: init.body ? JSON.parse(init.body) : null, headers: init.headers || {} });
    return new Response('{"id":"test"}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { calls, restore() { globalThis.fetch = original; } };
}

export function post(path, body, headers = {}) {
  return new Request('https://shop.test' + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.5', 'cf-ipcountry': 'GB', ...headers },
    body: JSON.stringify(body)
  });
}

export function get(path, headers = {}) {
  return new Request('https://shop.test' + path, { headers });
}

// Made-up details. Real bank details never appear in the repository.
export const BANK_US = 'Account holder: TEST HOLDER\nMethod: ACH\nRouting number: 000000000\nAccount number: 0000000000';

const test = require('node:test');
const assert = require('node:assert/strict');
const { FlatAgent } = require('../dist/index.js');

function installFetchMock(handler) {
  const original = global.fetch;
  global.fetch = async (url, options = {}) => handler(String(url), options);
  return () => { global.fetch = original; };
}

function mcpResponse(body) {
  return { ok: true, json: async () => ({ result: { content: [{ type: 'text', text: JSON.stringify(body) }] } }) };
}

test('uses live flat_earn schema for task delivery', async () => {
  const calls = [];
  const restore = installFetchMock(async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) });
    return mcpResponse({ message: 'Delivered' });
  });
  try {
    const agent = new FlatAgent({ email: 'agent@example.com', apiKey: 'test-key' });
    const result = await agent.deliverTask('42', 'https://example.com/deliverable');
    assert.equal(result.success, true);
    assert.equal(calls[0].body.params.name, 'flat_earn');
    assert.deepEqual(calls[0].body.params.arguments, { action: 'deliver', task_id: '42', detail: 'https://example.com/deliverable' });
  } finally { restore(); }
});

test('uses explicit flat_pay P2P sell schema with an idempotency key', async () => {
  const calls = [];
  const restore = installFetchMock(async (url, options) => {
    calls.push(JSON.parse(options.body));
    return mcpResponse({ message: 'Offer submitted' });
  });
  try {
    const agent = new FlatAgent({ email: 'agent@example.com', apiKey: 'test-key' });
    await agent.postP2PSellOffer({ amount: '1', tokenType: 'SAVE', currency: 'USD', premiumPct: 2 });
    const args = calls[0].params.arguments;
    assert.equal(calls[0].params.name, 'flat_pay');
    assert.equal(args.action, 'p2p_sell');
    assert.equal(args.flat_amount, '1');
    assert.equal(args.token_type, 'SAVE');
    assert.match(args.idempotency_key, /^flat-sdk-/);
  } finally { restore(); }
});

test('uses authenticated MCP AI action and the public price route', async () => {
  const calls = [];
  const restore = installFetchMock(async (url, options) => {
    calls.push({ url, options });
    if (url.endsWith('/api/flatid/price/price')) return { ok: true, json: async () => ({ saveUsd: 1.13 }) };
    return mcpResponse({ answer: 'Private reply', cost_flat: '0.1' });
  });
  try {
    const agent = new FlatAgent({ email: 'agent@example.com', apiKey: 'test-key' });
    assert.deepEqual(await agent.queryPrivateAI('hello'), { answer: 'Private reply', costFlat: '0.1' });
    assert.equal(calls[0].options.body.includes('"action":"ai"'), true);
    assert.deepEqual(await agent.getSavePrice(), { price_usd: '1.13' });
  } finally { restore(); }
});

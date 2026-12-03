const assert = require('node:assert/strict');
const test = require('node:test');
const { createSms, unSegment } = require('../api/sms');

test('CashPay retries reuse the original body and idempotency key', async () => {
  const requests = [];
  const sms = createSms({
    base: 'https://api.example.test',
    key: 'test-key',
    sender: 'TEST',
    fetch: async (url, options) => {
      requests.push({ url, headers: options.headers, body: options.body });
      return Response.json({ operation: { messageId: 'sms-123', status: requests.length === 1 ? 'uncertain' : 'queued' } }, { status: 202 });
    }
  });
  const payload = sms.payload('243810000000', 'Bienvenue');
  await assert.rejects(sms.send(payload, 'same-operation'), { retryable: true });
  assert.equal(await sms.send(payload, 'same-operation'), 'sms-123');
  assert.deepEqual(requests[1], requests[0]);
  assert.equal(requests[0].headers.Authorization, 'Bearer test-key');
  assert.equal(requests[0].headers['Idempotency-Key'], 'same-operation');
  assert.deepEqual(JSON.parse(requests[0].body), { to: '+243810000000', message: 'Bienvenue', senderId: 'TEST' });
});

test('a rate limit keeps the request retryable and an explicit rejection does not', async () => {
  let status = 429;
  const sms = createSms({
    base: 'https://api.example.test',
    key: 'test-key',
    fetch: async () => new Response(null, { status, headers: { 'Retry-After': '90' } })
  });
  const payload = sms.payload('243810000000', 'Bienvenue');
  assert.equal(Object.hasOwn(payload, 'senderId'), false);
  await assert.rejects(sms.send(payload, 'same-operation'), { retryable: true, seconds: 90 });
  status = 422;
  await assert.rejects(sms.send(payload, 'same-operation'), error => !error.retryable && /422/.test(error.message));
});

test('a credit covers one GSM or Unicode segment including extended characters', () => {
  assert.equal(unSegment('é'.repeat(160)), true);
  assert.equal(unSegment('é'.repeat(161)), false);
  assert.equal(unSegment('^'.repeat(80)), true);
  assert.equal(unSegment('^'.repeat(81)), false);
  assert.equal(unSegment('—'.repeat(70)), true);
  assert.equal(unSegment('🙂'.repeat(36)), false);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { Failure, requestEngine } from '../src/engines.js';

const key = 'synthetic-fixture';
const url = 'https://example.com/story?a=1&b=2';
const query = 'example 你好 & #1';
const search = { engine: 'exa', op: 'search', input: { query, maxResults: 2 }, key };
const page = { engine: 'jina', op: 'fetch', input: { url } };
const reply = (args, data, status = 200, headers) => requestEngine(args, async () =>
  new Response(typeof data === 'string' ? data : JSON.stringify(data), { status, headers }));

const providers = {
  keenable: ['api.keenable.ai/v1/search', 'api.keenable.ai/v1/fetch', 'max_results', { snippet: 'A' },
    { results: [{ status: 'ok', content: 'page', truncated: true }] }],
  exa: ['api.exa.ai/search', 'api.exa.ai/contents', 'numResults', { highlights: ['A', 'B'] },
    { results: [{ text: 'page' }] }],
  tavily: ['api.tavily.com/search', 'api.tavily.com/extract', 'max_results', { content: 'A' },
    { results: [{ raw_content: 'page' }] }],
  firecrawl: ['api.firecrawl.dev/v2/search', 'api.firecrawl.dev/v2/scrape', 'limit', { description: 'A' },
    { data: { metadata: { sourceURL: url, statusCode: 200 }, markdown: 'page' } }],
};

// Every request uses a fetch-compatible fixture; no credentials, DNS or sockets.
for (const [engine, [searchPath, fetchPath, count, snippet, article]] of Object.entries(providers)) {
  test(`${engine}: credentials are confined to the correct endpoint and responses match the web service`, async () => {
    const rows = [{ url, title: 'Title', publishedDate: '2026-01-01', ...snippet }];
    const calls = [];
    const transport = async (endpoint, options) => {
      calls.push({ endpoint, ...options });
      const results = engine === 'firecrawl' ? { data: { web: rows } } : { results: rows };
      return Response.json(calls.length === 1 ? results : article);
    };
    assert.deepEqual(await requestEngine({ ...search, engine }, transport), {
      sources: [{ url, title: 'Title', publishedAt: '2026-01-01', snippet: engine === 'exa' ? 'A B' : 'A' }],
      truncated: false,
    });
    assert.deepEqual(await requestEngine({ ...page, engine, key }, transport), {
      url, statusCode: 200, body: { kind: 'text', content: 'page' }, truncated: engine === 'keenable',
    });
    assert.deepEqual(calls.map(r => r.endpoint), [`https://${searchPath}`, `https://${fetchPath}`]);
    for (const request of calls) {
      assert.equal(request.redirect, 'manual');
      assert.equal(request.method, 'POST');
      assert.equal(request.body.includes(key), false);
      const auth = ['exa', 'keenable'].includes(engine) ? { 'x-api-key': key } : { authorization: `Bearer ${key}` };
      assert.deepEqual(request.headers, { 'content-type': 'application/json', accept: 'application/json', ...auth });
    }
    const [params, target] = calls.map(r => JSON.parse(r.body));
    assert.equal(params.query, query);
    assert.equal(params[count], 2);
    assert.equal(target.url ?? target.urls[0], url);
  });
}

for (const provider of ['keenable', 'firecrawl']) {
  const engine = provider + '-free';
  test(`${engine}: search only, identical payload and parser, no credentials even if a key is supplied`, async () => {
    const results = [{ url, title: 'Public', description: 'Summary' }];
    const calls = [];
    const transport = async (endpoint, init) => {
      calls.push({ endpoint, ...init });
      return Response.json(provider === 'keenable' ? { results } : { data: { web: results } });
    };
    const paid = await requestEngine({ ...search, engine: provider }, transport);
    assert.deepEqual(await requestEngine({ ...search, engine }, transport), paid);
    assert.deepEqual(await requestEngine({ ...search, engine, key: undefined }, transport), paid);
    for (const request of calls.slice(1)) {
      assert.equal(request.method, 'POST');
      assert.equal(request.redirect, 'manual');
      assert.equal(request.endpoint, 'https://' + providers[provider][0] + (provider === 'keenable' ? '/public' : ''));
      assert.equal(request.body, calls[0].body);
      assert.deepEqual(request.headers, { 'content-type': 'application/json', accept: 'application/json',
        ...(provider === 'keenable' && { 'X-Keenable-Title': 'Light Search for DeepSeek Harness' }) });
      assert.equal(JSON.stringify(request).includes(key), false);
    }
    await assert.rejects(requestEngine({ ...page, engine, key }, transport), { code: 'rejected' });
    assert.equal(calls.length, 3);
    await assert.rejects(reply({ ...search, engine }, '', 429), { code: 'rate_limit', scope: 'engine' });
    await assert.rejects(reply({ ...search, engine }, { error: 'out of credits' }), { code: 'quota', scope: 'engine' });
  });
}

test('Jina uses an anonymous GET, returns text, and distinguishes target and reader statuses', async () => {
  let request;
  const result = await requestEngine({ ...page, key }, async (endpoint, init) => {
    request = { endpoint, ...init };
    return new Response(`Title: Page\nURL Source: ${url}\nWarning: Target URL returned error 404: Not Found\n\nMarkdown Content:\nMissing`);
  });
  assert.equal(request.endpoint, 'https://r.jina.ai/' + url);
  assert.equal(request.method, 'GET');
  assert.equal(request.redirect, 'manual');
  assert.equal(JSON.stringify(request).includes(key), false);
  assert.deepEqual(result, { url, body: { kind: 'text', content: 'Missing' }, statusCode: 404, truncated: false });
  assert.equal((await reply(page, 'Markdown Content:\nWarning: Target URL returned error 500')).statusCode, 200);
  assert.equal((await reply(page, 'Warning: Target URL returned error 403\nMarkdown Content:\nAccess denied')).statusCode, 403);
  await assert.rejects(reply(page, 'Reader failed', 503), { code: 'unavailable', scope: 'engine' });
  await assert.rejects(reply(page, 'Slow down', 429), { code: 'rate_limit', scope: 'engine' });
  assert.equal((await reply({ ...page, engine: 'firecrawl', key }, {
    data: { metadata: { sourceURL: 'file:///unsafe', statusCode: 410 } },
  })).statusCode, 410);
});

test('search filters invalid links, deduplicates canonical URLs, caps fields and signals truncation', async () => {
  const result = await reply(search, { results: [
    null, { url: 'https://example.com?api_key=private' }, { url: 'javascript:alert()' }, { url: 'https://user:pass@example.com' },
    { url, title: 'T'.repeat(500), snippet: 'A'.repeat(799) + '😀' }, { url: url + '#fragment' },
    { url: 'https://example.com/2', published_at: '2025' }, { url: 'https://example.com/3' },
  ] });
  assert.equal(result.truncated, true);
  assert.deepEqual(result.sources, [{ url, title: 'T'.repeat(400), snippet: 'A'.repeat(799) },
    { url: 'https://example.com/2', publishedAt: '2025' }]);
});

test('failover on empty, malformed, blocked or oversized responses; bounded UTF-16 text', async () => {
  await assert.rejects(reply(search, { results: [] }), { code: 'empty' });
  await assert.rejects(reply(search, { results: [{}] }), { code: 'bad_response' });
  await assert.rejects(reply(search, '{'), { code: 'bad_response', scope: 'engine' });
  await assert.rejects(reply(search, { results: {} }), { code: 'bad_response', scope: 'engine' });
  await assert.rejects(reply(page, 'Title: empty\nMarkdown Content:\n '), { code: 'empty' });
  await assert.rejects(reply(page, '# Just a moment...'), { code: 'blocked' });
  await assert.rejects(reply(page, 'A'.repeat(4 * 1024 * 1024 + 1)), { code: 'oversized' });
  const result = await reply(page, 'x'.repeat(99_999) + '😀');
  assert.equal(result.body.content, 'x'.repeat(99_999));
  assert.equal(result.truncated, true);
});

test('distinguish key cooldown, service outage, rejection and policy block without exposing upstream details', async () => {
  for (const [status, detail, code, scope, retryMs] of [
    [401, '', 'auth', 'key', 600_000], [403, '', 'auth', 'key', 600_000],
    [402, '', 'quota', 'key', 900_000], [432, '', 'quota', 'key', 900_000], [433, '', 'quota', 'key', 900_000],
    [400, 'insufficient_credits', 'quota', 'key', 900_000], [403, 'robots.txt', 'blocked', 'request', 0],
    [429, '', 'rate_limit', 'key', 30_000], [503, '', 'unavailable', 'engine', 0], [408, '', 'unavailable', 'engine', 0],
    [302, '', 'rejected', 'request', 0], [422, '', 'rejected', 'request', 0],
  ]) {
    await assert.rejects(reply(search, `${detail} ${key}`, status), err =>
      err instanceof Failure && err.code === code && err.scope === scope && err.retryMs === retryMs && err.message === code);
  }
  await assert.rejects(reply(search, '', 429, { 'retry-after': '7' }), { retryMs: 7000 });
  await assert.rejects(requestEngine(search, async () => { throw new Error(key); }), { message: 'network', scope: 'engine' });
  await assert.rejects(reply(search, { results: [{ url, title: key }] }), { message: 'bad_response' });
  const quoted = 'synthetic-"fixture';
  await assert.rejects(reply({ ...search, key: quoted }, { results: [{ url, title: quoted }] }), { code: 'bad_response' });
  const content = 'Text https://user:private@example.com/ https://example.com?token=private Authorization: Bearer private'
    + ' https://example.com/#access_token=private "api_key":"private"';
  assert.doesNotMatch((await reply(page, content)).body.content, /private/);
  assert.doesNotMatch((await reply(search, { results: [{ url, snippet: content }] })).sources[0].snippet, /private/);
  const masked = await reply(page, 'token=a '.repeat(15_000));
  assert.ok(masked.truncated && masked.body.content.length <= 100_000);
});

test('do not dispatch unsupported routes, untrusted URLs, missing keys or pre-cancelled requests', async () => {
  let calls = 0;
  const transport = async () => { calls++; };
  for (const request of [
    { ...search, engine: 'jina' }, { ...page, engine: 'unknown' }, { ...search, key: '' },
    { ...page, input: { url: 'http://localhost/admin' } }, { ...page, input: { url: 'https://example.com?access_token=private' } },
  ]) await assert.rejects(requestEngine(request, transport), Failure);
  await assert.rejects(requestEngine({ ...search, signal: AbortSignal.abort() }, transport), { name: 'AbortError' });
  assert.equal(calls, 0);
});

test('client cancellation and the per-attempt deadline are forwarded and remain distinguishable', async t => {
  const transport = (_, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  const caller = new AbortController();
  const request = requestEngine({ ...page, signal: caller.signal }, transport);
  caller.abort();
  await assert.rejects(request, { name: 'AbortError' });
  const deadline = new AbortController();
  t.mock.method(AbortSignal, 'timeout', () => deadline.signal);
  const expired = requestEngine(page, transport);
  deadline.abort();
  await assert.rejects(expired, { code: 'timeout', scope: 'engine' });
});

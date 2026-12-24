import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import { EventEmitter } from 'node:events';
import http from 'node:http';
import https from 'node:https';
import { Duplex, Readable } from 'node:stream';
import test from 'node:test';
import { checkHost, directFetch, publicUrl } from '../src/direct.js';

const page = 'https://docs.example.com/';
const ipv4 = { address: '93.184.216.34', family: 4 };
const ipv6 = { address: '2606:4700:4700::1111', family: 6 };
const fake = { address: '198.18.1.22', family: 4 };
const local = { address: '10.0.0.1', family: 4 };
const fetchPage = (url = page, signal) => directFetch({ input: { url }, signal });

// Mock the transport, not the provider. No socket is opened, including on failures.
function network(t, responses = [], resolve = async () => [ipv4]) {
  const lookups = t.mock.method(dns, 'lookup', resolve);
  const requests = [];
  for (const transport of [http, https]) {
    t.mock.method(transport, 'get', (url, options, callback) => {
      const request = new EventEmitter();
      const reply = responses[requests.length] ?? new Error('unexpected request');
      requests.push({ url, options, transport, reply });
      queueMicrotask(() => {
        if (reply instanceof Error) request.emit('error', reply);
        else callback(reply);
      });
      return request;
    });
  }
  return { lookups, requests };
}

function response(chunks = [], statusCode = 200, headers = {}) {
  return Object.assign(Readable.from(chunks.map(chunk => Buffer.from(chunk))), {
    statusCode, headers: { 'content-type': 'text/plain', ...headers },
  });
}

test('publicUrl canonicalizes HTTP(S) and strips fragments without DNS', t => {
  const { lookups } = network(t);
  assert.equal(publicUrl(' HTTPS://DOCS.Example.com.:443/a/../b?q=1#private '), `${page}b?q=1`);
  assert.equal(publicUrl('http://93.184.216.34'), 'http://93.184.216.34/');
  assert.equal(publicUrl(`https://[${ipv6.address}]`), `https://[${ipv6.address}]/`);
  assert.equal(publicUrl('https://例子.中国/'), 'https://xn--fsqu00a.xn--fiqs8s/');
  assert.equal(lookups.mock.callCount(), 0);
});

test('publicUrl refuses credentials, signed query parameters and private names', () => {
  for (const url of [
    null, 42, '', 'not a url', 'file:///document', '//docs.example.com/', 'https://user:pass@docs.example.com/',
    'https://@docs.example.com/', `${page}${'页'.repeat(1000)}`,
    'https://localhost./', 'https://printer/', 'http://www.localhost./', 'http://x.local/', 'http://foo.home.arpa/',
    'http://metadata.google.internal/', 'https://intranet.corp/', 'http://bad..com/', 'https://example.com\\a',
    `${page}${'a'.repeat(8192)}`, ...['X-Amz-Signature', 'X-Goog-Signature', 'api_key', 'api-key', 'apikey',
      'access_token', 'Authorization', 'signature', 'sig', 'token', 't%6fken', 'client_secret'].map(key => `${page}?p=1&${key}=redacted`),
  ]) assert.throws(() => publicUrl(url), { message: 'BLOCKED_URL' });
});

test('publicUrl rejects special-use addresses, including normalized IP literals', () => {
  for (const host of [
    '0.0.0.0', '10.0.0.1', '100.64.0.6', '127.1', '0177.0.0.1', '0x7f000001', '2130706433',
    '169.254.169.254', '168.63.129.16', '172.31.255.255', '192.168.1.1', '192.0.2.1', '198.51.100.2',
    '198.18.0.1', '198.19.255.255', '203.0.113.1', '224.0.0.9', '255.255.255.255', '[::]', '[::1]',
    '[::ffff:127.0.0.1]', '[64:ff9b::c0a8:1]', '[fc00::1]', '[fe80::1]', '[ff02::1]', '[2001:db8::1]',
    '[2002:7f00:1::]', '[3fff::1]',
  ]) assert.throws(() => publicUrl(`http://${host}/`), { message: 'BLOCKED_URL' }, host);
});

test('cloud preflight rejects all mixed/private answers but tolerates synthetic DNS only for names', async t => {
  let records = [ipv4, ipv6];
  const { lookups, requests } = network(t, [], async () => records);
  await checkHost(page);
  await checkHost(`https://${ipv4.address}/`);
  assert.equal(lookups.mock.callCount(), 1);
  assert.deepEqual(lookups.mock.calls[0].arguments, ['docs.example.com', { all: true }]);
  for (records of [[], [ipv4, local], [fake, local], [ipv6, { address: '::1', family: 6 }]]) {
    await assert.rejects(checkHost(page), { message: 'BLOCKED_HOST' });
    await assert.rejects(fetchPage(), { message: 'BLOCKED_HOST' });
  }
  records = [fake];
  await checkHost(page);
  await assert.rejects(checkHost(`https://${fake.address}/`), { message: 'BLOCKED_URL' });
  await assert.rejects(fetchPage(), { message: 'BLOCKED_HOST' });
  assert.equal(requests.length, 0);
});

test('lookup failures, aborts and DNS deadlines fail closed without exposing errors', async t => {
  const { lookups, requests } = network(t, [], async () => { throw new Error('private resolver details'); });
  await assert.rejects(checkHost(page), { message: 'DNS_FAILED' });
  await assert.rejects(fetchPage(page, AbortSignal.abort('private reason')), { message: 'ABORTED' });
  assert.equal(lookups.mock.callCount(), 1);
  lookups.mock.mockImplementation(() => new Promise(() => {}));
  const caller = new AbortController();
  const pending = fetchPage(page, caller.signal);
  caller.abort(new Error('private reason'));
  await assert.rejects(pending, { message: 'ABORTED' });
  const deadline = new AbortController();
  t.mock.method(AbortSignal, 'timeout', () => deadline.signal);
  const timed = checkHost(page);
  deadline.abort();
  await assert.rejects(timed, { message: 'DNS_FAILED' });
  assert.equal(requests.length, 0);
});

test('direct requests pin the validated IP while retaining the TLS host, status and body', async t => {
  const text = Buffer.from('中文');
  const errorPage = response([text.subarray(0, 1), text.subarray(1)], 404, { 'content-type': 'Text/HTML; charset="utf-8"' });
  const { requests, lookups } = network(t, [errorPage], async () => [ipv6, ipv4]);
  const signal = new AbortController().signal;
  assert.deepEqual(await fetchPage(`${page}#fragment`, signal), {
    url: page, statusCode: 404, body: { kind: 'html', content: '中文' }, truncated: false,
  });
  const [{ url, options, transport }] = requests;
  assert.equal(transport, https);
  assert.equal(url.hostname, 'docs.example.com');
  assert.equal(options.signal, signal);
  assert.equal(options.agent, false);
  assert.equal(options.autoSelectFamily, false);
  assert.equal(options.family, 6);
  assert.deepEqual(Object.keys(options.headers).sort(), ['Accept-Encoding', 'User-Agent']);
  assert.equal(options.headers['Accept-Encoding'], 'identity');
  let pinned;
  options.lookup(url.hostname, {}, (...args) => { pinned = args; });
  assert.deepEqual(pinned, [null, ipv6.address, 6]);
  assert.equal(lookups.mock.callCount(), 1);
});

test('native HTTP emits an anonymous origin-form GET over an in-memory connection', async t => {
  t.mock.method(dns, 'lookup', async () => [ipv4]);
  let sent = '';
  let dial;
  // Keep the real ClientRequest, Agent and response parser; replace only the TCP socket.
  t.mock.method(http.Agent.prototype, 'createConnection', options => {
    dial = options;
    return new Duplex({
      read() {},
      write(data, _encoding, done) {
        sent += data.toString('latin1');
        done();
        if (sent.endsWith('\r\n\r\n')) {
          this.push('HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok');
          this.push(null);
        }
      },
    });
  });
  const result = await fetchPage('http://docs.example.com/path?q=1#private');
  assert.equal(result.body.content, 'ok');
  assert.equal(dial.host, 'docs.example.com');
  const address = await new Promise(resolve => dial.lookup(dial.host, {}, (_error, ip) => resolve(ip)));
  assert.equal(address, ipv4.address);
  assert.match(sent, /^GET \/path\?q=1 HTTP\/1\.1\r\n/);
  assert.match(sent, /\r\nHost: docs\.example\.com\r\n/i);
  assert.doesNotMatch(sent, /cookie|authorization|private|proxy-/i);
});

test('redirects revalidate and resolve each hop; a standard HTTPS upgrade is allowed', async t => {
  const replies = [response([], 301, { location: page }), response([], 307, { location: '/next#part' }),
    response(['{}'], 200, { 'content-type': 'application/ld+json' })];
  const { requests, lookups } = network(t, replies);
  assert.deepEqual(await fetchPage('http://docs.example.com/'), {
    url: `${page}next`, statusCode: 200, body: { kind: 'text', content: '{}' }, truncated: false,
  });
  assert.equal(lookups.mock.callCount(), 3);
  assert.equal(requests[0].transport, http);
  assert.equal(requests[1].transport, https);
  assert.ok(replies.every(reply => reply.destroyed));
});

test('redirects cannot connect to a changed private answer, leak credentials, leave the origin or loop', async t => {
  const redirect = location => response([], 302, { location });
  const replies = [redirect('/next'), redirect('/?api_key=redacted'), redirect('http://docs.example.com/'),
    redirect('https://other.example.com/'), ...Array.from({ length: 6 }, () => redirect('/loop'))];
  const { lookups, requests } = network(t, replies);
  lookups.mock.mockImplementationOnce(async () => [local], 1);
  await assert.rejects(fetchPage(), { message: 'BLOCKED_HOST' });
  await assert.rejects(fetchPage(), { message: 'BLOCKED_URL' });
  for (let i = 0; i < 3; i++) await assert.rejects(fetchPage(), { message: 'REDIRECT_BLOCKED' });
  assert.equal(requests.length, replies.length);
  assert.ok(replies.every(reply => reply.destroyed));
});

test('direct output is capped without breaking UTF-16 pairs or reporting exact fits as truncated', async t => {
  const exact = 'x'.repeat(100_000);
  const overflow = response([exact.slice(1), '🌐', 'more']);
  network(t, [response([exact]), overflow, response([Buffer.alloc(1_100_000, 65)])]);
  assert.equal((await fetchPage()).truncated, false);
  const result = await fetchPage();
  assert.equal(result.truncated, true);
  assert.equal(result.body.content, exact.slice(1));
  assert.ok(overflow.destroyed);
  assert.equal((await fetchPage()).body.content.length, 100_000);
});

test('direct transport rejects binary and encoded data and sanitizes network failures', async t => {
  const replies = [response(['data'], 200, { 'content-type': 'image/png' }), response(['x\0y']),
    response(['data'], 200, { 'content-encoding': 'gzip' }), new Error('private failure details'),
    response([], 503, { 'content-type': '' })];
  network(t, replies);
  for (let i = 0; i < 3; i++) await assert.rejects(fetchPage(), { message: 'UNSUPPORTED_BODY' });
  await assert.rejects(fetchPage(), { message: 'DIRECT_FAILED' });
  assert.deepEqual(await fetchPage(), {
    url: page, statusCode: 503, body: { kind: 'text', content: '' }, truncated: false,
  });
});

test('direct page redacts sensitive links and fragments without losing HTML type', async t => {
  network(t, [response(['<a href="https://example.com/post#private">Go</a> https://example.org/?token=private'],
    200, { 'content-type': 'text/html' })]);
  const { body } = await fetchPage();
  assert.equal(body.kind, 'html');
  assert.equal(body.content, '<a href="https://example.com/post">Go</a> […]');
});

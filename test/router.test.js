import test from 'node:test';
import assert from 'node:assert/strict';
import { Router } from '../src/router.js';
import { Failure } from '../src/engines.js';

const search = { query: 'example' };
const page = { url: 'https://example.com/' };
const result = { sources: [{ url: page.url, title: 'Example' }], truncated: false };
const text = { ...page, statusCode: 200, body: { kind: 'text', content: 'Example' }, truncated: false };
function doc(ids = ['exa', 'exa', 'tavily']) {
  const row = id => ({ id, enabled: true });
  return {
    revision: 'one',
    keys: ids.map((engine, i) => ({ engine, id: String(i), value: `test-key-${i}`, enabled: true })),
    routes: { search: ['exa', 'tavily', 'keenable-free'].map(row), fetch: ['tavily', 'exa', 'direct', 'jina'].map(row) },
  };
}
function setup(send) {
  let now = 100;
  const calls = [];
  const router = new Router({
    now: () => now, validateHost: async () => {},
    send: async args => { calls.push(args); return send(args, calls.length); },
  });
  return { router, calls, advance: ms => { now += ms; } };
}

test('in-flight coalescing: cancel one consumer without aborting the remaining caller', async () => {
  const gate = Promise.withResolvers();
  const { router, calls } = setup(() => gate.promise);
  const abort = new AbortController();
  const a = router.run(doc(), 'search', search, abort.signal);
  const b = router.run(doc(), 'search', search);
  abort.abort();
  await assert.rejects(a, { name: 'AbortError' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].signal.aborted, false);
  gate.resolve(result);
  assert.deepEqual(await b, result);
  assert.equal(router.pending.size, 0);
  assert.equal(router.busy.size, 0);
  await router.run(doc(), 'search', search);
  assert.equal(calls.length, 2); // no persistent results
});

test('last cancellation and unload abort the underlying connections without blaming keys', async () => {
  const { router, calls } = setup(({ signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  }));
  const user = new AbortController();
  const a = router.run(doc(), 'search', search, user.signal);
  const b = router.run({ ...doc(), revision: 'other' }, 'search', search);
  user.abort();
  await assert.rejects(a, { name: 'AbortError' });
  assert.equal(calls[0].signal.aborted, true);
  assert.equal(calls[1].signal.aborted, false);
  router.dispose();
  await assert.rejects(b, { name: 'AbortError' });
  assert.equal(router.health.size, 0);
  assert.equal(router.circuits.size, 0);
});

test('round robin prefers idle keys and never leaks a credential to fallback engines', async () => {
  const gate = Promise.withResolvers();
  const { router, calls } = setup((_, n) => n === 1 ? gate.promise : result);
  const config = doc();
  const a = router.run(config, 'search', search);
  await router.run(config, 'search', { query: 'second' });
  await router.run(config, 'search', { query: 'third' });
  assert.deepEqual(calls.map(c => c.key), ['test-key-0', 'test-key-1', 'test-key-1']);
  gate.resolve(result);
  await a;
  await router.run(config, 'search', search);
  assert.equal(calls.at(-1).key, 'test-key-0');
  config.keys.forEach(k => { k.enabled = false; });
  await router.run(config, 'search', search);
  assert.equal(calls.at(-1).engine, 'keenable-free');
  assert.equal(calls.at(-1).key, undefined);
});

test('authentication cooldown is shared between capabilities, other keys keep running', async () => {
  const { router, calls, advance } = setup(({ op }, n) => {
    if (n === 1) throw new Failure('auth', 'key', 10_000);
    return op === 'search' ? result : text;
  });
  const config = doc(['exa', 'exa']);
  await router.run(config, 'search', search);
  assert.equal(router.health.get('0').status, 'auth');
  assert.equal(router.health.get('0').readyAt, 10_100);
  assert.equal(router.health.get('1').status, 'ok');
  await router.run(config, 'fetch', page);
  advance(10_001);
  await router.run(config, 'search', search);
  assert.deepEqual(calls.map(c => c.key), ['test-key-0', 'test-key-1', 'test-key-1', 'test-key-0']);
});

test('request scope skips the next key, engine scope backs off one operation only', async () => {
  const { router, calls, advance } = setup(({ op }, n) => {
    if (n === 1) throw new Failure('unavailable', 'engine');
    if (n === 5) throw new Failure('empty');
    return op === 'fetch' ? text : result;
  });
  const config = doc(['exa', 'exa']);
  await router.run(config, 'search', search);
  await router.run(config, 'search', search);
  await router.run(config, 'fetch', page);
  advance(5001);
  await router.run(config, 'search', search);
  assert.deepEqual(calls.map(c => c.engine), ['exa', 'keenable-free', 'keenable-free', 'exa', 'exa', 'keenable-free']);
});

test('failure limits, stable result types and fallback budgets', async () => {
  const limited = setup(({ engine }) => {
    if (engine === 'exa') throw new Failure('quota', 'key', 6000);
    return result;
  });
  await limited.router.run(doc(Array(5).fill('exa')), 'search', search);
  assert.deepEqual(limited.calls.map(c => c.engine), ['exa', 'exa', 'exa', 'keenable-free']);
  const empty = setup(() => { throw new Failure('empty'); });
  assert.deepEqual(await empty.router.run(doc(), 'search', search), { sources: [], truncated: false });
  const fallback = setup(({ timeoutMs }) => {
    fallback.advance(timeoutMs);
    throw new Error('private error with secrets');
  });
  await assert.rejects(fallback.router.run(doc(), 'search', search), error => {
    assert.doesNotMatch(error.message, /private|secrets/);
    return true;
  });
  assert.deepEqual(fallback.calls.map(c => c.timeoutMs), [4000, 4000, 2000]);
  const miss = setup((_, n) => ({ ...text, statusCode: n === 1 ? 404 : 403 }));
  assert.equal((await miss.router.run(doc(), 'fetch', page)).statusCode, 404);
});

test('public-only requests, input/output credential protection, response bounds', async () => {
  const { router, calls } = setup(({ key }) => key ? { ...result, content: key } : result);
  for (const query of ['', ' '.repeat(20), 'q'.repeat(1001), 'leak test-key-0', 'leak test%2Dkey-0']) {
    await assert.rejects(router.run(doc(), 'search', { query }));
  }
  for (const url of ['http://localhost/', 'file:///example', 'https://example.org/?token=private', 'http://10.0.0.2']) {
    await assert.rejects(router.run(doc(), 'fetch', { url }));
  }
  assert.equal(calls.length, 0);
  assert.deepEqual(await router.run(doc(), 'search', { ...search, maxResults: 200 }), result);
  assert.equal(calls[0].input.maxResults, 10);
  assert.equal(calls.at(-1).engine, 'keenable-free');
});

test('manual probe targets exactly one key, with no concurrent duplicates or background work', async () => {
  const gate = Promise.withResolvers();
  const { router, calls } = setup(() => gate.promise);
  const key = doc().keys[2];
  const probe = router.check(key, 'fetch');
  await assert.rejects(router.check(key, 'search'), /busy/);
  assert.deepEqual(calls[0].input, page);
  gate.resolve(text);
  await probe;
  assert.equal(router.health.get(key.id).status, 'ok');
  assert.equal(calls.length, 1);
  assert.equal(router.checks.size, 0);
});

test('search and fetch have separate observations, but a failed recheck preserves a key cooldown', async () => {
  const { router, advance } = setup((_, n) => {
    if (n === 2) throw new Failure('rate_limit', 'key', 95_000);
    if (n === 3) throw new Failure('timeout', 'engine');
    return result;
  });
  const key = doc().keys[0];
  await router.check(key, 'search');
  await router.check(key, 'fetch');
  const health = () => router.health.get(key.id);
  assert.equal(health().byOp.fetch.status, 'rate_limit');
  assert.equal(health().byOp.search.status, 'ok');
  advance(5000);
  await router.check(key, 'fetch');
  assert.equal(health().readyAt, 95100);
  assert.equal(health().byOp.fetch.status, 'timeout');
  await router.check(key, 'search');
  assert.equal(health().readyAt, undefined);
});

test('respect long Retry-After on keyless routes even if an older request succeeds later', async () => {
  const gate = Promise.withResolvers();
  const { router, advance, calls } = setup((_, n) => {
    if (n === 1) return gate.promise;
    if (n === 2) throw new Failure('quota', 'engine', 900_000);
    return result;
  });
  const config = doc([]);
  const older = router.run(config, 'search', search);
  await assert.rejects(router.run(config, 'search', { query: 'another query' }), /quota/);
  gate.resolve(result);
  await older;
  advance(61_000);
  await assert.rejects(router.run(config, 'search', search), /no eligible engine/);
  assert.equal(calls.length, 2);
  advance(840_000);
  await router.run(config, 'search', search);
  assert.equal(calls.length, 3);
  assert.equal(router.circuits.size, 0);
});

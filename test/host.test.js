import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { readFileSync } from 'node:fs';
import { apply, inject } from '../index.js';
import { SearchService, managementTool, settingsRoute } from '../src/service.js';
import { Router } from '../src/router.js';
import { Failure } from '../src/engines.js';

function memory() {
  let saved;
  return {
    async readRecord(name) {
      assert.equal(name, 'dawn-search/pool');
      return structuredClone(saved);
    },
    async modifyRecord(name, change) {
      const next = await change(await this.readRecord(name));
      if (next !== undefined) saved = structuredClone(next);
      return saved;
    },
  };
}

const incoming = { action: 'add', engine: 'exa', values: ['mock-value-1234'] };
const owner = () => ({ principal: { kind: 'owner' }, signal: new AbortController().signal });
async function post(route, value, peer = owner(), method = 'POST', type = 'application/json') {
  const req = Readable.from([Buffer.from(typeof value === 'string' ? value : JSON.stringify(value))]);
  Object.assign(req, { method, headers: { 'content-type': type } });
  const res = new EventEmitter();
  res.writeHead = (status, headers) => {
    assert.equal(headers['cache-control'], 'no-store');
    res.status = status;
  };
  res.end = body => { res.json = JSON.parse(body); };
  await route.handler(req, res, peer);
  return res;
}

test('register both native capabilities, a required-auth owner route and a secret-free management tool', async () => {
  const hooks = {};
  const teardown = [];
  const ctx = {
    credentials: memory(),
    web: {
      registerSearchProvider(p) { hooks.search = p; },
      registerFetchProvider(p) { hooks.fetch = p; },
    },
    webServer: { register(route) { hooks.route = route; return () => delete hooks.route; } },
    tools: { register(tool) { hooks.tool = tool; } },
    inject: (names, run) => run(ctx), effect: setup => teardown.push(setup()),
  };
  assert.deepEqual(inject, ['web', 'credentials']);
  apply(ctx);
  assert.equal(hooks.route.auth, 'required');
  assert.equal(hooks.route.path, '/__dawn-search/manage');
  for (const op of ['search', 'fetch']) {
    assert.equal(hooks[op].id, 'dawn-search');
    assert.equal(hooks[op].available(), true);
    assert.equal(await hooks[op].ready(), true);
  }
  const ui = (await post(hooks.route, { action: 'status' })).json;
  const agent = await hooks.tool.execute({ action: 'status' }, owner());
  assert.deepEqual(ui, agent);
  assert.deepEqual(ui.state.routes.search.map(r => r.id), ['keenable', 'exa', 'tavily', 'firecrawl', 'keenable-free', 'firecrawl-free']);
  assert.deepEqual(ui.state.routes.fetch.map(r => r.id), ['keenable', 'firecrawl', 'tavily', 'exa', 'direct', 'jina']);
  teardown.reverse().forEach(f => f());
  assert.equal(hooks.route, undefined);
  assert.equal(hooks.search.available(), false);
});

test('settings require live owner + POST JSON, reject malformed and oversized requests without echo', async () => {
  const route = settingsRoute(new SearchService(memory()));
  assert.equal((await post(route, incoming, null)).status, 403);
  assert.equal((await post(route, incoming, { ...owner(), principal: { kind: 'guest' } })).status, 403);
  assert.equal((await post(route, incoming, { ...owner(), signal: AbortSignal.abort() })).status, 403);
  assert.equal((await post(route, incoming, owner(), 'GET')).status, 405);
  assert.equal((await post(route, incoming, owner(), 'POST', 'text/plain')).status, 415);
  const malformed = await post(route, '{secret:malformed');
  assert.equal(malformed.status, 400);
  assert.doesNotMatch(JSON.stringify(malformed.json), /secret/);
  assert.equal((await post(route, 'x'.repeat(65537))).status, 413);
  assert.deepEqual((await post(route, { action: 'status' })).json.state.keys, []);
});

test('atomic add, duplicate rollback, limits, toggle, rotate and remove survive service reload', async () => {
  const storage = memory();
  const api = new SearchService(storage);
  for (const value of ['short', 'a'.repeat(513), 'abc\r\n12345', 'value 12345', 'value,12345', 'value，12345']) {
    assert.deepEqual(await api.manage({ ...incoming, values: [value] }), { ok: false, error: 'invalid' });
  }
  assert.equal((await api.manage({ ...incoming, engine: 'keenable-free' })).error, 'invalid');
  assert.equal((await api.manage({ ...incoming, values: Array(33).fill('placeholder') })).error, 'limit');
  const saved = await api.manage(incoming);
  const key = saved.state.keys[0];
  assert.equal(key.mask, '•••• 1234');
  assert.equal(key.status, 'unknown');
  assert.doesNotMatch(JSON.stringify(saved), /mock-value/);
  assert.equal((await api.manage({ ...incoming, values: ['some-other-value', ...incoming.values] })).error, 'duplicate');
  assert.deepEqual(await new SearchService(storage).manage({ action: 'status' }), saved);
  const disabled = await api.manage({ action: 'toggle', id: key.id, enabled: false });
  assert.equal(disabled.state.keys[0].enabled, false);
  const next = await api.manage({ action: 'replace', id: key.id, value: 'new-mock-value' });
  assert.notEqual(next.state.keys[0].id, key.id);
  assert.equal(next.state.keys[0].enabled, false);
  assert.equal((await api.manage({ action: 'remove', id: key.id })).error, 'missing');
  assert.deepEqual((await api.manage({ action: 'remove', id: next.state.keys[0].id })).state.keys, []);
});

test('reject stale or malformed routes; readiness follows enabled keys without network access', async () => {
  const svc = new SearchService(memory());
  const { routes, revision } = (await svc.manage({ action: 'status' })).state;
  const save = () => svc.manage({ action: 'routes', revision, routes });
  routes.search.reverse();
  const last = routes.search.pop();
  assert.equal((await save()).error, 'invalid');
  routes.search.push(routes.search[0]);
  assert.equal((await save()).error, 'invalid');
  routes.search[routes.search.length - 1] = last;
  routes.search.forEach(row => { row.enabled = false; });
  assert.equal((await save()).error, 'invalid');
  routes.search.find(row => row.id === 'exa').enabled = true;
  assert.deepEqual((await save()).state.routes, routes);
  assert.equal((await save()).error, 'conflict');
  assert.equal(await svc.provider('search').ready(), false);
  assert.equal(await svc.provider('fetch').ready(), true);
  await svc.manage(incoming);
  assert.equal(await svc.provider('search').ready(), true);
});

test('agent may check one enabled key and reorder; it cannot reveal, add or authorize keys or engines', async () => {
  const calls = [];
  const svc = new SearchService(memory(), new Router({ send: async args => {
    calls.push(args);
    throw new Failure('auth', 'key', 600_000);
  } }));
  const ui = settingsRoute(svc);
  const tool = managementTool(svc);
  const run = data => tool.execute(data, owner());
  assert.equal((await run(incoming)).error, 'invalid');
  const { state } = (await post(ui, incoming)).json;
  const { id } = state.keys[0];
  const check = { action: 'check', id, op: 'search' };
  const reply = await run(check);
  assert.equal(reply.state.keys[0].status, 'auth');
  assert.equal(reply.state.keys[0].mask, undefined);
  assert.doesNotMatch(JSON.stringify(tool.output.render({}, reply)), /mock-value/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].key, incoming.values[0]);
  assert.equal(calls[0].engine, incoming.engine);
  assert.equal((await post(ui, { action: 'status' })).json.state.keys[0].status, 'auth');
  state.routes.search.reverse();
  const change = { action: 'routes', revision: state.revision, routes: state.routes };
  const updated = await run(change);
  assert.equal(updated.ok, true);
  assert.deepEqual((await post(ui, { action: 'status' })).json.state.routes, updated.state.routes);
  change.routes.search[0].enabled = false;
  assert.equal((await run({ ...change, revision: updated.state.revision })).error, 'invalid');
  await post(ui, { action: 'toggle', id, enabled: false });
  assert.equal((await run(check)).error, 'invalid');
  assert.equal((await post(ui, { ...check, op: 'fetch' })).json.state.keys[0].op, 'fetch');
  assert.equal(calls.length, 2);
});

test('credential store errors are opaque; incompatible records never reset user choices', async () => {
  const svc = new SearchService({
    readRecord: async () => ({ kind: 'grant', payload: { version: 123 } }),
    modifyRecord: async () => { throw new Error('super-sensitive'); },
  });
  assert.deepEqual(await svc.manage(incoming), { ok: false, error: 'storage' });
  await assert.rejects(svc.provider('fetch').ready(), /^Error: storage$/);
});

test('drop persists one list at a time without changing keys or losing disabled rows', async () => {
  const storage = memory();
  const api = settingsRoute(new SearchService(storage));
  const { state: initial } = (await post(api, incoming)).json;
  const routes = structuredClone(initial.routes);
  routes.fetch[1].enabled = false;
  const save = async revision => (await post(api, { action: 'routes', revision, routes })).json;
  const { state: first } = await save(initial.revision);
  routes.search.unshift(routes.search.pop());
  const { state: second } = await save(first.revision);
  assert.deepEqual(second.routes.fetch, first.routes.fetch);
  assert.deepEqual(second.keys, initial.keys);
  routes.fetch.push(...routes.fetch.splice(1, 1));
  assert.deepEqual(await save(first.revision), { ok: false, error: 'conflict' });
  const { state: third } = await save(second.revision);
  assert.equal(third.routes.fetch.at(-1).enabled, false);
  assert.deepEqual(third.routes.search, second.routes.search);
  const reopened = await new SearchService(storage).manage({ action: 'status' });
  assert.deepEqual(reopened.state.routes, routes);
  assert.deepEqual(reopened.state.keys, initial.keys);
});

test('package metadata and client/host endpoints agree', () => {
  const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
  const pkg = JSON.parse(read('package.json'));
  const patch = read(pkg.dsh.bundle.patch);
  assert.ok(patch.includes(`name: '${pkg.name}'`));
  for (const op of ['search', 'fetch']) assert.ok(patch.includes(`${op}Provider: dawn-search`));
  const client = read(pkg.exports['./client']);
  assert.ok(client.includes(pkg.name) && client.includes(settingsRoute().path));
  assert.doesNotMatch(client, /require\(['"]@deepseek-ai|localStorage|sessionStorage/);
  for (const lang of ['zh', 'en']) {
    const { meta } = JSON.parse(read(`locale/${lang}.json`));
    assert.ok(meta.title && meta.description);
  }
  assert.match(read(pkg.exports['./icon']), /viewBox="0 0 36 36"/);
});

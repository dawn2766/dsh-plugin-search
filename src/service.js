import { canRoute, PoolStore, publicState, SettingsError } from './state.js';
import { Router } from './router.js';

const actions = ['status', 'check', 'routes', 'add', 'remove', 'replace', 'toggle'];

export class SearchService {
  constructor(credentials, router = new Router()) {
    this.store = new PoolStore(credentials);
    this.router = router;
  }

  async manage(input, signal, forAgent = false) {
    try {
      if (!actions.includes(input?.action) || (forAgent && !['status', 'check', 'routes'].includes(input.action))) {
        throw new SettingsError('invalid');
      }
      signal?.throwIfAborted();
      let doc;
      if (input.action === 'status' || input.action === 'check') {
        doc = await this.store.read();
        if (input.action === 'check') {
          const key = doc.keys.find(k => k.id === input.id);
          if (!key) throw new SettingsError('missing');
          if (forAgent && (!key.enabled || !doc.routes[input.op]?.some?.(r => r.enabled && r.id === key.engine))) {
            throw new SettingsError('invalid');
          }
          await this.router.check(key, input.op, signal);
          doc = await this.store.read(); // another tab may have rotated the key during the probe
          if (!doc.keys.some(k => k.id === input.id)) throw new SettingsError('missing');
        }
      } else {
        doc = await this.store.update(input, forAgent);
      }
      this.router.prune(doc);
      return { ok: true, state: publicState(doc, this.router.health, forAgent) };
    } catch (error) {
      // Storage, network and JSON errors can embed parts of the request.
      return { ok: false, error: error instanceof SettingsError ? error.message : 'storage' };
    }
  }

  provider(op) {
    const description = op === 'search'
      ? { en: 'Search with prioritized engines and key rotation.', zh: '按优先级搜索，支持多密钥轮换。' }
      : { en: 'Read public pages with prioritized extractors.', zh: '按优先级抓取公开网页。' };
    return {
      id: 'dawn-search', title: '轻搜 · Light Search', description,
      available: () => !this.router.lifetime.signal.aborted,
      ready: async () => canRoute(await this.store.read(), op),
      [op]: async (request, signal) => {
        signal?.throwIfAborted();
        return this.router.run(await this.store.read(), op, request, signal);
      },
    };
  }
}

// Limits apply even without Content-Length. Drain excessive data instead of
// allowing it to reach JSON.parse or destroying the socket before the 413.
async function readBody(req) {
  const limit = 64 * 1024;
  let size = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) {
      req.resume();
      return;
    }
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function settingsRoute(service) {
  return {
    kind: 'exact', path: '/__dawn-search/manage', auth: 'required',
    async handler(req, res, peer) {
      function send(status, result = { ok: false, error: 'invalid' }) {
        if (res.destroyed) return;
        res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
          'x-content-type-options': 'nosniff' });
        res.end(JSON.stringify(result));
      }
      if (peer?.principal?.kind !== 'owner' || peer.signal?.aborted !== false) return send(403);
      if (req.method !== 'POST') return send(405);
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) return send(415);
      const closed = new AbortController();
      res.once('close', () => closed.abort());
      const signal = AbortSignal.any([closed.signal, peer.signal]);
      let input;
      try { input = await readBody(req); } catch { return send(400); }
      if (input === undefined) return send(413);
      if (signal.aborted) return send(403);
      send(200, await service.manage(input, signal));
    },
  };
}

// Agent arguments/results are logged. Never accept secrets, expose a key
// suffix, enable new destinations, or allow a disabled key to be used here.
export function managementTool(service) {
  const list = { type: 'array', items: { type: 'object', required: ['id', 'enabled'], additionalProperties: false,
    properties: { id: { type: 'string' }, enabled: { type: 'boolean' } } } };
  return {
    name: 'light_search_settings', host: 'independent',
    description: 'View Light Search routes and key health, reorder existing engines, or test one enabled key (uses API quota). Never enter API keys here.',
    parameters: {
      type: 'object', required: ['action'], additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['status', 'check', 'routes'] },
        id: { type: 'string', description: 'For check: key ID returned by status.' },
        op: { type: 'string', enum: ['search', 'fetch'], description: 'For check: capability to test.' },
        revision: { type: 'string', description: 'For routes: current revision from status.' },
        routes: { type: 'object', description: 'For routes: send both lists, changing only their order.',
          additionalProperties: false, required: ['search', 'fetch'], properties: { search: list, fetch: list } },
      },
    },
    output: { schema: { type: 'object' }, render: (_, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    execute: (input, exec) => service.manage(input, exec.signal, true),
  };
}

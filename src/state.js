import { randomUUID } from 'node:crypto';

// One record makes a route change and a key rotation serializable across DSH
// processes. Do not cache the record or include it in a log, tool or UI result.
const RECORD = 'dawn-search/pool';
export const CLOUD = ['keenable', 'exa', 'tavily', 'firecrawl'];
const order = {
  search: [...CLOUD, 'keenable-free', 'firecrawl-free'],
  fetch: ['keenable', 'firecrawl', 'tavily', 'exa', 'direct', 'jina'],
};
const maxKeys = 32;
const token = /^[\x21-\x2b\x2d-\x7e]{8,512}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export class SettingsError extends Error {}

function requireThat(condition, code = 'invalid') {
  if (!condition) throw new SettingsError(code);
}

function routesFrom(value) {
  const routes = {};
  for (const [op, allowed] of Object.entries(order)) {
    const list = value?.[op];
    requireThat(Array.isArray(list) && list.length === allowed.length);
    const remaining = new Set(allowed);
    routes[op] = list.map(row => {
      requireThat(remaining.delete(row?.id) && typeof row.enabled === 'boolean');
      return { id: row.id, enabled: row.enabled };
    });
    requireThat(list.some(row => row.enabled));
  }
  return routes;
}

function decode(record) {
  if (record === undefined) {
    const routes = Object.fromEntries(Object.entries(order).map(([op, ids]) =>
      [op, ids.map(id => ({ id, enabled: true }))]));
    return { version: 1, revision: 'initial', keys: [], routes };
  }
  // Fail closed on an unknown version: silently restoring the defaults could
  // enable a cloud service the user explicitly turned off.
  const data = record?.payload;
  requireThat(record?.kind === 'grant' && data?.version === 1 && uuid.test(data.revision)
    && Array.isArray(data.keys) && data.keys.length <= CLOUD.length * maxKeys, 'storage');
  const ids = new Set();
  const keys = data.keys.map(row => {
    requireThat(typeof row?.id === 'string' && uuid.test(row.id) && !ids.has(row.id)
      && CLOUD.includes(row.engine) && typeof row.enabled === 'boolean'
      && typeof row.value === 'string' && token.test(row.value), 'storage');
    ids.add(row.id);
    return { id: row.id, engine: row.engine, value: row.value, enabled: row.enabled };
  });
  return { version: 1, revision: data.revision, keys, routes: routesFrom(data.routes) };
}

function edit(doc, input, reorderOnly) {
  const { action, id, engine } = input;
  if (action === 'routes') {
    requireThat(input.revision === doc.revision, 'conflict');
    const routes = routesFrom(input.routes);
    if (reorderOnly) {
      // An agent may reorder existing destinations, not authorize a new one.
      for (const op of Object.keys(order)) {
        requireThat(routes[op].every(row =>
          doc.routes[op].some(old => old.id === row.id && old.enabled === row.enabled)));
      }
    }
    doc.routes = routes;
  } else if (action === 'add') {
    requireThat(CLOUD.includes(engine) && Array.isArray(input.values) && input.values.length > 0);
    const seen = new Set(doc.keys.filter(row => row.engine === engine).map(row => row.value));
    requireThat(seen.size + input.values.length <= maxKeys, 'limit');
    for (const value of input.values) {
      requireThat(typeof value === 'string' && token.test(value));
      requireThat(!seen.has(value), 'duplicate');
      seen.add(value);
      doc.keys.push({ engine, id: randomUUID(), value, enabled: true });
    }
  } else {
    const row = doc.keys.find(key => key.id === id);
    requireThat(row, 'missing');
    if (action === 'toggle') {
      requireThat(typeof input.enabled === 'boolean');
      row.enabled = input.enabled;
    } else if (action === 'replace') {
      requireThat(typeof input.value === 'string' && token.test(input.value));
      requireThat(!doc.keys.some(k => k.engine === row.engine && k.value === input.value), 'duplicate');
      row.value = input.value;
      row.id = randomUUID(); // delayed replies for the old key cannot affect this one
    } else if (action === 'remove') {
      doc.keys = doc.keys.filter(key => key.id !== id);
    } else throw new SettingsError('invalid');
  }
  doc.revision = randomUUID();
  return doc;
}

export class PoolStore {
  constructor(credentials) {
    this.credentials = credentials;
  }

  async read() {
    try {
      return decode(await this.credentials.readRecord(RECORD));
    } catch {
      throw new SettingsError('storage');
    }
  }

  async update(input, reorderOnly = false) {
    const record = await this.credentials.modifyRecord(RECORD, async current => {
      const doc = decode(current);
      return { kind: 'grant', payload: edit(doc, input, reorderOnly) };
    });
    return decode(record);
  }
}

export function publicState(doc, health, forAgent = false) {
  return {
    revision: doc.revision,
    routes: doc.routes,
    keys: doc.keys.map(({ id, engine, value, enabled }) => ({
      id, engine, enabled,
      ...(!forAgent && { mask: `•••• ${value.slice(-4)}` }),
      status: 'unknown', ...health.get(id),
    })),
  };
}

export function canRoute(doc, op) {
  return doc.routes[op].some(row => row.enabled && (!CLOUD.includes(row.id)
    || doc.keys.some(key => key.engine === row.id && key.enabled)));
}

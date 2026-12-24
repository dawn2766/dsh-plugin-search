import { checkHost, directFetch, publicUrl } from './direct.js';
import { Failure, requestEngine } from './engines.js';
import { CLOUD, SettingsError } from './state.js';

const budgets = { search: 10_000, fetch: 20_000 };
const perAttempt = { search: 4_000, fetch: 7_000 };
const codes = new Set(['auth', 'quota', 'rate_limit', 'timeout', 'network', 'unavailable',
  'rejected', 'empty', 'blocked', 'oversized', 'bad_response']);

function normalize(op, request, doc) {
  const raw = op === 'search' ? request?.query : request?.url;
  if (typeof raw !== 'string' || !raw.trim() || raw.length > (op === 'search' ? 1000 : 8192)) {
    throw new Error('Light Search: invalid or oversized input.');
  }
  let decoded = raw;
  try { decoded = decodeURIComponent(raw); } catch { /* not a percent-encoded string */ }
  if (doc.keys.some(k => raw.includes(k.value) || decoded.includes(k.value))) {
    throw new Error('Light Search: input contains a configured credential.');
  }
  if (op === 'fetch') return { url: publicUrl(raw.trim()) };
  const maxResults = request.maxResults ?? 10;
  if (!Number.isInteger(maxResults) || maxResults < 1) throw new Error('Invalid result count.');
  return { query: raw.trim(), maxResults: Math.min(10, maxResults) };
}

function classify(error, expired, engine) {
  if (error instanceof Failure && codes.has(error.code)) return error;
  // A single slow or unreachable website does not imply a general outage.
  if (engine === 'direct' && !expired) {
    if (['BLOCKED_URL', 'BLOCKED_HOST', 'REDIRECT_BLOCKED'].includes(error?.message)) return new Failure('blocked');
    if (error?.message === 'UNSUPPORTED_BODY') return new Failure('bad_response');
  }
  return new Failure(expired ? 'timeout' : 'network', engine === 'direct' ? 'request' : 'engine');
}

function transport(args) {
  return args.engine === 'direct' ? directFetch(args) : requestEngine(args);
}

export class Router {
  constructor({ send = transport, now = Date.now, validateHost = checkHost } = {}) {
    this.send = send;
    this.now = now;
    this.validateHost = validateHost;
    this.health = new Map(); // keyed by opaque random ids; no credentials or page cache
    this.pending = new Map();
    this.checks = new Set();
    this.busy = new Map();
    this.cursor = new Map();
    this.circuits = new Map();
    this.lifetime = new AbortController();
  }

  dispose() {
    this.lifetime.abort();
    this.pending.clear();
    this.health.clear();
  }

  prune(doc) {
    const live = new Set(doc.keys.map(k => k.id));
    for (const id of this.health.keys()) if (!live.has(id)) this.health.delete(id);
  }

  // Coalesce only identical in-flight requests, including configuration version.
  // A cancelled subscriber leaves the other subscribers' request running.
  async run(doc, op, request, signal = new AbortController().signal) {
    signal.throwIfAborted();
    this.lifetime.signal.throwIfAborted();
    const input = normalize(op, request, doc);
    const fingerprint = JSON.stringify([doc.revision, op, input]);
    let job = this.pending.get(fingerprint);
    if (!job) {
      if (this.pending.size >= 48) throw new Error('Light Search is busy. Please retry shortly.');
      const controller = new AbortController();
      const upstream = AbortSignal.any([controller.signal, this.lifetime.signal]);
      job = { controller, clients: 0, result: this.route(doc, op, input, upstream) };
      this.pending.set(fingerprint, job);
    }
    job.clients++;
    let cancel;
    const abort = new Promise((_, reject) => {
      cancel = () => reject(signal.reason);
      signal.addEventListener('abort', cancel, { once: true });
    });
    try {
      return await Promise.race([job.result, abort]);
    } finally {
      signal.removeEventListener('abort', cancel);
      if (--job.clients === 0) {
        this.pending.delete(fingerprint);
        if (signal.aborted) job.controller.abort();
      }
    }
  }

  // Least-loaded first, round robin on ties. A key is never tried twice in
  // the same operation. Only key-specific errors warrant another try here.
  pick(engine, keys, tried) {
    let best;
    let load = Infinity;
    const start = this.cursor.get(engine) ?? 0;
    const now = this.now();
    for (let i = 0; i < keys.length; i++) {
      const index = (start + i) % keys.length;
      const { id } = keys[index];
      if (tried.has(id) || this.health.get(id)?.readyAt > now) continue;
      const count = this.busy.get(id) ?? 0;
      if (count < load) {
        best = index;
        load = count;
        if (count === 0) break;
      }
    }
    if (best === undefined) return;
    this.cursor.set(engine, (best + 1) % keys.length);
    return keys[best];
  }

  async attempt(op, input, engine, key, timeoutMs, parent, manual = false) {
    const timer = AbortSignal.timeout(timeoutMs);
    const signal = AbortSignal.any([parent, timer]);
    const start = this.now();
    if (key) this.busy.set(key.id, (this.busy.get(key.id) ?? 0) + 1);
    let status = 'ok';
    let readyAt;
    try {
      signal.throwIfAborted();
      const data = await this.send({ engine, op, input, key: key?.value, signal, timeoutMs });
      signal.throwIfAborted();
      if (key && JSON.stringify(data).includes(key.value)) throw new Failure('bad_response');
      if (op === 'fetch' && !(data.statusCode >= 200 && data.statusCode < 300)) status = 'rejected';
      return data;
    } catch (error) {
      parent.throwIfAborted();
      const failure = classify(error, timer.aborted, engine);
      status = failure.code;
      if (failure.scope === 'key') readyAt = this.now() + Math.min(failure.retryMs || 30_000, 86_400_000);
      throw failure;
    } finally {
      if (key) {
        const count = this.busy.get(key.id) - 1;
        if (count) this.busy.set(key.id, count);
        else this.busy.delete(key.id);
        const previous = this.health.get(key.id);
        const checkedAt = this.now();
        if (!parent.aborted) {
          const outcome = { status, checkedAt, latency: Math.max(0, checkedAt - start) };
          const byOp = { ...previous?.byOp, [op]: outcome };
          // A failed probe or an unrelated success cannot shorten a cooldown.
          // A successful explicit recheck may clear one that predated the probe.
          if (previous?.readyAt > checkedAt && !(manual && status === 'ok' && previous.checkedAt <= start)) {
            readyAt = Math.max(readyAt || 0, previous.readyAt);
          }
          this.health.set(key.id, { op, ...outcome, byOp, ...(readyAt && { readyAt }) });
        }
      }
    }
  }

  async check(key, op, signal) {
    if (op !== 'search' && op !== 'fetch') throw new SettingsError('invalid');
    if (this.checks.has(key.id) || this.checks.size >= 4) throw new SettingsError('busy');
    const parent = signal ? AbortSignal.any([signal, this.lifetime.signal]) : this.lifetime.signal;
    const input = op === 'search' ? { query: 'example domain', maxResults: 1 } : { url: 'https://example.com/' };
    const name = `${op}:${key.engine}`;
    const prior = this.circuits.get(name);
    this.checks.add(key.id);
    try {
      // Exactly one call, no rotation or fallback. Only an actual successful
      // probe can clear a cooldown early, not merely opening Settings.
      await this.attempt(op, input, key.engine, key, 10_000, parent, true);
      if (prior && this.circuits.get(name) === prior && this.health.get(key.id)?.status === 'ok') {
        this.circuits.delete(name);
      }
    } catch (error) {
      if (!(error instanceof Failure)) throw new SettingsError('offline');
    } finally {
      this.checks.delete(key.id);
    }
  }

  async route(doc, op, input, signal) {
    const deadline = this.now() + budgets[op];
    if (op === 'fetch') await this.validateHost(input.url, signal);
    signal.throwIfAborted();
    const usable = doc.keys.filter(k => k.enabled && !(this.health.get(k.id)?.readyAt > this.now()));
    const engines = doc.routes[op].filter(row => row.enabled
      && (!CLOUD.includes(row.id) || usable.some(k => k.engine === row.id)));
    const errors = [];
    let nonSuccess;
    for (const [i, { id: engine }] of engines.entries()) {
      const name = `${op}:${engine}`;
      const circuit = this.circuits.get(name);
      if (circuit && (circuit.until > this.now() || circuit.probing)) continue;
      const keys = usable.filter(k => k.engine === engine);
      const tried = new Set();
      if (circuit) circuit.probing = true;
      try {
        for (let n = 0; n < 3; n++) {
          signal.throwIfAborted();
          const left = deadline - this.now();
          if (left <= 0) break;
          const key = this.pick(engine, keys, tried);
          if (CLOUD.includes(engine) && !key) break;
          if (key) tried.add(key.id);
          const remaining = engines.length - i;
          const reserve = Math.min(perAttempt[op] / 2, Math.floor(left / remaining));
          // A last-resort public endpoint can use the remaining search budget.
          const cap = engine === 'firecrawl-free' ? 7500 : perAttempt[op];
          const timeout = Math.min(cap, left - reserve * (remaining - 1));
          try {
            const data = await this.attempt(op, input, engine, key, timeout, signal);
            if (circuit && this.circuits.get(name) === circuit) this.circuits.delete(name);
            if (op === 'fetch' && (data.statusCode < 200 || data.statusCode >= 300)) {
              nonSuccess ??= data;
              break;
            }
            return data;
          } catch (error) {
            signal.throwIfAborted();
            const failure = classify(error, false, engine);
            errors.push(`${engine}/${failure.code}`);
            if (failure.scope === 'key' && key) continue;
            if (failure.scope === 'engine') {
              const delay = Math.min(60_000, (circuit?.delay || 2500) * 2);
              const until = this.now() + Math.max(delay, failure.retryMs);
              this.circuits.set(name, { delay, until: Math.max(until, this.circuits.get(name)?.until ?? 0) });
            }
            break;
          }
        }
      } finally {
        if (circuit) circuit.probing = false;
      }
    }
    if (nonSuccess) return nonSuccess;
    if (op === 'search' && errors.length && errors.every(e => e.endsWith('/empty'))) {
      return { sources: [], truncated: false };
    }
    const reason = errors.join(', ') || 'no eligible engine; check enabled keys and cooldowns under Plugins → Light Search';
    throw new Error(`Light Search: ${op} failed (${reason}).`);
  }
}

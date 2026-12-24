import { excerpt, publicUrl } from './direct.js';

const MAX_CHARS = 100_000;
const MAX_BYTES = 4 * 1024 * 1024;
const publicSearch = new Map([['keenable-free', 'keenable'], ['firecrawl-free', 'firecrawl']]);

export class Failure extends Error {
  constructor(code, scope = 'request', retryMs = 0) {
    super(code);
    this.name = 'Failure';
    this.code = code;
    this.scope = scope;
    this.retryMs = retryMs;
  }
}

// The incoming URL is data, never the origin to which we attach credentials.
function plan(engine, op, { query, maxResults, url }, key, timeoutMs, anonymous) {
  const search = op === 'search';
  if (!search && engine === 'jina') {
    return ['https://r.jina.ai/' + url, { method: 'GET', headers: { accept: 'text/plain' } }];
  }

  const timeout = Math.max(1000, timeoutMs - 350);
  let endpoint, payload;
  switch (engine) {
    case 'keenable':
      endpoint = 'https://api.keenable.ai/v1/' + op;
      payload = search
        ? { query, max_results: maxResults, mode: 'realtime', snippet_max_length: 600 }
        : { urls: [url], content: { max_chars: MAX_CHARS }, retrieval: { max_age_hours: 0 } };
      break;
    case 'exa':
      endpoint = 'https://api.exa.ai/' + (search ? 'search' : 'contents');
      payload = search
        ? { query, numResults: maxResults, contents: { highlights: true } }
        : { urls: [url], maxAgeHours: 0, text: { maxCharacters: MAX_CHARS + 1 } };
      break;
    case 'tavily':
      endpoint = 'https://api.tavily.com/' + (search ? 'search' : 'extract');
      payload = search
        ? { query, max_results: maxResults, search_depth: 'basic', include_answer: false }
        : { urls: [url], extract_depth: 'basic', format: 'markdown', timeout: Math.min(60, timeout / 1000) };
      break;
    case 'firecrawl':
      endpoint = 'https://api.firecrawl.dev/v2/' + (search ? 'search' : 'scrape');
      payload = search
        ? { query, limit: maxResults, sources: ['web'], timeout }
        : { url, timeout, formats: ['markdown'], onlyMainContent: true, maxAge: 0,
            skipTlsVerification: false, storeInCache: false };
      break;
    default:
      throw new Failure('rejected');
  }
  const headers = { 'content-type': 'application/json', accept: 'application/json' };
  if (anonymous) {
    if (engine === 'keenable') {
      endpoint += '/public';
      headers['X-Keenable-Title'] = 'Light Search for DeepSeek Harness';
    }
  } else {
    if (typeof key !== 'string' || !/^[\x21-\x7e]+$/.test(key)) throw new Failure('auth', 'key', 600_000);
    if (engine === 'keenable' || engine === 'exa') headers['x-api-key'] = key;
    else headers.authorization = 'Bearer ' + key;
  }
  return [endpoint, { method: 'POST', headers, body: JSON.stringify(payload) }];
}

// Only locally chosen codes escape: API response bodies can include request headers.
function failure(status, detail, retryAfter, anonymous) {
  const delay = /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : Date.parse(retryAfter) - Date.now();
  const retry = Number.isFinite(delay) ? Math.max(0, Math.min(delay, 86_400_000)) : 0;
  const scope = anonymous ? 'engine' : 'key';
  if (status >= 500 || status === 408) return new Failure('unavailable', 'engine', retry);
  if ([402, 432, 433].includes(status) || /insufficient[_ ]credits|quota[_ ]exceeded|out of credits|exceeds your plan/i.test(detail)) {
    return new Failure('quota', scope, retry || 900_000);
  }
  if (status === 429) return new Failure('rate_limit', scope, retry || 30_000);
  if (status === 403 && (anonymous || /robots\.txt|disallowed[_ ]url|blocked[_ ]domain/i.test(detail))) {
    return new Failure('blocked');
  }
  if (status === 401 || status === 403) return new Failure('auth', scope, retry || 600_000);
  return new Failure('rejected');
}

async function readResponse(response, anonymous) {
  const { body, status, ok, headers } = response;
  const retry = headers.get('retry-after');
  // Do not wait for slow bodies when the status alone determines the action.
  if (!ok && ![400, 403, 422].includes(status)) {
    body?.cancel().catch(() => {});
    throw failure(status, '', retry, anonymous);
  }
  const chunks = [];
  let remaining = ok ? MAX_BYTES : 8192;
  if (body) {
    for await (const bytes of body) {
      if (bytes.length > remaining) {
        if (ok) throw new Failure('oversized');
        chunks.push(bytes.subarray(0, remaining));
        break;
      }
      chunks.push(bytes);
      remaining -= bytes.length;
    }
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!ok) throw failure(status, text, retry, anonymous);
  return text;
}

function link(value) {
  try { return publicUrl(value); } catch { return undefined; }
}

function clean(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function searchResult(rows, limit) {
  const seen = new Set();
  const sources = [];
  let truncated = false;
  for (const row of rows) {
    const url = link(row?.url);
    if (!url || seen.has(url)) continue;
    if (sources.length === limit) { truncated = true; break; }
    seen.add(url);
    const title = clean(row.title);
    const snippet = clean(row.snippet) || clean(row.content) || clean(row.description)
      || (Array.isArray(row.highlights) ? row.highlights.map(clean).filter(Boolean).join(' ') : '');
    const publishedAt = clean(row.publishedDate) || clean(row.published_at);
    truncated ||= title.length > 400 || snippet.length > 800 || publishedAt.length > 64;
    sources.push({ url, ...(title && { title: excerpt(title, 400) }),
      ...(snippet && { snippet: excerpt(snippet, 800) }),
      ...(publishedAt && { publishedAt: excerpt(publishedAt, 64) }) });
  }
  if (!sources.length) throw new Failure(rows.length ? 'bad_response' : 'empty');
  return { sources, truncated };
}

function fetchResult(engine, data, requested) {
  const item = data.results?.[0];
  let url = item?.url, code = item?.statusCode, text;
  if (engine === 'jina') {
    // A Reader HTTP 200 may wrap a target HTTP error. Only trust the preamble.
    const marker = /^Markdown Content:[ \t]*\r?$/m.exec(data);
    const preamble = data.slice(0, Math.min(marker?.index ?? data.length, 4096));
    code = /^Warning:\s*Target URL returned error\s+(\d{3})\b/im.exec(preamble)?.[1];
    text = marker ? data.slice(marker.index + marker[0].length) : data;
  } else if (engine === 'firecrawl') {
    const metadata = data.data?.metadata;
    url = metadata?.sourceURL;
    code = metadata?.statusCode;
    text = data.data?.markdown;
  } else if (engine === 'keenable') {
    if (item?.status === 'ok') text = item.content;
  } else {
    text = engine === 'exa' ? item?.text : item?.raw_content;
  }
  const statusCode = /^[2-5]\d\d$/.test(code) ? Number(code) : 200;
  text = clean(text);
  if (!text && statusCode < 300) throw new Failure('empty');
  if (statusCode < 300 && text.length < 3000 && /^#*\s*(?:just a moment\.\.\.|verify (?:that )?you are human|access denied\b|attention required! \| cloudflare)/i.test(text)) {
    throw new Failure('blocked');
  }
  return { url: link(url) ?? requested, statusCode, body: { kind: 'text', content: excerpt(text, MAX_CHARS) },
    truncated: item?.truncated === true || text.length > MAX_CHARS };
}

function normalize(engine, op, input, text, anonymous) {
  if (engine === 'jina') return fetchResult(engine, text, input.url);
  let data;
  try { data = JSON.parse(text); } catch { throw new Failure('bad_response', 'engine'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Failure('bad_response', 'engine');
  if (data.error || data.success === false) throw failure(200, text.slice(0, 8192), null, anonymous);
  if (op === 'fetch') return fetchResult(engine, data, input.url);
  const rows = engine === 'firecrawl' ? data.data?.web : data.results;
  if (!Array.isArray(rows)) throw new Failure('bad_response', 'engine');
  return searchResult(rows, input.maxResults);
}

/** One bounded attempt. The caller controls key choice, retries, and failover. */
export async function requestEngine({ engine, op, input, key, signal, timeoutMs = 10_000 }, transport = fetch) {
  signal?.throwIfAborted();
  if (op === 'fetch') {
    const url = link(input.url);
    if (!url) throw new Failure('blocked');
    input = { url };
  } else if (op === 'search') {
    const { query, maxResults = 5 } = input;
    if (!clean(query) || !Number.isInteger(maxResults) || maxResults < 1) throw new Failure('rejected');
    input = { query, maxResults: Math.min(maxResults, 10) };
  } else throw new Failure('rejected');
  const free = publicSearch.get(engine);
  if (free && op !== 'search') throw new Failure('rejected');
  const provider = free ?? engine;
  const anonymous = Boolean(free) || engine === 'jina';
  const [endpoint, init] = plan(provider, op, input, anonymous ? undefined : key, timeoutMs, anonymous);
  const timer = AbortSignal.timeout(timeoutMs);
  const abort = signal ? AbortSignal.any([signal, timer]) : timer;
  try {
    const response = await transport(endpoint, { ...init, redirect: 'manual', signal: abort });
    const text = await readResponse(response, anonymous);
    abort.throwIfAborted();
    const result = normalize(provider, op, input, text, anonymous);
    // Never relay an echoed API key, including when it occurs in a successful response.
    if (!anonymous && key.length >= 8 && JSON.stringify(result).includes(JSON.stringify(key).slice(1, -1))) {
      throw new Failure('bad_response');
    }
    return result;
  } catch (error) {
    signal?.throwIfAborted();
    if (timer.aborted) throw new Failure('timeout', 'engine');
    if (error instanceof Failure) throw error;
    throw new Failure('network', 'engine');
  }
}

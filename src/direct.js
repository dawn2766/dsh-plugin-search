import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';

const MAX_CHARS = 100_000;
const MAX_BYTES = 1_000_000;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const PRIVATE_NAME = /\.(?:localhost|local|localdomain|internal|lan|home|corp|intranet|private|invalid|test|onion|arpa)$/;
const SENSITIVE = new Set([
  'key', 'apikey', 'xapikey', 'token', 'accesstoken', 'refreshtoken', 'idtoken', 'authtoken',
  'auth', 'authorization', 'password', 'passwd', 'secret', 'clientsecret', 'signature', 'sig',
  'xamzsignature', 'xgoogsignature', 'xamzcredential', 'xgoogcredential', 'xamzsecuritytoken',
  'awsaccesskeyid', 'googleaccessid',
]);

const blocked = new BlockList();
for (const [base, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 3], ['168.63.129.16', 32],
]) blocked.addSubnet(base, prefix);

// Only globally routed IPv6 unicast, excluding transition and special-use ranges.
const unicast = new BlockList();
unicast.addSubnet('2000::', 3, 'ipv6');
for (const [base, prefix] of [
  ['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20],
]) blocked.addSubnet(base, prefix, 'ipv6');

function allowedAddress(address, cloud = false) {
  const family = isIP(address);
  if (family === 4) {
    // A local proxy may synthesize 198.18/15. Only send the *name* to a cloud
    // reader in this case; never accept the literal or open a socket to it.
    if (/^198\.(?:18|19)\./.test(address)) return cloud;
    return !blocked.check(address);
  }
  return family === 6 && !address.includes('%') && unicast.check(address, 'ipv6')
    && !blocked.check(address, 'ipv6');
}

function hostOf(url) {
  return url.hostname.replace(/^\[|\]$|\.$/g, '');
}

/** Synchronous preflight for every provider, including links returned in search results. */
export function publicUrl(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  const url = raw.length <= 8192 && /^https?:\/\/[^/\\]/i.test(raw) ? URL.parse(raw) : null;
  if (!url || /[\x00-\x1f\x7f\\]/.test(raw) || /^https?:\/\/[^/?#]*@/i.test(raw) || url.username || url.password) {
    throw new Error('BLOCKED_URL');
  }
  const host = hostOf(url);
  if (isIP(host)) {
    if (!allowedAddress(host)) throw new Error('BLOCKED_URL');
  } else {
    const validLabel = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
    if (host.length > 253 || !host.includes('.') || PRIVATE_NAME.test(host)
        || !host.split('.').every(label => validLabel.test(label))) throw new Error('BLOCKED_URL');
    url.hostname = host;
  }
  for (const key of url.searchParams.keys()) {
    if (SENSITIVE.has(key.replace(/[\s._-]/g, '').toLowerCase())) throw new Error('BLOCKED_URL');
  }
  url.hash = '';
  if (url.href.length > 8192) throw new Error('BLOCKED_URL');
  return url.href;
}

// Treat upstream text as untrusted. Keep prose and markup intact wherever
// possible while suppressing credential-bearing links, fragments and headers.
export function excerpt(text, limit) {
  return text.slice(0, limit)
    .replace(/https?:\/\/[^\s<>"'`]+/gi, url => {
      try {
        publicUrl(url);
        return url.replace(/#.*$/, '');
      } catch { return '[…]'; }
    })
    .replace(/\b(?:authorization|x-api-key|api[_-]?key|access[_-]?token|token)["']?\s*[:=]\s*["']?(?:(?:bearer|basic)\s+)?[^\s<>"']+/gi, '[…]')
    .replace(/[\uD800-\uDBFF]$/, '');
}

async function resolveHost(url, signal, cloud = false) {
  if (signal?.aborted) throw new Error('ABORTED');
  const host = hostOf(url);
  const family = isIP(host);
  if (family) return { address: host, family }; // Already checked by publicUrl.

  // dns.lookup has no AbortSignal option. Stop waiting on cancellation, and never
  // let a late result initiate a connection or a cloud request.
  const timeout = AbortSignal.timeout(2_000);
  const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const aborted = Promise.withResolvers();
  const cancel = () => aborted.reject(new Error('DNS_FAILED'));
  deadline.addEventListener('abort', cancel, { once: true });
  let records;
  try {
    records = await Promise.race([dns.lookup(host, { all: true }), aborted.promise]);
  } catch {
    throw new Error(signal?.aborted ? 'ABORTED' : 'DNS_FAILED');
  } finally {
    deadline.removeEventListener('abort', cancel);
  }
  if (!records.length || records.some(ip => ip.family !== isIP(ip.address) || !allowedAddress(ip.address, cloud))) {
    throw new Error('BLOCKED_HOST');
  }
  return records[0];
}

/** Cloud preflight only. A direct connection must resolve and pin independently. */
export async function checkHost(url, signal) {
  await resolveHost(new URL(publicUrl(url)), signal, true);
}

function request(url, { address, family }, signal) {
  const transport = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    // A one-shot Agent avoids proxy/global pool reuse. Keep the original hostname
    // for Host, TLS SNI and certificate checks, but connect to the approved IP.
    transport.get(url, {
      agent: false, family, autoSelectFamily: false, signal,
      lookup: (_host, _opts, callback) => callback(null, address, family),
      headers: { 'User-Agent': 'dsh-plugin-search/1', 'Accept-Encoding': 'identity' },
    }, resolve).once('error', reject);
  });
}

async function readBody(response) {
  const type = response.headers['content-type'] ?? '';
  const mime = type.split(';', 1)[0].trim().toLowerCase();
  const html = mime === 'text/html' || mime === 'application/xhtml+xml';
  const text = mime.startsWith('text/') || /^application\/(?:[\w.+-]+\+)?(?:xml|json)$/.test(mime);
  if ((!html && !text) || (response.headers['content-encoding'] ?? 'identity').toLowerCase() !== 'identity') {
    // Keep a body-less HTTP error (or 204) descriptive without decoding binary data.
    if (response.statusCode >= 300 || response.statusCode === 204) {
      return { body: { kind: 'text', content: '' }, truncated: false };
    }
    throw new Error('UNSUPPORTED_BODY');
  }
  const charset = /;\s*charset\s*=\s*["']?([^\s;"']+)/i.exec(type)?.[1] ?? 'utf-8';
  let content = '';
  let bytes = 0;
  let truncated = false;
  try {
    const decoder = new TextDecoder(charset);
    for await (const chunk of response) {
      const part = chunk.subarray(0, MAX_BYTES - bytes);
      bytes += part.length;
      content += decoder.decode(part, { stream: true });
      if (part.length !== chunk.length || content.length > MAX_CHARS) {
        truncated = true;
        break;
      }
    }
    if (!truncated) content += decoder.decode();
  } catch {
    throw new Error('DIRECT_FAILED');
  }
  if (content.includes('\0')) throw new Error('UNSUPPORTED_BODY');
  if (content.length > MAX_CHARS) {
    truncated = true;
    content = content.slice(0, MAX_CHARS).replace(/[\uD800-\uDBFF]$/, '');
  }
  return { body: { kind: html ? 'html' : 'text', content: excerpt(content, MAX_CHARS) }, truncated };
}

export async function directFetch({ input, signal }) {
  let url = new URL(publicUrl(input.url));
  for (let hops = 0; ; hops++) {
    const address = await resolveHost(url, signal);
    let response;
    try {
      response = await request(url, address, signal);
    } catch {
      throw new Error(signal?.aborted ? 'ABORTED' : 'DIRECT_FAILED');
    }
    try {
      const { statusCode, headers } = response;
      if (!REDIRECTS.has(statusCode) || !headers.location) {
        return { url: url.href, statusCode, ...await readBody(response) };
      }
      const next = URL.parse(headers.location, url);
      const upgrade = next?.protocol === 'https:' && url.protocol === 'http:'
        && next.hostname === url.hostname && !next.port && !url.port;
      if (!next || hops >= 5 || (next.origin !== url.origin && !upgrade)) throw new Error('REDIRECT_BLOCKED');
      url = new URL(publicUrl(next.href));
    } finally {
      response.destroy();
    }
  }
}

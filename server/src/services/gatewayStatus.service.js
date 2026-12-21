import http from 'node:http';
import https from 'node:https';
import env from '../config/env.js';

// SPEC §17.7 / contract §12.9 — eSewa gateway reachability probe.
export const PROBE_TIMEOUT_MS = 4000;
export const CACHE_TTL_MS = 60 * 1000;
export const MIN_PROBE_INTERVAL_MS = 10 * 1000;

const gatewayOrigin = () => new URL(env.ESEWA_GATEWAY_URL);

function requestOnce(url, method, timeoutMs) {
  return new Promise((resolve, reject) => {
    // http: supported for non-TLS gateway URLs (e.g. a local stub); eSewa itself is https
    const transport = url.protocol === 'http:' ? http : https;
    const req = transport.request(
      url,
      { method, timeout: timeoutMs, headers: { 'User-Agent': 'bakery-gateway-probe' } },
      (res) => {
        res.resume(); // discard body
        resolve(res.statusCode);
      },
    );
    req.on('timeout', () => {
      const e = new Error(`Connection to ${url.hostname} timed out after ${timeoutMs} ms`);
      e.code = 'PROBE_TIMEOUT';
      req.destroy(e);
    });
    req.on('error', reject);
    req.end();
  });
}

function describeError(err, host) {
  switch (err?.code) {
    case 'PROBE_TIMEOUT':
      return err.message;
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return `DNS lookup for ${host} failed`;
    case 'ECONNREFUSED':
      return `Connection to ${host} was refused`;
    case 'ECONNRESET':
      return `Connection to ${host} was reset`;
    default:
      if (/CERT|SSL|TLS/i.test(err?.code || '') || /certificate|tls|ssl/i.test(err?.message || '')) {
        return `TLS handshake with ${host} failed`;
      }
      return `Could not reach ${host}${err?.code ? ` (${err.code})` : ''}`;
  }
}

/**
 * Default probe: HTTPS HEAD to the gateway origin, falling back to GET.
 * Any HTTP response (even 4xx/405) = reachable.
 */
export async function defaultGatewayProbe({ url = gatewayOrigin(), timeoutMs = PROBE_TIMEOUT_MS } = {}) {
  const started = Date.now();
  const origin = new URL(url.origin);
  try {
    await requestOnce(origin, 'HEAD', timeoutMs);
  } catch (err) {
    // Timeouts / DNS / refused are final; other failures (e.g. server dropping HEAD) retry with GET.
    if (['PROBE_TIMEOUT', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED'].includes(err?.code)) {
      return { reachable: false, latencyMs: null, message: describeError(err, origin.hostname) };
    }
    try {
      await requestOnce(origin, 'GET', Math.max(500, timeoutMs - (Date.now() - started)));
    } catch (err2) {
      return { reachable: false, latencyMs: null, message: describeError(err2, origin.hostname) };
    }
  }
  return { reachable: true, latencyMs: Date.now() - started, message: 'eSewa gateway is reachable' };
}

// Tests must never hit the network: in NODE_ENV=test the default is a stub unless one is injected.
const testStubProbe = async () => ({ reachable: true, latencyMs: 0, message: 'eSewa gateway is reachable' });
const initialProbe = () => (env.isTest ? testStubProbe : defaultGatewayProbe);

let probe = initialProbe();
let cache = null; // { reachable, latencyMs, message, checkedAt: Date, at: number }
let inflight = null;

export function setGatewayProbe(fn) {
  probe = typeof fn === 'function' ? fn : initialProbe();
  cache = null;
}
export function resetGatewayProbe() {
  setGatewayProbe(null);
}
export function resetGatewayStatusCache() {
  cache = null;
  inflight = null;
}

async function runProbe() {
  const host = gatewayOrigin().hostname;
  let r;
  try {
    r = await probe({ url: gatewayOrigin(), timeoutMs: PROBE_TIMEOUT_MS });
  } catch (err) {
    r = { reachable: false, latencyMs: null, message: describeError(err, host) };
  }
  cache = {
    reachable: Boolean(r?.reachable),
    latencyMs: r?.reachable ? (Number.isFinite(r.latencyMs) ? r.latencyMs : null) : null,
    message: r?.message || (r?.reachable ? 'eSewa gateway is reachable' : `Could not reach ${host}`),
    checkedAt: new Date(),
    at: Date.now(),
  };
  return cache;
}

const shape = (c, cached) => ({
  reachable: c.reachable,
  host: gatewayOrigin().hostname,
  checkedAt: c.checkedAt.toISOString(),
  latencyMs: c.latencyMs,
  cached,
  message: c.message,
});

/** Cached for 60 s; `refresh` bypasses the cache but never probes more than once per 10 s. */
export async function getGatewayStatus({ refresh = false } = {}) {
  const age = cache ? Date.now() - cache.at : Infinity;
  const fresh = age < CACHE_TTL_MS;
  if (cache && (fresh && (!refresh || age < MIN_PROBE_INTERVAL_MS))) return shape(cache, true);
  if (!inflight) {
    inflight = runProbe().finally(() => {
      inflight = null;
    });
  }
  return shape(await inflight, false);
}

/** Cached result only (true | false | null); never waits on a probe. */
export function getCachedGatewayReachable() {
  if (!cache || Date.now() - cache.at >= CACHE_TTL_MS) return null;
  return cache.reachable;
}

export default {
  getGatewayStatus,
  getCachedGatewayReachable,
  setGatewayProbe,
  resetGatewayProbe,
  resetGatewayStatusCache,
};

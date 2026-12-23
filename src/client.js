import { CliError, UsageError } from './errors.js';

/** WeatherLink allows 10 calls per second per API key; keep requests at least this far apart. */
const MIN_REQUEST_SPACING_MS = 110;
const RETRY_DELAYS_MS = [1000, 3000];
const MAX_RETRY_AFTER_MS = 30_000;

/** The most IDs a list endpoint (stations, nodes, sensors, sensor-activity) accepts per call. */
export const MAX_IDS_PER_CALL = 100;

/**
 * Creates a WeatherLink v2 API client.
 *
 * Authentication follows the current WeatherLink docs: the API key is the `api-key`
 * query parameter and the API secret is the `X-Api-Secret` header. The secret never
 * appears in a URL.
 *
 * @param {object} options
 * @param {string} options.apiKey
 * @param {string} options.apiSecret
 * @param {string} options.baseUrl Base URL ending in a slash.
 * @param {typeof fetch} options.fetch
 * @param {number} options.timeoutMs Timeout for each request.
 * @param {(ms: number) => Promise<void>} options.sleep
 * @param {() => number} options.now Current time in milliseconds.
 */
export function createClient({ apiKey, apiSecret, baseUrl, fetch, timeoutMs, sleep, now }) {
  let lastRequestAt = -Infinity;

  /** Builds the URL for an endpoint. `path` is relative to the base URL, e.g. `current/123`. */
  function url(path, query = {}) {
    const result = new URL(path, baseUrl);
    result.searchParams.set('api-key', apiKey);
    for (const [key, value] of Object.entries(query)) {
      result.searchParams.set(key, String(value));
    }
    return result.href;
  }

  /** Describes a request without sending it, for --dry-run. The secret is redacted. */
  function describe(path, query) {
    return { method: 'GET', url: url(path, query), headers: { 'X-Api-Secret': '<redacted>' } };
  }

  async function attempt(target) {
    const wait = lastRequestAt + MIN_REQUEST_SPACING_MS - now();
    if (wait > 0) {
      await sleep(wait);
    }
    lastRequestAt = now();

    let response;
    try {
      response = await fetch(target, {
        headers: { 'X-Api-Secret': apiSecret, Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      return { error: networkError(error, target, timeoutMs), retryable: true };
    }

    const text = await response.text();
    let body;
    try {
      body = text === '' ? null : JSON.parse(text);
    } catch {
      body = undefined;
    }

    if (response.ok) {
      if (body === undefined || body === null || typeof body !== 'object') {
        return { error: new CliError(`WeatherLink returned a response that is not JSON (HTTP ${response.status}).`, { code: 'bad_response', status: response.status }), retryable: false };
      }
      return { body };
    }

    const retryable = response.status === 429 || response.status >= 500;
    return { error: apiError(response.status, body), retryable, retryAfterMs: retryAfter(response) };
  }

  /**
   * Sends a GET request and returns the parsed JSON body. Rate-limit (429), server
   * (5xx) and network errors are retried twice before giving up.
   */
  async function get(path, query) {
    const target = url(path, query);
    for (let tries = 0; ; tries += 1) {
      const result = await attempt(target);
      if (!result.error) {
        return result.body;
      }
      if (!result.retryable || tries >= RETRY_DELAYS_MS.length) {
        throw result.error;
      }
      await sleep(result.retryAfterMs ?? RETRY_DELAYS_MS[tries]);
    }
  }

  return { url, describe, get };
}

function retryAfter(response) {
  const header = response.headers?.get?.('retry-after');
  const seconds = Number(header);
  return header && Number.isFinite(seconds) && seconds >= 0 ? Math.min(seconds * 1000, MAX_RETRY_AFTER_MS) : undefined;
}

function networkError(error, target, timeoutMs) {
  const host = new URL(target).host;
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
    return new CliError(`The request to ${host} timed out after ${timeoutMs / 1000}s.`, {
      code: 'timeout',
      hint: 'Try again, or raise the limit with --timeout <seconds>.',
      cause: error,
    });
  }
  const reason = error?.cause?.code || error?.cause?.message || error?.message || String(error);
  return new CliError(`Could not reach ${host}: ${reason}.`, { code: 'network', cause: error });
}

const STATUS_HINTS = {
  401: 'Check your API key and secret with `wlbot config show`.',
  403: 'Your API key may not have access to this station, or the data needs a Pro or Pro+ subscription.',
  404: 'Check the ID. `wlbot stations` lists the stations your API key can access.',
  429: 'WeatherLink allows 1,000 calls per hour and 10 per second per API key. Wait and try again.',
};

/** Turns a WeatherLink error response into a CliError that keeps the API's own message. */
export function apiError(status, body) {
  const apiMessage = body && typeof body === 'object' && typeof body.message === 'string' ? body.message : null;
  const message = apiMessage ? `WeatherLink returned HTTP ${status}: ${apiMessage}` : `WeatherLink returned HTTP ${status}.`;
  return new CliError(message, {
    code: 'api_error',
    status,
    hint: STATUS_HINTS[status] ?? (status >= 500 ? 'WeatherLink may be having problems. Check `wlbot status api`.' : null),
  });
}

/**
 * Turns the ID arguments of a command into a list of IDs. Each argument may itself be a
 * comma-separated list, so `1 2`, `1,2` and `1, 2` are the same.
 */
export function parseIds(args, label) {
  const ids = args.flatMap((arg) => String(arg).split(',')).map((id) => id.trim()).filter(Boolean);
  for (const id of ids) {
    if (!/^[A-Za-z0-9-]+$/.test(id)) {
      throw new UsageError(`"${id}" is not a valid ${label}. IDs are numbers or UUIDs.`);
    }
  }
  if (ids.length > MAX_IDS_PER_CALL) {
    throw new UsageError(`WeatherLink accepts at most ${MAX_IDS_PER_CALL} IDs per call; got ${ids.length}.`);
  }
  return ids;
}

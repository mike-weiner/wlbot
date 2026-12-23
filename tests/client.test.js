import { describe, expect, it } from 'vitest';

import { MAX_IDS_PER_CALL, apiError, createClient, parseIds } from '../src/client.js';
import { CliError, UsageError } from '../src/errors.js';
import { fakeFetch, jsonResponse } from './helpers.js';

function makeClient(fetch, { now = () => 0 } = {}) {
  const sleeps = [];
  const client = createClient({
    apiKey: 'key',
    apiSecret: 'secret',
    baseUrl: 'https://api.weatherlink.com/v2/',
    fetch,
    timeoutMs: 5000,
    sleep: async (ms) => { sleeps.push(ms); },
    now,
  });
  return { client, sleeps };
}

describe('createClient', () => {
  it('sends the key as a query parameter and the secret as a header', async () => {
    const fetch = fakeFetch({ '/v2/current/1': { ok: true } });
    const { client } = makeClient(fetch);

    await expect(client.get('current/1', { a: 1 })).resolves.toEqual({ ok: true });
    const [call] = fetch.calls;
    expect(call.url.searchParams.get('api-key')).toBe('key');
    expect(call.url.searchParams.get('a')).toBe('1');
    expect(call.url.href).not.toContain('secret');
    expect(call.headers['X-Api-Secret']).toBe('secret');
  });

  it('describes requests without the secret', () => {
    const { client } = makeClient(fakeFetch({}));
    expect(client.describe('stations')).toEqual({
      method: 'GET',
      url: 'https://api.weatherlink.com/v2/stations?api-key=key',
      headers: { 'X-Api-Secret': '<redacted>' },
    });
  });

  it('spaces requests to stay under 10 per second', async () => {
    let clock = 1000;
    const { client, sleeps } = makeClient(fakeFetch({ '*': {} }), { now: () => clock });
    await client.get('a');
    clock += 30;
    await client.get('b');
    expect(sleeps).toEqual([80]);
  });

  it('retries rate limits, honoring Retry-After', async () => {
    const fetch = fakeFetch({
      '*': (_, n) => (n === 1 ? jsonResponse({ message: 'slow down' }, { status: 429, headers: { 'retry-after': '2' } }) : { ok: n }),
    });
    const { client, sleeps } = makeClient(fetch);
    await expect(client.get('x')).resolves.toEqual({ ok: 2 });
    expect(sleeps).toContain(2000);
  });

  it('retries server and network errors twice, then fails', async () => {
    const fetch = fakeFetch({ '*': () => jsonResponse({}, { status: 503 }) });
    const { client, sleeps } = makeClient(fetch);
    await expect(client.get('x')).rejects.toMatchObject({ status: 503, code: 'api_error' });
    expect(fetch.calls).toHaveLength(3);
    expect(sleeps.filter((ms) => ms >= 1000)).toEqual([1000, 3000]);
  });

  it('does not retry client errors and keeps the API message', async () => {
    const fetch = fakeFetch({ '*': () => jsonResponse({ code: '401', message: 'Invalid key' }, { status: 401 }) });
    const { client } = makeClient(fetch);
    const error = await client.get('x').catch((e) => e);
    expect(fetch.calls).toHaveLength(1);
    expect(error).toBeInstanceOf(CliError);
    expect(error.message).toBe('WeatherLink returned HTTP 401: Invalid key');
    expect(error.hint).toMatch(/wlbot config show/);
    expect(error.exitCode).toBe(1);
  });

  it('reports network failures without a stack trace', async () => {
    const failure = new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } });
    const { client } = makeClient(fakeFetch({ '*': failure }));
    await expect(client.get('x')).rejects.toMatchObject({ code: 'network', message: 'Could not reach api.weatherlink.com: ENOTFOUND.' });
  });

  it('reports timeouts', async () => {
    const timeout = new DOMException('timed out', 'TimeoutError');
    const { client } = makeClient(fakeFetch({ '*': timeout }));
    await expect(client.get('x')).rejects.toMatchObject({ code: 'timeout', message: 'The request to api.weatherlink.com timed out after 5s.' });
  });

  it('rejects successful responses that are not JSON objects', async () => {
    const { client } = makeClient(fakeFetch({ '*': () => new Response('<html>', { status: 200 }) }));
    await expect(client.get('x')).rejects.toMatchObject({ code: 'bad_response' });
    const { client: empty } = makeClient(fakeFetch({ '*': () => new Response('', { status: 200 }) }));
    await expect(empty.get('x')).rejects.toMatchObject({ code: 'bad_response' });
  });

  it('handles error responses without a JSON body', async () => {
    const { client } = makeClient(fakeFetch({ '*': () => new Response('nope', { status: 418 }) }));
    await expect(client.get('x')).rejects.toMatchObject({ message: 'WeatherLink returned HTTP 418.', hint: null });
  });
});

describe('apiError', () => {
  it('hints at the status page for server errors', () => {
    expect(apiError(500, null).hint).toMatch(/wlbot status api/);
    expect(apiError(404, { message: 'x' }).hint).toMatch(/wlbot stations/);
  });
});

describe('parseIds', () => {
  it('accepts space- and comma-separated IDs', () => {
    expect(parseIds(['1,2', ' 3 ', '4,,'], 'station ID')).toEqual(['1', '2', '3', '4']);
    expect(parseIds([], 'station ID')).toEqual([]);
    expect(parseIds(['aa3b-4c'], 'station ID')).toEqual(['aa3b-4c']);
  });

  it('rejects invalid IDs and too many IDs', () => {
    expect(() => parseIds(['1/../2'], 'station ID')).toThrow(UsageError);
    const many = Array.from({ length: MAX_IDS_PER_CALL + 1 }, (_, i) => String(i));
    expect(() => parseIds(many, 'station ID')).toThrow(/at most 100/);
  });
});

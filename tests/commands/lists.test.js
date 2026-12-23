import { describe, expect, it } from 'vitest';

import { itemsOf } from '../../src/commands/lists.js';
import { CREDENTIALS, NOW, fakeFetch, jsonResponse, wlbot } from '../helpers.js';

const STATIONS = {
  stations: [
    { station_id: 1, station_name: 'Home', city: 'Duluth', region: 'MN', time_zone: 'America/Chicago', product_number: '6100', active: true, private: false },
    { station_id: 2, station_name: 'Cabin, North', city: 'Ely', region: 'MN', time_zone: 'America/Chicago', product_number: '6100', active: false },
  ],
  generated_at: NOW / 1000,
};

describe('wlbot stations', () => {
  it('prints the API response unchanged as JSON when piped', async () => {
    const fetch = fakeFetch({ '/v2/stations': STATIONS });
    const result = await wlbot(['stations'], { env: CREDENTIALS, fetch });
    expect(result.code).toBe(0);
    expect(result.json()).toEqual(STATIONS);
    expect(result.stderr).toBe('');
  });

  it('prints a table on a terminal', async () => {
    const fetch = fakeFetch({ '/v2/stations': STATIONS });
    const { stdout } = await wlbot(['stations'], { env: CREDENTIALS, fetch, stdoutTTY: true });
    expect(stdout).toBe([
      'ID  Name          City    Region  Time zone        Product  Active',
      '1   Home          Duluth  MN      America/Chicago  6100     yes',
      '2   Cabin, North  Ely     MN      America/Chicago  6100     no',
      '',
    ].join('\n'));
  });

  it('pretty-prints JSON on a terminal', async () => {
    const fetch = fakeFetch({ '/v2/stations': STATIONS });
    const { stdout } = await wlbot(['stations', '--json'], { env: CREDENTIALS, fetch, stdoutTTY: true });
    expect(stdout.startsWith('{\n  "stations"')).toBe(true);
  });

  it('prints CSV', async () => {
    const fetch = fakeFetch({ '/v2/stations': STATIONS });
    const { stdout } = await wlbot(['stations', '-o', 'csv'], { env: CREDENTIALS, fetch });
    expect(stdout.split('\n')[0]).toBe('station_id,station_name,city,region,time_zone,product_number,active,private');
    expect(stdout).toContain('2,"Cabin, North",Ely');
  });

  it('fetches only the given IDs', async () => {
    const fetch = fakeFetch({ '/v2/stations/1,2,3': STATIONS });
    const result = await wlbot(['stations', '1,2', '3'], { env: CREDENTIALS, fetch });
    expect(result.code).toBe(0);
    expect(fetch.calls[0].url.pathname).toBe('/v2/stations/1,2,3');
  });

  it('prints the request for --dry-run without sending it', async () => {
    const fetch = fakeFetch({});
    const text = await wlbot(['stations', '1', '-d', '-o', 'text'], { env: CREDENTIALS, fetch });
    expect(text.stdout).toBe('GET https://api.weatherlink.com/v2/stations/1?api-key=key1234567\n');
    const json = await wlbot(['stations', '--dry-run'], { env: CREDENTIALS, fetch });
    expect(json.json()).toEqual({ requests: [{ method: 'GET', url: 'https://api.weatherlink.com/v2/stations?api-key=key1234567', headers: { 'X-Api-Secret': '<redacted>' } }] });
    expect(fetch.calls).toHaveLength(0);
  });

  it('uses the base-url setting', async () => {
    const fetch = fakeFetch({ '/custom/stations': STATIONS });
    const result = await wlbot(['stations'], { env: { ...CREDENTIALS, WEATHER_LINK_BASE_API_URL: 'http://localhost:9000/custom' }, fetch });
    expect(result.code).toBe(0);
    expect(fetch.calls[0].url.host).toBe('localhost:9000');
  });

  it('says when nothing is found', async () => {
    const fetch = fakeFetch({ '/v2/stations': { stations: [] } });
    const { stdout } = await wlbot(['stations', '-o', 'text'], { env: CREDENTIALS, fetch });
    expect(stdout).toBe('No stations found.\n');
  });

  it('writes API errors to stderr and exits 1, leaving stdout empty', async () => {
    const fetch = fakeFetch({ '/v2/stations': () => jsonResponse({ code: '401', message: 'Invalid API key' }, { status: 401 }) });
    const result = await wlbot(['stations'], { env: CREDENTIALS, fetch });
    expect(result.code).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.errorJson()).toEqual({
      error: { code: 'api_error', message: 'WeatherLink returned HTTP 401: Invalid API key', status: 401, hint: 'Check your API key and secret with `wlbot config show`.' },
    });
  });

  it('requires credentials', async () => {
    const result = await wlbot(['stations', '-o', 'text']);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('Missing WeatherLink credentials: api-key, api-secret.');
  });

  it('rejects invalid IDs', async () => {
    const result = await wlbot(['stations', '../etc'], { env: CREDENTIALS });
    expect(result.code).toBe(2);
  });

  it('shows a spinner on a terminal', async () => {
    const fetch = fakeFetch({ '/v2/stations': STATIONS });
    const result = await wlbot(['stations', '-o', 'text'], { env: CREDENTIALS, fetch, stderrTTY: true });
    expect(result.code).toBe(0);
  });
});

describe.each([
  ['nodes', { nodes: [{ node_id: 7, node_name: 'Console', station_id: 1, active: true }] }, 'ID  Name     Station  Active\n7   Console  1        yes\n'],
  ['sensors', { sensors: [{ lsid: 9, sensor_type: 45, product_name: 'Vantage Pro2', category: 'ISS', active: true, station_id: 1 }] }, 'ID  Station  Type  Product       Category  Active\n9   1        45    Vantage Pro2  ISS       yes\n'],
  ['sensor-activity', { sensor_activity: [{ lsid: 9, time_received: 1, time_recorded: null }] }, null],
])('wlbot %s', (name, body, table) => {
  it('prints the response as JSON and a table', async () => {
    const fetch = fakeFetch({ [`/v2/${name}`]: body, [`/v2/${name}/9`]: body });
    expect((await wlbot([name], { env: CREDENTIALS, fetch })).json()).toEqual(body);
    const text = await wlbot([name, '9', '-o', 'text'], { env: CREDENTIALS, fetch });
    expect(text.code).toBe(0);
    if (table) {
      expect(text.stdout).toBe(table);
    } else {
      expect(text.stdout).toMatch(/^Sensor\s+Last received\s+Last recorded\n9\s+\d{4}-\d{2}-\d{2} \d{2}:\d{2}\n$/);
    }
  });
});

describe('itemsOf', () => {
  it('returns the first array of objects', () => {
    expect(itemsOf({ generated_at: 1, things: [{ a: 1 }, null, 3] })).toEqual([{ a: 1 }]);
    expect(itemsOf({})).toEqual([]);
    expect(itemsOf(null)).toEqual([]);
  });

  it('falls back to scalar columns for unknown fields', async () => {
    const fetch = fakeFetch({ '/v2/nodes': { nodes: [{ mystery: 'x', nested: { a: 1 } }] } });
    const { stdout } = await wlbot(['nodes', '-o', 'text'], { env: CREDENTIALS, fetch });
    expect(stdout).toBe('mystery\nx\n');
  });
});

import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { MAX_HISTORIC_WINDOW } from '../../src/time.js';
import { CREDENTIALS, CURRENT, NOW, fakeFetch, historicResponse, jsonResponse, tempDir, wlbot } from '../helpers.js';

const NOW_SEC = NOW / 1000;

const historicFetch = () => fakeFetch({
  '/v2/historic/12345': (url) => historicResponse(Number(url.searchParams.get('start-timestamp')), Number(url.searchParams.get('end-timestamp')), 21600),
});

describe('wlbot current', () => {
  it('prints the API response unchanged as JSON', async () => {
    const fetch = fakeFetch({ '/v2/current/12345': CURRENT });
    const result = await wlbot(['current', '12345'], { env: CREDENTIALS, fetch });
    expect(result.code).toBe(0);
    expect(result.json()).toEqual(CURRENT);
  });

  it('prints a summary on a terminal, in the configured units', async () => {
    const fetch = fakeFetch({ '/v2/current/12345': CURRENT });
    const imperial = await wlbot(['current', '12345'], { env: CREDENTIALS, fetch, stdoutTTY: true });
    expect(imperial.stdout).toContain('Temperature         41.2 °F');
    const metric = await wlbot(['current', '12345'], { env: { ...CREDENTIALS, WLBOT_UNITS: 'metric' }, fetch, stdoutTTY: true });
    expect(metric.stdout).toContain('Temperature         5.1 °C');
    const flag = await wlbot(['current', '12345', '-u', 'metric'], { env: CREDENTIALS, fetch, stdoutTTY: true });
    expect(flag.stdout).toContain('5.1 °C');
  });

  it('prints one CSV row per sensor record', async () => {
    const fetch = fakeFetch({ '/v2/current/12345': CURRENT });
    const { stdout } = await wlbot(['current', '12345', '-o', 'csv'], { env: CREDENTIALS, fetch });
    const lines = stdout.trim().split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[0].startsWith('station_id,lsid,sensor_type,data_structure_type,ts,temp,')).toBe(true);
  });

  it('uses the station setting when no station is given', async () => {
    const fetch = fakeFetch({ '/v2/current/777': CURRENT });
    const result = await wlbot(['current'], { env: { ...CREDENTIALS, WLBOT_STATION: '777' }, fetch });
    expect(result.code).toBe(0);
  });

  it('requires a station', async () => {
    const result = await wlbot(['current'], { env: CREDENTIALS });
    expect(result.code).toBe(2);
    expect(result.errorJson().error.code).toBe('missing_station');
    const invalid = await wlbot(['current', 'a/b'], { env: CREDENTIALS });
    expect(invalid.code).toBe(2);
  });

  it('prints the request for --dry-run', async () => {
    const { stdout } = await wlbot(['current', '12345', '-d', '-o', 'text'], { env: CREDENTIALS });
    expect(stdout).toBe('GET https://api.weatherlink.com/v2/current/12345?api-key=key1234567\n');
  });

  describe('--watch', () => {
    /** Stops the watch loop after `count` refreshes by aborting during the sleep. */
    function stopAfter(count) {
      const controller = new AbortController();
      let refreshes = 0;
      const sleep = async (ms, signal) => {
        if (!signal) {
          return; // the client's own spacing and retry delays
        }
        refreshes += 1;
        if (refreshes >= count) {
          controller.abort();
          signal.throwIfAborted();
        }
      };
      return { interrupt: controller.signal, sleep };
    }

    it('prints one JSON object per line until interrupted', async () => {
      const fetch = fakeFetch({ '/v2/current/12345': CURRENT });
      const result = await wlbot(['current', '12345', '-w', '--interval', '30'], { env: CREDENTIALS, fetch, ...stopAfter(3) });
      expect(result.code).toBe(0);
      const lines = result.stdout.trim().split('\n');
      expect(lines).toHaveLength(3);
      expect(JSON.parse(lines[2])).toEqual(CURRENT);
      expect(result.sleeps.filter((ms) => ms === 30000)).toHaveLength(3);
    });

    it('prints the CSV header once', async () => {
      const fetch = fakeFetch({ '/v2/current/12345': CURRENT });
      const { stdout } = await wlbot(['current', '12345', '-w', '-o', 'csv'], { env: CREDENTIALS, fetch, ...stopAfter(2) });
      expect(stdout.match(/^station_id,/gm)).toHaveLength(1);
      expect(stdout.trim().split('\n')).toHaveLength(7);
    });

    it('redraws text on a terminal and separates refreshes when piped', async () => {
      const fetch = fakeFetch({ '/v2/current/12345': CURRENT });
      const tty = await wlbot(['current', '12345', '-w'], { env: CREDENTIALS, fetch, stdoutTTY: true, ...stopAfter(2) });
      expect(tty.stdout.match(/\u001b\[2J/g)).toHaveLength(2);
      expect(tty.stdout).toContain('Refreshing every 60s');
      const piped = await wlbot(['current', '12345', '-w', '-o', 'text'], { env: CREDENTIALS, fetch, ...stopAfter(1) });
      expect(piped.stdout).not.toContain('\u001b[2J');
    });

    it('keeps going after temporary errors', async () => {
      const fetch = fakeFetch({ '/v2/current/12345': (_, n) => (n <= 3 ? jsonResponse({}, { status: 503 }) : CURRENT) });
      const result = await wlbot(['current', '12345', '-w'], { env: CREDENTIALS, fetch, ...stopAfter(2) });
      expect(result.code).toBe(0);
      expect(result.errorJson().error.status).toBe(503);
      expect(JSON.parse(result.stdout)).toEqual(CURRENT);
    });

    it('stops on errors that will not go away', async () => {
      const fetch = fakeFetch({ '/v2/current/12345': () => jsonResponse({ message: 'nope' }, { status: 403 }) });
      const result = await wlbot(['current', '12345', '-w'], { env: CREDENTIALS, fetch, ...stopAfter(5) });
      expect(result.code).toBe(1);
      expect(fetch.calls).toHaveLength(1);
    });

    it('rejects intervals under 10 seconds', async () => {
      expect((await wlbot(['current', '1', '-w', '--interval', '5'], { env: CREDENTIALS })).code).toBe(2);
    });
  });
});

describe('wlbot historic', () => {
  it('fetches the last 24 hours by default', async () => {
    const fetch = historicFetch();
    const result = await wlbot(['historic', '12345'], { env: CREDENTIALS, fetch });
    expect(result.code).toBe(0);
    expect(fetch.calls).toHaveLength(1);
    expect(fetch.calls[0].url.searchParams.get('start-timestamp')).toBe(String(NOW_SEC - MAX_HISTORIC_WINDOW));
    expect(fetch.calls[0].url.searchParams.get('end-timestamp')).toBe(String(NOW_SEC));
    expect(result.json().sensors[0].data).toHaveLength(4);
  });

  it('splits long ranges and merges them into one response', async () => {
    const fetch = historicFetch();
    const result = await wlbot(['historic', '12345', '--from', '3d', '--to', 'now'], { env: CREDENTIALS, fetch, stderrTTY: true });
    expect(fetch.calls).toHaveLength(3);
    const { sensors } = result.json();
    expect(sensors).toHaveLength(2);
    expect(sensors[0].data).toHaveLength(12);
    const timestamps = sensors[0].data.map((r) => r.ts);
    expect(new Set(timestamps).size).toBe(timestamps.length);
  });

  it('prints a table on a terminal', async () => {
    const fetch = historicFetch();
    const { stdout } = await wlbot(['historic', '12345', '--from', '12h'], { env: CREDENTIALS, fetch, stdoutTTY: true });
    expect(stdout).toMatch(/^Station 12345 · 2 records from /);
    expect(stdout).toContain('Time              Temp     High     Low      Hum  Wind   Gust    Dir  Rain     Pressure');
  });

  it('prints CSV', async () => {
    const fetch = historicFetch();
    const { stdout } = await wlbot(['historic', '12345', '--from', '12h', '-o', 'csv'], { env: CREDENTIALS, fetch });
    expect(stdout.trim().split('\n')).toHaveLength(5);
  });

  it('says when there are no records', async () => {
    const fetch = fakeFetch({ '/v2/historic/12345': { station_id: 12345, sensors: [] } });
    const { stdout } = await wlbot(['historic', '12345', '-o', 'text'], { env: CREDENTIALS, fetch });
    expect(stdout).toMatch(/^No records for station 12345 from /);
  });

  it('prints every request for --dry-run', async () => {
    const result = await wlbot(['historic', '12345', '--from', '1700000000', '--to', '1700100000', '-d'], { env: CREDENTIALS });
    expect(result.json().requests.map((r) => new URL(r.url).searchParams.get('start-timestamp'))).toEqual(['1700000000', '1700086400']);
  });

  it.each([
    [['--from', 'now', '--to', '1h'], /must be earlier than --to/],
    [['--from', '0'], /must be after 1970/],
    [['--from', 'sometime'], /--from "sometime" is not a time/],
    [['--from', '2y'], /not a time/],
    [['--from', '400d'], /at most 366 days/],
  ])('rejects %j', async (args, message) => {
    const result = await wlbot(['historic', '12345', ...args], { env: CREDENTIALS });
    expect(result.code).toBe(2);
    expect(result.errorJson().error.message).toMatch(message);
  });
});

describe('wlbot et', () => {
  const ET = { station_id: 12345, generated_at: NOW_SEC, et_day: 0.04, details: { method: 'Penman', values: [1, 2] }, empty: [], rows: [{ a: 1 }] };

  it('prints JSON, a readable tree and a dry run', async () => {
    const fetch = fakeFetch({ '/v2/report/et/12345': ET });
    expect((await wlbot(['et', '12345'], { env: CREDENTIALS, fetch })).json()).toEqual(ET);
    const { stdout } = await wlbot(['evapotranspiration', '12345', '-o', 'text'], { env: CREDENTIALS, fetch });
    expect(stdout).toContain('et_day: 0.04');
    expect(stdout).toMatch(/generated_at: \d+ \(\d{4}-/);
    expect(stdout).toContain('details:\n  method: Penman\n  values:\n    - 1\n    - 2');
    expect(stdout).toContain('empty:\n  (none)');
    expect(stdout).toContain('rows:\n  - [0]\n    a: 1');
    const dry = await wlbot(['et', '12345', '-d', '-o', 'text'], { env: CREDENTIALS });
    expect(dry.stdout).toContain('/v2/report/et/12345');
  });

  it('prints CSV from sensors or the first list', async () => {
    const sensors = fakeFetch({ '/v2/report/et/1': CURRENT });
    expect((await wlbot(['et', '1', '-o', 'csv'], { env: CREDENTIALS, fetch: sensors })).stdout.split('\n')).toHaveLength(5);
    const list = fakeFetch({ '/v2/report/et/1': ET });
    expect((await wlbot(['et', '1', '-o', 'csv'], { env: CREDENTIALS, fetch: list })).stdout).toBe('a\n1\n');
  });
});

describe('wlbot catalog', () => {
  const CATALOG = {
    generated_at: NOW_SEC,
    sensor_types: [
      { sensor_type: 45, manufacturer: 'Davis', product_name: 'Vantage Pro2', product_number: '6152', category: 'ISS', data_structures: [{ data_structure_type: 10 }] },
      { sensor_type: 242, manufacturer: 'Davis', product_name: 'Barometer', product_number: '', category: 'Barometer', data_structures: [] },
    ],
  };

  it('fetches once and then uses the cache for 24 hours', async () => {
    const dir = tempDir();
    const fetch = fakeFetch({ '/v2/sensor-catalog': CATALOG });
    expect((await wlbot(['catalog'], { env: CREDENTIALS, fetch, dir })).json()).toEqual(CATALOG);
    expect((await wlbot(['catalog'], { env: CREDENTIALS, fetch, dir })).json()).toEqual(CATALOG);
    expect(fetch.calls).toHaveLength(1);
    expect(fs.existsSync(path.join(dir, 'cache', 'wlbot', 'sensor-catalog.json'))).toBe(true);

    await wlbot(['catalog'], { env: CREDENTIALS, fetch, dir, now: NOW + 25 * 3600 * 1000 });
    expect(fetch.calls).toHaveLength(2);
    await wlbot(['catalog', '--refresh'], { env: CREDENTIALS, fetch, dir });
    expect(fetch.calls).toHaveLength(3);
  });

  it('filters by sensor type in every format', async () => {
    const fetch = fakeFetch({ '/v2/sensor-catalog': CATALOG });
    const json = await wlbot(['catalog', '242'], { env: CREDENTIALS, fetch });
    expect(json.json().sensor_types.map((t) => t.sensor_type)).toEqual([242]);
    const text = await wlbot(['catalog', '45', '-o', 'text'], { env: CREDENTIALS, fetch });
    expect(text.stdout).toBe('Type  Manufacturer  Product       Number  Category\n45    Davis         Vantage Pro2  6152    ISS\n');
    const csv = await wlbot(['catalog', '-o', 'csv'], { env: CREDENTIALS, fetch });
    expect(csv.stdout.split('\n')[0]).toBe('sensor_type,manufacturer,product_name,product_number,category');
  });

  it('rejects unknown or invalid sensor types', async () => {
    const fetch = fakeFetch({ '/v2/sensor-catalog': CATALOG });
    expect((await wlbot(['catalog', '999'], { env: CREDENTIALS, fetch })).errorJson().error.message).toBe('The catalog has no sensor type 999.');
    expect((await wlbot(['catalog', 'iss'], { env: CREDENTIALS, fetch })).code).toBe(2);
  });

  it('works without a usable cache directory and prints a dry run', async () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'cache'), 'not a directory');
    const fetch = fakeFetch({ '/v2/sensor-catalog': { generated_at: 1 } });
    const result = await wlbot(['catalog', '-o', 'text'], { env: CREDENTIALS, fetch, dir });
    expect(result.code).toBe(0);
    expect(result.stdout).toBe('\n');
    const dry = await wlbot(['catalog', '-d', '-o', 'text'], { env: CREDENTIALS, dir });
    expect(dry.stdout).toContain('/v2/sensor-catalog?api-key=');
  });
});

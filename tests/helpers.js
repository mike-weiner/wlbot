import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import { run } from '../src/cli.js';

/** 2026-12-23 12:00:00 UTC, the clock every test runs at. */
export const NOW = Date.UTC(2026, 11, 23, 12, 0, 0);

export const CREDENTIALS = Object.freeze({ WEATHER_LINK_API_KEY: 'key1234567', WEATHER_LINK_API_SECRET: 'secret1234567' });

/** A writable stream that records what is written to it. */
export function capture({ isTTY = false } = {}) {
  let text = '';
  return {
    isTTY,
    columns: 80,
    write(chunk) {
      text += chunk;
      return true;
    },
    get text() {
      return text;
    },
  };
}

/** A fresh directory for one test's config file and cache. */
export function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'wlbot-test-'));
}

/** A JSON response, as fetch would return it. */
export function jsonResponse(body, { status = 200, headers = {} } = {}) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

/**
 * A fake fetch. `routes` maps a URL path (e.g. `/v2/current/123`) to a response
 * body, a function of the URL returning one, or an Error to throw. Every call is
 * recorded in `fetch.calls`.
 */
export function fakeFetch(routes) {
  const calls = [];
  const fetch = async (target, init = {}) => {
    const url = new URL(target);
    calls.push({ url, headers: init.headers ?? {} });
    const route = routes[url.pathname] ?? routes['*'];
    if (route === undefined) {
      return jsonResponse({ code: '404', message: `No route for ${url.pathname}` }, { status: 404 });
    }
    const result = typeof route === 'function' ? await route(url, calls.length) : route;
    if (result instanceof Error) {
      throw result;
    }
    return result instanceof Response ? result : jsonResponse(result);
  };
  fetch.calls = calls;
  return fetch;
}

/**
 * Runs wlbot in-process and returns its exit code and output.
 *
 * @param {string[]} args wlbot's arguments.
 * @param {object} [options]
 */
export async function wlbot(args, {
  env = {},
  fetch = fakeFetch({}),
  dir = tempDir(),
  stdoutTTY = false,
  stderrTTY = false,
  stdin = Readable.from([]),
  now = NOW,
  sleep = async () => {},
  interrupt = new AbortController().signal,
} = {}) {
  const stdout = capture({ isTTY: stdoutTTY });
  const stderr = capture({ isTTY: stderrTTY });
  const sleeps = [];
  const code = await run(['node', 'wlbot', ...args], {
    env: {
      NO_COLOR: '1',
      WLBOT_CONFIG: path.join(dir, 'config.json'),
      XDG_CACHE_HOME: path.join(dir, 'cache'),
      ...env,
    },
    stdout,
    stderr,
    stdin,
    fetch,
    now: () => now,
    sleep: async (ms, signal) => {
      sleeps.push(ms);
      await sleep(ms, signal);
    },
    onInterrupt: () => interrupt,
  });
  return {
    code,
    stdout: stdout.text,
    stderr: stderr.text,
    sleeps,
    fetch,
    dir,
    json: () => JSON.parse(stdout.text),
    errorJson: () => JSON.parse(stderr.text),
  };
}

/** A /current response from a WeatherLink Live: an ISS, a barometer and an indoor sensor. */
export const CURRENT = Object.freeze({
  station_id: 12345,
  generated_at: NOW / 1000,
  sensors: [
    {
      lsid: 1,
      sensor_type: 45,
      data_structure_type: 10,
      data: [{
        ts: NOW / 1000 - 180,
        temp: 41.2,
        hum: 78,
        dew_point: 34.9,
        heat_index: 40.1,
        wind_chill: 39.5,
        wind_speed_last: 6,
        wind_dir_last: 315,
        wind_speed_hi_last_10_min: 14,
        rain_rate_last_in: 0,
        rainfall_daily_in: 0.12,
        rainfall_last_24_hr_in: 0.2,
        solar_rad: 120,
        uv_index: 1.2,
      }],
    },
    { lsid: 2, sensor_type: 242, data_structure_type: 12, data: [{ ts: NOW / 1000 - 120, bar_sea_level: 30.01, bar_trend: -0.02 }] },
    { lsid: 3, sensor_type: 243, data_structure_type: 13, data: [{ ts: NOW / 1000 - 120, temp_in: 68.5, hum_in: 40 }] },
  ],
});

/** A /historic response for one window, with an ISS and a barometer. */
export function historicResponse(from, to, step = 3600) {
  const iss = [];
  const bar = [];
  for (let ts = from + step; ts <= to; ts += step) {
    iss.push({ ts, temp_last: 40, temp_hi: 42, temp_lo: 38, hum_last: 80, wind_speed_avg: 5, wind_speed_hi: 12, wind_dir_of_prevail: 180, rainfall_in: 0.01 });
    bar.push({ ts, bar_sea_level: 30 });
  }
  return {
    station_id: 12345,
    generated_at: to,
    sensors: [
      { lsid: 1, sensor_type: 45, data_structure_type: 11, data: iss },
      { lsid: 2, sensor_type: 242, data_structure_type: 13, data: bar },
    ],
  };
}

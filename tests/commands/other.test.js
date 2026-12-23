import fs from 'node:fs';
import path from 'node:path';
import { PassThrough, Readable } from 'node:stream';

import { describe, expect, it } from 'vitest';

import { promptHidden } from '../../src/commands/config.js';
import { STATUS_URL } from '../../src/commands/status.js';
import { CREDENTIALS, capture, fakeFetch, jsonResponse, tempDir, wlbot } from '../helpers.js';

const statusPath = new URL(STATUS_URL).pathname;
const SERVICES = [
  { name: 'APIs and Data Feeds', status: 'Operational', status_code: 100 },
  { name: 'Data Ingestion', status: 'Degraded Performance', status_code: 300 },
  { name: 'Mobile Applications', status: 'Major Outage', status_code: 500 },
  { name: 'WeatherLink Website', status: 'Operational', status_code: 100 },
];
const statusFetch = (body = { result: { status: SERVICES } }) => fakeFetch({ [statusPath]: body });

describe('wlbot status', () => {
  it('prints every service as JSON, without needing credentials', async () => {
    const result = await wlbot(['status'], { fetch: statusFetch() });
    expect(result.code).toBe(0);
    expect(result.json()).toEqual({ services: SERVICES });
  });

  it('filters services in text and CSV', async () => {
    const text = await wlbot(['status', 'api', 'mobile', '-o', 'text'], { fetch: statusFetch() });
    expect(text.stdout).toBe('Service              Status\nAPIs and Data Feeds  Operational\nMobile Applications  Major Outage\n');
    const csv = await wlbot(['status', 'all', '-o', 'csv'], { fetch: statusFetch() });
    expect(csv.stdout.split('\n')[2]).toBe('Data Ingestion,Degraded Performance,300');
  });

  it('colors statuses on a terminal', async () => {
    const result = await wlbot(['status'], { fetch: statusFetch(), stdoutTTY: true, env: { NO_COLOR: '' } });
    expect(result.stdout).toContain('\u001b[');
  });

  it('rejects unknown services and reports missing ones', async () => {
    expect((await wlbot(['status', 'radar'], { fetch: statusFetch() })).code).toBe(2);
    const missing = await wlbot(['status', 'syscomms'], { fetch: statusFetch() });
    expect(missing.code).toBe(1);
    expect(missing.errorJson().error.message).toBe('The status page no longer lists System Communication.');
  });

  it.each([
    [() => jsonResponse({}, { status: 502 }), 'The Davis status page returned HTTP 502.'],
    [{ result: {} }, 'The Davis status page returned data in an unexpected format.'],
    [() => new Response('<html>'), 'The Davis status page returned data in an unexpected format.'],
    [new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } }), 'Could not reach the Davis status page: ECONNRESET.'],
    [new DOMException('slow', 'TimeoutError'), 'The status page did not answer within 30s.'],
  ])('reports failures (%#)', async (route, message) => {
    const result = await wlbot(['status'], { fetch: fakeFetch({ [statusPath]: route }) });
    expect(result.code).toBe(1);
    expect(result.errorJson().error.message).toBe(message);
  });
});

describe('wlbot config', () => {
  it('shows settings with secrets masked, and in full on request', async () => {
    const dir = tempDir();
    const env = { ...CREDENTIALS, WLBOT_STATION: '42' };
    const masked = await wlbot(['config'], { env, dir });
    expect(masked.json()).toEqual({
      file: path.join(dir, 'config.json'),
      settings: {
        'api-key': { value: 'key1********', source: 'env' },
        'api-secret': { value: 'secr********', source: 'env' },
        'base-url': { value: 'https://api.weatherlink.com/v2/', source: 'default' },
        station: { value: '42', source: 'env' },
        units: { value: 'imperial', source: 'default' },
      },
    });
    const full = await wlbot(['config', 'show', '--show-secrets'], { env, dir });
    expect(full.json().settings['api-secret'].value).toBe(CREDENTIALS.WEATHER_LINK_API_SECRET);
  });

  it('shows a table and CSV', async () => {
    const text = await wlbot(['config', 'show', '-o', 'text'], { env: CREDENTIALS });
    expect(text.stdout).toContain('api-key     key1********                     env (WEATHER_LINK_API_KEY)');
    expect(text.stdout).toContain('station     (not set)                        unset');
    expect(text.stdout).toContain('Config file: ');
    const csv = await wlbot(['config', 'show', '-o', 'csv']);
    expect(csv.stdout.split('\n')[0]).toBe('setting,value,source');
  });

  it('sets, uses and unsets settings', async () => {
    const dir = tempDir();
    const set = await wlbot(['config', 'set', 'station', '12345', '-o', 'text'], { dir });
    expect(set.stdout).toBe(`Saved station to ${path.join(dir, 'config.json')}.\n`);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'))).toEqual({ station: '12345' });

    await wlbot(['config', 'set', 'units', 'Metric'], { dir });
    const shown = await wlbot(['config'], { dir });
    expect(shown.json().settings.station).toEqual({ value: '12345', source: 'file' });
    expect(shown.json().settings.units).toEqual({ value: 'metric', source: 'file' });

    const unset = await wlbot(['config', 'unset', 'station', '-o', 'text'], { dir });
    expect(unset.stdout).toBe(`Removed station from ${path.join(dir, 'config.json')}.\n`);
    const again = await wlbot(['config', 'unset', 'station'], { dir });
    expect(again.json()).toMatchObject({ setting: 'station', removed: false });
    expect((await wlbot(['config', 'unset', 'station', '-o', 'text'], { dir })).stdout).toContain('station was not set');
  });

  it('masks secrets in the confirmation and warns when the environment overrides the file', async () => {
    const result = await wlbot(['config', 'set', 'api-key', 'abcdefgh'], { env: { WEATHER_LINK_API_KEY: 'x' } });
    expect(result.json()).toMatchObject({ setting: 'api-key', value: 'abcd********', overridden_by_env: true });
    const text = await wlbot(['config', 'set', 'api-key', 'abcdefgh', '-o', 'text'], { env: { WEATHER_LINK_API_KEY: 'x' } });
    expect(text.stdout).toContain('Note: WEATHER_LINK_API_KEY is set');
  });

  it('reads a value from stdin when none is given', async () => {
    const dir = tempDir();
    await wlbot(['config', 'set', 'api-secret'], { dir, stdin: Readable.from(['s3cret\n']) });
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'))).toEqual({ 'api-secret': 's3cret' });
  });

  it('prompts without echoing on a terminal', async () => {
    const dir = tempDir();
    const stdin = new PassThrough();
    stdin.isTTY = true;
    stdin.setRawMode = () => {};
    setTimeout(() => stdin.write('s3x\u007fcret\r'), 5);
    const result = await wlbot(['config', 'set', 'api-secret', '-o', 'text'], { dir, stdin });
    expect(result.code).toBe(0);
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8'))).toEqual({ 'api-secret': 's3cret' });
  });

  it('cancels the prompt on Ctrl-C', async () => {
    const stdin = new PassThrough();
    const stderr = capture();
    setTimeout(() => stdin.write('ab\u0003'), 5);
    await expect(promptHidden({ stdin, stderr }, 'secret: ')).rejects.toThrow('Cancelled.');
    expect(stderr.text).toBe('secret: \n');
  });

  it('rejects unknown settings and invalid values', async () => {
    expect((await wlbot(['config', 'set', 'colour', 'red'])).errorJson().error.message).toMatch(/Unknown setting "colour"/);
    expect((await wlbot(['config', 'unset', 'colour'])).code).toBe(2);
    expect((await wlbot(['config', 'set', 'base-url', 'nope'])).code).toBe(2);
  });

  it('reports a broken config file', async () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'config.json'), '{');
    const result = await wlbot(['stations'], { dir, env: CREDENTIALS });
    expect(result.code).toBe(2);
    expect(result.errorJson().error.hint).toMatch(/Fix or delete the file/);
  });

  it('prints the config file path', async () => {
    const dir = tempDir();
    expect((await wlbot(['config', 'path', '-o', 'text'], { dir })).stdout).toBe(`${path.join(dir, 'config.json')}\n`);
    expect((await wlbot(['config', 'path'], { dir })).json()).toEqual({ file: path.join(dir, 'config.json') });
  });

  it('has no CSV form for set', async () => {
    const result = await wlbot(['config', 'set', 'station', '1', '-o', 'csv']);
    expect(result.code).toBe(2);
    expect(result.stderr).toMatch(/^Error: CSV output is not available/);
  });
});

describe('wlbot completion', () => {
  it('prints a bash script covering commands, options and choices', async () => {
    const { code, stdout } = await wlbot(['completion', 'bash']);
    expect(code).toBe(0);
    expect(stdout).toContain('complete -F _wlbot wlbot');
    expect(stdout).toContain('current historic et evapotranspiration stations');
    expect(stdout).toContain('"config") words="show set unset path');
    expect(stdout).toContain('"config set") words="api-key api-secret base-url station units');
    expect(stdout).toContain('"-o"|"--output") COMPREPLY=($(compgen -W "text json csv" -- "$cur")); return ;;');
    expect(stdout).toContain('"evapotranspiration") path="et" ;;');
    expect(stdout).not.toContain('metadata');
  });

  it('prints zsh and fish scripts', async () => {
    const zsh = await wlbot(['completion', 'zsh']);
    expect(zsh.stdout.startsWith('#compdef wlbot\n')).toBe(true);
    expect(zsh.stdout).toContain('bashcompinit');
    const fish = await wlbot(['completion', 'fish']);
    expect(fish.stdout).toContain("complete -c wlbot -n '__fish_use_subcommand' -a 'current'");
    expect(fish.stdout).toContain("-s o -l output -x -a 'text json csv'");
    expect(fish.stdout).toContain("-n '__fish_seen_subcommand_from config; and not __fish_seen_subcommand_from show set unset path' -a 'set'");
  });

  it('rejects other shells', async () => {
    const result = await wlbot(['completion', 'powershell']);
    expect(result.code).toBe(2);
  });
});

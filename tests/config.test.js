import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  DEFAULT_BASE_URL, cacheDirPath, configFilePath, loadConfig, maskSecret, normalizeSetting, readConfigFile, writeConfigFile,
} from '../src/config.js';
import { UsageError } from '../src/errors.js';
import { tempDir } from './helpers.js';

describe('configFilePath', () => {
  it('uses WLBOT_CONFIG first', () => {
    expect(configFilePath({ WLBOT_CONFIG: '/x/c.json', XDG_CONFIG_HOME: '/xdg' })).toBe('/x/c.json');
  });

  it('uses XDG_CONFIG_HOME, then ~/.config', () => {
    expect(configFilePath({ XDG_CONFIG_HOME: '/xdg' }, { platform: 'linux', homedir: '/home/u' })).toBe(path.join('/xdg', 'wlbot', 'config.json'));
    expect(configFilePath({}, { platform: 'darwin', homedir: '/home/u' })).toBe(path.join('/home/u', '.config', 'wlbot', 'config.json'));
  });

  it('uses APPDATA on Windows', () => {
    expect(configFilePath({ APPDATA: 'C:\\AppData' }, { platform: 'win32', homedir: 'C:\\u' })).toBe(path.join('C:\\AppData', 'wlbot', 'config.json'));
  });
});

describe('cacheDirPath', () => {
  it('uses XDG_CACHE_HOME, then ~/.cache, then LOCALAPPDATA on Windows', () => {
    expect(cacheDirPath({ XDG_CACHE_HOME: '/c' }, { platform: 'linux', homedir: '/h' })).toBe(path.join('/c', 'wlbot'));
    expect(cacheDirPath({}, { platform: 'linux', homedir: '/h' })).toBe(path.join('/h', '.cache', 'wlbot'));
    expect(cacheDirPath({ LOCALAPPDATA: 'L' }, { platform: 'win32', homedir: '/h' })).toBe(path.join('L', 'wlbot', 'cache'));
  });
});

describe('readConfigFile and writeConfigFile', () => {
  it('treats a missing file as empty', () => {
    expect(readConfigFile(path.join(tempDir(), 'none.json'))).toEqual({});
  });

  it('round-trips and restricts permissions', () => {
    const file = path.join(tempDir(), 'nested', 'config.json');
    writeConfigFile(file, { station: '1' });
    expect(readConfigFile(file)).toEqual({ station: '1' });
    if (process.platform !== 'win32') {
      expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    }
  });

  it('rejects invalid JSON and non-objects', () => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, 'bad.json'), '{nope');
    fs.writeFileSync(path.join(dir, 'array.json'), '[]');
    expect(() => readConfigFile(path.join(dir, 'bad.json'))).toThrow(/is not valid JSON/);
    expect(() => readConfigFile(path.join(dir, 'array.json'))).toThrow(/must contain a JSON object/);
  });

  it('reports unreadable files', () => {
    expect(() => readConfigFile(tempDir())).toThrow(/Could not read the config file/);
  });
});

describe('loadConfig', () => {
  it('prefers the environment, then the file, then defaults', () => {
    const file = path.join(tempDir(), 'config.json');
    writeConfigFile(file, { 'api-key': 'from-file', station: '42', units: 'metric' });
    const config = loadConfig({ WLBOT_CONFIG: file, WEATHER_LINK_API_KEY: 'from-env' });

    expect(config.file).toBe(file);
    expect(config.settings['api-key']).toEqual({ value: 'from-env', source: 'env' });
    expect(config.settings.station).toEqual({ value: '42', source: 'file' });
    expect(config.settings.units).toEqual({ value: 'metric', source: 'file' });
    expect(config.settings['base-url']).toEqual({ value: DEFAULT_BASE_URL, source: 'default' });
    expect(config.settings['api-secret']).toEqual({ value: undefined, source: 'unset' });
    expect(config.get('station')).toBe('42');
  });

  it('names where an invalid value came from', () => {
    const file = path.join(tempDir(), 'config.json');
    writeConfigFile(file, { units: 'kelvin' });
    expect(() => loadConfig({ WLBOT_CONFIG: file })).toThrow(`(from ${file})`);
    expect(() => loadConfig({ WLBOT_CONFIG: file, WLBOT_UNITS: 'furlongs' })).toThrow('(from the WLBOT_UNITS environment variable)');
  });
});

describe('normalizeSetting', () => {
  it('adds a trailing slash to base-url', () => {
    expect(normalizeSetting('base-url', 'https://example.com/v2')).toBe('https://example.com/v2/');
    expect(normalizeSetting('base-url', 'http://localhost:8080/v2/')).toBe('http://localhost:8080/v2/');
  });

  it.each([
    ['base-url', 'not a url', /must be a URL/],
    ['base-url', 'ftp://example.com', /must start with http/],
    ['station', 'a b', /must be a station ID/],
    ['units', 'kelvin', /imperial" or "metric/],
    ['api-key', '   ', /cannot be empty/],
    ['colour', 'x', /Unknown setting "colour"/],
  ])('rejects %s=%j', (key, value, message) => {
    expect(() => normalizeSetting(key, value)).toThrow(UsageError);
    expect(() => normalizeSetting(key, value)).toThrow(message);
  });

  it('lowercases units and trims values', () => {
    expect(normalizeSetting('units', ' Metric ')).toBe('metric');
    expect(normalizeSetting('api-key', ' abc ')).toBe('abc');
  });
});

describe('maskSecret', () => {
  it('shows only the first 4 characters and hides the length', () => {
    expect(maskSecret('abcdefghijkl')).toBe('abcd********');
    expect(maskSecret('abcdefghijklmnopqrstuvwxyz')).toBe('abcd********');
    expect(maskSecret('abc')).toBe('****');
    expect(maskSecret(undefined)).toBeUndefined();
  });
});

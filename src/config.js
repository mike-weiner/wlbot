import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { UsageError } from './errors.js';

export const DEFAULT_BASE_URL = 'https://api.weatherlink.com/v2/';

/**
 * Every setting wlbot reads. A value is resolved in this order:
 * environment variable, then the config file, then the default.
 */
export const SETTINGS = Object.freeze({
  'api-key': {
    env: 'WEATHER_LINK_API_KEY',
    secret: true,
    description: 'Your WeatherLink v2 API key.',
  },
  'api-secret': {
    env: 'WEATHER_LINK_API_SECRET',
    secret: true,
    description: 'Your WeatherLink v2 API secret.',
  },
  'base-url': {
    env: 'WEATHER_LINK_BASE_API_URL',
    default: DEFAULT_BASE_URL,
    description: 'The WeatherLink v2 API base URL.',
    normalize: (value) => {
      let url;
      try {
        url = new URL(value);
      } catch {
        throw new UsageError(`base-url must be a URL, got "${value}".`);
      }
      if (!/^https?:$/.test(url.protocol)) {
        throw new UsageError(`base-url must start with http:// or https://, got "${value}".`);
      }
      return url.href.endsWith('/') ? url.href : `${url.href}/`;
    },
  },
  station: {
    env: 'WLBOT_STATION',
    description: 'The station ID that current, historic and et use when none is given.',
    normalize: (value) => {
      if (!/^[A-Za-z0-9-]+$/.test(value)) {
        throw new UsageError(`station must be a station ID or UUID, got "${value}".`);
      }
      return value;
    },
  },
  units: {
    env: 'WLBOT_UNITS',
    default: 'imperial',
    description: 'Units for text output: imperial or metric.',
    normalize: (value) => {
      const units = value.toLowerCase();
      if (!['imperial', 'metric'].includes(units)) {
        throw new UsageError(`units must be "imperial" or "metric", got "${value}".`);
      }
      return units;
    },
  },
});

/** Throws a UsageError naming the valid keys when `key` is not a setting. */
export function assertSettingKey(key) {
  if (!Object.hasOwn(SETTINGS, key)) {
    throw new UsageError(`Unknown setting "${key}". Valid settings: ${Object.keys(SETTINGS).join(', ')}.`);
  }
}

/** Validates and normalizes a value for a setting. */
export function normalizeSetting(key, value) {
  assertSettingKey(key);
  const trimmed = String(value).trim();
  if (trimmed === '') {
    throw new UsageError(`${key} cannot be empty.`);
  }
  const { normalize } = SETTINGS[key];
  return normalize ? normalize(trimmed) : trimmed;
}

/**
 * Where the config file lives: $WLBOT_CONFIG, else
 * %APPDATA%\wlbot\config.json on Windows, else $XDG_CONFIG_HOME/wlbot/config.json,
 * else ~/.config/wlbot/config.json.
 */
export function configFilePath(env, { platform = process.platform, homedir = os.homedir() } = {}) {
  if (env.WLBOT_CONFIG) {
    return env.WLBOT_CONFIG;
  }
  if (platform === 'win32' && env.APPDATA) {
    return path.join(env.APPDATA, 'wlbot', 'config.json');
  }
  return path.join(env.XDG_CONFIG_HOME || path.join(homedir, '.config'), 'wlbot', 'config.json');
}

/** Where cached API responses live: $XDG_CACHE_HOME/wlbot, else ~/.cache/wlbot. */
export function cacheDirPath(env, { platform = process.platform, homedir = os.homedir() } = {}) {
  if (platform === 'win32' && env.LOCALAPPDATA) {
    return path.join(env.LOCALAPPDATA, 'wlbot', 'cache');
  }
  return path.join(env.XDG_CACHE_HOME || path.join(homedir, '.cache'), 'wlbot');
}

/** Reads the config file. A missing file is an empty config. */
export function readConfigFile(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      return {};
    }
    throw new UsageError(`Could not read the config file ${file}: ${error.message}`);
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new UsageError(`The config file ${file} is not valid JSON.`, {
      hint: 'Fix or delete the file, then run `wlbot config set` again.',
    });
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new UsageError(`The config file ${file} must contain a JSON object.`);
  }
  return data;
}

/** Writes the config file, readable only by the current user since it may hold the API secret. */
export function writeConfigFile(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
  fs.chmodSync(file, 0o600);
}

/**
 * Resolves every setting from the environment, the config file and the defaults.
 *
 * @returns {{ file: string, settings: Record<string, { value: string|undefined, source: 'env'|'file'|'default'|'unset' }>, get: (key: string) => string|undefined }}
 */
export function loadConfig(env) {
  const file = configFilePath(env);
  const stored = readConfigFile(file);
  const settings = {};

  for (const [key, spec] of Object.entries(SETTINGS)) {
    if (env[spec.env]) {
      settings[key] = { value: normalizeFrom(key, env[spec.env], `the ${spec.env} environment variable`), source: 'env' };
    } else if (stored[key] !== undefined && stored[key] !== '') {
      settings[key] = { value: normalizeFrom(key, stored[key], file), source: 'file' };
    } else if (spec.default !== undefined) {
      settings[key] = { value: spec.default, source: 'default' };
    } else {
      settings[key] = { value: undefined, source: 'unset' };
    }
  }

  return { file, settings, get: (key) => settings[key].value };
}

function normalizeFrom(key, value, where) {
  try {
    return normalizeSetting(key, value);
  } catch (error) {
    throw new UsageError(`${error.message} (from ${where})`);
  }
}

/** Masks a secret so it can be shown: the first 4 characters, then a fixed-length mask. */
export function maskSecret(value) {
  if (!value) {
    return value;
  }
  return value.length <= 4 ? '****' : `${value.slice(0, 4)}********`;
}

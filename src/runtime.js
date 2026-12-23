import { Chalk } from 'chalk';
import ora from 'ora';

import { createClient } from './client.js';
import { loadConfig } from './config.js';
import { UsageError } from './errors.js';
import { resolveFormat, toCsv, toJson } from './output.js';

/**
 * Everything a command touches outside its own arguments. `run()` fills it from
 * `process`; tests pass their own.
 *
 * @typedef {object} IO
 * @property {NodeJS.ProcessEnv} env
 * @property {NodeJS.WritableStream & { isTTY?: boolean }} stdout
 * @property {NodeJS.WritableStream & { isTTY?: boolean }} stderr
 * @property {NodeJS.ReadableStream & { isTTY?: boolean, setRawMode?: (mode: boolean) => void }} stdin
 * @property {typeof fetch} fetch
 * @property {() => number} now Current time in milliseconds.
 * @property {(ms: number) => Promise<void>} sleep
 * @property {AbortSignal} [signal] Aborted when the user presses Ctrl-C; stops --watch.
 */

/** The chalk instance for a run: no color when stdout is not a terminal, NO_COLOR is set or --no-color is given. */
export function createChalk(io, colorOption = true) {
  const enabled = colorOption !== false && io.stdout.isTTY && !io.env.NO_COLOR;
  return new Chalk({ level: enabled ? (new Chalk().level || 1) : 0 });
}

/**
 * Builds the context handed to a command: its options merged with the global
 * options, the resolved output format and helpers for output, config and requests.
 */
export function createContext(io, opts) {
  const format = resolveFormat(opts, io.stdout);
  const chalk = createChalk(io, opts.color);
  let config;
  let client;

  const ctx = {
    io,
    opts,
    format,
    chalk,
    now: io.now,
    sleep: io.sleep,

    /** Settings from the environment and config file, loaded on first use. */
    get config() {
      config ??= loadConfig(io.env);
      return config;
    },

    /** Units for text output: --units (validated by Commander), else the units setting. */
    get units() {
      return opts.units ?? ctx.config.get('units');
    },

    /** A WeatherLink client. Fails with a usage error when credentials are missing. */
    client() {
      if (client) {
        return client;
      }
      const missing = ['api-key', 'api-secret'].filter((key) => !ctx.config.get(key));
      if (missing.length) {
        throw new UsageError(`Missing WeatherLink credentials: ${missing.join(', ')}.`, {
          code: 'missing_credentials',
          hint: 'Run `wlbot config set api-key <key>` and `wlbot config set api-secret`, or set WEATHER_LINK_API_KEY and WEATHER_LINK_API_SECRET. Generate keys at https://www.weatherlink.com/account.',
        });
      }
      client = createClient({
        apiKey: ctx.config.get('api-key'),
        apiSecret: ctx.config.get('api-secret'),
        baseUrl: ctx.config.get('base-url'),
        fetch: io.fetch,
        timeoutMs: opts.timeout * 1000,
        sleep: io.sleep,
        now: io.now,
      });
      return client;
    },

    /** The station to use: the argument, else the station setting. */
    station(arg) {
      const station = arg ?? ctx.config.get('station');
      if (!station) {
        throw new UsageError('No station ID given.', {
          code: 'missing_station',
          hint: 'Pass a station ID, or set a default with `wlbot config set station <id>`. `wlbot stations` lists your stations.',
        });
      }
      if (!/^[A-Za-z0-9-]+$/.test(station)) {
        throw new UsageError(`"${station}" is not a valid station ID. IDs are numbers or UUIDs.`);
      }
      return station;
    },

    /** A spinner on stderr, shown only for text output on a terminal. */
    spinner(text) {
      if (format !== 'text' || !io.stderr.isTTY) {
        return { text, stop() {} };
      }
      return ora({ text, stream: io.stderr }).start();
    },

    /**
     * Writes a command's result in the chosen format.
     *
     * @param {unknown} data What JSON output prints.
     * @param {{ text: (data: any) => string, csv?: (data: any) => object[] }} renderers
     */
    emit(data, { text, csv }) {
      if (format === 'json') {
        io.stdout.write(`${toJson(data, { pretty: io.stdout.isTTY })}\n`);
      } else if (format === 'csv') {
        if (!csv) {
          throw new UsageError('CSV output is not available for this command. Use --output text or --output json.');
        }
        io.stdout.write(toCsv(csv(data)));
      } else {
        io.stdout.write(`${text(data)}\n`);
      }
    },

    /** Prints the requests a command would send, for --dry-run. */
    emitDryRun(requests) {
      if (format === 'json') {
        io.stdout.write(`${toJson({ requests }, { pretty: io.stdout.isTTY })}\n`);
      } else {
        io.stdout.write(`${requests.map(({ method, url }) => `${method} ${url}`).join('\n')}\n`);
      }
    },
  };
  return ctx;
}

/**
 * Wraps a command handler for Commander: builds the context from the command's
 * options (including global ones) and passes it first, followed by the arguments.
 */
export function action(io, handler) {
  return async (...args) => {
    const command = args.at(-1);
    const ctx = createContext(io, command.optsWithGlobals());
    await handler(ctx, ...args.slice(0, -2), command);
  };
}

import { InvalidArgumentError } from 'commander';

import { CliError, UsageError } from '../errors.js';
import { columnsOf, toCsv, toJson, writeError } from '../output.js';
import { action } from '../runtime.js';
import { renderCurrent, weatherRows } from '../weather.js';

const MIN_INTERVAL = 10;

function parseInterval(value) {
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds < MIN_INTERVAL) {
    throw new InvalidArgumentError(`Must be a number of seconds, at least ${MIN_INTERVAL}.`);
  }
  return seconds;
}

/** Errors that will not go away by trying again, so --watch stops on them. */
const isFatal = (error) => error instanceof UsageError || [401, 403, 404].includes(error?.status);

export function registerCurrentCommand(program, io) {
  program.command('current')
    .summary('Show current conditions at a station.')
    .description('Show current conditions at a station.\n\nWithout a station ID, uses the station setting (`wlbot config set station <id>`). Text output shows a summary; JSON and CSV include every field WeatherLink returns.')
    .argument('[station-id]', 'station ID or UUID (default: the station setting)')
    .option('-d, --dry-run', 'print the request instead of sending it')
    .option('-w, --watch', 'keep refreshing until Ctrl-C; JSON output is one line per refresh')
    .option('--interval <seconds>', `seconds between refreshes with --watch (minimum ${MIN_INTERVAL})`, parseInterval, 60)
    .action(action(io, async (ctx, stationArg) => {
      const station = ctx.station(stationArg);
      const path = `current/${encodeURIComponent(station)}`;
      const client = ctx.client();

      if (ctx.opts.dryRun) {
        ctx.emitDryRun([client.describe(path)]);
        return;
      }

      const text = (data) => renderCurrent(data, { units: ctx.units, now: ctx.now(), chalk: ctx.chalk });

      if (!ctx.opts.watch) {
        const spinner = ctx.spinner('Fetching current conditions');
        let response;
        try {
          response = await client.get(path);
        } finally {
          spinner.stop();
        }
        ctx.emit(response, { text, csv: weatherRows });
        return;
      }

      await watch(ctx, () => client.get(path), ctx.opts.interval, text);
    }));
}

/**
 * Polls current conditions until interrupted. Text output redraws the screen on a
 * terminal; JSON output is newline-delimited (one object per refresh, for `jq`);
 * CSV output prints the header once and appends rows.
 */
async function watch(ctx, fetchCurrent, interval, text) {
  const { io, format } = ctx;
  const signal = io.onInterrupt();
  let csvColumns;

  while (!signal.aborted) {
    try {
      const response = await fetchCurrent();
      if (format === 'json') {
        io.stdout.write(`${toJson(response)}\n`);
      } else if (format === 'csv') {
        const rows = weatherRows(response);
        const header = csvColumns === undefined;
        csvColumns ??= columnsOf(rows);
        io.stdout.write(toCsv(rows, csvColumns, { header }));
      } else {
        const clear = io.stdout.isTTY ? '\x1b[2J\x1b[H' : '';
        const footer = ctx.chalk.dim(`Refreshing every ${interval}s · Ctrl-C to stop`);
        io.stdout.write(`${clear}${text(response)}\n${footer}\n${io.stdout.isTTY ? '' : '\n'}`);
      }
    } catch (error) {
      if (isFatal(error) || !(error instanceof CliError)) {
        throw error;
      }
      writeError(io.stderr, error, ctx);
    }

    try {
      await io.sleep(interval * 1000, signal);
    } catch {
      break;
    }
  }
}

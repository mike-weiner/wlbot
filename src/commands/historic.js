import { UsageError } from '../errors.js';
import { toTable } from '../output.js';
import { action } from '../runtime.js';
import { MAX_HISTORIC_WINDOW, formatTimestamp, parseTime, splitRange } from '../time.js';
import { historicTable, mergeHistoric, weatherRows } from '../weather.js';

/** A year of 24-hour requests; more would use a large share of the hourly rate limit. */
export const MAX_WINDOWS = 366;

export function registerHistoricCommand(program, io) {
  program.command('historic')
    .summary('Show archived data for a station over a time range.')
    .description([
      'Show archived data for a station over a time range.',
      '',
      'Ranges longer than 24 hours are fetched 24 hours at a time and combined into one response of the same shape.',
      'Times can be a duration ago (90m, 6h, 2d, 1w), now, today, yesterday, a date (2026-12-01),',
      'a date-time (2026-12-01T06:00, local unless it ends in Z or an offset) or a Unix timestamp in seconds.',
      'Historic data needs a Pro or Pro+ subscription on the station.',
    ].join('\n'))
    .argument('[station-id]', 'station ID or UUID (default: the station setting)')
    .option('-f, --from <time>', 'start of the range, exclusive (default: 24 hours before --to)')
    .option('-t, --to <time>', 'end of the range, inclusive', 'now')
    .option('-d, --dry-run', 'print the requests instead of sending them')
    .addHelpText('after', '\nExamples:\n  wlbot historic 12345 --from 6h\n  wlbot historic --from yesterday --to today --output csv > yesterday.csv\n  wlbot historic --from 2026-12-01 --to 2026-12-08 --json | jq \'.sensors[].data | length\'')
    .action(action(io, async (ctx, stationArg) => {
      const now = ctx.now();
      const end = parseTime(ctx.opts.to, now, '--to');
      const start = ctx.opts.from === undefined ? end - MAX_HISTORIC_WINDOW : parseTime(ctx.opts.from, now, '--from');
      if (start <= 0) {
        throw new UsageError('--from must be after 1970-01-01.');
      }
      if (start >= end) {
        throw new UsageError(`--from (${formatTimestamp(start)}) must be earlier than --to (${formatTimestamp(end)}).`);
      }
      const windows = splitRange(start, end);
      if (windows.length > MAX_WINDOWS) {
        throw new UsageError(`That range needs ${windows.length} requests; wlbot fetches at most ${MAX_WINDOWS} days at a time.`, {
          hint: 'Split the range into smaller pieces.',
        });
      }

      const station = ctx.station(stationArg);
      const path = `historic/${encodeURIComponent(station)}`;
      const client = ctx.client();
      const query = ([from, to]) => ({ 'start-timestamp': from, 'end-timestamp': to });

      if (ctx.opts.dryRun) {
        ctx.emitDryRun(windows.map((window) => client.describe(path, query(window))));
        return;
      }

      const spinner = ctx.spinner('Fetching historic data');
      const responses = [];
      try {
        for (const [i, window] of windows.entries()) {
          if (windows.length > 1) {
            spinner.text = `Fetching historic data (${i + 1}/${windows.length})`;
          }
          responses.push(await client.get(path, query(window)));
        }
      } finally {
        spinner.stop();
      }

      ctx.emit(mergeHistoric(responses), {
        text: (data) => {
          const { rows, columns } = historicTable(data, ctx.units);
          const range = `${formatTimestamp(start)} to ${formatTimestamp(end)}`;
          if (rows.length === 0) {
            return `No records for station ${station} from ${range}.`;
          }
          const heading = ctx.chalk.bold(`Station ${station} · ${rows.length} records from ${range}`);
          return `${heading}\n${toTable(rows, columns, ctx.chalk)}`;
        },
        csv: weatherRows,
      });
    }));
}

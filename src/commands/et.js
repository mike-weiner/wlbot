import { action } from '../runtime.js';
import { formatTimestamp } from '../time.js';
import { weatherRows } from '../weather.js';
import { itemsOf } from './lists.js';

/** Renders any JSON value as indented `key: value` lines; WeatherLink does not document this report's fields. */
export function renderTree(value, indent = '') {
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return `${indent}(none)`;
    }
    return value.map((item, i) => (item !== null && typeof item === 'object'
      ? `${indent}- [${i}]\n${renderTree(item, `${indent}  `)}`
      : `${indent}- ${item}`)).join('\n');
  }
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).map(([key, item]) => {
      if (item !== null && typeof item === 'object') {
        return `${indent}${key}:\n${renderTree(item, `${indent}  `)}`;
      }
      const shown = /(^ts$|_at$|timestamp)/.test(key) && typeof item === 'number' ? `${item} (${formatTimestamp(item)})` : item;
      return `${indent}${key}: ${shown ?? ''}`;
    }).join('\n');
  }
  return `${indent}${value}`;
}

export function registerEtCommand(program, io) {
  program.command('et')
    .alias('evapotranspiration')
    .summary('Show the evapotranspiration (ET) report for a WeatherLink Live station.')
    .argument('[station-id]', 'station ID or UUID (default: the station setting)')
    .option('-d, --dry-run', 'print the request instead of sending it')
    .action(action(io, async (ctx, stationArg) => {
      const station = ctx.station(stationArg);
      const path = `report/et/${encodeURIComponent(station)}`;
      const client = ctx.client();

      if (ctx.opts.dryRun) {
        ctx.emitDryRun([client.describe(path)]);
        return;
      }

      const spinner = ctx.spinner('Fetching ET report');
      let response;
      try {
        response = await client.get(path);
      } finally {
        spinner.stop();
      }
      ctx.emit(response, {
        text: (data) => renderTree(data),
        csv: (data) => (Array.isArray(data.sensors) ? weatherRows(data) : itemsOf(data)),
      });
    }));
}

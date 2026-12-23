import { parseIds } from '../client.js';
import { pickColumns, toTable } from '../output.js';
import { formatTimestamp } from '../time.js';
import { action } from '../runtime.js';

const yesNo = (value) => (typeof value === 'boolean' ? (value ? 'yes' : 'no') : value);
const timestamp = (value) => (typeof value === 'number' ? formatTimestamp(value) : value);

/**
 * The metadata endpoints that list stations, nodes, sensors and sensor activity.
 * Each takes an optional list of IDs; without IDs it returns everything the API key
 * can access. WeatherLink does not document every field these return, so the text
 * table shows the preferred columns the response has, else every scalar field.
 */
export const LIST_COMMANDS = [
  {
    name: 'stations',
    ids: 'station-ids',
    label: 'station ID',
    summary: 'List the weather stations your API key can access.',
    spinner: 'Fetching stations',
    columns: [
      { key: 'station_id', label: 'ID' },
      { key: 'station_name', label: 'Name' },
      { key: 'city', label: 'City' },
      { key: 'region', label: 'Region' },
      { key: 'time_zone', label: 'Time zone' },
      { key: 'product_number', label: 'Product' },
      { key: 'active', label: 'Active', format: yesNo },
    ],
  },
  {
    name: 'nodes',
    ids: 'node-ids',
    label: 'node ID',
    summary: 'List the nodes (WeatherLink Console and gateway devices) your API key can access.',
    spinner: 'Fetching nodes',
    columns: [
      { key: 'node_id', label: 'ID' },
      { key: 'node_name', label: 'Name' },
      { key: 'station_id', label: 'Station' },
      { key: 'station_name', label: 'Station name' },
      { key: 'firmware_version', label: 'Firmware' },
      { key: 'active', label: 'Active', format: yesNo },
    ],
  },
  {
    name: 'sensors',
    ids: 'sensor-ids',
    label: 'sensor ID',
    summary: 'List the sensors your API key can access.',
    spinner: 'Fetching sensors',
    columns: [
      { key: 'lsid', label: 'ID' },
      { key: 'station_id', label: 'Station' },
      { key: 'sensor_type', label: 'Type' },
      { key: 'product_name', label: 'Product' },
      { key: 'category', label: 'Category' },
      { key: 'active', label: 'Active', format: yesNo },
    ],
  },
  {
    name: 'sensor-activity',
    ids: 'sensor-ids',
    label: 'sensor ID',
    summary: 'Show when each sensor last reported data.',
    spinner: 'Fetching sensor activity',
    columns: [
      { key: 'lsid', label: 'Sensor' },
      { key: 'time_received', label: 'Last received', format: timestamp },
      { key: 'time_recorded', label: 'Last recorded', format: timestamp },
    ],
  },
];

/** The list in a metadata response, e.g. `stations`: its first top-level array of objects. */
export function itemsOf(response) {
  const isObject = (item) => item !== null && typeof item === 'object';
  const list = Object.values(response ?? {}).find((value) => Array.isArray(value) && value.some(isObject));
  return list ? list.filter(isObject) : [];
}

export function registerListCommands(program, io) {
  for (const spec of LIST_COMMANDS) {
    program.command(spec.name)
      .summary(spec.summary)
      .description(`${spec.summary}\n\nPass ${spec.label}s (space- or comma-separated, at most 100) to show only those.`)
      .argument(`[${spec.ids}...]`, `${spec.label}s to show (default: all)`)
      .option('-d, --dry-run', 'print the request instead of sending it')
      .action(action(io, async (ctx, idArgs) => {
        const ids = parseIds(idArgs, spec.label);
        const path = ids.length ? `${spec.name}/${ids.map(encodeURIComponent).join(',')}` : spec.name;

        if (ctx.opts.dryRun) {
          ctx.emitDryRun([ctx.client().describe(path)]);
          return;
        }

        const spinner = ctx.spinner(spec.spinner);
        try {
          const response = await ctx.client().get(path);
          spinner.stop();
          ctx.emit(response, {
            text: (data) => {
              const items = itemsOf(data);
              return items.length ? toTable(items, pickColumns(items, spec.columns), ctx.chalk) : `No ${spec.name.replace('-', ' ')} found.`;
            },
            csv: itemsOf,
          });
        } finally {
          spinner.stop();
        }
      }));
  }
}

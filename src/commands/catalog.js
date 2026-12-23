import fs from 'node:fs';
import path from 'node:path';

import { cacheDirPath } from '../config.js';
import { pickColumns, toTable } from '../output.js';
import { action } from '../runtime.js';
import { UsageError } from '../errors.js';

/** The sensor catalog is over 2 MB and WeatherLink asks clients to cache it. */
export const CATALOG_TTL_MS = 24 * 60 * 60 * 1000;

const COLUMNS = [
  { key: 'sensor_type', label: 'Type' },
  { key: 'manufacturer', label: 'Manufacturer' },
  { key: 'product_name', label: 'Product' },
  { key: 'product_number', label: 'Number' },
  { key: 'category', label: 'Category' },
];

function readCache(file, baseUrl, now) {
  try {
    const cached = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (cached.base_url === baseUrl && now - cached.fetched_at < CATALOG_TTL_MS && cached.data) {
      return cached.data;
    }
  } catch {
    // A missing or unreadable cache means fetching again.
  }
  return undefined;
}

function writeCache(file, baseUrl, now, data) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ fetched_at: now, base_url: baseUrl, data }));
  } catch {
    // Caching is best effort; the command still succeeds without it.
  }
}

export function registerCatalogCommand(program, io) {
  program.command('catalog')
    .summary('List the sensor types WeatherLink supports and the data each reports.')
    .description('List the sensor types WeatherLink supports and the data each reports.\n\nThe catalog is cached for 24 hours. Pass sensor types to show only those; use --output json to see their data structures.')
    .argument('[sensor-types...]', 'sensor type numbers to show (default: all)')
    .option('-d, --dry-run', 'print the request instead of sending it')
    .option('--refresh', 'fetch the catalog again instead of using the cached copy')
    .action(action(io, async (ctx, typeArgs) => {
      const types = typeArgs.flatMap((arg) => arg.split(',')).map((t) => t.trim()).filter(Boolean);
      for (const type of types) {
        if (!/^\d+$/.test(type)) {
          throw new UsageError(`"${type}" is not a sensor type. Sensor types are numbers, such as 45.`);
        }
      }

      const client = ctx.client();
      if (ctx.opts.dryRun) {
        ctx.emitDryRun([client.describe('sensor-catalog')]);
        return;
      }

      const baseUrl = ctx.config.get('base-url');
      const file = path.join(cacheDirPath(io.env), 'sensor-catalog.json');
      let catalog = ctx.opts.refresh ? undefined : readCache(file, baseUrl, ctx.now());
      if (!catalog) {
        const spinner = ctx.spinner('Fetching sensor catalog');
        try {
          catalog = await client.get('sensor-catalog');
        } finally {
          spinner.stop();
        }
        writeCache(file, baseUrl, ctx.now(), catalog);
      }

      const all = Array.isArray(catalog.sensor_types) ? catalog.sensor_types : [];
      const wanted = new Set(types.map(Number));
      const sensorTypes = types.length ? all.filter((entry) => wanted.has(Number(entry.sensor_type))) : all;
      if (types.length && sensorTypes.length === 0) {
        throw new UsageError(`The catalog has no sensor type ${types.join(', ')}.`);
      }

      ctx.emit({ ...catalog, sensor_types: sensorTypes }, {
        text: (data) => toTable(data.sensor_types, pickColumns(data.sensor_types, COLUMNS), ctx.chalk),
        csv: (data) => data.sensor_types.map(({ data_structures, data_structure, ...rest }) => rest),
      });
    }));
}

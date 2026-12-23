import { compassDirection, formatValue } from './units.js';
import { formatAgo, formatTimestamp } from './time.js';

/**
 * Readings shown in the current-conditions summary. Each lists the field names
 * that hold it across WeatherLink data structures (WeatherLink Live, EnviroMonitor,
 * Vantage Connect); the first one present wins.
 */
const CURRENT_READINGS = [
  { label: 'Temperature', kind: 'temperature', fields: ['temp', 'temp_out'] },
  { label: 'Humidity', kind: 'percent', fields: ['hum', 'hum_out'] },
  { label: 'Dew point', kind: 'temperature', fields: ['dew_point', 'dew_point_out'] },
  { label: 'Heat index', kind: 'temperature', fields: ['heat_index', 'heat_index_out'] },
  { label: 'Wind chill', kind: 'temperature', fields: ['wind_chill'] },
  { label: 'Wind', kind: 'speed', fields: ['wind_speed_last', 'wind_speed'], direction: ['wind_dir_last', 'wind_dir'] },
  { label: 'Gust (10 min)', kind: 'speed', fields: ['wind_speed_hi_last_10_min', 'wind_gust_10_min'] },
  { label: 'Pressure', kind: 'pressure', fields: ['bar_sea_level', 'bar'], trend: ['bar_trend'] },
  { label: 'Rain rate', kind: 'rainRate', fields: ['rain_rate_last_in', 'rain_rate_in'] },
  { label: 'Rain today', kind: 'rain', fields: ['rainfall_daily_in', 'rain_day_in'] },
  { label: 'Rain (24 h)', kind: 'rain', fields: ['rainfall_last_24_hr_in'] },
  { label: 'Solar radiation', kind: 'solar', fields: ['solar_rad'] },
  { label: 'UV index', kind: 'number', fields: ['uv_index', 'uv'] },
  { label: 'Indoor temperature', kind: 'temperature', fields: ['temp_in'] },
  { label: 'Indoor humidity', kind: 'percent', fields: ['hum_in'] },
];

/** Columns of the historic table, with the archive field names that hold each. */
const HISTORIC_COLUMNS = [
  { label: 'Temp', kind: 'temperature', fields: ['temp_last', 'temp_avg', 'temp_out', 'temp'] },
  { label: 'High', kind: 'temperature', fields: ['temp_hi', 'temp_out_hi'] },
  { label: 'Low', kind: 'temperature', fields: ['temp_lo', 'temp_out_lo'] },
  { label: 'Hum', kind: 'percent', fields: ['hum_last', 'hum_avg', 'hum_out', 'hum'] },
  { label: 'Wind', kind: 'speed', fields: ['wind_speed_avg'] },
  { label: 'Gust', kind: 'speed', fields: ['wind_speed_hi'] },
  { label: 'Dir', kind: 'direction', fields: ['wind_dir_of_prevail', 'wind_dir_of_hi'] },
  { label: 'Rain', kind: 'rain', fields: ['rainfall_in'] },
  { label: 'Pressure', kind: 'pressure', fields: ['bar_sea_level', 'bar'] },
];

const firstNumber = (record, fields) => {
  for (const field of fields) {
    if (typeof record[field] === 'number') {
      return record[field];
    }
  }
  return undefined;
};

const sensorsOf = (response) => (Array.isArray(response?.sensors) ? response.sensors : []);
const recordsOf = (sensor) => (Array.isArray(sensor?.data) ? sensor.data : []);

/**
 * Flattens a current or historic response into one row per record, for CSV.
 * Each row starts with station_id, lsid, sensor_type and data_structure_type,
 * followed by the record's fields as WeatherLink named them.
 */
export function weatherRows(response) {
  return sensorsOf(response).flatMap((sensor) => recordsOf(sensor).map((record) => ({
    station_id: response.station_id,
    lsid: sensor.lsid,
    sensor_type: sensor.sensor_type,
    data_structure_type: sensor.data_structure_type,
    ...record,
  })));
}

/**
 * Merges the responses of consecutive historic windows into one response of the
 * same shape, so JSON output is identical whether or not the range was split.
 */
export function mergeHistoric(responses) {
  if (responses.length === 1) {
    return responses[0];
  }
  const sensors = new Map();
  for (const response of responses) {
    for (const sensor of sensorsOf(response)) {
      const key = `${sensor.lsid}:${sensor.data_structure_type}`;
      if (!sensors.has(key)) {
        sensors.set(key, { ...sensor, data: [] });
      }
      sensors.get(key).data.push(...recordsOf(sensor));
    }
  }
  const last = responses.at(-1);
  return { ...last, sensors: [...sensors.values()] };
}

/**
 * Renders current conditions as text.
 *
 * @param {object} response The /current response.
 * @param {{ units: 'imperial'|'metric', now: number, chalk: import('chalk').ChalkInstance }} options
 */
export function renderCurrent(response, { units, now, chalk }) {
  const records = sensorsOf(response).map((sensor) => recordsOf(sensor)[0]).filter(Boolean);
  const newest = Math.max(...records.map((record) => record.ts).filter((ts) => typeof ts === 'number'));
  const heading = Number.isFinite(newest)
    ? `Station ${response.station_id} · ${formatTimestamp(newest)} (${formatAgo(newest, now)})`
    : `Station ${response.station_id}`;

  const lines = [];
  for (const reading of CURRENT_READINGS) {
    const record = records.find((r) => firstNumber(r, reading.fields) !== undefined);
    if (!record) {
      continue;
    }
    let value = formatValue(reading.kind, firstNumber(record, reading.fields), units);
    if (reading.direction) {
      const direction = compassDirection(firstNumber(record, reading.direction));
      value = direction ? `${direction} ${value}` : value;
    }
    if (reading.trend) {
      const trend = firstNumber(record, reading.trend);
      value = trend === undefined ? value : `${value} (${formatValue('pressureChange', trend, units)} trend)`;
    }
    lines.push([reading.label, value]);
  }

  if (lines.length === 0) {
    return [chalk.bold(heading), renderSensorFields(response)].join('\n');
  }
  const width = Math.max(...lines.map(([label]) => label.length));
  return [chalk.bold(heading), ...lines.map(([label, value]) => `${chalk.dim(label.padEnd(width))}  ${value}`)].join('\n');
}

/** Fallback text for data structures wlbot has no summary for: every field of every sensor. */
function renderSensorFields(response) {
  const sensors = sensorsOf(response);
  if (sensors.length === 0) {
    return 'No sensor data.';
  }
  return sensors.map((sensor) => {
    const lines = [`Sensor ${sensor.lsid} (type ${sensor.sensor_type})`];
    for (const record of recordsOf(sensor)) {
      for (const [key, value] of Object.entries(record)) {
        lines.push(`  ${key}: ${value === null ? '' : value}`);
      }
    }
    return lines.join('\n');
  }).join('\n');
}

/**
 * Builds the rows of the historic table: one row per timestamp, combining the
 * archive records of every sensor (an ISS and a barometer, for example).
 */
export function historicTable(response, units) {
  const byTime = new Map();
  for (const sensor of sensorsOf(response)) {
    for (const record of recordsOf(sensor)) {
      if (typeof record.ts !== 'number') {
        continue;
      }
      const row = byTime.get(record.ts) ?? { ts: record.ts };
      for (const column of HISTORIC_COLUMNS) {
        if (row[column.label] === undefined) {
          row[column.label] = firstNumber(record, column.fields);
        }
      }
      byTime.set(record.ts, row);
    }
  }

  const rows = [...byTime.values()].sort((a, b) => a.ts - b.ts);
  const columns = [
    { key: 'ts', label: 'Time', format: (ts) => formatTimestamp(ts) },
    ...HISTORIC_COLUMNS
      .filter(({ label }) => rows.some((row) => row[label] !== undefined))
      .map(({ label, kind }) => ({
        key: label,
        label,
        format: (value) => (kind === 'direction' ? compassDirection(value) : formatValue(kind, value, units)),
      })),
  ];
  return { rows, columns };
}

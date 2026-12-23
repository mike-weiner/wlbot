import { Chalk } from 'chalk';
import { describe, expect, it } from 'vitest';

import { historicTable, mergeHistoric, renderCurrent, weatherRows } from '../src/weather.js';
import { CURRENT, NOW, historicResponse } from './helpers.js';

const chalk = new Chalk({ level: 0 });

describe('renderCurrent', () => {
  it('summarizes readings across sensors', () => {
    const text = renderCurrent(CURRENT, { units: 'imperial', now: NOW, chalk });
    expect(text.split('\n')[0]).toMatch(/^Station 12345 · \d{4}-\d{2}-\d{2} \d{2}:\d{2} \(2 min ago\)$/);
    expect(text).toContain('Temperature         41.2 °F');
    expect(text).toContain('Wind                NW 6 mph');
    expect(text).toContain('Pressure            30.01 inHg (-0.020 inHg trend)');
    expect(text).toContain('Rain today          0.12 in');
    expect(text).toContain('Indoor humidity     40%');
  });

  it('converts to metric', () => {
    const text = renderCurrent(CURRENT, { units: 'metric', now: NOW, chalk });
    expect(text).toContain('5.1 °C');
    expect(text).toContain('NW 10 km/h');
    expect(text).toContain('3.0 mm');
  });

  it('handles legacy field names, missing direction and trend', () => {
    const response = { station_id: 1, sensors: [{ lsid: 9, data: [{ ts: NOW / 1000, temp_out: 50, wind_speed: 3, bar: 29.9 }] }] };
    const text = renderCurrent(response, { units: 'imperial', now: NOW, chalk });
    expect(text).toContain('50.0 °F');
    expect(text).toMatch(/Wind\s+3 mph/);
    expect(text).toMatch(/Pressure\s+29.90 inHg$/m);
  });

  it('lists every field when no reading is recognized', () => {
    const response = { station_id: 1, sensors: [{ lsid: 7, sensor_type: 504, data: [{ battery_voltage: 4000, note: null }] }] };
    expect(renderCurrent(response, { units: 'imperial', now: NOW, chalk })).toBe('Station 1\nSensor 7 (type 504)\n  battery_voltage: 4000\n  note: ');
  });

  it('says when there is no data', () => {
    expect(renderCurrent({ station_id: 1, sensors: [] }, { units: 'imperial', now: NOW, chalk })).toBe('Station 1\nNo sensor data.');
    expect(renderCurrent({ station_id: 1 }, { units: 'imperial', now: NOW, chalk })).toBe('Station 1\nNo sensor data.');
  });
});

describe('weatherRows', () => {
  it('flattens one row per record with sensor columns first', () => {
    const rows = weatherRows(CURRENT);
    expect(rows).toHaveLength(3);
    expect(Object.keys(rows[1]).slice(0, 5)).toEqual(['station_id', 'lsid', 'sensor_type', 'data_structure_type', 'ts']);
    expect(rows[1]).toMatchObject({ lsid: 2, bar_sea_level: 30.01 });
  });
});

describe('mergeHistoric', () => {
  it('returns a single response unchanged', () => {
    const one = historicResponse(0, 3600);
    expect(mergeHistoric([one])).toBe(one);
  });

  it('concatenates each sensor\'s records', () => {
    const merged = mergeHistoric([historicResponse(0, 7200), historicResponse(7200, 10800)]);
    expect(merged.sensors).toHaveLength(2);
    expect(merged.sensors[0].data.map((r) => r.ts)).toEqual([3600, 7200, 10800]);
    expect(merged.generated_at).toBe(10800);
  });
});

describe('historicTable', () => {
  it('combines sensors into one row per timestamp', () => {
    const { rows, columns } = historicTable(historicResponse(0, 7200), 'imperial');
    expect(rows).toHaveLength(2);
    expect(columns.map((c) => c.label)).toEqual(['Time', 'Temp', 'High', 'Low', 'Hum', 'Wind', 'Gust', 'Dir', 'Rain', 'Pressure']);
    const dir = columns.find((c) => c.label === 'Dir');
    expect(dir.format(rows[0].Dir)).toBe('S');
    expect(columns.find((c) => c.label === 'Pressure').format(30)).toBe('30.00 inHg');
  });

  it('drops empty columns and records without timestamps', () => {
    const response = { sensors: [{ data: [{ ts: 2, temp_out: 1 }, { ts: 1, temp_out: 2 }, { temp_out: 3 }] }] };
    const { rows, columns } = historicTable(response, 'metric');
    expect(rows.map((r) => r.ts)).toEqual([1, 2]);
    expect(columns.map((c) => c.label)).toEqual(['Time', 'Temp']);
  });
});
